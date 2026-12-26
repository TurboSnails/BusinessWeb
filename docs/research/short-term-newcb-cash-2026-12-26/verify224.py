"""Reconstruct scheduled cash and P&L from a second quote feed and the repo archive."""

import json
from collections import Counter
from datetime import date
from decimal import ROUND_HALF_UP
from decimal import Decimal as D

import pandas as pd

from cash224 import CB, REPO, ROOT, load, save


def money(x):
    return x.quantize(D(".01"), rounding=ROUND_HALF_UP)


def main():
    doc = load(ROOT / "inputs.json.gz")
    tape = {d: (D(o), D(c), D(l)) for d, o, c, _, l, _ in doc["qq"]}
    q = {d: D(c) for d, _, c, *_ in load(REPO / "rates.json.gz")["em_H1"]["rows"]}
    pay = {d: int(D(str(v)) * 1000) for d, v in doc["income"]}
    days = sorted(tape)[1:]
    reference = (
        pd.read_csv(REPO / "overnight.csv.gz").query("market=='H'").set_index("day")
    )

    def income(i, principal):
        span = (date.fromisoformat(days[i + 2]) - date.fromisoformat(days[i + 1])).days
        gross = money(D(int(principal)) * q[days[i]] * span / 36500)
        return int(100 * gross) - int(principal) // 1000

    base = [income(i, 100000) for i in range(len(days) - 2)]
    assert reference.loc[days[:-2], "close"].tolist() == base
    nav = pd.read_csv(ROOT / "ledger.csv.gz")
    info = {"repo_days": len(base)}
    for key in ("P", "D", "F"):
        f = nav[(nav.rule == key) & (nav.scenario == "base")].set_index("day")
        balances = Counter()
        used = set()
        cap = D("99.990" if key == "D" else "100")
        deltas = []
        for i, d in enumerate(days[:-2]):
            op, _, low = tape[d]
            posted = d not in used and (
                key != "F" or date.fromisoformat(d).weekday() == 4
            )
            net = 0
            if posted and low < cap:
                nxt = days[i + 1]
                used.add(nxt)
                entry = min(cap, op)
                assert f.loc[d, "buy"] == int(entry * 1000)
                paid = sum(v for day, v in pay.items() if d <= day < nxt)
                assert paid == f.loc[d, "pay"]
                net = int((tape[nxt][0] - entry) * 100000) + paid - 100
                balances[i + 1] += net
            elif not posted or d >= "2019-01-21":
                net = base[i]
                balances[i + 2] += net
            deltas.append(net - base[i])
        assert deltas == f.delta.iloc[:-2].tolist()
        assert 11000000 + sum(balances.values()) == f.nav.iloc[-1]
        assert len(used) == f.buy.gt(0).sum()
        active = f[f.buy.gt(0)]
        groups = {}
        for (long_fund, long_repo), g in active.groupby(
            [active.holding.gt(1), active.span.gt(1)]
        ):
            groups[f"{int(long_fund)}{int(long_repo)}"] = {
                "n": len(g),
                "delta": int(g.delta.sum()),
            }
        info[key] = {"orders": len(used), "delta": sum(deltas), "groups": groups}
    books = pd.read_csv(ROOT / "balances.csv.gz")
    cash = pd.read_csv(CB / "daily.csv.gz", float_precision="round_trip")
    trades = pd.read_csv(CB / "orders.csv.gz", float_precision="round_trip")
    for key, z in books.groupby("book"):
        f = cash[cash.book == key].set_index("day")
        buys = (
            trades[(trades.book == key) & trades.status.eq("fill")]
            .groupby("entry")
            .cost.sum()
            .to_dict()
        )
        total = 0
        for line in z.itertuples():
            j = days.index(line.day)
            free = (
                1e6 if line.day == f.index[0] else f.loc[days[j - 1], "cash"]
            ) - buys.get(line.day, 0)
            step = 1000 if line.day >= "2022-05-16" else 100000
            amt = int(max(0, free - 100) // step) * step if j < len(base) else 0
            assert amt == line.principal
            profit = income(j, amt) if amt else 0
            assert profit == round(line.interest * 100)
            total += profit
        assert abs(z.interest_nav.iloc[-1] - f.nav.iloc[-1] - total / 100) < 1e-6
        info[key] = total
    annual = json.loads((ROOT / "results.json").read_text())["data"]["years"]
    for year, v in zip(
        ["2023", "2024", "2025"], [0.016645, 0.014908, 0.011265], strict=True
    ):
        assert abs(annual[year][1] - v) < 1e-6
    save("verify.json", info)
    print(info)


if __name__ == "__main__":
    main()
