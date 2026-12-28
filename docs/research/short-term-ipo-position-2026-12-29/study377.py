"""Short holdings and STAR IPO applications. Fixed budgets, no reinvestment."""

import gzip
import json
import math
from collections import Counter
from datetime import date

import numpy as np
import pandas as pd
from source377 import HERE, load, save

ISSUES = HERE.with_name("short-term-ipo-2026-12-28")
CASH = HERE.with_name("short-term-ipo-cash-2026-12-28")
CUT = "2023-09-28"
N = 50000


def source():
    def read(path):
        return json.loads(gzip.decompress(path.read_bytes()))

    issues = [r for r in read(ISSUES / "issues.json.gz") if r["board"] == "K"]
    blocks = read(CASH / "blocks.json.gz")
    assert len(issues) == 562 and max(r["sub"] for r in issues) <= CUT
    return issues, blocks


def cents(price):
    return round(price * 100)


def fee(amount):
    return max(5, amount * 0.00026) + amount * 0.0005


def sizing(prev, budget):
    limit = prev * 105 // 100
    n = budget // limit
    while n > 0 and n * limit + fee(n * limit) > budget:
        n -= 1
    return limit, n * 100


def pnl(a, b, days, tax):
    charge = fee(a) + fee(b) + tax * b
    carry = a * 0.02 * days / 365
    return b - a, charge, carry, (a + b) * 0.0005


def schedules(days, offset, h):
    return range(
        days.searchsorted("2019-06-03") + offset,
        days.searchsorted(CUT, side="right") - h,
        20,
    )


