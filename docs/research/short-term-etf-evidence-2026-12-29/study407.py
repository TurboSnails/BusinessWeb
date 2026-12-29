"""L-407. Transfer L-378/L-379 to two new funds. Gains in percentage points."""
import gzip
import json
import sys
from decimal import Decimal
from hashlib import sha256
from statistics import mean
from types import SimpleNamespace

from capture407 import HERE, FUNDS, START

CONCENTRATION = HERE.parent / "short-term-qdii-concentration-2026-12-29"
OIL = HERE.parent / "short-term-oil-premium-2026-12-29/results.json"
CAL = HERE.parent / "short-term-twins-2026-12-25/prices.json.gz"
sys.path.insert(0, str(CONCENTRATION))
import study379 as cross

prior = cross.prior
base = prior.base
milli = prior.lib.milli


def read(path):
    raw = path.read_bytes()
    return json.loads(gzip.decompress(raw) if path.suffix == ".gz" else raw)


def payout(row, div):
    """Dividends are not traded and have no transaction fee."""
    cash = sum(v for d, v in div.items() if row["entry"] < d <= row["exit"])
    row["cashMilli"] = cash
    for key, bps in (("gain", 10), ("free", 0), ("double", 20)):
        fee = bps/10000
        row[key] = 100*(1-(row["sell"]*(1-fee)+cash)/(row["buy"]*(1+fee)))


def prepare(c, prices, sources, dates, close):
    raw = prices[c]
    assert not raw["actions"]["splits"]
    div = {v["ex"]: milli(Decimal(str(v["per10"]))/10) for v in raw["actions"]["dividends"]}
    days = [d for d in dates if d >= START[c]]
    assert [x[0] for x in raw["rows"]] == days
    assert all(milli(p[2]) == milli(raw["mirror"][p[0]]) and float(p[5]) > 0 for p in raw["rows"])
    px = {x[0]: x[2] for x in raw["rows"]}
    quotes = [(None, milli(px[d])) for d in days]
    limits = [None]
    for i, d in enumerate(days[1:]):
        ref = quotes[i][1]-div.get(d, 0)
        limits.append(((9*ref+5)//10, (11*ref+5)//10))
    market = SimpleNamespace(days=days, p={c: quotes}, limits={c: limits}, closed=set())
    market_docs = read(HERE/"halts.json") if c == "513310" else {}
    flagged = {d for d, title, _ in sources[c]["notices"]
               if ("停牌" in title or "复牌" in title) and "估值" not in title}
    blocked = {d for d in flagged if not close["60"]["rows"].get(d, [0]*4)[3]}
    assert blocked == set(market_docs) and all(d not in close["15"]["rows"] for d in blocked)
    assert all(r["exchangeClosedThroughClose"] for r in market_docs.values())
    return market, px, div, blocked, flagged


def build(c, prices, sources, dates, close):
    m, px, div, blocked, flagged = prepare(c, prices, sources, dates, close)
    ids = base.signals(m.days, sources[c]["notices"])
    nav = sources[c]["nav"]

    def order(i, disabled):
        m.closed = {(c, d) for d in disabled}
        r = base.trade(m, c, i)
        if r["status"] != "cash":
            payout(r, div)
        return r

    def price_signal(i):
        d = m.days[i]
        return prior.signal(c, d, px[d], nav.get(d))

    out = []
    for i in range(3, len(m.days)-6):
        r = order(i, blocked)
        stress = order(i, flagged)
        premium, high = price_signal(i-3)
        out.append(dict(r, date=m.days[i], source=m.days[i-3], high=high,
                        close=px[m.days[i-3]], unit=nav.get(m.days[i-3]), premium=premium,
                        older=price_signal(i-5)[1] if i >= 5 else None,
                        warning=i in ids, strict=stress["gain"], strictStatus=stress["status"]))
    return out, m.days[3:], div, dict(closed=sorted(blocked), haltTitleDays=len(flagged))


def capacity(rows, tape):
    q = tape["60"]["rows"]
    tested = []
    mismatches = 0
    for r in rows:
        if not r["high"] or r["status"] != "sold":
            continue
        buy, sell = q.get(r["entry"]), q.get(r["exit"])
        if not buy or not sell or min(buy[3], sell[3]) <= 0:
            continue
        mismatches += buy[2] != r["buy"] or sell[2] != r["sell"]
        size = (100000*1000*1000//(1001*r["buy"]*100))*100
        pct = 100*size/min(buy[3], sell[3])
        tested.append(pct)
        r["orderShares"] = size
        r["maxPctOfHour"] = pct
    return dict(n=len(tested), priceMismatch=mismatches, above1=sum(v > 1 for v in tested),
                above100=sum(v > 100 for v in tested), maximum=max(tested, default=None))


def hold(rows, s, div):
    for i, phase in enumerate(s["phases"]):
        end = ""
        actual = []
        for r in rows[i::6]:
            if r["status"] == "cash" or r["date"] < end:
                continue
            end = r["exit"]
            actual.append(r)
            if r["status"] == "marked":
                break
        assert phase["n"] == len(actual)
        start = actual[0]
        cash = sum(v for d, v in div.items() if start["entry"] < d <= end)
        phase["hold"] = 100*((actual[-1]["sell"]*.999+cash)/(start["buy"]*1.001)-1)
    return {label: sum(r["rule"] > r[label] for r in s["phases"] if not r["marked"])
            for label in ("hold", "base", "notice")}


def run():
    paths = [HERE/(key+".json.gz") for key in ("evidence", "prices", "close")]
    sources, prices, close = [read(p) for p in paths]
    dates = [r[0] for r in read(CAL)["510300"]["rows"] if r[0] <= "2026-11-27"]
    old = CONCENTRATION/"results.json"
    tests = {c: dict(p=v[0]) for c, v in read(old)["holm"].items()}
    tests.update({c: dict(p=r["A"]["p"]) for c, r in read(OIL).items()})
    assert len(tests) == 13 and not (set(tests) & set(FUNDS))
    reports, all_rows = {}, {}
    for c in FUNDS:
        rows, days, div, info = build(c, prices, sources, dates, close[c])
        s = prior.assessment(c, rows)
        tests[c] = s
        wins = hold(rows, s, div)
        minima = cross.scan(rows, days, 20)["minima"]
        h = [r for r in rows if r["high"]]
        reports[c] = dict(stats=s, plans=len(rows), phaseWins=wins, minima=minima,
                          capacity=capacity(rows, close[c]), info=info,
                          sold=sum(r["status"] == "sold" for r in h),
                          delayed=sum(r.get("late", 0) > 0 for r in h),
                          strictCash=sum(r["strictStatus"] == "cash" for r in h),
                          episodes=cross.episodes(rows), double=mean(r["double"] for r in h))
        all_rows[c] = rows
    base.holm(tests)
    for r in reports.values():
        r["observe"] = prior.passed(r["stats"]) and all(v[k] > 0 for k, v in r["minima"].items())
    paths += [old, OIL, CAL, HERE/"halts.json"]
    return dict(funds=reports, holm={c: [s["p"], s["holm"]] for c, s in tests.items()},
                inputs={str(p.relative_to(HERE.parent)): sha256(p.read_bytes()).hexdigest()
                        for p in paths}), all_rows


if __name__ == "__main__":
    results, events = run()
    (HERE/"results.json").write_text(json.dumps(results, indent=2, allow_nan=False)+"\n")
    body = json.dumps(events, separators=(",", ":"), allow_nan=False).encode()
    (HERE/"events.json.gz").write_bytes(gzip.compress(body, mtime=0))
