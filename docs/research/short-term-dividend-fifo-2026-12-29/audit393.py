"""L-393. Historical exit audit in bp. Standard library, no live data."""
from __future__ import annotations

import calendar
import csv
import gzip
import hashlib
import io
import json
import math
import statistics as stats
from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import date
from functools import lru_cache
from pathlib import Path

HERE = Path(__file__).resolve().parent
LOTS = HERE.parent / "short-term-dividend-clock-2026-12-29/lots.csv.gz"
EVENTS = HERE.parent / "short-term-ex-cash-2026-12-27/events.csv.gz"
HASH = {
    LOTS: "66ff925c74836d5319621a42314bfc8deff76ced248a659c4fe0c9436982d0c7",
    EVENTS: "81a6ccaa2d504265ec990b861355cc025afdaaff206b612c89a0255fd67ee932",
    HERE / "bars.csv.gz": "4e6215fb56b66c23f2640f9f9f41ccecc8fef25a243fd95d38909d79452b43f4",
    HERE / "calendar.json": "fa24e4dd630d259f02740d7d8c05a96d7f0bd2571bf07f83bffdb4697e9bf5d8",
}


def read(path):
    raw = path.read_bytes()
    if path.name == "bars.csv.gz":
        raw = gzip.decompress(raw)
    if hashlib.sha256(raw).hexdigest() != HASH[path]:
        raise ValueError(f"Unexpected data at {path.name}")
    return gzip.decompress(raw) if path in (LOTS, EVENTS) else raw


def rows(path):
    return csv.DictReader(io.StringIO(read(path).decode()))


@lru_cache(None)
def anniversary(d, months=1):
    y, m = divmod(d.year*12 + d.month - 1 + months, 12)
    return date(y, m+1, min(d.day, calendar.monthrange(y, m+1)[1]))


def fifo(trades, n):
    """Map net end-of-day changes to acquisition lots for the next n shares sold."""
    daily = Counter()
    for day, qty in trades:
        daily[day] += qty
    layers = []
    for day, change in sorted(daily.items()):
        if change > 0:
            layers.append([day, change])
        while change < 0:
            if not layers:
                raise ValueError("Sale exceeds stock balance")
            used = min(-change, layers[0][1])
            layers[0][1] -= used
            change += used
            if not layers[0][1]:
                layers.pop(0)
    sold = []
    for day, count in layers:
        take = min(n, count)
        sold.append((day, take))
        n -= take
        if n == 0:
            return sold
    raise ValueError("Insufficient stock balance")


def tax(sold, record, when, cash):
    def rate(b):
        if b > record or when > anniversary(b, 12):
            return 0
        return .2 if when <= anniversary(b) else .1
    return sum(rate(b)*count*cash for b, count in sold)


@dataclass(frozen=True)
class Bar:
    op: float
    close: float
    ref: float
    live: bool
    st: bool
    slip: float

    def tradable(self, code, day, buy):
        wide = code.startswith(("688", "689")) or (
            code.startswith(("300", "301")) and day >= date(2020, 8, 24))
        pct = 20 if wide else 5 if self.st else 10
        if not self.live or not (self.op > 0 and self.close > 0 and self.ref > 0):
            return False
        side = 1 if buy else -1
        limit = math.floor(self.ref*(100 + side*pct) + .500001)
        return side * (100*self.op - limit) < -.49

    def proceeds(self):
        value = 1000*self.op
        return value*(1-.00101-self.slip) - max(value*.00025, 5)


@dataclass(frozen=True)
class Exit:
    day: date
    first: date | None
    late: date | None
    terminal: date
    bad: bool
    bars: dict
    close: float

    def pair(self, sold, record, cash):
        if self.first != self.day:
            return dict(net=0., tax=0., stress=0., price=0.)
        tax1 = tax(sold, record, self.first, cash)
        early = self.bars[self.first].proceeds() - tax1
        wait = ((self.late or self.terminal)-self.first).days
        carry = early*.02*wait/365
        late = saved = extra = price = 0.
        if not self.bad:
            tax2 = tax(sold, record, self.late, cash)
            late = self.bars[self.late].proceeds() - tax2
            saved = tax1 - tax2
            extra = self.bars[self.late].op  # 10 bp of a 1,000-share sale
            price = 1000*(self.bars[self.late].op-self.bars[self.first].op)
        diff = late - early - carry
        unit = 10/self.close
        return dict(net=diff*unit, tax=saved*unit, stress=(diff-carry-extra)*unit,
                    price=price*unit)


def exits(code, window, bars, events):
    days = window[1:]
    ok = [d for d in days if bars[d].tradable(code, d, False)]
    first = ok[0] if ok else None
    late = next((d for d in ok if d != days[0]), None)
    bad = first == days[0] and (late is None or any(
        (code, b) in events or not abs(bars[b].ref-bars[a].close) <= .01000001
        for a, b in zip(days, days[1:]) if b <= late))
    return Exit(days[0], first, late, days[-1], bad, bars, bars[window[0]].close)


