"""L-396. Offline issuer schedules, XNYS sessions and ETF closes."""
import gzip
import json
from collections import defaultdict
from datetime import date
from hashlib import sha256
from math import sqrt
from statistics import mean, median

from scipy.stats import t

from capture396 import DATA, FUNDS, HERE

PAYMENTS = HERE / "payments.json"
CALENDAR = DATA / "calendar.json.gz"
DISTRIBUTIONS = DATA / "cash.json.gz"
FEE = .0005


def read(path):
    raw = path.read_bytes()
    return json.loads(gzip.decompress(raw) if path.suffix == ".gz" else raw)


def schedule(events, days, div):
    assert len(events) == len(div) == len({e[2] for e in events})
    assert {x: amount for x, _, _, amount in events} == div
    loc = {d: i for i, d in enumerate(days)}
    assert days == sorted(loc)
    kept, skipped = {}, []
    for ex, record, pay, amount in events:
        if max(ex, record) >= pay or pay not in loc:
            skipped.append(pay)
            continue
        i = loc[pay]
        assert i >= 19 and i + 2 < len(days)
        assert not kept or i > max(kept) + 1
        kept[i] = dict(ex=ex, record=record, pay=pay, distribution=amount,
                       lag=i - loc[ex])
    return kept, skipped


def interval(days, q, div, eom, i):
    a, b, c = q[i:i+3]
    dx, dy = div.get(days[i + 1], 0), div.get(days[i + 2], 0)

    def bp(entry, exit_price, cash, fee=0):
        return 10000 * ((exit_price*(1-fee)+cash)/(entry*(1+fee))-1)

    return dict(entry=days[i], exit=days[i + 1], buy=a[1], sell=b[1], cash=dx,
                gross=bp(a[1], b[1], dx), net=bp(a[1], b[1], dx, FEE),
                double=bp(a[1], b[1], dx, 2*FEE),
                late=bp(b[0], c[0], dy, FEE), lateGross=bp(b[0], c[0], dy),
                adjNet=bp(a[5], b[5], 0, FEE), eom=i in eom,
                volumeRatio=b[4]/median(p[4] for p in q[i-19:i+1]))


def build(asset, events, calendar, prices, div):
    assert not prices["events"].get("splits")
    quotes = prices["rows"]
    first = min(quotes)
    days = [d for d in calendar if first <= d <= "2026-11-27"]
    q = [quotes[d] for d in days]
    for day, (op, cl, hi, lo, volume, adj) in zip(days, q, strict=True):
        if not (0 < lo <= cl <= hi and lo <= op <= hi and volume > 0 and adj > 0):
            raise ValueError((asset, day))
    kept, skipped = schedule(events, days, div)
    # The three close intervals ending on the month's last three sessions.
    eom = {i-k for i in range(3, len(days)-1) if days[i][:7] != days[i+1][:7]
           for k in (1, 2, 3)}
    groups = defaultdict(list)

    def key(i):
        return days[i][:7], date.fromisoformat(days[i]).weekday()

    for i in range(19, len(days)-2):
        if i not in kept:
            groups[key(i)].append(i)
    rows = []
    for i, event in kept.items():
        row = dict(event, **interval(days, q, div, eom, i))
        peers = [interval(days, q, div, eom, j) for j in groups[key(i)]]
        row["controls"] = peers
        if peers:
            ref = mean(p["gross"] for p in peers)
            row.update(ref=ref, diff=row["net"]-ref,
                       same=row["net"]-mean(p["net"] for p in peers),
                       doubleDiff=row["double"]-ref,
                       lateDiff=row["late"]-mean(p["lateGross"] for p in peers),
                       refVolume=mean(p["volumeRatio"] for p in peers))
        clean = [p["gross"] for p in peers if not p["eom"]]
        if not row["eom"] and clean:
            row["clean"] = row["net"]-mean(clean)
        rows.append(row)
    return rows, skipped


