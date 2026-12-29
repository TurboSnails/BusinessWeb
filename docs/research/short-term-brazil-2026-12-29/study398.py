"""L-398: matched signal-day portfolios, measured in decimal returns."""

import gzip
import json
import math
import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent


def mask_patterns(o, c, v):
    up = c > o
    down = c < o
    rise = v > v.shift()
    fall = v < v.shift()

    def total(x):
        return x.rolling(10).sum()

    u, d = total(up), total(down)
    # Exact integer count and cross-product comparisons; no rounded ratios.
    base0 = down.shift(1, fill_value=False) & up
    p0 = base0 & rise & fall.shift(1, fill_value=False)
    base2 = (u >= 3) & (d >= 3)
    p2 = (
        base2
        & (3 * total(up & rise) >= 2 * u)
        & (3 * total(down & fall) >= 2 * d)
        & (10 * total(v.where(up, 0)) * d >= 13 * total(v.where(down, 0)) * u)
    )
    return [(base0.to_numpy(), p0.to_numpy()), (base2.to_numpy(), p2.to_numpy())]


def arrays(root):
    cal = (root / "calendar.txt").read_text().splitlines()
    raw = pd.read_csv(root / "market.csv", dtype={"day": str})
    df = raw.drop_duplicates(["day", "security"], keep=False)
    info = {
        "records": len(raw),
        "duplicateRows": len(raw) - len(df),
        "securities": int(df.security.nunique()),
        "days": len(cal),
    }
    df = df.set_index(["day", "security"]).sort_index()

    def frame(k):
        return df[k].unstack().reindex(cal)

    op, hi, lo, last, qty, amt = map(frame, ("op", "hi", "lo", "last", "qty", "amt"))
    # 20 gaps require 21 consecutive days with observations.
    prev = last.shift()
    eligible = ((op - prev).abs() * 5 < prev).rolling(20).sum().eq(20)
    score = amt.shift().rolling(20).median().where(eligible)
    pool = score.rank(axis=1, method="first", ascending=False) <= 150
    on = frame("kind").eq("ON")
    patt = mask_patterns(op, last, qty)
    ret = last / op - 1
    tradable = hi > lo

    def after(k):
        return ((1 + ret) * (1 - k) / (1 + k) - 1).where(tradable, 0)

    outcome = after(0.0015)
    values = np.stack(
        [
            ret.where(tradable, 0),
            outcome,
            after(0.003),
            outcome.where((op > lo) & (op < hi), 0),
            tradable,
            ret.where((op > lo) & (op < hi), 0),
        ],
        axis=-1,
    )
    assert np.isfinite(values).all()
    info.update(first=cal[0], last=cal[-1], poolRows=int(pool.sum().sum()))
    return cal, info, pool.to_numpy(), on.to_numpy(), patt, ret.to_numpy(), values


def assign(ids, change, common):
    # ids are lexicographically ordered before stable sorting.
    order = np.argsort(change[ids], kind="stable")
    tercile = np.empty(len(ids), dtype=int)
    tercile[order] = np.arange(len(ids)) * 3 // len(ids)
    return tercile + 3 * common[ids].astype(int)


def matched(groups, base, hit):
    controls = base & ~hit
    return [
        (np.flatnonzero(hit & (groups == g)), np.flatnonzero(controls & (groups == g)))
        for g in range(6)
        if (hit & (groups == g)).any() and (controls & (groups == g)).sum() >= 3
    ]


def record(day, s, c):
    gross, net, double, edge, filled, _, _, lag = s.mean(axis=0)
    return {
        "day": day,
        "n": len(s),
        "fills": round(filled * len(s)),
        "gross": gross,
        "net": net,
        "bench": c[:, 0].mean(),
        "diff": net - c[:, 0].mean(),
        "grossDiff": gross - c[:, 0].mean(),
        "double": double - c[:, 0].mean(),
        "delay": lag - c[:, 6].mean(),
        "edge": edge - c[:, 5].mean(),
    }


