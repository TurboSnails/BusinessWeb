"""L-390. Frozen inputs only. Returns in bp, accounts in USD."""
import gzip
import json
from collections import defaultdict
from datetime import date, timedelta
from hashlib import sha256
from math import floor, isclose, prod, sqrt
from pathlib import Path
from statistics import mean, median

from scipy.stats import t

HERE = Path(__file__).resolve().parent
CALENDAR = HERE.parent / "short-term-bond-end-2026-12-25/data/calendar.json.gz"
MEETINGS = HERE.parent / "options-calendar-frontier-2026-12-06/fomc-dates.json"
PRICES = HERE.parent / "short-term-option-week-2026-12-28/funds.json.gz"
SYMS = ("SPY", "QQQ", "IWM", "OEF")
FEE, START = 0.0005, 100_000.0


def read(path):
    raw = path.read_bytes()
    return json.loads(gzip.decompress(raw) if path.suffix == ".gz" else raw)


def windows(days, meetings):
    pos = {d: i for i, d in enumerate(days)}
    assert days == sorted(pos) and meetings == sorted(set(meetings))
    anchors = {pos[d]: d for d in meetings if days[0] <= d <= days[-1]
               and d != "2003-09-15"}
    result = []
    for k, release in anchors.items():
        for week, offset in [(2, 8), (4, 18)]:
            i = k + offset
            j = i + 5
            if j >= len(days):
                continue
            assert not result or result[-1]["j"] < i
            result.append(dict(release=release, week=week, i=i, j=j, entry=days[i],
                               exit=days[j], refStart=days[i - 5],
                               collision=any(d in anchors for d in range(i + 1, j + 1))))
    return result


def tape(days, raw, sym):
    assert set(raw["div"]) <= set(days)
    assert raw["splits"] == ({"2005-06-09": 2} if sym == "IWM" else {})
    rows = []
    for d, (op, cl, hi, lo, v, adj) in zip(days, raw["rows"], strict=True):
        if not (v > 0 and 0 < lo <= op <= hi and lo <= cl <= hi and adj > 0):
            raise ValueError((sym, d))
        unit = 2 if sym == "IWM" and d < "2005-06-09" else 1
        rows.append(dict(op=op, cl=cl, adj=adj, unit=unit, div=raw["div"].get(d, 0)))
    return rows


def change(q, a, b, fee=0, field="cl"):
    cash = sum(x["div"] for x in q[a + 1:b + 1])
    return 1e4 * ((q[b][field] * (1 - fee) + cash) / (q[a][field] * (1 + fee)) - 1)


def trade(q, window):
    i, j = window["i"], window["j"]
    ref = change(q, i - 5, i)
    net = change(q, i, j, FEE)
    late = None
    if j + 1 < len(q):
        late = (change(q, i + 1, j + 1, FEE, "op")
                - change(q, i - 4, i + 1, 0, "op"))
    return dict(window, net=net, ref=ref, diff=net - ref, gross=change(q, i, j),
                same=net - change(q, i - 5, i, FEE), double=change(q, i, j, 2 * FEE) - ref,
                late=late, buy=q[i]["cl"], sell=q[j]["cl"],
                adjNet=1e4 * (q[j]["adj"] / q[i]["adj"] * (1 - FEE) / (1 + FEE) - 1),
                adjRef=1e4 * (q[i]["adj"] / q[i - 5]["adj"] - 1),
                refDiv=sum(x["div"] for x in q[i - 4:i + 1]),
                div=sum(x["div"] for x in q[i + 1:j + 1]))


