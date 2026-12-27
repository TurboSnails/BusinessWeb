"""Independently reconstruct volume signs, fills and controls from frozen inputs."""

import json
import sys
from collections import defaultdict
from pathlib import Path
from statistics import mean

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT.parents[2] / "research-py"))
from factorlab import store


def pattern(v, c):
    if all(v[-3:]):
        pair = c[-2] < 0 < c[-1]
        p0 = pair and v[-2] < min(v[-1], v[-3])
    else:
        pair = p0 = False
    if not all(v):
        return pair, p0, False, False
    u = [i for i in range(1, 11) if c[i] > 0]
    d = [i for i in range(1, 11) if c[i] < 0]
    mixed = min(len(u), len(d)) >= 3
    p2 = (
        mixed
        and 3 * sum(v[i] > v[i - 1] for i in u) >= 2 * len(u)
        and 3 * sum(v[i] < v[i - 1] for i in d) >= 2 * len(d)
        and 10 * sum(v[i] for i in u) * len(d) >= 13 * sum(v[i] for i in d) * len(u)
    )
    return pair, p0, mixed, p2


def slip(x):
    if x >= 1e9:
        return 0.0005
    if x >= 2e8:
        return 0.001
    if x >= 5e7:
        return 0.002
    return 0.004


def tape_check(e):
    stop = min(store.lockbox_start("cn"), pd.Timestamp("2023-11-01"))
    quote = pd.read_parquet(
        store.market_dir("cn") / "prices.parquet",
        columns=[
            "date",
            "code",
            "volume",
            "open",
            "close",
            "is_suspended",
            "ref_close",
            "is_st",
            "open_adj",
            "close_adj",
            "amount",
        ],
        filters=[("date", ">=", pd.Timestamp("2008-01-01")), ("date", "<", stop)],
    )
    days = pd.DatetimeIndex(sorted(quote.date.unique()))
    assert days[-1] < stop
    chunks = quote.groupby("code", sort=False).indices
    checks = 0
    delayed = 0
    stuck = 0
    for code, g in e.groupby("code"):
        frame = quote.iloc[chunks[code]].set_index("date").reindex(days)
        o, c, v, a, b, ref = [
            frame[k].to_numpy(float)
            for k in ("open", "close", "volume", "open_adj", "close_adj", "ref_close")
        ]
        amount = frame.amount.rolling(20, min_periods=10).median().shift(1).to_numpy()
        live = (
            frame.is_suspended.eq(False).to_numpy(dtype=bool, na_value=False)
            & (v > 0)
            & (c > 0)
            & (o > 0)
        )
        counts = [int(n) if ok else 0 for n, ok in zip(v, live, strict=True)]
        colors = np.sign(c - o)
        adj = frame.close_adj.ffill().to_numpy()
        st = frame.is_st.eq(True).to_numpy(dtype=bool, na_value=False)

        def available(i, side, live=live, ref=ref, st=st, code=code, o=o):
            if not live[i] or not np.isfinite(ref[i]):
                return False
            ratio = 0.05 if st[i] else 0.1
            if code.startswith("68") or (
                code.startswith("30") and days[i] >= pd.Timestamp("2020-08-24")
            ):
                ratio = 0.2
            edge = round(ref[i] * (1 + side * ratio) + 1e-8, 2)
            return (edge - o[i]) * side > 0.0049

        for r in g.itertuples():
            i = r.t
            assert days[i].date().isoformat() == r.day
            assert (
                abs(c[i] - r.close) <= 0.00501
                and abs(r.ret1 - (b[i] / adj[i - 1] - 1)) < 1e-12
            )
            for j in (i, i - 1):
                observed = pattern(
                    counts[j - 10 : j + 1], colors[j - 10 : j + 1].tolist()
                )
                expected = (
                    (r.base0, r.P0, r.base2, r.P2)
                    if j == i
                    else (r.base0_prev, r.P0_prev, r.base2_prev, r.P2_prev)
                )
                assert observed == expected, (code, i, j, observed, expected)
            assert r.rule == ("P" if r.boardNet > 0 else "N") + (
                "P" if r.orgNet > 0 else "N"
            )
            entry = i + 1
            if not available(entry, 1):
                assert r.status == 1 and r.net == r.gross == r.stress == 0
            else:
                exit_day = next(
                    (t for t in range(i + 11, i + 32) if available(t, -1)), None
                )
                delayed += int(exit_day is not None and exit_day > i + 11)
                stuck += int(exit_day is None)
                assert r.status == (2 if exit_day is None else 0)
                sell = adj[i + 31] if exit_day is None else a[exit_day]
                assert abs(sell / a[entry] - 1 - r.gross) < 1e-10
                for n, net in [(1, r.net), (2, r.stress)]:
                    cost = a[entry] * (1.00026 + n * slip(amount[entry]))
                    realized = sell
                    if exit_day:
                        stamp = (
                            0.0005
                            if days[exit_day] >= pd.Timestamp("2023-08-28")
                            else 0.001
                        )
                        realized *= 0.99974 - stamp - n * slip(amount[exit_day])
                    assert abs(realized / cost - 1 - net) < 1e-10, (
                        code,
                        i,
                        net,
                        realized / cost - 1,
                    )
            checks += 1
    return {"checked": checks, "delayed": delayed, "stuck": stuck}


