"""Daily top-five investment trust leaderboards. All returns are in percent."""

import gzip
import hashlib
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
SEGMENTS = {
    "H1": HERE,
    "H2": HERE.with_name("short-term-tw-replica-2026-12-27"),
    "Y26": HERE.with_name("short-term-tw-flow-2026-12-26"),
}
sys.path.insert(0, str(SEGMENTS["Y26"]))
import flow266 as base

RULES = {"A": "当日买入榜", "B": "新买榜", "C": "五日连买榜", "D": "外资卖、投信连买榜"}
SEEDS = 49999


def rank_day(table, rule):
    ok = table.buy > 0
    if rule == "B":
        ok &= table.sessions == 1
    if rule in ("C", "D"):
        ok &= table.sessions == 5
    if rule == "D":
        ok &= table.foreign < 0
    score = "money" if rule in ("A", "B") else "week"
    return table[ok].sort_values([score, "code"], ascending=[False, True]).head(5)


def universe(days, codes, a):
    valid = (
        (a["vol"] > 0)
        & (a["amt"] > 0)
        & (a["l"] > 0)
        & (a["l"] <= np.minimum(a["o"], a["c"]))
        & (a["h"] >= np.maximum(a["o"], a["c"]))
    )
    finite = np.logical_and.reduce([np.isfinite(a[k]) for k in base.FLOW])
    frames = []
    for t in range(10, len(days) - 9):
        mid = slice(t - 9, t + 1)
        w = slice(t - 10, t + 1)
        five = slice(t - 4, t + 1)
        fut = slice(t + 1, t + 6)
        c = a["c"][w]
        daily = c[1:] / np.where(c[:-1] > 0, c[:-1], np.nan) - 1
        amt = np.median(a["amt"][mid], axis=0)
        eligible = (
            valid[w].all(0)
            & finite[mid].all(0)
            & (a["pre"][mid] == 0).all(0)
            & (abs(daily) <= 0.101 + 1e-12).all(0)
            & (amt >= 5e7)
            & (c[-1] >= 10)
        )
        i = np.flatnonzero(eligible)
        flows = a["T"][five][:, i].astype(np.int64)
        cents = np.rint(a["c"][five][:, i] * 100).astype(np.int64)
        assert np.max(np.abs(cents - a["c"][five][:, i] * 100)) < 1e-7
        amounts = flows * cents
        assert np.max(np.abs(flows.astype(float))) * cents.max() * 5 < 2**63
        future = a["T"][fut][:, i].sum(0)
        nextvol = a["vol"][fut][:, i]
        observed = np.isfinite(future) & (nextvol > 0).all(0)
        basis = np.where(a["base"][t + 1, i] > 0, a["base"][t + 1, i], c[-1, i])
        gap = np.where(
            a["o"][t + 1, i] > 0, 100 * (a["o"][t + 1, i] / basis - 1), np.nan
        )
        df = pd.DataFrame(
            {
                "date": int(days[t]),
                "t": t,
                "code": codes[i],
                "amount": amt[i],
                "r10": 100 * (c[-1, i] / c[0, i] - 1),
                "r1": 100 * daily[-1, i],
                "sign": np.sign(c[-1, i] - a["o"][t, i]),
                "buy": flows[-1],
                "sessions": (flows > 0).sum(0),
                "money": amounts[-1],
                "week": amounts.sum(0),
                "foreign": a["F"][five][:, i].sum(0),
                "gap": gap,
                "further": np.where(observed, 100.0 * (future > 0), np.nan),
                "share": np.where(
                    observed,
                    100 * future / np.where(observed, nextvol.sum(0), 1),
                    np.nan,
                ),
            }
        )
        for prefix, lag in [("", 1), ("late", 2)]:
            for name, value in base.trades(a, t, i, lag).items():
                df[prefix + name] = value
        frames.append(df)
    return pd.concat(frames, ignore_index=True)


def tickets(u):
    frames = []
    for key in RULES:
        chosen = pd.concat([rank_day(day, key) for _, day in u.groupby("date")])
        matches = base.match(chosen, u.drop(chosen.index))
        selected = chosen.copy()
        selected["rule"] = key
        selected["rank"] = selected.groupby("date").cumcount() + 1
        selected["matched"] = selected.index.isin(matches[:, 0])
        control = u.loc[matches[:, 1]].set_axis(matches[:, 0])
        for k in [
            "code",
            "net",
            "gross",
            "stress",
            "latenet",
            "lategross",
            "skip",
            "wait",
            "loss",
            "lateloss",
            "further",
            "share",
            "gap",
        ]:
            selected["control" if k == "code" else "c" + k] = control[k]
        selected["main"] = selected.net - selected.cgross
        selected["equal"] = selected.net - selected.cnet
        selected["lateDiff"] = selected.latenet - selected.clategross
        selected["stressDiff"] = selected.stress - selected.cgross
        for k in ["further", "share", "gap"]:
            paired = selected[k].notna() & selected["c" + k].notna()
            selected["pair" + k] = selected[k].where(paired)
            selected["c" + k] = selected["c" + k].where(paired)
        selected["control"] = selected.control.astype("Int64")
        frames.append(selected)
    return pd.concat(frames, ignore_index=True)