def book(days, q, trades, whole):
    """One daily mark. Quantities measured in split-adjusted units."""
    dates = list(map(date.fromisoformat, days))
    entries = {r["i"]: r for r in trades}
    exits = {r["j"]: r for r in trades}
    pending = []
    cash = peak = START
    fills = qty = drawdown = 0
    for k, (day, row) in enumerate(zip(dates, q, strict=True)):
        cash += sum(v for due, v in pending if due <= day)
        pending = [(due, v) for due, v in pending if due > day]
        px, unit = row["cl"], row["unit"]
        # Ex-dividend entitlement belongs to yesterday's close holder.
        if qty and row["div"]:
            pending.append((day + timedelta(days=60 if whole else 0), qty * row["div"]))
        if k in entries:
            assert qty == 0 and k > 0
            if whole:
                cap = q[k - 1]["cl"] * 1.05
                size = floor(cash / (unit * cap * (1 + FEE)))
                qty = unit * size if px <= cap else 0
                entries[k].update(limitUSD=unit * cap, order=size, filled=qty // unit)
            else:
                qty = cash / (px * (1 + FEE))
            cash -= qty * px * (1 + FEE)
            fills += int(qty > 0)
        if k in exits:
            due = day
            if whole:
                due = dates[k + 3] if k + 3 < len(dates) else date.max
            pending.append((due, qty * px * (1 - FEE)))
            qty = 0
        wealth = cash + qty * px + sum(v for _, v in pending)
        assert cash > -1e-7 and wealth > 0
        peak = max(peak, wealth)
        drawdown = max(drawdown, 1 - wealth / peak)
        if k in exits:
            exits[k]["brokerUSD" if whole else "fractionalUSD"] = wealth
    assert qty == 0
    if not whole:
        assert isclose(wealth, START * prod(1 + r["net"] / 1e4 for r in trades))
    years = (dates[-1] - dates[0]).days / 365.2425
    return dict(fills=fills, endUSD=wealth, cagrPct=100 * ((wealth / START)**(1 / years) - 1),
                maxDrawdownPct=100 * drawdown)


def inference(trades):
    avg = mean(r["diff"] for r in trades)
    clusters = defaultdict(float)
    for r in trades:
        clusters[r["release"][:4]] += r["diff"] - avg
    g = len(clusters)
    se = sqrt(g / (g - 1) * sum(s*s for s in clusters.values())) / len(trades)
    crit = float(t.ppf(0.975, g - 1))
    return dict(groups=g, se=se, t=avg / se, p=float(t.sf(avg / se, g - 1)),
                ci95=[avg - crit * se, avg + crit * se])


def holm(ps):
    out = {}
    prev = 0
    for i, key in enumerate(sorted(ps, key=ps.get)):
        prev = min(1, max(prev, (len(ps) - i) * ps[key]))
        out[key] = prev
    return out


def summary(rows):
    return dict(n=len(rows), winPct=100 * mean(r["net"] > 0 for r in rows),
                **{k: mean(r[k] for r in rows) for k in ["net", "diff", "ref", "gross"]})


def analyze(days, q, trades):
    trimmed = sorted(trades, key=lambda r: r["diff"])[:-10]
    clean = [r for r in trades if not r["collision"]]
    delayed = [r["late"] for r in trades if r["late"] is not None]
    periods = {(a, b): [r for r in trades if a <= int(r["release"][:4]) <= b]
               for a, b in [(2002, 2016), (2017, 2021), (2022, 2026)]}
    return dict(**summary(trades), **inference(trades),
                byPeriod={f"{a}-{b}": summary(v) for (a, b), v in periods.items()},
                byWeek={w: summary([r for r in trades if r["week"] == w]) for w in [2, 4]},
                median=median(r["net"] for r in trades),
                same=mean(r["same"] for r in trades),
                double=mean(r["double"] for r in trades),
                late=mean(delayed), lateN=len(delayed),
                noTop10=summary(trimmed), noMeeting=summary(clean),
                distributions=sum(r["div"] > 0 for r in trades),
                refDistributions=sum(r["refDiv"] > 0 for r in trades),
                adjNet=mean(r["adjNet"] for r in trades),
                adjDiff=mean(r["adjNet"] - r["adjRef"] for r in trades),
                adjAbsMean=mean(abs(r["adjNet"] - r["net"]) for r in trades),
                fractional=book(days, q, trades, False), whole=book(days, q, trades, True))


def criteria(s):
    return dict(sample=s["n"] >= 300, fills=s["whole"]["fills"] >= 0.95 * s["n"],
                net=s["net"] >= 10, diff=s["diff"] >= 10, t=s["t"] >= 3,
                holm=s["holm"] <= 0.05,
                periods=all(min(v["net"], v["diff"]) > 0 for v in s["byPeriod"].values()),
                pressure=min(s["double"], s["late"], s["noTop10"]["diff"],
                             s["noMeeting"]["diff"]) > 0,
                gain=min(s["fractional"]["endUSD"], s["whole"]["endUSD"]) > START)


def weekday_target(d, offset):
    day = date.fromisoformat(d)
    while offset:
        day += timedelta(days=1)
        offset -= day.weekday() < 5
    return day.isoformat()


def run():
    days = read(CALENDAR)["days"]["XNYS"]
    assert (days[0], days[-1]) == ("2002-01-02", "2026-11-27")
    events = windows(days, read(MEETINGS)["dates"])
    prices = read(PRICES)
    stats, trades = {}, {}
    for sym in SYMS:
        q = tape(days, prices[sym], sym)
        trades[sym] = [trade(q, w) for w in events]
        stats[sym] = analyze(days, q, trades[sym])
    for sym, p in holm({s: v["p"] for s, v in stats.items()}).items():
        s = stats[sym]
        s["holm"] = p
        s["criteria"] = criteria(s)
        s["observe"] = all(s["criteria"].values())
    shifts = {key: sum(r[key] != weekday_target(r["release"], 5*r["week"] + adj)
                       for r in events) for key, adj in [("entry", -2), ("exit", 3)]}
    return dict(inputs={p.name: sha256(p.read_bytes()).hexdigest()
                        for p in [PRICES, MEETINGS, CALENDAR]},
                unit="bp except fields ending USD or Pct, t, p, Holm and counts",
                releaseCount=len(set(w["release"] for w in events)),
                shiftFromWeekdays=shifts, stats=stats), trades


if __name__ == "__main__":
    results, details = run()
    (HERE / "results.json").write_text(json.dumps(results, indent=2, allow_nan=False) + "\n")
    raw = json.dumps(details, separators=(",", ":"), allow_nan=False).encode()
    (HERE / "trades.json.gz").write_bytes(gzip.compress(raw, mtime=0))
