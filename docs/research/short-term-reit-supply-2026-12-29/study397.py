"""REIT supply study, raw daily prices and on-exchange cash only. Returns in bp."""
from collections import Counter, defaultdict
from functools import lru_cache
from hashlib import sha256
from pathlib import Path
from statistics import mean, median
import csv
import gzip
import json
import math
import sys

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "short-term-reit-cash-2026-12-27"))
from study277 import DAILY, account, evaluate, execute, holm, prepare

PANEL_HASH = "3547e02eb6537b7ee9d198490a3b966d78e26a15d1fd1d4bac9b6dfb55f40177"
MODES = ["base", "double", "tick", "late", "close"]


def load():
    raw = DAILY.read_bytes()
    if sha256(raw).hexdigest() != PANEL_HASH:
        raise ValueError("L-276 inputs changed")
    panel = json.loads(gzip.decompress(raw))
    data = json.loads(gzip.decompress((HERE / "sources.json.gz").read_bytes()))
    by_id = {r["id"]:r for r in data["docs"]}
    with (HERE / "events.csv").open() as stream:
        events = list(csv.DictReader(stream))
    assert set(data["counts"]) == set(panel["names"])
    assert len({(r["code"], r["release"]) for r in events}) == len(events)
    for row in events:
        r = by_id[row["notice"]]
        assert r["pub"] == row["published"] < row["release"] and r["code"] == row["code"]
        assert r.get("sha256") and row["release"] in panel["days"]
        row["units"] = int(row["units"])
        assert row["units"] > 0
    return panel, events


def eligible(tape, ds, x):
    if x < 20 or x >= len(ds):
        return None
    bars = [tape.get(ds[i]) for i in range(x-20, x+1)]
    if not all(b and len(b) == 6 and min(b) > 0 for b in bars):
        return None
    amounts = median(b[5] for b in bars[:-1])
    volumes = [b[4] for b in bars[:-1]]
    if amounts < 3_000_000:
        return None
    return amounts, median(volumes), sum(volumes)


def excluded(announcements, x, today):
    return any(pub <= today and x-5 <= release <= x+6 for pub,release in announcements)


def match(code, x, dates, known, pool, liquidity):
    # Control eligibility is checked at the control's own decision close.
    def ok(c, t):
        return liquidity(c,t) and not excluded(known[c], t, dates[t])
    amt = liquidity(code,x)[0]
    peers = [c for c in pool if c != code and ok(c,x)]
    peers.sort(key=lambda c:(abs(math.log(liquidity(c,x)[0]/amt)), c))
    return peers[:3], x-20 if ok(code,x-20) else None


def order(q, x, mode):
    i = x + 1 + int(mode == "late")
    px = "cl" if mode == "close" else "op"
    return execute(q, i, 5, mode, px, px)


def comparisons(trade, peers, earlier):
    result = [trade["net"]]
    for key in ("gross", "net"):
        result.extend([trade["net"]-mean(p[key] for p in peers) if peers else None,
                       trade["net"]-earlier[key] if earlier else None])
    return result


