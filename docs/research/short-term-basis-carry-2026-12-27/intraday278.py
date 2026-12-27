"""Post-hoc synchronized time-bucket check on the two positive groups."""

import gzip
import json
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from statistics import mean

from study278 import HERE, SYMBOLS, payoff, source

sys.path.insert(0, str(HERE.parent / "short-term-cny-fills-2026-12-26"))
from fills271 import decode
from source271 import fetch

FILE = HERE / "intraday.json.gz"
ETF = HERE.parent / "short-term-etf-intraday-2026-12-25/bars.json.gz"


def cases():
    months = json.loads((HERE / "months.json").read_text())
    for c in ["IC", "IM"]:
        for r in months[c]:
            if r["flagged"] and r["dates"][1] >= "20220905":
                yield c, r, [r["dates"][1], r["dates"][-2]]


def snapshot(cache):
    cache.mkdir(exist_ok=True, parents=True)
    jobs = [(cache, c + r["month"], 15, ds) for c, r, ds in cases()]
    with ThreadPoolExecutor(max_workers=3) as pool:
        results = list(pool.map(fetch, jobs))
    FILE.write_bytes(
        gzip.compress(
            json.dumps(
                {c: [meta, z] for c, meta, z in results}, separators=(",", ":")
            ).encode(),
            mtime=0,
        )
    )


if __name__ == "__main__" and len(sys.argv) > 1:
    snapshot(Path(sys.argv[1]))


def inspect(d, raw, q, bars, day, n):
    fb = decode(raw, 15, round(q["close"] * 10))
    if fb["status"] != "ok":
        return {"status": fb["status"]}
    times = {r[0][11:16]: r[1:] for r in raw}
    if not all(
        h in times and int(times[h][4]) > 0
        for h in ("09:45", "10:00", "10:15", "10:30")
    ):
        return {"status": "first"}
    if not all(
        t in bars and bars[t][-1] > 0 for t in ["10:30", "11:30", "14:00", "15:00"]
    ):
        return {"status": "etf"}
    fv = sum(int(times[h][4]) for h in ("09:45", "10:00", "10:15", "10:30")) + (
        fb["extraOpen"] or 0
    )
    et = [
        bars["10:30"][0],
        bars["15:00"][3],
        max(r[1] for r in bars.values()),
        min(r[2] for r in bars.values()),
        sum(r[4] for r in bars.values()),
    ]
    fo = [round(q[k] * 10) for k in ("open", "high", "low", "close")] + [q["volume"]]
    nextf = times.get("10:45")
    return {
        "status": "ok",
        "d": d,
        "fMatch": fb["full"] == fo,
        "fOhlc": fb["full"][:4] == fo[:4],
        "fRange": fb["full"][1:3] == fo[1:3],
        "fVolDiff": fb["full"][4] - fo[4],
        "etfOhlc": et[:4] == day[:4],
        "etfVolDiff": et[4] - day[4],
        "frac": n / bars["10:30"][4],
        "volume": fv,
        "opening": [q["open"], day[0]],
        "endHour": [float(times["10:30"][3]), bars["10:30"][3]],
        "following": [float(nextf[0]), bars["11:30"][0]]
        if nextf and int(nextf[-1])
        else None,
    }


def run():
    market, _, _, _, f, _, _ = source()
    intra = json.loads(gzip.decompress(FILE.read_bytes()))
    minute = json.loads(gzip.decompress(ETF.read_bytes()))["60"]
    by = {}
    for code in ("510500", "512100"):
        by[code] = {}
        for dt, *r in minute[code]:
            d, h = dt.split()
            by[code].setdefault(d.replace("-", ""), {})[h] = r
    out = {}
    for c, r, ds in cases():
        idx, etf, m = SYMBOLS[c]
        k = c + r["month"]
        legs = [
            inspect(
                d,
                intra[k + "-15"][1][d],
                f[k][d],
                by[etf].get(d, {}),
                market[etf][d],
                n,
            )
            for d, n in zip(ds, [r["n"], r["n1"]])
        ]
        row = {"legs": legs}
        out[k] = row
        for mode in ("endHour", "following"):
            if any(not t.get(mode) for t in legs):
                continue
            vals = []
            for q, b in [
                ("opening", "opening"),
                (mode, "opening"),
                ("opening", mode),
                (mode, mode),
            ]:
                u, v = [t[q][0] for t in legs]
                ans = payoff(
                    u,
                    v,
                    m,
                    [market[idx][d][0] for d in ds],
                    [t[b][1] for t in legs],
                    r["n"],
                    r["n1"],
                    r["income"],
                )
                vals.append(ans["net"] * 10000 / r["nominal"])
            assert abs(vals[0] - r["net"] * 10000 / r["nominal"]) < 1e-8
            row[mode] = vals
    summary = {}
    for c in ("IC", "IM"):
        rows = [z for k, z in out.items() if k.startswith(c)]
        legs = [t for r in rows for t in r["legs"] if t["status"] == "ok"]
        stats = {
            k: sum(t[k] for t in legs) for k in ("fMatch", "fOhlc", "fRange", "etfOhlc")
        }
        stats.update(
            total=len(rows),
            days=len(legs),
            etfVol=sum(t["etfVolDiff"] == 0 for t in legs),
            maxFrac=max(t["frac"] for t in legs),
            minVol=min(t["volume"] for t in legs),
            worstVol=max(abs(t["fVolDiff"]) for t in legs),
        )
        for m in ["endHour", "following"]:
            vals = [v[m] for v in rows if m in v]
            stats[m] = {
                "n": len(vals),
                "avgs": list(map(mean, zip(*vals))),
                "win": sum(v[-1] > 0 for v in vals),
            }
        summary[c] = stats
    print(summary)
    (HERE / "timing.json").write_text(
        json.dumps({"summary": summary, "detail": out}, indent=2) + "\n"
    )


if __name__ == "__main__":
    run()