def portfolios(cal, pool, on, patterns, ret, values):
    rows = []
    for i in range(20, len(cal) - 2):
        ids = np.flatnonzero(pool[i])
        if not len(ids):
            continue
        group = assign(ids, ret[i], on[i])
        y = np.column_stack([values[i + 1, ids], values[i + 2, ids, :2]])
        for name, (base, signal) in zip(("P0", "P2"), patterns):
            hit = signal[i, ids]
            if not hit.any():
                continue
            total = y[hit]
            rows.append(
                {
                    "rule": name,
                    "part": "all",
                    "day": cal[i],
                    "n": len(total),
                    "fills": int(total[:, 4].sum()),
                    "gross": total[:, 0].mean(),
                    "net": total[:, 1].mean(),
                }
            )
            matches = matched(group, base[i, ids], hit)
            for label, subset in [
                ("main", matches),
                ("ON", [(s, c) for s, c in matches if group[s[0]] >= 3]),
                ("PN", [(s, c) for s, c in matches if group[s[0]] < 3]),
            ]:
                if not subset:
                    continue
                signals = np.concatenate([y[s] for s, _ in subset])
                refs = np.concatenate(
                    [np.tile(y[c].mean(axis=0), (len(s), 1)) for s, c in subset]
                )
                rows.append(
                    dict(rule=name, part=label, **record(cal[i], signals, refs))
                )
    return pd.DataFrame(rows)


def summary(t):
    if t.empty:
        return None
    keys = ["gross", "net", "bench", "diff", "grossDiff", "double", "delay", "edge"]
    o = {k: float(t[k].mean()) for k in keys if t[k].notna().all()}
    o.update(
        days=len(t),
        signals=int(t.n.sum()),
        fills=int(t.fills.sum()),
        win=float((t.net > 0).mean()),
    )
    return o


def assess(t):
    x = t["diff"].to_numpy()
    e = x - x.mean()
    var = e @ e + 2 * sum((1 - k / 21) * (e[k:] @ e[:-k]) for k in range(1, 21))
    stat = float(x.sum() / math.sqrt(var))
    nav = np.r_[1.0, (1 + t.net).cumprod()]
    return {
        "t": stat,
        "p": math.erfc(stat / math.sqrt(2)) / 2,
        "trim": float(np.sort(x)[:-10].mean()),
        "pre": summary(t[t.day < "2020"]),
        "post": summary(t[t.day >= "2020"]),
        "cumulative": float(nav[-1] - 1),
        "drawdown": float((nav / np.maximum.accumulate(nav) - 1).min()),
    }


def report(d):
    stats = {}
    for name, part in d.groupby("rule"):
        s = {k: summary(t) for k, t in part.groupby("part")}
        s.update(assess(part[part.part == "main"]))
        stats[name] = s
    assert set(stats) == {"P0", "P2"}
    last = 0
    for i, s in enumerate(sorted(stats.values(), key=lambda s: s["p"])):
        last = min(1, max(last, (2 - i) * s["p"]))
        s["holm"] = last
        m = s["main"]
        s["observe"] = bool(
            m["days"] >= 300
            and m["signals"] >= 1000
            and s["t"] >= 3
            and last <= 0.05
            and all(
                s[period][key] > 0
                for period in ("main", "pre", "post")
                for key in ("net", "diff")
            )
            and min(m["double"], m["edge"], m["delay"], s["trim"], s["cumulative"]) > 0
        )
    return stats


if __name__ == "__main__":
    calendar, info, *data = arrays(Path(sys.argv[1]))
    result = portfolios(calendar, *data)
    (HERE / "daily.csv.gz").write_bytes(
        gzip.compress(
            result.to_csv(index=False, float_format="%.12f").encode(), mtime=0
        )
    )
    (HERE / "results.json").write_text(
        json.dumps({"info": info, "rules": report(result)}, allow_nan=False, indent=2)
        + "\n"
    )
