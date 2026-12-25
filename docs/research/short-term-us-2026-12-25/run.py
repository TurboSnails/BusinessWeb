"""L-166. Offline event study using the two L-133 X5 snapshots only."""
from collections import defaultdict
from datetime import date
from hashlib import sha256
import json
from math import isfinite, sqrt
from pathlib import Path
from statistics import fmean

from scipy.stats import t as student_t

HERE = Path(__file__).resolve().parent
CALENDAR = HERE.parent / "options-calendar-frontier-2026-12-06/fomc-dates.json"
SPX = HERE.parent / "gsr-vix-bottom-2026-11-29/inputs.json"
START = "1994-09-01"
SPLIT = "2015-01-01"
# See RESULTS.md and Fed 2002-07-05 schedule. This meeting had no policy decision.
NON_POLICY = {"2003-09-15"}
RULES = ("all", "up", "nonpos", "both_up", "both_nonpos")
SCENARIOS = {"base": (1, 0.0005), "fee10": (1, 0.001), "delay": (2, 0.0005)}


def inputs():
    raw = json.loads(CALENDAR.read_bytes())["dates"]
    days, close = zip(*json.loads(SPX.read_bytes())["daily"]["spx"])
    if list(days) != sorted(set(days)) or raw != sorted(set(raw)):
        raise ValueError("Dates out of order or repeated")
    if any(not isfinite(x) or x <= 0 for x in close):
        raise ValueError("Invalid price")
    end = min(raw[-1], days[-1])
    first, last = days.index(START), days.index(end)
    frozen = {d for d in raw if START <= d <= end}
    if first < 6 or frozen.difference(days) or not NON_POLICY <= frozen:
        raise ValueError("Calendar mismatch")
    audit = {
        "sha256": {str(p.relative_to(HERE.parent)): sha256(p.read_bytes()).hexdigest()
                   for p in (CALENDAR, SPX, HERE / "PLAN.md")},
        "start": START, "end": end, "split": SPLIT, "sessions": last - first + 1,
        "calendar_rows": len(raw), "outside_window": sorted(set(raw) - frozen),
        "frozen_in_window": len(frozen), "excluded_non_policy": sorted(NON_POLICY),
        "scheduled_decisions": len(frozen - NON_POLICY),
    }
    return days[:last+1], close[:last+1], first, frozen - NON_POLICY, audit


def signals(previous_week, yesterday, today):
    # Pass exactly three known closes. No dependency on entry, exit or controls.
    day, prior = today / yesterday - 1, yesterday / previous_week - 1
    flags = ["all", "up" if day > 0 else "nonpos"]
    if day > 0 and prior > 0:
        flags.append("both_up")
    elif day <= 0 and prior <= 0:
        flags.append("both_nonpos")
    return day, prior, flags


def windows(days, close, first, meetings, lag):
    events, controls = [], []
    for i in range(first, len(days) - lag - 5):
        day, prior, flags = signals(close[i-6], close[i-1], close[i])
        buy = i + lag
        row = dict(t=days[i], day=day, prior5=prior, rules=flags, buy=buy, sell=buy+5,
                   gross=close[buy+5] / close[buy] - 1)
        (events if days[i] in meetings else controls).append(row)
    return events, controls


def execute(events, rule, fee):
    trades, skipped = [], []
    for e in events:
        if rule not in e["rules"]:
            continue
        if trades and e["buy"] < trades[-1]["sell"]:
            skipped.append(e["t"])
            continue
        net = (1 + e["gross"]) * (1 - fee) / (1 + fee) - 1
        trades.append(dict(e, net=net))
    return trades, skipped


def account(trades, close, fee, start, end):
    # NAV is constant while flat. Mark at each close, booking sale costs on exit.
    nav = peak = 1.0
    dd = 0.0
    for trade in trades:
        buy, sell = trade["buy"], trade["sell"]
        units = nav / (close[buy] * (1 + fee))
        for i in range(buy, sell+1):
            nav = units * close[i] * (1 - fee if i == sell else 1)
            peak = max(peak, nav)
            dd = min(dd, nav / peak - 1)
    length = (date.fromisoformat(end) - date.fromisoformat(start)).days
    return dict(nav=nav, cagr=nav ** (365.25 / length) - 1, max_drawdown=dd)