def account(rows):
    wealth = peak = 100000.
    dd = 0
    for r in rows:
        dd = max(dd, 1-wealth/((1+FEE)*peak))
        wealth *= 1+r["net"]/10000
        r["wealthUSD"] = wealth
        peak = max(peak, wealth)
        dd = max(dd, 1-wealth/peak)
    start, end = rows[0]["entry"], rows[-1]["exit"]
    years = (date.fromisoformat(end)-date.fromisoformat(start)).days/365.2425
    return dict(start=start, end=end, endUSD=wealth, cagrPct=100*((wealth/100000)**(1/years)-1),
                maxDrawdownPct=100*dd)


def inference(paired):
    avg = mean(r["diff"] for r in paired)
    residual = defaultdict(float)
    for r in paired:
        residual[r["entry"][:4]] += r["diff"]-avg
    g = len(residual)
    se = sqrt(sum(v*v for v in residual.values()) * g/(g-1))/len(paired)
    limit = float(t.ppf(.975, g-1))*se
    return dict(groups=g, t=avg/se, p=float(t.sf(avg/se, g-1)), ci95=[avg-limit, avg+limit])


def summary(rows):
    matched = [r for r in rows if "diff" in r]
    return dict(n=len(rows), matched=len(matched), net=mean(r["net"] for r in rows),
                diff=mean(r["diff"] for r in matched))


def analyze(rows, skipped):
    matched = [r for r in rows if "diff" in r]
    trimmed = sorted(matched, key=lambda r: r["diff"])[:-10]
    clean = [r["clean"] for r in matched if "clean" in r]
    return dict(**summary(rows), skipped=skipped, **inference(matched), account=account(rows),
                winPct=100*mean(r["net"] > 0 for r in rows),
                gross=mean(r["gross"] for r in rows), adjNet=mean(r["adjNet"] for r in rows),
                exCount=sum(r["cash"] > 0 for r in rows),
                controlExCount=sum(p["cash"] > 0 for r in rows for p in r["controls"]),
                worst=min(r["net"] for r in rows), best=max(r["net"] for r in rows),
                early=summary([r for r in rows if r["entry"] < "2015"]),
                late=summary([r for r in rows if r["entry"] >= "2015"]),
                recent=summary([r for r in rows if r["entry"] >= "2022"]),
                noTop10=mean(r["diff"] for r in trimmed), clean=mean(clean), cleanN=len(clean),
                **{k: mean(r[k] for r in matched) for k in
                   ("ref", "doubleDiff", "same", "lateDiff", "volumeRatio", "refVolume")})


def passes(s):
    return (s["matched"] >= max(200, .95*s["n"]) and min(s["net"], s["diff"]) >= 5
            and s["t"] >= 3 and s["holm"] <= .05
            and all(min(s[k]["net"], s[k]["diff"]) > 0 for k in ("early", "late", "recent"))
            and min(s["doubleDiff"], s["lateDiff"], s["noTop10"], s["clean"]) > 0
            and s["account"]["endUSD"] > 100000)


def run():
    payments = read(PAYMENTS)
    days = read(CALENDAR)["days"]["XNYS"]
    cash = read(DISTRIBUTIONS)
    inputs = [PAYMENTS, CALENDAR, DISTRIBUTIONS]
    stats, trades = {}, {}
    for sym in FUNDS:
        inputs.append(DATA/(sym+".json.gz"))
        rows, skipped = build(sym, payments[sym]["events"], days,
                              read(inputs[-1]), cash[sym]["div"])
        stats[sym] = analyze(rows, skipped)
        trades[sym] = rows
    prev = 0
    for i, s in enumerate(sorted(stats.values(), key=lambda r: r["p"])):
        s["holm"] = prev = min(1, max(prev, (len(stats)-i)*s["p"]))
        s["observe"] = passes(s)
    return dict(stats=stats, unit="Returns in bp. Account in USD, percentages use Pct.",
                inputs={p.name: sha256(p.read_bytes()).hexdigest() for p in inputs}), trades


if __name__ == "__main__":
    results, details = run()
    (HERE/"results.json").write_text(json.dumps(results, indent=2, allow_nan=False)+"\n")
    data = json.dumps(details, separators=(",", ":"), allow_nan=False).encode()
    (HERE/"trades.json.gz").write_bytes(gzip.compress(data, mtime=0))