def controls(e, k, fix=False, clean=False):
    pool = defaultdict(list)
    hits = []
    for r in e.itertuples():
        if clean and not abs(r.amtRatio - 1) <= 0.01:
            continue
        if not getattr(r, "base" + k):
            continue
        key = (r.year, r.venue, r.kind, r.candle, r.sign, r.board if fix else None)
        if getattr(r, "P" + k):
            hits.append((key, r))
        else:
            pool[key].append(r)
    out = {}
    for key, h in hits:
        comp = []
        for t in pool[key]:
            a = abs(t.ret1 - h.ret1) / 0.02
            b = abs(t.ret10 - h.ret10) / 0.05
            if a <= 1 and b <= 1:
                comp.append((a * a + b * b, t.day, t.code, t.Index))
        if len(comp) >= 5:
            out[h.Index] = [x[-1] for x in sorted(comp)[:5]]
    return out


def main():
    e = pd.read_csv(
        ROOT / "events.csv.gz", dtype={"code": str}, float_precision="round_trip"
    )
    p = pd.read_csv(ROOT / "pairs.csv.gz")
    res = json.loads((ROOT / "results.json").read_text())
    assert len(e) == res["audit"]["eligible"]
    result = tape_check(e)
    result["amountBad"] = int((~((e.amtRatio - 1).abs() <= 0.01)).sum())
    for key in ["P0", "P2"]:
        for mode in ["main", "sameBoard", "previous"]:
            check = controls(
                e,
                key[1:] + ("_prev" if mode == "previous" else ""),
                mode == "sameBoard",
            )
            saved = p[(p.rule == key) & (p["mode"] == mode)]
            assert {
                r.row: [r.a, r.b, r.c, r.d, r.e] for r in saved.itertuples()
            } == check
            for measure in ["board", "inst", "diverge"]:
                z = e[measure].astype(float).tolist()
                delta = mean(
                    z[i] - mean(z[j] for j in peers) for i, peers in check.items()
                )
                assert (
                    abs(delta - res["directions"][key][mode][measure]["delta"]) < 1e-10
                )
        clean = controls(e, key[1:], clean=True)
        z = e.inst.astype(float).tolist()
        result[key] = {
            "n": len(clean),
            "delta": mean(
                z[i] - mean(z[j] for j in peers) for i, peers in clean.items()
            ),
        }
    for k in ["P", "N"]:
        sub = e[e.rule.str[0] == k].dropna(subset=["style", "industry", "tape"])
        m = sub.groupby(["day", "inst"]).net.mean().unstack().dropna()
        result[k] = {
            "common": len(m),
            "buy": m[True].mean(),
            "sell": m[False].mean(),
            "diff": (m[True] - m[False]).mean(),
        }
    (ROOT / "audit.json").write_text(json.dumps(result, indent=2) + "\n")
    print(result)


if __name__ == "__main__":
    main()
