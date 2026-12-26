"""Rebuild M1P from the information at the last close and preserve original pairs."""

import gzip
import json
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
BASE = HERE.parent
sys.path[:0] = [
    str(BASE / ("short-term-" + d))
    for d in ("newcb-extension-2026-12-26", "cb-fill-2026-12-25")
]
import replay230 as ext
from events207 import data, days, m, select
from fetch199 import CACHE, fetch


def store(name, obj):
    blob = (
        json.dumps(
            obj,
            ensure_ascii=False,
            sort_keys=True,
            allow_nan=False,
            indent=None if name.endswith("gz") else 2,
        ).encode()
        + b"\n"
    )
    (HERE / name).write_bytes(
        gzip.compress(blob, mtime=0) if name.endswith("gz") else blob
    )


def build():
    old = m.read(ext.PREV / "orders.json.gz")["M1P"]
    ds, info, q, em, _, audit = ext.prep(ext.read())
    new = ext.opportunities(ds, info, q, em, audit)
    early = (days(), *data()[:3])
    jobs = {}
    out = {}
    for d in [
        "2026-08-03",
        "2026-09-01",
        "2026-10-08",
        "2026-11-02",
        "2026-12-01",
        "2027-01-04",
    ]:
        dates, meta, prices, levels = early if d in old else (ds, info, q, em)
        i = dates.index(d) - 5
        signal = dates[i - 1]
        entry = dates[i]
        seen = {k: v for k, v in meta.items() if v["listed"] <= signal}
        _, pairs, _ = select(
            dates[:i],
            seen,
            {k: {signal: t[signal]} for k, t in prices.items() if signal in t},
            {k: {signal: t[signal]} for k, t in levels.items() if signal in t},
            d,
            i,
            1,
        )
        if d in old:
            ref = old[d]["matches"]
            refs = old[d]["trades"]
        else:
            chosen = [t for t in new if t["leg"] == "M" and t["target"] == d]
            ref = {t["code"]: list(t["controls"]) for t in chosen}
            refs = {t["code"]: t for t in chosen}
            for t in chosen:
                refs.update(t["controls"])
        assert pairs == ref, (d, pairs, ref)
        names = sorted(set(pairs) | {k for v in pairs.values() for k in v})
        stop = min(d, ext.CUT)
        table = {
            k: {
                day: prices[k][day]
                for day in dates[i - 1 :]
                if day <= stop and day in prices[k]
            }
            for k in names
        }
        for k in names:
            t = refs[k]
            assert (
                t["entry"] == entry
                and t.get("end", d) == d
                and t["cap"] == m.mill(table[k][signal][1]) * 105 // 100 / 1000
            )
            jobs.setdefault(k, set()).add(entry)
            if d <= ext.CUT:
                jobs[k].add(d)
        out[entry[:7]] = {
            "signal": signal,
            "entry": entry,
            "target": d,
            "pairs": pairs,
            "size": {k: meta[k]["size"] for k in names},
            "daily": table,
            "prior": {k: [refs[k].get("buy"), refs[k].get("sell")] for k in names},
        }
    store("history.json", out)
    return jobs


def main():
    jobs = build()
    CACHE.mkdir(exist_ok=True, parents=True)
    dest = HERE / "five.json.gz"
    bars = m.read(dest) if dest.exists() else {}
    todo = {}
    print(len(jobs), sum(map(len, jobs.values())), flush=True)
    with ThreadPoolExecutor(3) as pool:
        for k, ds in sorted(jobs.items()):
            if ds <= bars.get(k, {}).get("days", {}).keys():
                continue
            if not list(CACHE.glob(f"??{k}_5.json")):
                time.sleep(0.45)
            todo[k] = pool.submit(fetch, (5, k, sorted(ds)))
    for k, t in todo.items():
        bars[k] = t.result()
    store("five.json.gz", bars)
    print(
        "missing",
        [(k, d) for k, v in bars.items() for d, t in v["days"].items() if not t],
    )


if __name__ == "__main__":
    main()
