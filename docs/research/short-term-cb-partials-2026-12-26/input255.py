"""Pin L-251 tickets and retrieve all possible liquidation sessions, only for bonds."""

import sys
import time
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
REF = HERE.parent / "short-term-cb-combined-2026-12-26"
sys.path.insert(0, str(REF))
from replay251 import run, tapes
from sources251 import CACHE, DS, IX, RECENT, fetch, inputs, m, variant

# isort: split
from fetch199 import START

PERIODS = {60: RECENT, 15: START[15], 5: START[5]}
BOOKS = ("NMR", "NR", "NM", "MR")


def requests(rows, first):
    jobs = defaultdict(set)
    for r in rows:
        if r["base"] < first:
            continue
        j = IX[r["entry"]] + (10 if r["leg"] == "N" else 5)
        k = r["code"]
        jobs[k].add(r["entry"])
        jobs[k].update(DS[j : j + 11])
    return jobs


def tickets():
    cols = ["uid", "code", "leg", "size", "entry", "cap"]
    data = []
    for r in inputs():
        if r["entry"] < RECENT:
            continue
        t = variant(r, True)
        data.append(dict(base=r["entry"], **{k: t[k] for k in cols}))
    return sorted(
        data,
        key=lambda r: (
            r["entry"],
            -r["size"],
            r["code"],
            "NMR".index(r["leg"]),
            r["uid"],
        ),
    )


def reference():
    arr = tapes()["hour", True]
    old = m.read(REF / "books.json.gz")["hour-strict-30-100-keep"]
    counts = {}
    for b in BOOKS:
        orders, nav = run(arr, DS[IX[RECENT] :], b, 30)
        assert orders == old[b]["orders"] and nav == old[b]["nav"]
        counts[b] = [len(orders), len(nav), nav[-1][-1]]
    m.write(HERE / "reference.json", counts)
    print(counts)


def collect():
    data = tickets()
    m.write(HERE / "tickets.json.gz", data)
    CACHE.mkdir(parents=True, exist_ok=True)
    for scale in (5, 15, 60):
        path = HERE / f"bars{scale}.json.gz"
        if path.exists():
            continue
        jobs = requests(data, PERIODS[scale])
        futures = {}
        with ThreadPoolExecutor(3) as pool:
            for k, days in sorted(jobs.items()):
                if not list(CACHE.glob(f"??{k}_{scale}.json")):
                    time.sleep(0.48)
                futures[k] = pool.submit(fetch, (scale, k, sorted(days)))
        bars = {k: v.result() for k, v in futures.items()}
        if scale == 60:
            old = m.read(REF / "hours.json.gz")
            for k, a in bars.items():
                for d in a["days"].keys() & old[k]["days"].keys():
                    assert a["days"][d] == old[k]["days"][d]
        m.write(path, bars)
        print(scale, len(bars), sum("error" in x for x in bars.values()), flush=True)


if __name__ == "__main__":
    collect()
    reference()