def trade(bars, days, offset, h):
    values = np.zeros(len(days), dtype=np.int64)
    rows = []
    for code, g in bars.groupby("code"):
        g = g.sort_values("date")
        assert list(g.date) == list(days)
        price = g.close.ffill().map(cents).to_numpy()
        tape = list(g.itertuples())
        valid = g.volume.gt(0) & g.open.gt(0) & g.is_suspended.eq(False)
        last = -1
        for i in schedules(days, offset, h):
            b = tape[i]
            limit, q = sizing(price[i - 1], 70000 // h)
            row = {
                "code": code,
                "entry": days[i],
                "limit": limit,
                "planned": days[i + h],
                "h": h,
                "phase": offset,
                "shares": 0,
                "reason": "",
                "gross": 0.0,
                "fees": 0.0,
                "carry": 0.0,
                "extra": 0.0,
                "delay": 0,
                "adjusted": 0,
            }
            rows.append(row)
            if i <= last:
                row["reason"] = "pending"
            elif not q:
                row["reason"] = "lot"
            elif not valid.iloc[i] or b.is_st:
                row["reason"] = "closed"
            elif (
                cents(b.open) > limit
                or cents(b.open) >= (cents(b.ref_close) * 110 + 50) // 100
            ):
                row["reason"] = "limit"
            else:
                j = i + h
                while j < len(days):
                    s = tape[j]
                    if (
                        valid.iloc[j]
                        and cents(s.open) > (cents(s.ref_close) * 90 + 50) // 100
                    ):
                        break
                    j += 1
                last = j
                exit_day = days[min(j, len(days) - 1)]
                a = b.open * q
                value = a * s.open_adj / b.open_adj if j < len(days) else 0.0
                tax = 0.001 if exit_day < "2023-08-28" else 0.0005
                gross, fees, carry, extra = pnl(
                    a,
                    value,
                    (date.fromisoformat(exit_day) - date.fromisoformat(days[i])).days,
                    tax,
                )
                values[i:j] += q * price[i:j]
                row.update(
                    shares=q,
                    buy=a,
                    sale=value,
                    exit=exit_day,
                    delay=j - i - h,
                    gross=gross,
                    fees=fees,
                    carry=carry,
                    extra=extra,
                    reason="done" if value else "stuck",
                    adjusted=int(
                        abs(tape[min(j, len(days) - 1)].adj_factor / b.adj_factor - 1)
                        > 1e-7
                    ),
                )
    return values, rows


def width(window, cap):
    return 0 if window < 20000000 else min(window // 10000000, 20, cap)


def gain(r, p):
    v = r[p] * 500
    return v - max(5, v * 0.0025) - r["face"] * (1 + 0.02 * r["days"] / 365)


def subscriptions(values, days, issues, blocks, h, phase):
    total = np.r_[0, np.cumsum(values)]
    out = []
    for r in issues:
        t = days.get_loc(r["sub"])
        assert t >= 21
        window = int(total[t - 1] - total[t - 21])
        w = width(window, r["width"])
        mass = blocks[r["code"]][w]
        hits = sum(i * k for i, k in enumerate(mass))
        expected = w * r["rate"]
        unit = gain(r, "op")
        assert abs(unit - r["profit"]) < 1e-6
        out.append(
            {
                "code": r["code"],
                "sub": r["sub"],
                "h": h,
                "phase": phase,
                "window": window,
                "width": w,
                "expected": expected,
                "unit": unit,
                "ipo": unit * expected - (w > 0),
                "low": gain(r, "low") * expected - (w > 0),
                "exact": unit * hits / sum(mass) - (w > 0),
                "none": mass[0] / sum(mass),
            }
        )
    return out


def draw(orders, blocks, rng):
    profits = np.zeros(N)
    wins = np.zeros(N, dtype=np.int32)
    for o in orders:
        if not o["width"]:
            continue
        profits -= 1
        mass = blocks[o["code"]][o["width"]]
        # Binomial number of winners and a uniform subset of households are
        # equivalent to independent draws. Then draw conditional hit counts.
        n = rng.binomial(N, 1 - o["none"])
        if n == 0:
            continue
        ids = rng.choice(N, size=n, replace=False)
        nums = rng.choice(
            np.arange(1, len(mass)), size=n, p=np.array(mass[1:]) / sum(mass[1:])
        )
        wins[ids] += nums
        profits[ids] += o["unit"] * nums
    return profits, wins


def dist(values, wins):
    p5, median, p95 = np.quantile(values, [0.05, 0.5, 0.95])
    return {
        "p05": p5,
        "median": median,
        "p95": p95,
        "loss": np.mean(values < 0),
        "noWin": np.mean(wins == 0),
        "sampleMean": values.mean(),
    }


def calc(stocks, orders, blocks, rng):
    totals = {
        k: math.fsum(r[k] for r in stocks)
        for k in ["gross", "fees", "carry", "extra", "adjusted", "shares"]
    }
    totals.update(
        {
            k: math.fsum(r[k] for r in orders)
            for k in ["ipo", "low", "width", "expected", "exact"]
        }
    )
    gross, fees, carry = totals["gross"], totals["fees"], totals["carry"]
    stock = gross - fees - carry
    totals.update(
        net=stock + totals["ipo"],
        stock=stock,
        stress=stock - totals["extra"] + totals["low"],
        flat=totals["ipo"] - fees - carry,
        zero=math.prod(o["none"] for o in orders),
        applications=sum(o["width"] > 0 for o in orders),
        trades=sum(r["shares"] > 0 for r in stocks),
    )
    profit, wins = draw(orders, blocks, rng)
    values = profit + stock
    return dict(**totals, **dist(values, wins)), values, wins


def main():
    bars = load("bars")
    days = pd.Index(sorted(bars.date.unique()))
    assert set(bars.code) == set(load("ranks").code[:5]) and days[-1] < "2023-11-01"
    assert set(bars.limit_ratio.dropna()) == {0.1}
    missing = bars[(bars.date >= "2019-05-30") & bars.open.isna()]
    assert list(zip(missing.code, missing.date, strict=True)) == [
        ("603799", "2019-12-31")
    ]
    issues, blocks = source()
    rng = np.random.default_rng(377)
    all_stock = []
    all_orders = []
    results = {}
    for h in (1, 5):
        samples = []
        for phase in range(20):
            values, stocks = trade(bars, days, phase, h)
            orders = subscriptions(values, days, issues, blocks, h, phase)
            all_stock.extend(stocks)
            all_orders.extend(orders)
            samples.append((stocks, orders))
        stats = {}
        for segment, begin in [("all", "2019"), ("recent", "2022")]:
            phases = []
            money = []
            wins = []
            for phase, (stocks, orders) in enumerate(samples):
                st = [r for r in stocks if r["entry"] >= begin]
                sub = [r for r in orders if r["sub"] >= begin]
                r, p, w = calc(st, sub, blocks, rng)
                phases.append(dict(start=min(o["entry"] for o in st), phase=phase, **r))
                money.append(p)
                wins.append(w)
            summary = {
                k: np.mean([a[k] for a in phases])
                for k in phases[0]
                if k not in ("start", "phase")
            }
            summary.update(dist(np.concatenate(money), np.concatenate(wins)))
            summary.update(
                positive=sum(a["net"] > 0 for a in phases),
                worst=min(a["net"] for a in phases),
                best=max(a["net"] for a in phases),
                coverage=summary["ipo"] / (summary["fees"] + summary["carry"]),
            )
            stats[segment] = {"summary": summary, "phases": phases}
            print(h, segment, summary, flush=True)
        counts = Counter(o["reason"] for stock, _ in samples for o in stock)
        stats.update(
            status=counts,
            watch=bool(
                all(
                    stats[seg]["summary"]["worst"] > 0
                    and stats[seg]["summary"]["stress"] > 0
                    for seg in ("all", "recent")
                )
                and stats["all"]["summary"]["loss"] < 0.1
                and not counts["stuck"]
            ),
        )
        results[h] = stats
    save(pd.DataFrame(all_stock), "positions")
    save(pd.DataFrame(all_orders), "orders")
    (HERE / "results.json").write_text(
        json.dumps(results, indent=2, allow_nan=False, default=float) + "\n"
    )


if __name__ == "__main__":
    main()
