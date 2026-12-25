"""L-168. Fixed, offline, six exploratory tests. Run with Python 3.12."""
from bisect import bisect_left, bisect_right
from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import date, datetime, time
from hashlib import sha256
import gzip
import json
import math
from pathlib import Path
from statistics import fmean
from zoneinfo import ZoneInfo

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
START, END = date(2013, 1, 1), date(2026, 11, 27)
NY = ZoneInfo("America/New_York")
ASIA = ZoneInfo("Asia/Hong_Kong")  # UTC+8 for all three ETFs throughout
FILES = {
    "plan": ("docs/research/short-term-pacific-2026-12-25/PLAN.md",
             "37942d855d5e999580a3112038dcceca049e275316244eea005737df8cd46650"),
    "us": ("data-raw/gsr-vix/raw/yahoo_SPY.json",
           "00c4f1200ca196a238f5e51c6033606a11a27bf9d4cb866c50b5f6810293cbaa"),
    "cn": ("docs/research/etf-adjust-audit-2026-11-30/inputs-raw.json.gz",
           "4861241a8798840efdd5914c4ad7a3e2cf07c6ed1428e1dd550b056c3e8fa3da"),
    "hk0": ("data-raw/hk-short-south/raw/prices/em-2800-fqt0.json",
            "e065a55fef1cb5e72fdb3d88623941be0e2eaca0b6da6aef3300cf2782e3520e"),
    "hk2": ("data-raw/hk-short-south/raw/prices/em-2800-fqt2.json",
            "d0347cacdbdc44b9de46082fce74cd9c133773dd9fede70a6c073a6d1a0dfbef"),
}
# No normal closing execution on emergency terminations. See RESULTS.md.
CIRCUIT = {date(2016, 1, 4), date(2016, 1, 7)}
TYPHOON = {date(2019, 7, 31), date(2022, 11, 2)}
HALT = date(2021, 2, 8)
LATE = date(2021, 2, 9)


def load(key):
    path, digest = FILES[key]
    data = (ROOT / path).read_bytes()
    if sha256(data).hexdigest() != digest:
        raise ValueError("Snapshot changed: " + path)
    if key != "plan":
        return json.loads(gzip.decompress(data) if path.endswith(".gz") else data)


def spy():
    data = load("us")["chart"]["result"][0]
    assert data["meta"]["symbol"] == "SPY"
    days = [datetime.fromtimestamp(t, NY).date() for t in data["timestamp"]]
    prices = data["indicators"]["adjclose"][0]["adjclose"]
    assert days == sorted(set(days)) and days[-1] == END
    assert len(prices) == len(days) and all(0 < p < math.inf for p in prices)
    return days, prices


def shock(days, prices, prev, d):
    """Compound [prev,d) using the adjusted close just before prev as base."""
    i, j = bisect_left(days, prev), bisect_left(days, d)
    if (d - prev).days > 4:
        return "long_break", None
    if i == j:
        return "no_us", None
    assert 0 < i < j and datetime.combine(days[j-1], time(16), NY) < datetime.combine(d, time(9), ASIA)
    ratio = prices[j-1] / prices[i-1]
    side = "up" if ratio >= 1.02 else "down" if ratio <= .98 else "control"
    return side, ratio - 1


@dataclass(frozen=True)
class Bar:
    day: date
    op: float | None
    close: float  # stale mark on a full halt
    dividend: float = 0.
    units: float = 1.
    buy: bool = True
    sell: bool = True
    gap: float | None = None


def bar(day, op, close, last, cn, dividend=0., units=1., late=False, closed=False):
    if op is None:
        assert close is None and dividend == 0 and units == 1
        return Bar(day, None, last, buy=False, sell=False)
    ref = last / units - dividend
    assert min(ref, op, close) > 0
    gap = None if late else round(op / ref - 1, 12)
    buy = not late and (not cn or gap < .095)
    sell = not closed and (not cn or round(close / ref - 1, 12) > -.095)
    return Bar(day, op, close, dividend, units, buy, sell, gap)


