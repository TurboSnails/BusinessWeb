"""L-234. Evaluate only observations known by the assigned disclosure date."""

import gzip
import json
import sys

import numpy as np
import pandas as pd

from source234 import END, HERE, RULES, START, WARM, load

PREV = HERE.parent / "short-term-stake-2026-12-25"
sys.path.insert(0, str(PREV))
import stake215 as lib

base = lib.base
REFS = lib.REFS


def write(name, obj):
    data = (
        json.dumps(
            obj,
            ensure_ascii=False,
            allow_nan=False,
            indent=2,
            default=lambda a: a.item(),
        )
        + "\n"
    ).encode()
    (HERE / name).write_bytes(data)


def save(name, f):
    (HERE / name).write_bytes(gzip.compress(f.to_csv(index=False).encode(), mtime=0))


def prepare(m, f):
    raw = pd.read_parquet(
        lib.store.market_dir("cn") / "prices.parquet",
        columns=["code", "date", "close"],
        filters=[
            ("date", ">=", pd.Timestamp(WARM)),
            ("date", "<=", pd.Timestamp(END)),
            ("date", "<", lib.CUT),
        ],
        use_threads=False,
    )
    f = f.merge(
        raw.rename(columns={"date": "trade"}),
        how="left",
        on=["code", "trade"],
        validate="many_to_one",
    )
    f["j"] = m.codes.get_indexer(f.code)
    f["i"] = m.days.get_indexer(f.trade)
    f["t"] = m.days.searchsorted(f.date, side="right") - 1
    f = f[(f.i >= 0) & (f.j >= 0)].copy()
    f["factor"] = m.c[f.i, f.j] / f.close.where(f.close > 0)
    assert (f.i <= f.t).all()
    return f


def vwap(rows):
    units = sum(r.shares / r.factor for r in rows)
    return sum(r.shares * r.cents for r in rows) / 100 / units


def window(records, d, t, close):
    seen = [r for r in records if r.date <= d and t - 19 <= r.i <= t]
    if not seen or any(r.shares < 0 for r in seen):
        return None
    a, b = min(r.i for r in seen), max(r.i for r in seen)
    first = [r for r in seen if r.i == a]
    last = [r for r in seen if r.i == b]
    if min(r.date for r in last) != d:
        return None
    valid = all(np.isfinite(r.factor) and r.factor > 0 for r in seen)
    n = len({r.i for r in seen})
    avg = vwap(seen) if valid else np.nan
    up = vwap(last) > vwap(first) + 1e-10 if valid else False
    return {
        "buy_days": n,
        "first_trade": first[0].trade,
        "last_trade": last[0].trade,
        "amount": sum(r.shares * r.cents for r in seen) / 100,
        "S": any(r.date < last[0].trade for r in seen),
        "H": up,
        "L": valid and not up,
        "B": close < avg - 1e-10,
        "price_ratio": close / avg - 1,
        "repeat": n >= 2,
    }


def opportunities(m, f):
    out = []
    for (code, who), g in f[f.date.notna()].groupby(["code", "who"]):
        records = list(g.itertuples())
        for d, t, j in sorted(
            {
                (r.date, r.t, r.j)
                for r in records
                if r.shares > 0 and r.date >= pd.Timestamp(START)
            }
        ):
            tag = window(records, d, t, m.c[t, j])
            if tag:
                out.append(
                    dict(
                        code=code,
                        who=who,
                        t=t,
                        j=j,
                        date=d,
                        day=m.days[t],
                        buy=m.days[t + 1],
                        weekend=d > m.days[t],
                        **tag,
                    )
                )
    a = pd.DataFrame(out).sort_values(
        ["t", "code", "repeat", "amount", "date", "who"],
        ascending=[True, True, False, False, True, True],
    )
    return a.drop_duplicates(["code", "who", "t"]).reset_index(drop=True)


def choose(a):
    z = a[a.repeat].drop_duplicates(["t", "code"]).drop(columns=["who"]).copy()
    z["id"] = z.code + "-" + z.buy.dt.strftime("%Y%m%d")
    assert (z.buy > z.date).all() and (z.date >= z.day).all() and z.id.is_unique
    return z


def subsequent(a, f):
    history = f[f.shares > 0].groupby(["code", "who"]).i.apply(set).to_dict()
    return [
        any(0 < d - r.t <= 10 for d in history[(r.code, r.who)]) for r in a.itertuples()
    ]


def compare(u):
    g = u.groupby(["t", "repeat"]).again.mean().unstack().dropna()
    output = {
        "paired_days": len(g),
        "paired_diff": float((g[True] - g[False]).mean()) if len(g) else None,
    }
    for name, sel in [("single", u[~u.repeat]), ("repeat", u[u.repeat])]:
        output[name] = {
            "n": len(sel),
            "again": int(sel.again.sum()),
            "rate": sel.again.mean() if len(sel) else None,
        }
    return output


