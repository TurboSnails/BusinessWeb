"""Separate the accounting treatment of the blocked exit from actual quotes."""

import pandas as pd

from data201 import ASSETS, HERE, TAPE, daily, hac, read, write
from haven201 import FEE, RULES

BLOCK = "2026-02-02"


def audit(rows):
    ds = read(HERE.parent / "short-term-etf-intraday-2026-12-25/signals.json.gz")[
        "days"
    ][20:-1]
    tapes = read(TAPE)
    books = read(HERE / "accounts.json.gz")
    tape = tapes["518880"]
    daily_gold = daily()["G"][0]
    blocked = rows.loc[rows.failed]
    assert list(blocked.date) == [BLOCK] and list(
        rows[rows.late_failed.eq(True)].date
    ) == [BLOCK]
    b = blocked.iloc[0]
    floor = round(b.ref * 0.9, 3)
    assert b.sell == floor == b.late_sell == daily_gold[BLOCK][1]
    final = [r for r in tape["30"] if r[0].startswith(BLOCK) and r[0][11:] > "14:00"]
    assert len(final) == 2 and all(r[2] == r[3] == floor for r in final)
    following = ds[ds.index(BLOCK) + 1]
    op = daily_gold[following][0]
    assert op == next(r[1] for r in tape["60"] if r[0].startswith(following))
    report = {
        "case": {
            "date": BLOCK,
            "next": following,
            "open": op,
            "floor": floor,
            "last_hour": sum(r[-1] for r in final),
        },
        "timing": {},
        "sensitivity": {},
        "capacity": {},
        "high_less_low": {},
    }
    for name in RULES:
        q = rows[rows.asset == name[0]].set_index("date")
        a, n, u = [q[q.group.str.startswith(g + name[2:])] for g in "DNU"]
        report["timing"][name] = {
            label: {
                "diff": a[label].mean() - n[label].mean(),
                "t": hac(a[label], n[label], ds),
                "vs_up": a[label].mean() - u[label].mean(),
                "t_up": hac(a[label], u[label], ds),
            }
            for label in ("first", "wait")
        }
        if len(name) == 2:
            high = a[a.group == "D+"].gross
            low = a[a.group == "D-"].gross
            report["high_less_low"][name] = [
                high.mean() - low.mean(),
                hac(high, low, ds),
            ]
        peak = max(books[name], key=lambda v: max(v["buy_share"], v["sell_share"]))
        d = peak["date"]
        asset = tapes[ASSETS[name[0]]]
        report["capacity"][name] = {
            **peak,
            "sina": sum(x[-1] for x in asset["60"] if x[0].startswith(d)),
            "yahoo": asset["daily_volume"].get(d),
        }
        if name[0] != "G" or BLOCK not in n.index:
            continue
        check = {}
        for tag, price in [("limit", floor), ("next", op), ("omit", None)]:
            alt = n.copy()
            if price is None:
                alt = alt.drop(BLOCK)
            else:
                alt.loc[BLOCK, "gross"] = price / b.buy - 1
                alt.loc[BLOCK, "net"] = price / b.buy * (1 - FEE) / (1 + FEE) - 1
                alt.loc[BLOCK, "late_gross"] = price / b.late_buy - 1
            check[tag] = {
                "ctrl": alt.gross.mean(),
                "diff": a.net.mean() - alt.gross.mean(),
                "same": a.net.mean() - alt.net.mean(),
                "late": a.late_net.mean() - alt.late_gross.mean(),
            }
        report["sensitivity"][name] = check
    return report


if __name__ == "__main__":
    result = audit(pd.read_csv(HERE / "events.csv", float_precision="round_trip"))
    write(HERE / "checks.json", result)
    for name, row in result["timing"].items():
        print(
            name,
            *[
                (
                    round(1e4 * v["diff"], 3),
                    round(v["t"], 3),
                    round(1e4 * v["vs_up"], 3),
                    round(v["t_up"], 3),
                )
                for v in row.values()
            ],
            result["capacity"][name]["date"],
        )
    for name, row in result["sensitivity"].items():
        print(
            name,
            [(k, *[round(1e4 * v, 3) for v in x.values()]) for k, x in row.items()],
        )
    print(result["high_less_low"])
