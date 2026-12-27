"""Independent date sets and ticker-level replays, alternate adjusted-price and earlier-period checks."""

import gzip
import json
from collections import defaultdict
from datetime import date, timedelta
from statistics import mean

import numpy as np

from fetch298 import BASE, HERE, SYMBOLS, source

DATA = BASE.parent / "short-term-bond-end-2026-12-25/data"
FIVE = ["HK", "TW", "JP", "KR", "AU"]


def load(p):
    return json.loads(gzip.decompress(p.read_bytes()))


def ci(obs, start, n):
    # sum within months before calculating lagged score products
    cnt = np.zeros(n)
    tot = np.zeros(n)
    for d, v in obs.items():
        i = (int(d[:4]) - start) * 12 + int(d[5:7]) - 1
        cnt[i] += 1
        tot[i] += v
    mu = tot.sum() / cnt.sum()
    z = tot - cnt * mu
    cor = np.correlate(z, z, "full")[n - 1 : n + 6]
    err = (
        cor @ np.array([1, 12 / 7, 10 / 7, 8 / 7, 6 / 7, 4 / 7, 2 / 7])
    ) ** 0.5 / cnt.sum()
    rng = np.random.default_rng(298)
    b = rng.integers(n, size=(19999, (n + 6) // 7), dtype=np.int32)
    idx = np.column_stack(
        [((b[:, i, None] + np.arange(7)) % n) for i in range(b.shape[1])]
    )[:, :n]
    null = z[idx].sum(axis=1) / cnt[idx].sum(axis=1)
    return {
        "mean": float(mu),
        "t": float(mu / err),
        "ci": (mu - np.quantile(null, [0.975, 0.025])).tolist(),
        "p": float((np.count_nonzero(null >= mu) + 1) / 20000),
    }


def check():
    us = load(HERE / "us.json.gz")
    home = load(BASE / "markets.json.gz")
    sched = load(BASE / "calendar.json.gz")["days"]
    days = load(DATA / "calendar.json.gz")["days"]["XNYS"]
    spy = load(DATA / "SPY.json.gz")
    cash = dict(spy["events"]["dividends"])
    prices = {k: v["bars"] for k, v in us.items()}
    income = {k: v["actions"]["dividends"] for k, v in us.items()}
    spycheck = [
        d
        for d in days
        if "2014" <= d <= "2026-11-27"
        and (
            spy["rows"][d][:2] != prices["SPY"][d][:2]
            or cash.get(d, 0) != income["SPY"].get(d, 0)
        )
    ]
    events = load(HERE / "matches.json.gz")
    archive = {(z["market"], z["day"]): z for z in events}
    found = {}
    ordinary = defaultdict(list)
    comparison = {}
    issues = []
    all_changes = defaultdict(list)
    for start, end, n in [(2002, "2013-12-31", 144), (2014, "2026-11-27", 155)]:
        calendar = [d for d in days if str(start) <= d <= end]
        pooled = defaultdict(list)
        for k in FIVE if start == 2002 else list(SYMBOLS)[:-1]:
            etf, index, exchange = source.MARKETS[k]
            sessions = set(sched[exchange])
            f = SYMBOLS[k]
            for i in range(1, len(calendar) - 1):
                s, d, t = calendar[i - 1 : i + 2]
                pd, dt = date.fromisoformat(s), date.fromisoformat(d)
                period = [
                    str(pd + timedelta(days=j)) for j in range(1, (dt - pd).days + 1)
                ]
                dates = [x for x in period if x in sessions]
                if dates and dates != [d]:
                    continue
                if any(prices[f][day][4] <= 0 for day in [s, d, t]):
                    issues.append([k, d])
                    continue

                def gap(sym, d=d, s=s):
                    return (prices[sym][d][0] + income[sym].get(d, 0)) / prices[sym][s][
                        1
                    ]

                def overnight(sym, d=d, t=t):
                    return (
                        (prices[sym][t][0] + income[sym].get(t, 0) - prices[sym][d][1])
                        * 10000
                        / prices[sym][d][1]
                    )

                delta = (gap(f) - gap("SPY")) * 10000
                side = "weak" if delta < 0 else "strong"
                gross = overnight(f)
                market = overnight("SPY")
                if not dates and k in FIVE:
                    pooled[side, d].append([gross, gross - market])
                if start != 2014:
                    continue

                # Rebuild local status independently for every intervening calendar date.
                def status(day, etf=etf, index=index, sessions=sessions):
                    b = home[etf]["bars"].get(day)
                    return (
                        bool(b and b[4] and b[4] > 0)
                        == bool(home[index]["bars"].get(day))
                        == (day in sessions)
                    )

                if not all(map(status, period)):
                    continue
                band = sum(delta >= v for v in [-50, 0, 50])
                bucket = (k, dt.weekday(), band)
                if dates:
                    ordinary[bucket].append((d, gross))
                else:
                    a = prices[f][d]
                    b = prices[f][t]
                    adj = 10000 * (b[0] * b[5] / b[1] / a[5] - 1)
                    all_changes[f].append(abs(adj - gross))
                    found[k, d] = (side, bucket, gross, market, adj, t)
        for side in ("weak", "strong"):
            z = {
                d: np.mean(a, axis=0)
                for (direction, d), a in pooled.items()
                if direction == side
            }
            stats = [ci({d: v[j] for d, v in z.items()}, start, n) for j in range(2)]
            comparison[str(start) + side] = {
                "count": len(z),
                "gross": stats[0],
                "net": (stats[0]["mean"] * 0.9995 - 10) / 1.0005,
                "excess": stats[1],
            }
    assert set(found) == set(archive)
    books = load(HERE / "trades.json.gz")
    results = json.loads((HERE / "results.json").read_text())["tests"]
    records = {}
    for (k, d), (side, bucket, gross, market, adj, t) in found.items():
        m = [
            (dt, g)
            for dt, g in ordinary[bucket]
            if abs((date.fromisoformat(d) - date.fromisoformat(dt)).days) <= 182
        ]
        r = archive[k, d]
        assert (
            r["matches"] == [dt for dt, _ in m]
            and r["side"] == side
            and abs(gross - r["night"]) < 1e-8
            and t == r["sell"]
        )
        records[k, d] = {
            "dir": side,
            "g": gross,
            "a": mean(x for _, x in m) if m else None,
            "b": market,
            "adj": adj,
        }
    diagnostics = {}
    for key, book in books.items():
        k, side = key.split("_")
        picks = defaultdict(list)
        for (code, d), r in records.items():
            if r["dir"] == side and k in ("ALL", code):
                picks[d].append(r)
        assert set(picks) == {r["day"] for r in book}
        dif = {"A": {}, "B": {}}
        capital = peak = 100000.0
        dd = 0.0
        for r in book:
            d = r["day"]
            units = picks[d]
            g = mean(x["g"] for x in units)
            out = capital / (1 + 0.0005) * (1 + g / 1e4) * (1 - 0.0005)
            net = (out / capital - 1) * 1e4
            capital = out
            peak = max(capital, peak)
            dd = min(dd, capital / peak - 1)
            assert abs(net - r["net"]) < 1e-8
            if all(x["a"] is not None for x in units):
                for h in "AB":
                    dif[h][d] = net - mean(x[h.lower()] for x in units)
                    assert abs(dif[h][d] - r[h]) < 1e-8
            else:
                assert "A" not in r
        stats = results[key]
        assert (
            abs(capital - stats["account"]["balance"]) < 1e-6
            and abs(dd - stats["account"]["drawdown"]) < 1e-8
        )
        for h in "AB":
            m = dif[h]
            month = [(int(d[:4]) - 2014) * 12 + int(d[5:7]) - 1 for d in m]
            mu = mean(m.values())
            z = np.bincount(month, weights=[y - mu for y in m.values()], minlength=155)
            v = sum(
                z[i] * z[j] * (1 - abs(i - j) / 7)
                for i in range(155)
                for j in range(max(i - 6, 0), min(i + 7, 155))
            )
            assert abs(mu * len(m) / v**0.5 - stats[h]["t"]) < 1e-7
        if k != "ALL":
            continue
        x = sorted(book, key=lambda r: r["gross"])
        years = sorted({r["day"][:4] for r in x})
        diagnostics[side] = {
            "annual": {
                y: [len(g), mean(g), sum(g)]
                for y in years
                if (g := [r["gross"] for r in x if r["day"].startswith(y)])
            },
            "allGross": mean(r["gross"] for r in x),
            "worst": [[r["day"], r["gross"]] for r in x[:5]],
            "drop5": mean(r["gross"] for r in x[5:]),
            "flat": mean(r["g"] for g in picks.values() for r in g),
            "single": mean(r["gross"] for r in x if len(r["members"]) == 1),
            "multi": mean(r["gross"] for r in x if len(r["members"]) > 1),
            "adj": mean(mean(r["adj"] for r in g) for g in picks.values()),
            "maxMissingControl": sum("A" not in r for r in x),
        }
    out = {
        "comparison": comparison,
        "coverage": len(found),
        "spyDiff": spycheck,
        "badVolume": issues,
        "diagnostics": diagnostics,
        "maxAdjustedError": {k: max(v) for k, v in all_changes.items()},
    }
    (HERE / "audit.json").write_text(json.dumps(out, indent=2, allow_nan=False) + "\n")


if __name__ == "__main__":
    check()