def weights(n):
    rng = np.random.default_rng(360)
    starts = rng.integers(n, size=(SEEDS, (n + 9) // 10, 1))
    cols = ((starts + np.arange(10)) % n).reshape(SEEDS, -1)[:, :n]
    return np.array([np.bincount(v, minlength=n) for v in cols], dtype=float)


def summarize(x, dates, W):
    d = (
        x.groupby("date")
        .agg(
            orders=("code", "size"),
            matches=("matched", "sum"),
            flows=("pairfurther", "count"),
        )
        .reindex(dates, fill_value=0)
    )
    for k in [
        "gross",
        "net",
        "stress",
        "latenet",
        "main",
        "equal",
        "lateDiff",
        "stressDiff",
        "pairfurther",
        "cfurther",
        "pairshare",
        "cshare",
        "pairgap",
        "cgap",
    ]:
        d[k] = x.groupby("date")[k].mean()
    # Empty trading dates stay in cash. No-pair dates remain missing in the paired contrast.
    for k in ["gross", "net", "stress", "latenet"]:
        d[k] = d[k].fillna(0.0)
    m = d.main.dropna()
    stats = base.estimate(d.main.to_numpy(), W)
    quarter = (d.index // 100 % 100 - 1) // 3
    primary = d.main.groupby(quarter).mean()
    unique = x.loc[x.matched].drop_duplicates(["date", "control"])
    losses = sum(int(x[k].sum()) for k in ("loss", "lateloss", "closs", "clateloss"))
    uniqueNames = x.code.nunique()
    summary = dict(
        days=len(d),
        active=int((d.orders > 0).sum()),
        paired=len(m),
        signals=len(x),
        pairs=int(x.matched.sum()),
        covered=int(d.flows.sum()),
        distinct=uniqueNames,
        duplicates=int(x.matched.sum() - len(unique)),
        staggered=[float(d.main.iloc[j::5].mean()) for j in range(5)],
        quarters=primary.tolist(),
        trim=float(m.sort_values().iloc[:-3].mean()),
        skip=int(x.skip.sum()),
        wait=int(x.wait.sum()),
        loss=losses,
        actions=int(x.adjusted.sum()),
        **stats,
        **d.iloc[:, 3:].mean().to_dict(),
    )
    summary["passes"] = bool(
        len(m) >= 40
        and not losses
        and all(
            summary[k] > 0
            for k in ("net", "stress", "latenet", "main", "lateDiff", "stressDiff")
        )
    )
    return summary, d


def segment(p):
    days, codes, a = base.load(p)
    u = universe(days, codes, a)
    x = tickets(u)
    dates = days[10:-9]
    assert set(u.date) == set(dates)
    W = weights(len(dates))
    stats = {}
    series = []
    for key in RULES:
        stats[key], daily = summarize(x[x.rule == key], dates, W)
        series.append(daily.assign(rule=key).rename_axis("date").reset_index())
    frame = pd.read_csv(p / "panel.csv.gz")
    meta = {
        "start": int(days[0]),
        "end": int(days[-1]),
        "first": int(dates[0]),
        "last": int(dates[-1]),
        "dates": len(days),
        "total": len(frame),
        "codes": len(codes),
        "absent": int(frame["T"].isna().sum()),
        "events": int((frame.pre > 0).sum()),
        "eligible": len(u),
        "sha256": hashlib.sha256((p / "panel.csv.gz").read_bytes()).hexdigest(),
    }
    return {"meta": meta, "stats": stats}, x, pd.concat(series, ignore_index=True)


def passed(s, primary, corrected):
    return bool(
        all(v["passes"] for v in s)
        and primary["paired"] >= 60
        and primary["pairs"] >= 200
        and primary["main"] >= 0.3
        and (primary["t"] or 0) >= 3
        and corrected <= 0.05
        and min(primary["quarters"]) > 0
        and primary["trim"] > 0
    )


def run():
    reports = {}
    trades = []
    daily = []
    for k, p in SEGMENTS.items():
        reports[k], x, d = segment(p)
        trades.append(x.assign(segment=k))
        daily.append(d.assign(segment=k))
    main = reports["H1"]["stats"]
    holm = base.holm({k: main[k]["p"] for k in RULES})
    for k, m in main.items():
        m.update(
            holm=holm[k],
            watch=passed([q["stats"][k] for q in reports.values()], m, holm[k]),
        )
    return (
        reports,
        pd.concat(trades, ignore_index=True),
        pd.concat(daily, ignore_index=True),
    )


def snapshot(x):
    return gzip.compress(x.to_csv(index=False).encode(), mtime=0)


if __name__ == "__main__":
    reports, orders, days = run()
    (HERE / "results.json").write_text(
        json.dumps(reports, indent=2, allow_nan=False) + "\n"
    )
    for name, x in [("orders", orders), ("days", days)]:
        (HERE / (name + ".csv.gz")).write_bytes(snapshot(x))
    for seg, res in reports.items():
        for key, m in res["stats"].items():
            print(
                seg, key, m["signals"], m["pairs"], m["net"], m["main"], m.get("watch")
            )
