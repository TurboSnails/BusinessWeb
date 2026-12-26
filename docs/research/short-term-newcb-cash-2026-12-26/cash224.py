"""511990 overnight and 204001 replay. Money in cents, ETF prices in mills."""

import gzip
import json
import math
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent
REPO = ROOT.parent / "short-term-repo-2026-12-25"
CB = ROOT.parent / "short-term-newcb-timing-2026-12-26"
START = "2017-05-23"
END = "2026-11-27"
EXTEND = "2019-01-21"
CASH = 11000000
LOT = 10000000
SCENARIOS = [
    "base",
    "ideal",
    "qq",
    "touch",
    "fee",
    "wait",
    "close_sell",
    "open_buy",
    "miss",
    "repo_open",
    "repo_low",
]
RULES = ["P", "D", "F"]


def load(path):
    return json.loads(gzip.decompress(path.read_bytes()))


def save(name, doc):
    (ROOT / name).write_text(
        json.dumps(doc, indent=2, allow_nan=False, default=lambda x: x.item()) + "\n"
    )


def table(name, f):
    (ROOT / name).write_bytes(gzip.compress(f.to_csv(index=False).encode(), mtime=0))


def ticks(p):
    m = float(p) * 1000
    assert abs(m - round(m)) < 1e-6
    return round(m)


def quote(r):
    o, c, h, l = map(ticks, r[1:5])
    assert 0 < l <= min(o, c) <= max(o, c) <= h and float(r[5]) > 0
    return o, c, h, l


def interest(rate, span, cash=100000):
    # Annual rate in .001 percentage points; principal in whole yuan.
    assert cash % 1000 == 0 and span >= 1 and rate >= 0
    return (rate * span * cash + 182500) // 365000 - cash // 1000


