"""Volume-only comparison. No backtest gate is fitted to these numbers."""

import hashlib
import subprocess
import sys
from datetime import UTC, datetime
from statistics import median

from data203 import CACHE, HERE, SHA, SINA, TAPE, B, M, daily, issue, read, write
from execute203 import stats

SAMPLE = HERE / "history.json.gz"


def before(days, ev):
    i = days.index(ev["start"])
    w = days[i - 20 : i]
    assert len(w) == 20 and max(w) < ev["start"]
    return w


def capture():
    import pandas as pd

    ds, events, *_ = daily()
    need = sorted({d for e in events for d in before(ds, e)})
    actual = {e[f] for e in events for f in ("start", "end")}
    data = {}
    for k, sha in SHA.items():
        path = CACHE / (k + ".parquet")
        assert hashlib.sha256(path.read_bytes()).hexdigest() == sha
        t = pd.read_parquet(path).set_index("timestamp").between_time("14:34", "14:56")
        q = {d: {} for d in need}
        for r in t[t.index.normalize().isin(pd.to_datetime(need))].itertuples():
            d, h = r.Index.strftime("%F %H:%M").split()
            q[d][h] = [round(z * 1000) for z in (r.open, r.high, r.low, r.close)] + [
                int(r.volume),
                round(r.turnover * 100),
            ]
        assert all(len(v) == 23 for v in q.values())
        url = f"https://query1.finance.yahoo.com/v8/finance/chart/{k}.SS?period1=1420070400&period2=1775001600&interval=1d"
        z = CACHE / (k + ".json")
        if not z.exists():
            subprocess.run(
                [
                    "curl",
                    "--retry",
                    "1",
                    "-fsSL",
                    "--max-time",
                    "30",
                    "-A",
                    "Mozilla/5.0",
                    "--compressed",
                    url,
                    "-o",
                    str(z),
                ],
                check=True,
            )
        y = read(z)["chart"]["result"][0]
        assert y["meta"]["symbol"] == k + ".SS"
        volumes = {
            d: v
            for stamp, v in zip(
                y["timestamp"], y["indicators"]["quote"][0]["volume"], strict=True
            )
            if (d := datetime.fromtimestamp(stamp, UTC).date().isoformat()) in actual
        }
        data[k] = {"past": q, "volume": volumes}
    write(SAMPLE, data)


def capacity(bars, buy):
    start = 46 if buy else 34
    if issue(bars[f"14:{start}"]):
        return 0
    rows = [bars[f"14:{m}"] for m in range(start + 1, start + 11)]
    return (
        sum((r[4] // 2000) * r[1 if buy else 2] * 10 for r in rows if not issue(r))
        / 100
    )


def volume(tapes, days, past):
    sina = read(SINA)["60"]
    result = {}
    for k in [B, M]:
        q = {}
        for d in days:
            bars = tapes[k][d]
            hourly = [r[-1] for r in sina[k] if r[0].startswith(d)]
            v = sum(x[-2] for x in bars.values())
            am = sum(x[-2] for tm, x in bars.items() if tm < "12:00")
            y = past[k]["volume"].get(d)
            # Southern Asset Management's 2015 consolidation and 2022 split.
            factor = (0.28032483 if k == M and d < "2015-04-14" else 1) * (
                1.14539 if k == M and d < "2022-08-26" else 1
            )
            q[d] = {
                "minute": v,
                "am": am,
                "yahoo": y,
                "ratio": v / y if y else None,
                "adjustment": factor,
                "normalized_error": v * factor / y - 1 if y else None,
                "sina": hourly,
                "am_diff": am - sum(hourly[:2]) if hourly else None,
                "pm_diff": v - am - sum(hourly[2:]) if hourly else None,
            }
        result[k] = q
    return result


def main():
    ds, events, *_ = daily()
    tapes = read(TAPE)
    past = read(SAMPLE)
    runs = read(HERE / "orders.json.gz")["annual"]["main"]
    legs = [
        (B, False, "start"),
        (M, True, "start"),
        (M, False, "end"),
        (B, True, "end"),
    ]
    rows = []
    for ev, r in zip(events, runs, strict=True):
        w = before(ds, ev)
        history = {
            d: [capacity(past[k]["past"][d], buy) for k, buy, _ in legs] for d in w
        }
        limits = [min(a) for a in history.values()]
        realized = [capacity(tapes[k][ev[f]], buy) for k, buy, f in legs]
        fails = [
            (o["day"], o["code"], o["buy"], o["planned"] - o["filled"], o["ref_issue"])
            for o in r["orders"]
            if o["filled"] < o["planned"] or o["ref_issue"]
        ]
        rows.append(
            {
                "year": ev["start"][:4],
                "history": history,
                "forecast": median(limits),
                "above": sum(x > 1e6 for x in limits),
                "legs": realized,
                "actual": min(realized),
                "missed": fails,
                "exit": r["exit"],
                "finish": r["finish"],
            }
        )
    vol = volume(tapes, sorted(e[f] for e in events for f in ["start", "end"]), past)
    result = {
        "rows": rows,
        "volume": vol,
        "early": stats(runs[:6]),
        "later": stats(runs[6:]),
    }
    write(HERE / "liquidity.json", result)
    for r in rows:
        print(
            r["year"],
            round(r["forecast"] / 10000, 2),
            r["above"],
            round(r["actual"] / 10000, 2),
        )
    for k, z in vol.items():
        print(
            k,
            [
                (x, v["am_diff"], v["pm_diff"])
                for x, v in z.items()
                if v["am_diff"] or v["pm_diff"]
            ],
            [
                (d, round(r["ratio"], 4) if r["ratio"] else None)
                for d, r in z.items()
                if not r["ratio"] or abs(r["ratio"] - 1) > 0.01
            ],
        )
    for k in ["early", "later"]:
        print(
            k,
            {
                j: round(v, 5)
                for j, v in result[k].items()
                if j in ["mean", "trim", "idle", "weight", "wins"]
            },
        )


if __name__ == "__main__":
    if "--capture" in sys.argv:
        capture()
    main()