def followup(m, a, f):
    u = a[m.days[a.t + 10] <= pd.Timestamp(END)].copy()
    u["again"] = subsequent(u, f)
    v, s = base.raw_tape(m)
    idx = u.t.to_numpy()[None, :] - np.arange(10, -1, -1)[:, None]
    vs = v[idx, u.j.to_numpy()]
    u["valid"] = np.isfinite(vs).all(axis=0)
    u["p2"] = base.patterns(
        vs,
        s[idx, u.j.to_numpy()],
        m.c[u.t.to_numpy()[None, :] - np.arange(59, -1, -1)[:, None], u.j.to_numpy()],
    )[0][2]
    u["year"] = u.day.dt.year
    # Only aggregated observations. The trade engine never sees the follow-up.
    u.groupby(["day", "repeat", "valid", "p2"]).again.agg(["size", "sum"]).to_csv(
        HERE / "followup.csv"
    )
    return {
        "all": compare(u),
        "p2": compare(u[u.p2]),
        "other": compare(u[u.valid & ~u.p2]),
        "by_year": {y: compare(g) for y, g in u.groupby("year")},
    }


def first_only(e):
    last = {}
    keep = []
    for r in e.sort_values(["t", "id"]).itertuples():
        if r.t - last.get(r.code, -100) >= 20:
            keep.append(r.Index)
            last[r.code] = r.t
    return e.loc[keep]


def repeat_summary(e):
    u = first_only(e)
    h = u.dropna(subset=REFS).groupby("buy")[["net", *REFS]].mean()
    return {"n": len(u), "dates": len(h), **h.mean().to_dict()}


def account(m, e, ref, op, delay):
    trades, curve, summary = lib.account(m, e, ref, op, delay=delay)
    cross = lib.simulate(m, e, ref, op, delay=delay)
    assert (
        abs(summary["nav"] - cross["nav"]) < 1e-6
        and summary["counts"] == cross["counts"]
    )
    assert summary["end_positions"] == 0
    return trades, curve, summary


def main():
    assert lib.CUT <= pd.Timestamp("2023-11-01") and lib.H == 10
    f, audit = load()
    print(audit, flush=True)
    m = lib.Market()
    assert m.days[-1] < lib.CUT
    before = len(f)
    f = prepare(m, f)
    a = opportunities(m, f)
    z = choose(a)
    assert z.t.max() + lib.H + 22 <= m.last
    e = lib.price(m, z)
    z["eligible"] = z.id.isin(e.id)
    audit.update(
        missing_code_or_day=before - len(f),
        opportunities=len(a),
        repeat=int(a.repeat.sum()),
        distinct=len(z),
        eligible=len(e),
        missing_basis=int((~e.H & ~e.L).sum()),
    )
    print(audit, flush=True)
    save("selection.csv.gz", z)
    save("events.csv.gz", e.drop(columns=["D", "U", "Q"]))
    pat = (
        e[e.pattern_valid & e.pattern_other.notna()]
        .groupby("day")[["V", "pattern_other"]]
        .mean()
    )
    pattern = {
        "days": len(pat),
        "signal": pat.V.mean(),
        "peer": pat.pattern_other.mean(),
    }
    future = followup(m, a, f)
    print(future["all"], flush=True)
    ref, op = lib.matrix(m)
    reports = {}
    alltrades = []
    curves = []
    for key in RULES:
        sample = e[e[key]]
        r = base.evaluate(m, sample)
        r["first"] = repeat_summary(sample)
        matched = sample.dropna(subset=REFS)
        gap = (
            matched.dropna(subset=["gap", "gap_style"])
            .groupby("day")[["gap", "gap_style"]]
            .mean()
        )
        if r["dates"] < 11:
            r.update(p=1.0, screen=False)
        r.update(
            gap=gap.gap.mean(),
            gap_style=gap.gap_style.mean(),
            gap_days=len(gap),
            drop_net=matched.groupby("day").net.mean().sort_values().iloc[:-10].mean()
            if r["dates"] > 10
            else None,
            stress=matched.groupby("day").stress.mean().mean(),
        )
        for d, name in enumerate(("account", "late_account")):
            trades, c, r[name] = account(m, sample, ref, op, d)
            alltrades.append(trades.assign(rule=key, delay=d))
            curves.append(c.reset_index(names="date").assign(rule=key, delay=d))
        reports[key] = r
        print(
            key,
            r["n"],
            r["dates"],
            r.get("net"),
            r["p"],
            r["account"]["nav"],
            flush=True,
        )
    for key, p in lib.holm({k: r["p"] for k, r in reports.items()}).items():
        r = reports[key]
        r.update(
            holm=p,
            watch=bool(
                r["screen"]
                and p <= 0.05
                and min(r[a]["net_profit"] for a in ("account", "late_account")) > 0
            ),
        )
    save("orders.csv.gz", pd.concat(alltrades))
    save("curves.csv.gz", pd.concat(curves))
    write(
        "results.json",
        {
            "audit": audit,
            "tests": reports,
            "pattern": pattern,
            "followup": future,
        },
    )


if __name__ == "__main__":
    main()
