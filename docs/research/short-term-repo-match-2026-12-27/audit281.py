"""Rebuild trades from separate timestamp lookups; no imports from the core simulation."""

import gzip
import json
from collections import defaultdict
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

import numpy as np

D = Path(__file__).resolve().parent
PREV = D.parent / "short-term-repo-clock-2026-12-26"


def read(p):
    with gzip.open(p) as f:
        return json.load(f)


def cash(annual, span, n):
    return (
        int(
            (Decimal(annual) * 100000 * span / 365).quantize(
                Decimal(1), rounding=ROUND_HALF_UP
            )
        )
        - 100 * n
    )


def clock(day, calendar, n):
    i = calendar.index(day)
    j = next(k for k in range(i + 1, len(calendar)) if (calendar[k] - day).days >= n)
    return (
        calendar[j].isoformat(),
        calendar[j + 1].isoformat(),
        (calendar[j + 1] - calendar[i + 1]).days,
    )


def parse(src):
    rows = defaultdict(dict)
    for stamp, o, c, *_ in src["rows"]:
        if "2022-11-14" <= stamp[:10] <= "2026-12-18":
            rows[stamp[:10]][stamp[11:16]] = (Decimal(o), Decimal(c))
    return rows


def paired(z):
    return {"n": len(z), "bp": 0.365 * sum(v for v, _ in z) / sum(d for _, d in z)}


def statistics(x, report):
    t = sum(x)
    if t or any(x):
        y = x - x.mean()
        norm = np.linalg.norm(np.convolve(y, np.ones(21))) / np.sqrt(21)
        assert abs(t / norm - report["t"]) < 1e-9
        # Build direct sums with the exact dates for 19,999 replicates.
        g = np.random.default_rng(281)
        hits = 0
        for i in range(0, 19999, 500):
            a = g.integers(len(x), size=(min(500, 19999 - i), 48))
            ix = ((a[:, :, None] + np.arange(21)) % len(x)).reshape(len(a), -1)[
                :, : len(x)
            ]
            hits += int((x[ix].sum(axis=1) >= 2 * t).sum())
        assert report["p"] == (hits + 1) / 20000
    else:
        assert report["t"] == 0 and report["p"] == 1