def cluster(trades):
    # Intercept-only regression on event net minus same-year matched gross.
    mean = fmean(e["diff"] for e in trades)
    sums = defaultdict(float)
    for e in trades:
        sums[e["t"][:4]] += e["diff"] - mean
    g = len(sums)
    if g < 2:
        raise ValueError("Need at least two event years")
    se = sqrt(g / (g - 1) * sum(v*v for v in sums.values())) / len(trades)
    value = mean / se
    return dict(years=g, se=se, t=value, p=float(student_t.sf(value, g-1)))


def holm(pvalues):
    result = {}
    previous = 0.0
    for idx, key in enumerate(sorted(pvalues, key=pvalues.get)):
        previous = max(previous, min(1.0, (len(pvalues) - idx) * pvalues[key]))
        result[key] = previous
    return result


def summarize(trades, controls, close, fee, start, end):
    sample = [e for e in trades if start <= e["t"] <= end]
    others = [c["gross"] for c in controls if start <= c["t"] <= end]
    net = fmean(e["net"] for e in sample)
    return dict(start=start, end=end, n=len(sample), net=net,
                win=fmean(e["net"] > 0 for e in sample),
                matched=fmean(e["matched"] for e in sample),
                diff=fmean(e["diff"] for e in sample),
                others_n=len(others), others=fmean(others), diff_others=net-fmean(others),
                **account(sample, close, fee, start, end))


def analyze(rule, events, controls, days, close, fee):
    by_year = defaultdict(list)
    for c in controls:
        if rule in c["rules"]:
            by_year[c["t"][:4]].append(c["gross"])
    matched = {y: {"n": len(v), "mean": fmean(v)} for y, v in by_year.items()}
    trades, skipped = execute(events, rule, fee)
    for e in trades:
        e["matched"] = matched[e["t"][:4]]["mean"]
        e["diff"] = e["net"] - e["matched"]
        if e["t"] < SPLIT <= days[e["sell"]]:
            raise ValueError("Position spans the 2015 split")
    periods = {"full": (START, days[-1]), "before": (START, "2014-12-31"),
               "since": (SPLIT, days[-1])}
    stats = {part: summarize(trades, controls, close, fee, start, end)
             for part, (start, end) in periods.items()}
    return dict(**stats, controls_by_year=matched, skipped=skipped,
                differences={e["t"]: e["diff"] for e in trades}), trades


def gates(runs, test):
    base = runs["base"]
    return {
        "n": base["full"]["n"] >= 50,
        "matched": base["full"]["diff"] > 0,
        "others": base["full"]["diff_others"] > 0,
        "before": base["before"]["diff"] > 0,
        "since": base["since"]["diff"] > 0,
        "fee10": runs["fee10"]["full"]["diff"] > 0,
        "delay": runs["delay"]["full"]["diff"] > 0,
        "t": test["t"] >= 3,
        "holm": test["holm"] <= 0.05,
    }


def study():
    days, close, first, meetings, audit = inputs()
    results = {r: {} for r in RULES}
    tests, tape, scenarios = {}, {}, {}
    for name, (lag, fee) in SCENARIOS.items():
        events, controls = windows(days, close, first, meetings, lag)
        scenarios[name] = dict(lag=lag, fee=fee, hold=5,
                               incomplete=sorted(meetings - {e["t"] for e in events}))
        for r in RULES:
            stats, trades = analyze(r, events, controls, days, close, fee)
            results[r][name] = stats
            if name == "base":
                tests[r] = cluster(trades)
            for e in trades:
                row = tape.setdefault(e["t"], dict(day=e["day"], prior5=e["prior5"]))
                a, b = e["buy"], e["sell"]
                row[name] = dict(entry=days[a], exit=days[b], buy_price=close[a],
                                 sell_price=close[b], gross=e["gross"], net=e["net"])
    adjusted = holm({r: test["p"] for r, test in tests.items()})
    for r, test in tests.items():
        test["holm"] = adjusted[r]
        test["gates"] = gates(results[r], test)
        test["retain"] = all(test["gates"].values())
    return dict(audit=audit, scenarios=scenarios, tests=tests, results=results, events=tape)


if __name__ == "__main__":
    output = study()
    (HERE / "results.json").write_text(json.dumps(output, indent=2, allow_nan=False) + "\n")
    for rule, test in output["tests"].items():
        print(rule, output["results"][rule]["base"]["full"]["n"], test)
