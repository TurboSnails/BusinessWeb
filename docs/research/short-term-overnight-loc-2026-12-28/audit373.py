"""Reconstruct every order and cash balance from the frozen inputs in dollars."""

import csv
import gzip
import json
from datetime import date, timedelta
from decimal import Decimal as D
from math import isclose
from pathlib import Path
from statistics import mean

HOME = Path(__file__).resolve().parent


def verify():
    with gzip.open(
        HOME.parent / "short-term-bond-end-2026-12-25/data/calendar.json.gz"
    ) as f:
        days = json.load(f)["days"]["XNYS"]
    with gzip.open(
        HOME.parent / "short-term-option-week-2026-12-28/funds.json.gz"
    ) as f:
        prices = json.load(f, parse_float=D)
    with gzip.open(HOME / "daily.csv.gz", "rt") as f:
        rows = list(csv.DictReader(f))
    n = sum(d < "2026-11-01" for d in days)
    stats = json.loads((HOME / "results.json").read_text())
    assert set(prices) == set(stats) and len(rows) == n * len(stats)
    audit = {}
    for name, tape in prices.items():
        orders = [r for r in rows if r["symbol"] == name]
        assert len(orders) == n

        def price(i, col, name=name, tape=tape):
            unit = 2 if name == "IWM" and days[i] < "2005-06-09" else 1
            return round(tape["rows"][i][col] * unit, 2)

        equity = peak = D(100000)
        drop = D(0)
        queue = []
        trades = 0
        book = []
        for i, row in enumerate(orders):
            d, e = days[i : i + 2]
            assert (row["date"], row["sellDate"]) == (d, e)
            o, c = price(i, 0), price(i, 1)
            limit = D(int(o * 99)) / 100
            fill = c < limit
            ratio = tape["splits"].get(e, 1)
            sale = price(i + 1, 0) * ratio
            income = tape["div"].get(e, 0) * (
                2 if name == "IWM" and d < "2005-06-09" else 1
            )
            assert [
                int(row[k])
                for k in (
                    "openCent",
                    "closeCent",
                    "limitCent",
                    "filled",
                    "split",
                    "exitCent",
                    "divMicro",
                )
            ] == [
                o * 100,
                c * 100,
                limit * 100,
                int(fill),
                ratio,
                sale * 100,
                income * 10**6,
            ]

            def ret(buy, cost, sale=sale, income=income):
                return (
                    ((sale + income - buy) - (sale + buy) * cost)
                    / (buy * (1 + cost))
                    * 10000
                )

            fee = D("0.0005")
            gross = ret(c, 0)
            net = ret(c, fee)
            for key, val in zip(
                ("grossBp", "netBp", "doubleBp", "atLimitBp", "nextDayBp"),
                (
                    gross,
                    net,
                    ret(c, 2 * fee),
                    ret(limit, fee),
                    10000 * (price(i + 1, 1) / price(i + 1, 0) - 1),
                ),
            ):
                assert abs(float(row[key]) - float(val)) < 1e-8
            queue = [(a, v) for a, v in queue if a > d]
            debt = sum(v for _, v in queue)
            free = equity - debt
            qty = int(free / (limit * (1 + fee)))
            held = qty if fill else 0
            trades += int(held > 0)
            balance = free - held * c * (1 + fee)
            mark = balance + held * c + debt
            if held:
                queue.append((days[i + 4], held * sale * (1 - fee)))
                if income:
                    queue.append(
                        (
                            (date.fromisoformat(e) + timedelta(days=60)).isoformat(),
                            income * held,
                        )
                    )
            equity = balance + sum(v for _, v in queue)
            for value in (mark, equity):
                peak = max(peak, value)
                drop = min(drop, value / peak - 1)
            assert (qty, held) == (int(row["orderQty"]), int(row["shares"]))
            for k, val in zip(
                (
                    "availableMicro",
                    "cashMicro",
                    "dueMicro",
                    "closeNavMicro",
                    "exitNavMicro",
                ),
                (free, balance, debt, mark, equity),
            ):
                assert int(row[k]) == val * 10**6
            book.append((fill, float(net if fill else gross)))
        a = stats[name]
        assert a["account"]["trades"] == trades and isclose(
            a["account"]["end"], float(equity), abs_tol=1e-6, rel_tol=0
        )
        assert isclose(a["account"]["drawdown"], float(drop * 100))
        yes, no = ([x for flag, x in book if flag == k] for k in (True, False))
        diff = mean(yes) - mean(no)
        assert isclose(diff, a["diff"]) and len(yes) == a["periods"]["full"]["n"]
        # Influence coefficients per observation. Bartlett via zero-padded rolling sums.
        m1, m0 = mean(yes), mean(no)
        coeff = [
            (x - m1) / len(yes) if flag else (m0 - x) / len(no) for flag, x in book
        ]
        padded = [0.0] * 25 + coeff + [0.0] * 25
        se = (sum(sum(padded[i : i + 26]) ** 2 for i in range(n + 25)) / 26) ** 0.5
        assert isclose(diff / se, a["t"])
        audit[name] = {
            "days": n,
            "triggers": len(yes),
            "ordersFilled": trades,
            "final": float(equity),
            "t": diff / se,
        }
    return audit


if __name__ == "__main__":
    result = verify()
    (HOME / "audit.json").write_text(json.dumps(result, indent=2) + "\n")
    print(result)