def run():
    archive = read(D / "quotes.json.gz")
    bars = read(PREV / "bars.json.gz")
    qq = read(D / "tencent.json.gz")
    extra = read(PREV / "extra.json.gz")
    dates = [
        date.fromisoformat(r[0])
        for r in read(D.parent / "short-term-repo-2026-12-25/rates.json.gz")["sina_S1"][
            "rows"
        ]
        if r[0] >= "2022-11-14"
    ]
    old = read(D / "trades.json.gz")
    panel = old["panel"]
    assert [d.isoformat() for d in dates if d <= date(2026, 12, 18)] == list(panel)
    results = json.loads((D / "results.json").read_text())["tests"]
    outputs = {}
    for m in "HS":
        raw = {
            n: parse(archive[m + str(n) + "_60"] if n != 1 else bars[m + "60"])
            for n in range(1, 5)
        }
        alt = {
            n: parse(qq[m + str(n)] if n != 1 else extra[m + "60"]) for n in range(1, 5)
        }
        bound = []
        account = {}
        verification = {}
        rates = {}
        all_days = list(panel)
        for i, d in enumerate(all_days):
            rates[d] = {}
            for n in range(1, 5):
                u, w, span = clock(dates[i], dates, n)
                s = panel[d][m + str(n)]
                assert (u, w, span) == (s["u"], s["w"], s["span"])
                src = raw[n][d]
                vals = [src["11:30"][1], src["14:00"][0], src["16:00"][0]]
                assert [v * 1000 for v in vals] == [s["signal"], s["early"], s["late"]]
                gain, noon, last = [cash(q, span, n) for q in vals]
                rates[d][n] = (u, span, vals[0], gain, noon, last)
                if n > 1 and u == rates[d][1][0]:
                    excess = noon - rates[d][1][4] + (n - 1) * 100
                    bound.append((excess / (n - 1), excess, d, n))
        for mode in "GN234":
            key = m + mode
            summary = results[key]
            ledger = old["orders"][key]
            delta = []
            qa = []
            base = []
            gaps = [0, 0]
            for d, legs in rates.items():
                if mode.isdigit():
                    n = ref = int(mode)
                else:
                    ref = 1
                    same = [j for j in legs if legs[j][0] == legs[1][0]]
                    n = max(same, key=lambda j: legs[j][2 if mode == "G" else 3])
                u, s, _, _, p, _ = legs[n]
                q = legs[ref][5 if mode.isdigit() else 4]
                assert (n, p, q) == tuple(ledger[d][k] for k in ("nom", "p", "q"))
                delta.append(p - q)
                if mode.isdigit() and d in alt[n]:
                    check = alt[n][d]
                    x, y = check["14:00"][0], check["15:30"][0]
                    qa.append((cash(x, s, n) - cash(y, s, n), s))
                    base.append((p - q, s))
                    gaps[0] += int(x != raw[n][d]["14:00"][0])
                    gaps[1] += int(y != raw[n][d]["16:00"][0])
            assert sum(delta) == summary["fen"]
            statistics(np.array(delta), summary)
            for sched in summary["nonoverlap"]:
                j = all_days.index(sched["dates"][0])
                accepted = []
                while j < len(all_days):
                    d = all_days[j]
                    accepted.append(d)
                    j = dates.index(
                        date.fromisoformat(
                            rates[d][int(mode) if mode.isdigit() else 1][0]
                        )
                    )
                assert accepted == sched["dates"]
                assert sum(ledger[d]["delta"] for d in accepted) == sched["fen"]
            if mode.isdigit():
                verification[mode] = {
                    "tencent": paired(qa),
                    "sina": paired(base),
                    "mismatch": gaps,
                }
                for f in ("e5", "e15", "e30"):
                    overlap = [
                        (r["delta"], r["days"]) for r in ledger.values() if f in r
                    ]
                    verification[mode][f] = paired(overlap)
        for n in range(1, 5):
            events = results[m + str(n) if n > 1 else m + "N"]["nonoverlap"][0]["dates"]
            a = []
            b = []
            span = 0
            all_funds = []
            for d in events:
                u, t, _, _, early, late = rates[d][n]
                batch = [day for day in all_days if d <= day < u]
                assert sum(rates[z][1][1] for z in batch) == t
                all_funds.extend(batch)
                a.append(early)
                b.append(late)
                span += t
            assert all_funds == all_days and span == 1498
            # Keep positive interest out of the next order. Net losses consume the fee reserve.
            fees = n * 100 * len(a)
            for values in [a, b]:
                assert sum(min(v, 0) for v in values) - n * 100 >= -10000
            entry = {
                "n": len(a),
                "noon": sum(a),
                "last": sum(b),
                "timing": sum(a) - sum(b),
                "fees": fees,
                "negative": [sum(v < 0 for v in z) for z in (a, b)],
            }
            if n > 1:
                ref = account[1]
                df = fees - ref["fees"]
                gross = sum(a) - ref["noon"] + df
                entry.update(
                    gross_diff=gross,
                    extra_fee=df,
                    net_diff=gross - df,
                    half_fee_diff=gross - df / 2,
                    breakeven=gross / df,
                    late_diff=sum(b) - ref["last"],
                )
            account[n] = entry
        outputs[m] = {
            "cash": account,
            "check": verification,
            "candidates": len(bound),
            "max_extra": max(bound, key=lambda z: z[1]),
            "max_per_day": max(bound),
        }
        print(m, outputs[m])
    (D / "audit.json").write_text(json.dumps(outputs, indent=2) + "\n")


if __name__ == "__main__":
    run()