def quotes(rows):
    out = {}
    for ds, o, c, h, l, *vol in rows:
        d = date.fromisoformat(ds)
        if not date(2012, 12, 31) <= d <= END:
            continue
        op, close, hi, lo = map(float, (o, c, h, l))
        assert 0 < lo <= min(op, close) <= max(op, close) <= hi
        assert d not in out and (not vol or float(vol[0]) > 0)
        out[d] = op, close
    assert list(out) == sorted(out) and max(out) == END and min(out) == date(2012, 12, 31)
    return out


def markets():
    raw = load("cn")
    cn = {code: quotes(raw["kline"][code + "_fqt0"]) for code in ("510300", "159915")}
    calendar = sorted(cn["510300"].keys() | cn["159915"].keys())
    assert set(calendar) == cn["510300"].keys() and set(calendar) - cn["159915"].keys() == {HALT}
    result = {}
    for code, q in cn.items():
        actions = raw["fhsp"][code]
        cash = defaultdict(float)
        units = defaultdict(lambda: 1.)
        for x in actions["dividends"]:
            d = date.fromisoformat(x["ex"])
            if START <= d <= END:
                assert d in q
                cash[d] += x["per10"] / 10
        for x in actions["splits"]:
            d = date.fromisoformat(x["date"])
            if START <= d < END:
                a, b = map(float, x["ratio"].split(":"))
                units[calendar[bisect_right(calendar, d)]] *= b / a
        series = []
        last = q[calendar[0]][1]
        for d in calendar:
            item = bar(d, *q.get(d, (None, None)), last, True, cash[d], units[d],
                       late=code == "159915" and d == LATE, closed=d in CIRCUIT)
            series.append(item)
            last = item.close
        result[code] = series

    raw_hk, adj_hk = (quotes(row.split(",") for row in load(k)["data"]["klines"])
                      for k in ("hk0", "hk2"))
    assert raw_hk.keys() == adj_hk.keys()
    series = []
    last = next(iter(raw_hk.values()))[1]
    old = None
    for d, (op, close) in raw_hk.items():
        offset = adj_hk[d][1] - close
        assert abs(adj_hk[d][0] - op - offset) < 1e-7
        div = round(offset - old, 6) if old is not None else 0.
        assert 0 <= div < 1
        series.append(bar(d, op, close, last, False, div, closed=d in TYPHOON))
        old, last = offset, close
    assert sum(b.dividend > 0 for b in series) == 28
    return {"2800": series, **result}


def window(bars, i):
    """Gross value at each close per unit invested at the open. [] is a failed buy."""
    if i + 1 >= len(bars):
        return None
    entry = bars[i]
    if not entry.buy:
        return []
    marks = [entry.close / entry.op]
    for j in range(i+1, len(bars)):
        b = bars[j]
        marks.append(marks[-1] * b.units * (b.close + b.dividend) / bars[j-1].close)
        if b.sell:
            return marks
    return None


def net(marks, fee, slippage=0.):
    return marks[-1] * (1 - fee) / ((1 + fee) * (1 + slippage)) - 1 if marks else 0.


def hac(n_days, diffs):
    """Bartlett HAC on event differences, preserving empty local sessions."""
    n = len(diffs)
    avg = fmean(diffs.values())
    z = [0.] * n_days
    for i, diff in diffs.items():
        z[i] = diff - avg
    var = math.fsum(v * v for v in z)
    for k in range(1, 11):
        var += 2 * (1 - k / 11) * math.fsum(a*b for a, b in zip(z, z[k:]))
    se = math.sqrt(var) / n
    t = avg / se
    return dict(diff=avg, se=se, t=t, p=math.erfc(t / math.sqrt(2)) / 2)


def holm(rows):
    high = 0.
    for j, r in enumerate(sorted(rows, key=lambda x: x["p"])):
        high = max(high, min(1., (len(rows)-j) * r["p"]))
        r["holm"] = high


def account(bars, events, fee):
    last_exit, count = -1, 0
    nav = peak = 1.
    mdd = 0.
    paths = {}
    for i, marks in sorted(events.items()):
        if i <= last_exit or not marks:
            continue
        count += 1
        last_exit = i + len(marks) - 1
        cost_basis = nav / (1 + fee)
        paths[i] = []
        for j, mark in enumerate(marks, i):
            nav = cost_basis * mark * (1 - fee if j == last_exit else 1.)
            peak = max(nav, peak)
            mdd = min(mdd, nav / peak - 1)
            paths[i].append(nav)
    years = (bars[-1].day - bars[0].day).days / 365.25
    return dict(trades=count, final=nav, cagr=nav**(1/years)-1, mdd=mdd), paths


