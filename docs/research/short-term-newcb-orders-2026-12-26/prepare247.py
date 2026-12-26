"""Recreate all pre-open orders from published bond-only snapshots."""

import sys
import time
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "short-term-cb-fill-2026-12-25"))
import fetch199 as f
import market196 as m
from account196 import calendars


def daily():
    return {
        k: {d: (o, c, v) for d, o, c, v in z if min(o, c, v) > 0}
        for k, z in m.read(m.OLD / "later_quotes.json.gz").items()
    }


def prepare():
    ds = m.read(m.OLD / "later_calendar.json")
    ix = {d: i for i, d in enumerate(ds)}
    q = {k: {d: v[:2] for d, v in z.items()} for k, z in daily().items()}
    snap = m.read(m.SNAP)
    em = m.levels(snap, q, ds[-1])
    notices = m.read(m.NOTICE)["data"]
    info = {
        r["SECURITY_CODE"]: {
            "listed": r["LISTING_DATE"][:10],
            "issue": date.fromisoformat(r["VALUE_DATE"][:10]),
            "notice": (notices.get(r["SECURITY_CODE"]) or [None])[0],
        }
        for r in snap["cb_list"]
        if r["LISTING_DATE"]
        and r["LISTING_DATE"][:10] <= m.STAGES["later"][2]
        and r["SECURITY_CODE"] in q
    }
    groups = []
    jobs = defaultdict(set)
    for r in m.read(f.AUDIT / "trades.json.gz"):
        if r["stage"] != "later":
            continue
        d, k = r["date"], r["code"]
        i = ix[d]
        g = {x: r[x] for x in ("date", "entry", "code", "size", "venue")}
        g["legs"] = []
        groups.append(g)
        if not m.through_second(ds, q[k], i):
            assert "buy" not in r
            continue
        controls = m.peers(ds, ix, q, em, info, k, d).get("controls", {})
        if "buy" in r:
            assert controls == r["controls"]
        for c in [k, *controls]:
            cap = m.through_second(ds, q[c], i)
            ref = m.mill(q[c][ds[i + 1]][1])
            leg = {"code": c, "cap": cap, "ref": ref}
            g["legs"].append(leg)
            orig = m.trade(ds, q[c], i, cap)
            if c == k:
                assert (orig or {}).get("buy") == r.get("buy")
            else:
                assert (orig or {}).get("gross", 0) == controls[c]
            jobs[c].update([ds[i + 2], ds[i + 12]])
    assert len(groups) == 174 and calendars()["later"][-1] == ds[-1]
    m.write(HERE / "orders.json", groups)
    return jobs


def download(jobs):
    dest = HERE / "bars.json.gz"
    bars = m.read(dest) if dest.exists() else {}
    f.CACHE.mkdir(parents=True, exist_ok=True)
    todo = {}
    with ThreadPoolExecutor(3) as pool:
        for c, days in sorted(jobs.items()):
            assert c.startswith(("11", "12")) and c.isdigit() and len(c) == 6
            known = bars.get(c, {}).get("days", {})
            if days <= known.keys():
                continue
            if not list(f.CACHE.glob("??" + c + "_60.json")):
                time.sleep(0.6)
            todo[c] = pool.submit(f.fetch, (60, c, sorted(days | known.keys())))
    for c, t in todo.items():
        bars[c] = t.result()
    m.write(dest, bars)
    print(
        "codes, days, unavailable",
        len(bars),
        sum(len(x["days"]) for x in bars.values()),
        sum(not v for x in bars.values() for v in x["days"].values()),
    )


if __name__ == "__main__":
    jobs = prepare()
    print(
        "jobs, uncached",
        len(jobs),
        sum(not list(f.CACHE.glob("??" + k + "_60.json")) for k in jobs),
        flush=True,
    )
    download(jobs)