def prepare():
    doc = load(ROOT / "inputs.json.gz")
    archive = load(REPO / "rates.json.gz")["em_H1"]["rows"]
    days = [r[0] for r in archive if START <= r[0] <= END]
    assert len(days) == 2312 and days == sorted(set(days))
    tape = {
        src: {a[0]: quote(a) for a in doc[src] if a[0] >= START}
        for src in ("sina", "qq")
    }
    assert all(list(q) == days for q in tape.values())
    rates = {r[0]: [ticks(v) for v in r[1:5]] for r in archive}
    income = {d: round(y * 10000) for d, y in doc["income"]}
    assert len(income) == len(doc["income"]) and min(income.values()) >= 0
    dates = [date.fromisoformat(d) for d in days]
    blocks = []
    for i, d in enumerate(days[:-2]):
        next_day = dates[i + 1]
        last = next_day - timedelta(days=1)
        assert d in income and last.isoformat() in income
        span = (dates[i + 2] - next_day).days
        entries = [
            income[(dates[i] + timedelta(days=j)).isoformat()]
            for j in range((next_day - dates[i]).days)
            if (dates[i] + timedelta(days=j)).isoformat() in income
        ]
        blocks.append(
            {
                "day": d,
                "span": span,
                "holding": (next_day - dates[i]).days,
                "fri": dates[i].weekday() == 4,
                "income": sum(x // 10 for x in entries),
                "rates": rates[d],
            }
        )
    years = {}
    for y in ("2023", "2024", "2025"):
        vals = [x / 1e8 for d, x in income.items() if d.startswith(y)]
        years[y] = [sum(vals), math.prod(1 + u for u in vals) - 1]
    info = {
        "days": len(days),
        "years": years,
        "diff": [d for d in days if tape["sina"][d] != tape["qq"][d]],
    }
    bars = defaultdict(list)
    for r in doc["hour"]:
        day, stamp = r[0].split()
        bars[day].append((stamp, quote(r), float(r[-1])))
    good = {}
    failed = {}
    for d in days:
        if d < "2022-09-01":
            continue
        b = bars[d]
        assert [k[0][:5] for k in b] == ["10:30", "11:30", "14:00", "15:00"]
        o, _, h, l = tape["sina"][d]
        if (b[0][1][0], max(z[1][2] for z in b), min(z[1][3] for z in b)) != (o, h, l):
            failed[d] = [
                o,
                h,
                l,
                b[0][1][0],
                max(z[1][2] for z in b),
                min(z[1][3] for z in b),
            ]
        else:
            good[d] = b
    info.update(hour_good=len(good), hour_failed=failed)
    return days, blocks, tape, good, info


def order(rule, a, o, low, scenario):
    if rule == "F" and not a["fri"]:
        return 0, 0
    cap = 99990 if rule == "D" else 100000
    price = o if scenario == "open_buy" else low
    return cap, min(o, cap) if price < cap or (
        price == cap and scenario == "touch"
    ) else 0


def commission(price):
    return max(500, (price + 50) // 100)


def run(days, blocks, tape, bars, rule, scenario):
    price = tape["qq" if scenario == "qq" else "sina"]
    rows = []
    cash = CASH
    pending = 0
    due = defaultdict(int)
    rate_col = {"repo_open": 0, "repo_low": 3}.get(scenario, 1)
    for i, d in enumerate(days):
        opening, close, _, low = price[d]
        was_long = pending > 0
        cash += due[i] + pending
        pending = 0
        eligible = i < len(blocks)
        r = {
            "day": d,
            "rule": rule,
            "scenario": scenario,
            "exit_day": was_long,
            "cap": 0,
            "buy": 0,
            "sale": 0,
            "span": 0,
            "holding": 0,
            "price": 0,
            "pay": 0,
            "fee": 0,
            "repo": 0,
            "reference": 0,
            "skip": 0,
            "lag": None,
        }
        if eligible:
            a = blocks[i]
            r.update(
                span=a["span"],
                holding=a["holding"],
                reference=interest(a["rates"][rate_col], a["span"]),
            )
            if not was_long:
                r["cap"], r["buy"] = order(rule, a, opening, low, scenario)
            if r["buy"]:
                entry = r["buy"]
                sell_day = days[i + 1]
                sale = price[sell_day][int(scenario == "close_sell")]
                buyfee = commission(entry) if scenario == "fee" else 0
                sellfee = commission(sale - 1) if scenario == "fee" else 0
                cash -= entry * 100 + buyfee
                pending = (sale - 1) * 100 - sellfee + a["income"]
                r.update(
                    sale=sale,
                    price=100 * (sale - entry),
                    pay=a["income"],
                    fee=100 + buyfee + sellfee,
                )
                if d in bars and sell_day in bars:
                    r["lag"] = 100 * (bars[sell_day][1][1][0] - sale)
            else:
                late = d < EXTEND and scenario != "ideal"
                miss = r["cap"] and (late or scenario == "miss")
                wait = was_long and (
                    scenario == "wait" or (late and scenario == "close_sell")
                )
                if miss or wait:
                    r["skip"] = r["reference"]
                else:
                    assert cash >= LOT + 100
                    r["repo"] = r["reference"]
                    due[i + 2] += r["repo"]
        # Rolling principal is tradable next morning; count it at par in equity.
        assert cash >= 0
        r["nav"] = cash + (100 * close if pending else 0)
        r["delta"] = r["price"] + r["pay"] - r["fee"] + r["repo"] - r["reference"]
        rows.append(r)
    f = pd.DataFrame(rows)
    assert pending == 0 and cash == CASH + f.delta.sum() + f.reference.sum()
    assert (
        f.delta == f.price + f.pay - f.fee - f.skip - f.reference * (f.buy > 0)
    ).all()
    return f


def inference(delta):
    v = np.asarray(delta, dtype=float)
    n = len(v)
    starts = np.random.default_rng(224).integers(n, size=(9999, math.ceil(n / 21)))
    doubled = np.r_[0, np.cumsum(np.tile(v, 2))]
    length = np.full(starts.shape[1], 21)
    length[-1] -= 21 * len(length) - n
    draws = (doubled[starts + length] - doubled[starts]).sum(axis=1) / n
    return {
        "p": (1 + np.sum(draws - v.mean() >= v.mean() - 1e-10)) / 10000,
        "daily_interval": np.quantile(draws, [0.025, 0.975]).tolist(),
    }


def stats(f):
    years = (date.fromisoformat(END) - date.fromisoformat(START)).days / 365.25
    t = f[f.buy > 0]
    hour = t[t.lag.notna()]
    equity = np.r_[CASH, f.nav.to_numpy()]
    excess = f.delta.sum()
    return dict(
        n=len(t),
        submitted=(f.cap > 0).sum(),
        profit=equity[-1] - CASH,
        reference=f.reference.sum(),
        net=excess,
        bp=excess / CASH / years * 1e4,
        annual=(equity[-1] / CASH) ** (1 / years) - 1,
        dd=(equity / np.maximum.accumulate(equity) - 1).min(),
        spread=t.price.sum(),
        distribution=t.pay.sum(),
        fees=t.fee.sum(),
        foregone=t.reference.sum(),
        skip=f.skip.sum(),
        win=(t.delta > 0).sum(),
        worst=t.delta.min(),
        trim=excess - t.delta.nlargest(10).sum(),
        pre=f[f.day < "2022"].delta.sum(),
        post=f[f.day >= "2022"].delta.sum(),
        recent=f[f.day >= "2024"].delta.sum(),
        extended=f[f.day >= EXTEND].delta.sum(),
        hour_n=len(hour),
        hour_base=hour.delta.sum(),
        hour_late=(hour.delta + hour.lag).sum(),
        hour_book=f[f.day >= "2022-09"].delta.sum() + hour.lag.sum(),
        **inference(f.delta.iloc[:-2]),
    )


def holm(values):
    high = 0.0
    out = {}
    for i, k in enumerate(sorted(values, key=values.get)):
        high = max(high, min(1, values[k] * (len(values) - i)))
        out[k] = high
    return out


def main():
    days, blocks, tape, bars, info = prepare()
    allframes = []
    res = {}
    for rule in RULES:
        res[rule] = {}
        for case in SCENARIOS:
            f = run(days, blocks, tape, bars, rule, case)
            allframes.append(f)
            res[rule][case] = stats(f)
    for case in SCENARIOS:
        for rule, p in holm({k: x[case]["p"] for k, x in res.items()}).items():
            res[rule][case]["holm"] = p
    for k, a in res.items():
        a["watch"] = all(
            a[c]["n"] >= 100
            and a[c]["bp"] >= 10
            and a[c]["holm"] <= 0.05
            and min(
                a[c][x]
                for x in ["pre", "post", "recent", "trim", "hour_late", "hour_book"]
            )
            > 0
            for c in ["base", "ideal"]
        ) and all(a[c]["net"] > 0 for c in ["qq", "touch", "fee", "wait", "miss"])
        print(k, a["base"], a["watch"])
    table("ledger.csv.gz", pd.concat(allframes, ignore_index=True))
    save("results.json", {"data": info, "tests": res})


if __name__ == "__main__":
    main()