def group(d):
    return d.year, d.weekday()


def samples(bars, us):
    counts, controls = Counter(), defaultdict(list)
    events = {"up": {}, "down": {}}
    daily = []
    for i in range(1, len(bars)):
        d = bars[i].day
        label, change = shock(*us, bars[i-1].day, d)
        marks = window(bars, i)
        if marks is None and change is not None:
            label = "unfinished"
        counts[label] += 1
        gross = None if marks is None else net(marks, 0.)
        if label == "control":
            controls[group(d)].append(gross)
        elif label in events:
            events[label][i] = marks
        daily.append([str(d), label, change, bars[i].gap, bars[i].buy, bars[i].sell,
                      str(bars[i+len(marks)-1].day) if marks else None, gross])
    return events, controls, counts, daily


def evaluate(bars, events, controls, fee):
    detail, diffs = [], {}
    acct, nav = account(bars, events, fee)
    for i, marks in events.items():
        d = bars[i].day
        pool = controls[group(d)]
        matched = fmean(pool)
        base = net(marks, fee)
        diffs[i] = base - matched
        detail.append(dict(day=str(d), local_index=i, controls=len(pool), matched=matched,
                           gap=bars[i].gap, net=base, diff=diffs[i], double=net(marks, fee*2),
                           slip=net(marks, fee, .001), entered=i in nav,
                           nav_closes=nav.get(i, [])))
    assert sum(r["entered"] for r in detail) == acct["trades"]

    def summary(rows):
        return dict(n=len(rows), net=fmean(x["net"] for x in rows),
                    matched=fmean(x["matched"] for x in rows), diff=fmean(x["diff"] for x in rows))

    base = summary(detail)
    gaps = [x["gap"] for x in detail if x["gap"] is not None]
    base.update(hac(len(bars), diffs))
    base.update(gap=fmean(gaps), gap_n=len(gaps), win=fmean(x["net"] > 0 for x in detail),
                filled=sum(bool(v) for v in events.values()), delayed=sum(len(v) > 2 for v in events.values()),
                before=summary([r for r in detail if r["day"] < "2020"]),
                after=summary([r for r in detail if r["day"] >= "2020"]), account=acct)
    for kind in ("double", "slip"):
        avg = fmean(r[kind] for r in detail)
        base[kind] = dict(net=avg, diff=avg - base["matched"])
    return base, detail


def watch(r):
    return (r["account"]["trades"] >= 60 and r["net"] > 0 and r["t"] >= 3 and
            r["holm"] <= .05 and all(r[x]["diff"] > 0 for x in ("before", "after", "double", "slip")))


def main():
    load("plan")
    us = spy()
    results, audit = {}, {}
    for code, bars in markets().items():
        fee = .001 if code == "2800" else .0008
        events, controls, counts, daily = samples(bars, us)
        record = audit[code] = dict(start=str(bars[1].day), previous=str(bars[0].day),
                                    days=len(daily), counts=counts, fee=fee,
                                    dividends={str(b.day): b.dividend for b in bars if b.dividend},
                                    no_buy=[str(b.day) for b in bars if not b.buy],
                                    no_sell=[str(b.day) for b in bars if not b.sell], daily=daily)
        for side, hits in events.items():
            results[code + "_" + side], record[side] = evaluate(bars, hits, controls, fee)
    holm(results.values())
    for key, r in results.items():
        r["watch"] = watch(r)
        print(key, r["n"], f'net={r["net"]:.4%} t={r["t"]:.4f} Holm={r["holm"]:.4f}', r["watch"])
    out = dict(sha256={p: h for p, h in FILES.values()}, results=results,
               daily_columns=["day", "label", "spy_return", "gap", "can_buy", "can_sell",
                              "window_exit", "window_gross"], audit=audit)
    (HERE / "results.json").write_text(json.dumps(out, allow_nan=False, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    main()
