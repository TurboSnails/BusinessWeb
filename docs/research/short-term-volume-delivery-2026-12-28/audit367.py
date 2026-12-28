"""Replay the daily universe and primary means from market-panel rows using integer prices."""

import json
import re
from collections import defaultdict
from pathlib import Path
from statistics import mean, median

import pandas as pd
from download367 import ROOT

HERE = Path(__file__).resolve().parent


def clean(row):
    if not row:
        return False
    o, h, l, c, v, m, _, _ = row
    return l > 0 and l <= min(o, c) <= max(o, c) <= h and v > 0 and m > 0


def check():
    meta = json.loads((HERE / "sources.json").read_text())
    days = meta["calendar"]
    bars = pd.read_parquet(ROOT / "raw.parquet").fillna(-1)
    for col in ("open", "close", "last", "high", "low", "turnover"):
        bars[col] = (100 * bars[col]).round().astype("int64")
    book = {}
    for date, frame in bars.groupby(level=0):
        book[date] = {
            r[0][1]: r[1:]
            for r in frame[
                [
                    "open",
                    "high",
                    "low",
                    "close",
                    "volume",
                    "turnover",
                    "delivery",
                    "last",
                ]
            ].itertuples(name=None)
        }
    pool = pd.read_parquet(HERE / "features.parquet")
    expected = {(r.i, r.code): r for r in pool.itertuples()}
    output = pd.read_csv(HERE / "daily.csv")
    reference = {(r.rule, r.signal): r for r in output.itertuples()}
    hist = defaultdict(list)
    results = defaultdict(list)
    counters = defaultdict(int)
    for j, d in enumerate(days[:-2]):
        today = book.get(d, {})
        ready = []
        for code, t in today.items():
            chain = hist[code]
            if not clean(t) or not 0 <= t[6] <= t[4]:
                chain.clear()
                continue
            if chain:
                old = chain[-1]
                if old[0] != j - 1 or not 4 * old[3] < 5 * t[0] < 6 * old[3]:
                    chain.clear()
            chain.append((j, t[0], t[4], t[3], t[5], t[6] / t[4]))
            if len(chain) > 21:
                chain.pop(0)
            if len(chain) == 21:
                sizes = sorted(item[4] for item in chain[:20])
                ready.append((-(sizes[9] + sizes[10]), code))
        if not ready or days[j + 1] not in book or days[j + 2] not in book:
            continue
        tickers = [c for _, c in sorted(ready)[:300]]
        ordered = sorted(tickers, key=lambda c: (today[c][3] / today[c][0], c))
        sample = []
        for k, code in enumerate(ordered):
            h = hist[code]
            pos = []
            neg = []
            pv = nv = 0
            for i in range(11, 21):
                _, o, v, x, _, _ = h[i]
                if x > o:
                    pos.append(v)
                    pv += v > h[i - 1][2]
                if x < o:
                    neg.append(v)
                    nv += v < h[i - 1][2]
            p0 = h[-2][1] > h[-2][3] and h[-1][1] < h[-1][3]
            q0 = p0 and h[-3][2] > h[-2][2] < h[-1][2]
            p2 = min(len(pos), len(neg)) >= 3
            q2 = (
                p2
                and 3 * pv >= 2 * len(pos)
                and 3 * nv >= 2 * len(neg)
                and 10 * sum(pos) * len(neg) >= 13 * sum(neg) * len(pos)
            )
            strong = h[-1][5] > median(item[5] for item in h[:-1])
            third = 3 * k // len(ordered)
            row = expected.pop((j, code))
            assert (p0, q0, p2, q2, strong, third) == (
                row.p0,
                row.q0,
                row.p2,
                row.q2,
                row.strong,
                row.third,
            ), (d, code)
            x = book[days[j + 1]].get(code)
            live = bool(clean(x) and x[1] != x[2])
            gross = 100 * (x[3] - x[0]) / x[0] if live else 0
            net = 100 * (x[3] * 9985 - x[0] * 10015) / (x[0] * 10015) if live else 0
            assert row.live1 == live and abs(row.gross * 100 - gross) < 1e-10
            if re.search("ETF|BEES|NIFTY|SETFGOLD", code):
                counters["fundLike"] += 1
            if abs(gross) >= 20:
                counters["large"] += 1
            sample.append(
                (code, third, p0, q0, p2, q2, strong, gross, net, h[-1][5] * 100)
            )
        for n, t in [("P0", 2), ("P2", 4)]:
            for high in (False, True):
                rule = n + ("+" if high else "")
                hits = []
                controls = defaultdict(list)
                for a in sample:
                    if not a[t + int(high)]:
                        continue
                    if a[6 if high else t + 1]:
                        hits.append(a)
                    else:
                        controls[a[1]].append(a)
                diff = []
                profits = []
                shares = []
                for a in hits:
                    peers = controls[a[1]]
                    if len(peers) < 3:
                        continue
                    diff.append(a[8] - sum(p[7] for p in peers) / len(peers))
                    profits.append(a[8])
                    shares.append(a[9] - sum(p[9] for p in peers) / len(peers))
                if not diff:
                    continue
                checkrow = reference.pop((rule, d))
                assert len(diff) == checkrow.n
                assert (
                    max(
                        abs(mean(b) - v)
                        for b, v in [
                            (diff, checkrow.diff),
                            (profits, checkrow.net),
                            (shares, checkrow.shareDiff),
                        ]
                    )
                    < 1e-8
                )
                results[rule].append(len(diff))
    assert not reference and not expected
    return {
        "members": len(pool),
        "days": pool.i.nunique(),
        "codes": pool.code.nunique(),
        "records": len(bars),
        "counts": dict(counters),
        "verified": {k: [len(v), sum(v)] for k, v in results.items()},
    }


def diagnostics():
    from delivery367 import RULES, compare, prepare

    f = prepare(pd.read_parquet(HERE / "features.parquet"))
    result = {}
    for name, keep in [
        ("noFundLabel", ~f.code.str.contains("ETF|BEES|NIFTY|SETFGOLD")),
        ("withoutExtremes", f.gross.abs() < 20),
    ]:
        result[name] = {}
        for r in RULES:
            _, m = compare(f[keep], r)
            day = m.groupby("i")[["net", "b_gross", "gross"]].mean()
            result[name][r] = {
                "days": len(day),
                "n": len(m),
                "net": day.net.mean(),
                "gross": day.gross.mean(),
                "diff": (day.net - day.b_gross).mean(),
            }
    return result


if __name__ == "__main__":
    out = check()
    print(out, flush=True)
    out["diagnostics"] = diagnostics()
    (HERE / "audit.json").write_text(json.dumps(out, indent=2) + "\n")
