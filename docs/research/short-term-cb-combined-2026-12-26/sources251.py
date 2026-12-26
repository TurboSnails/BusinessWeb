"""Build the pre-open tape, then request only required bond times from Sina."""

import gzip
import json
import sys
import time
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
BASE = HERE.parent
B = BASE / "short-term-cb-book-2026-12-25"
C = BASE / "short-term-reservations-2026-12-26"
H = BASE / "short-term-cb-auction-2026-12-25"
sys.path[:0] = [str(d) for d in (B, C, H)]
import book210 as prior
import reserve226
from events209 import DS, IX, m, market
from fetch211 import CACHE, fetch
from replay211 import check

DAYS = prior.DAYS
ETF = prior.ETF
RECENT = "2023-09-18"


def dump(name, data):
    raw = (
        json.dumps(
            data,
            ensure_ascii=False,
            indent=None if name.endswith(".gz") else 2,
            allow_nan=False,
            default=lambda t: t.item(),
        )
        + "\n"
    ).encode()
    (HERE / name).write_bytes(
        gzip.compress(raw, mtime=0) if name.endswith(".gz") else raw
    )


def inputs():
    nm = reserve226.source()
    rows = [dict(r, uid=r["leg"] + r["code"]) for r in nm if r["reason"] == "ok"]
    for r in prior.tapes():
        if r["primary"]["entry"] < DAYS[0]:
            continue
        x = r["primary"]
        if r["leg"] == "M":
            (y,) = [u for u in rows if u["uid"] == "M" + r["code"]]
            for k in ("entry", "cap", "buy", "sell", "marks", "end"):
                assert x.get(k) == y.get(k)
            continue
        rows.append(
            dict(
                x,
                code=r["code"],
                uid=r["uid"],
                leg="R",
                size=r["size"],
                strict=r["late"] if r["strict_later"] else None,
            )
        )
    assert len(rows) == len({r["uid"] for r in rows})
    return rows


def variant(r, strict):
    s = {**r}
    late = s.pop("strict", None)
    if strict and late:
        for k in ["buy", "sell", "marks", "end"]:
            s.pop(k, None)
        s.update(late)
    return s


def requested(rows, q):
    jobs = defaultdict(set)
    for r in rows:
        if r["entry"] < RECENT:
            continue
        k = r["code"]
        h = 10 if r["leg"] == "N" else 5
        for b in (False, True):
            t = variant(r, b)
            i = IX[t["entry"]]
            if t["entry"] not in q[k]:
                continue
            jobs[k].add(t["entry"])
            for j in range(i + h, i + h + 11):
                d = DS[j]
                if d not in q[k]:
                    continue
                jobs[k].add(d)
                if m.mill(q[k][d][0]) > m.bound(q[k][DS[j - 1]][1], False):
                    break
    return jobs


def collect(jobs):
    CACHE.mkdir(exist_ok=True, parents=True)
    path = HERE / "hours.json.gz"
    bars = prior.read(path) if path.exists() else {}
    tasks = {}
    with ThreadPoolExecutor(3) as pool:
        for k, ds in sorted(jobs.items()):
            if ds <= bars.get(k, {}).get("days", {}).keys():
                continue
            if not list(CACHE.glob(f"??{k}_60.json")):
                time.sleep(0.5)
            tasks[k] = pool.submit(fetch, (60, k, sorted(ds)))
    for k, t in tasks.items():
        bars[k] = t.result()
    dump(path.name, bars)
    return bars


def main():
    rows = inputs()
    _, q, *_ = market()
    jobs = requested(rows, q)
    print(
        len(rows),
        len(jobs),
        sum(map(len, jobs.values())),
        sum(not list(CACHE.glob(f"??{k}_60.json")) for k in jobs),
        flush=True,
    )
    bars = collect(jobs)
    checks = {
        k: {d: check(60, k, d, bars[k]["days"][d], q[k][d]) for d in sorted(ds)}
        for k, ds in sorted(jobs.items())
    }
    print(
        "rejected",
        sum(z["status"] != "ok" for v in checks.values() for z in v.values()),
    )
    dump("checks.json.gz", checks)


if __name__ == "__main__":
    main()