def stats_for(rows, dates, book):
    paths = defaultdict(dict)
    daily = {m:np.full((len(dates), 5), np.nan) for m in MODES}
    grouped = defaultdict(list)
    for r in rows:
        grouped[r["x"]].append(r)
        paths[r["x"]+1][r["code"]] = (r["medianAmount"], r["medianVolume"])
    for x, group in grouped.items():
        for mode in MODES:
            for j, col in enumerate(zip(*(r["diffs"][mode] for r in group))):
                valid = [z for z in col if z is not None]
                if valid:
                    daily[mode][x, j] = mean(valid)
    z = daily["base"]
    tests = evaluate(z[:, :3])
    tests["pMax"] = max(tests["p"])
    yearly = {}
    def avg(a):
        return [float(np.nanmean(col)) if np.isfinite(col).any() else None for col in a.T]
    years = np.array([int(d[:4]) for d in dates])
    for year in range(2022, 2027):
        part = z[years==year]
        yearly[year] = dict(n=int(np.sum(np.isfinite(part[:,0]))), mean=avg(part[:,:3]))
    stress = {m:avg(daily[m][:,:3]) for m in MODES[1:]}
    stress.update(pre2025=avg(z[years<2025,:3]), since2025=avg(z[years>=2025,:3]),
                  drop5=[mean(sorted(col[np.isfinite(col)])[:-5]) if np.isfinite(col).sum()>5 else None
                         for col in z[:,:3].T])
    ledger, _ = account(dates,book,paths,5)
    outcomes = Counter(r["base"]["status"] for r in rows)
    return dict(events=len(rows), funds=len({r["code"] for r in rows}), tests=tests, yearly=yearly,
                stress=stress, account=ledger, status=outcomes, sameCost=avg(z[:,3:]),
                gross=mean(mean(r["base"]["gross"] for r in g) for g in grouped.values()),
                noPeer=sum(not r["peers"] for r in rows), noEarlier=sum(r["earlier"] is None for r in rows),
                cashEvents=sum(r["base"]["cash"] > 0 for r in rows),
                releaseBp=mean(mean(r["releaseBp"] for r in g) for g in grouped.values()),
                medianReleaseVolumeRatio=median(r["volumeRatio"] for r in rows))


def study():
    panel, events = load()
    ds, book = prepare(panel)
    dates = {d:i for i,d in enumerate(ds)}
    for c, q in book.items():
        for row, d in zip(q, ds):
            bar = panel["tape"][c].get(d)
            row["cl"] = bar[3] if bar else 0
    known = defaultdict(list)
    for e in events:
        known[e["code"]].append((e["published"], dates[e["release"]]))

    @lru_cache(None)
    def liquid(c, x):
        return eligible(panel["tape"][c], ds, x)

    rows = []
    for e in events:
        c, x = e["code"], dates[e["release"]]
        if e["release"] < "2022-01-01" or x+7 >= len(ds):
            e["reason"] = "calendar"
            continue
        quality = liquid(c,x)
        if not quality:
            e["reason"] = "liquidity"
            continue
        amt, vol, total = quality
        peers, earlier = match(c,x,ds,known,book,liquid)
        current = book[c][x]
        e.update(x=x, buy=ds[x+1], due=ds[x+6], medianAmount=amt,
                 medianVolume=vol, total20=total, large=e["units"]>=total,
                 volumeRatio=current["v"]*20/total,
                 releaseBp=10000*((current["close"]+current["div"])/book[c][x-1]["close"]-1),
                 peers=peers, earlier=ds[earlier] if earlier is not None else None,
                 diffs={})
        for mode in MODES:
            now = order(book[c], x, mode)
            if mode == "base":
                e["base"] = now
            e["diffs"][mode] = comparisons(now, [order(book[p], x, mode) for p in peers],
                                           order(book[c], earlier, mode) if earlier is not None else None)
        rows.append(e)
    results = dict(E1=stats_for(rows,ds,book), E2=stats_for([r for r in rows if r["large"]],ds,book))
    for key,p in holm({k:v["tests"]["pMax"] for k,v in results.items()}).items():
        report = results[key]
        t, a = report["tests"], report["account"]
        t["holm"] = p
        report["watch"] = bool(min(t["days"])>=50 and min(t["avg"])>=10 and min(t["t"])>=3
            and p<=.05 and all(v is not None and v>0 for b in report["stress"].values() for v in b)
            and a["profit"]>0 and a["fill"]>=.9 and not a["stats"].get("lost"))
    result = dict(id="L-397", inputEvents=len(events),
                  exclusions=Counter(e["reason"] for e in events if "reason" in e),
                  metricOrder=["netBp","minusPeersGrossBp","minusEarlierGrossBp"],
                  results=results)
    return result, events


if __name__ == "__main__":
    report, rows = study()
    output = json.dumps(report, indent=2, allow_nan=False)+"\n"
    (HERE/"results.json").write_text(output,encoding="utf-8")
    (HERE/"details.json.gz").write_bytes(gzip.compress(json.dumps(rows,allow_nan=False).encode(),mtime=0))
    print(output)