def summary(result):
    keyed = defaultdict(list)
    for d, pair in result:
        keyed[d].append(pair)
    daily = {d: {k: stats.fmean(r[k] for r in entries) for k in entries[0]}
             for d, entries in keyed.items()}
    years = sorted({d.year for d in keyed})
    def mean_for(predicate):
        return stats.fmean(r["net"] for d, r in daily.items() if predicate(d.year))
    net = [r["net"] for _, r in result]
    saved = [r["net"] for _, r in result if r["tax"] > 0]
    return dict(
        n=len(result), days=len(keyed),
        **{k: stats.fmean(r[k] for r in daily.values()) for k in ("net","tax","stress","price")},
        pre2020=mean_for(lambda y:y < 2020), since2020=mean_for(lambda y:y >= 2020),
        years={str(y):mean_for(lambda x:x == y) for y in years},
        negative=sum(x < 0 for x in net)/len(net),
        lossOver2pct=sum(x < -200 for x in net)/len(net),
        p05=stats.quantiles(net, n=20, method="inclusive")[0],
        saved=len(saved), lostDespiteSaving=sum(x < 0 for x in saved),
        lossRateIfSaved=sum(x < 0 for x in saved)/len(saved) if saved else None)


def audit():
    calendar_days = list(map(date.fromisoformat, json.loads(read(HERE/"calendar.json"))))
    day_index = {d: i for i, d in enumerate(calendar_days)}
    assert calendar_days[-1] <= date(2023, 8, 15)
    source = defaultdict(list)
    for row in rows(EVENTS):
        source[row["code"], date.fromisoformat(row["ex"])].append(row)
    history = defaultdict(dict)
    for row in rows(HERE/"bars.csv.gz"):
        history[row["code"]][date.fromisoformat(row["date"])] = Bar(
            float(row["open"]), float(row["close"]), float(row["ref"]),
            row["live"]=="1", row["st"]=="1", float(row["slipBp"])/10000)
    groups = defaultdict(list)
    for row in rows(LOTS):
        if row["high"] == "True":
            groups[row["code"], date.fromisoformat(row["ex"])].append(row)

    seen = set()
    flow = Counter(events=len(groups))
    results = defaultdict(list)
    err = 0.
    example = []
    for (code, ex), lots in groups.items():
        bars = history[code]
        e, = source[code, ex]
        record = date.fromisoformat(e["record"])
        cash = float(e["cash10"])/10
        assert calendar_days[day_index[ex]-1] == record
        assert not any(float(e[k] or 0) for k in ("split", "bonus", "transfer"))
        assert abs(bars[record].close-cash-bars[ex].ref) <= .01000001
        assert cash >= .03*bars[record].close-1e-10
        prev = None
        matches = 0
        for a in sorted(lots, key=lambda item:item["buy"]):
            old, b = prev, date.fromisoformat(a["buy"])
            prev = b
            t = date.fromisoformat(a["date"])
            assert t == anniversary(b) and b <= record < ex < t
            assert (code, t) not in seen
            seen.add((code, t))
            assert bars[b].tradable(code, b, True)
            assert math.isclose(cash, float(a["cash"])) and bars[record].close == float(a["recordClose"])
            pos = day_index[t]
            x = exits(code, calendar_days[pos-1:pos+11], bars, source)
            assert x.close == float(a["close"])
            assert str(x.first or "") == a["early"] and str(x.late or "") == a["late"]
            assert x.bad == (a["bad"]=="True")
            base = x.pair([(b, 1000)], record, cash)
            err = max(err, *(abs(base[k]-float(a[k])) for k in ("net", "tax", "stress")))
            results["original"].append((t, base))
            if old is None:
                flow["noEarlier"] += 1
                continue
            if b == record:
                flow["bIsRecord"] += 1
                continue
            if not bars[record].tradable(code, record, False) or not bars[ex].tradable(code, ex, True):
                flow["untradeable"] += 1
                continue
            matches += 1
            flow["blocked"] += int(x.first != t)
            flow["bad"] += int(x.bad)
            results["single"].append((t, base))
            for n, eligible in ((0, 0), (500, 500), (1000, 1000), (2000, 0)):
                trades = [(old,1000), (b,1000), (record,-n), (ex,n)]
                sold = fifo(trades, 1000)
                assert sum(q for d,q in sold if d == b) == eligible
                pair = x.pair(sold, record, cash)
                results[str(n)].append((t, pair))
                if code == "601398" and ex == date(2022, 7, 12) and (
                        not example or example[0]["date"] == str(t)):
                    example.append(dict(old=str(old), buy=str(b), date=str(t), late=str(x.late),
                                        p=bars[t].op, q=bars[x.late].op, recordSell=n,
                                        netYuan=pair["net"]*x.close/10,
                                        taxYuan=pair["tax"]*x.close/10))
        flow["matchedEvents"] += int(matches>0)
    if err > 1e-8:
        raise AssertionError(f"single-lot reconciliation failed ({err} bp)")
    return dict(id="L-393", units="bp except probability fractions, counts and example yuan",
                maxErrorBp=err, flow=dict(flow), example=example,
                cases={k:summary(v) for k,v in results.items()})


if __name__ == "__main__":
    report = json.dumps(audit(), indent=2, allow_nan=False)
    (HERE/"results.json").write_text(report+"\n", encoding="utf-8")
    print(report)
