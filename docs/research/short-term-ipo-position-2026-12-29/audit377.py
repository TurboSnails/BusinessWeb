"""Second implementation using decimal prices, explicit closing holdings and actual lottery suffixes."""

import json
import sys
from collections import Counter
from decimal import ROUND_HALF_UP
from decimal import Decimal as D

import pandas as pd
from source377 import HERE, load

sys.path.insert(0, str(HERE.with_name("short-term-ipo-2026-12-28")))
from ipo362 import counts, digits, read, span


def costs(value):
    return max(5, value * 0.00026) + value / 2000


def check():
    data = load("bars")
    days = sorted(set(data.date))
    loc = {d: i for i, d in enumerate(days)}
    rec = {(r.code, r.date): r for r in data.itertuples()}
    orders = load("orders")
    positions = load("positions")
    tests = json.loads((HERE / "results.json").read_text())
    assert len(orders) == 562 * 40
    old = HERE.with_name("short-term-ipo-2026-12-28")
    inputs = {
        r["SECURITY_CODE"]: r
        for name in ["inputs", "extra"]
        for r in read(old / (name + ".json.gz"))
    }
    notices = read(old / "corrections.json.gz")
    books = read(HERE.with_name("short-term-ipo-cash-2026-12-28") / "blocks.json.gz")
    checked = set()
    err = []

    def bound(r, sign):
        return (D(str(r.ref_close)) * (1 + D(str(r.limit_ratio)) * sign)).quantize(
            D("0.01"), rounding=ROUND_HALF_UP
        )

    def close(c, i):
        while pd.isna(rec[c, days[i]].close):
            i -= 1
        return D(str(rec[c, days[i]].close))

    audit = {}
    for (h, phase), trades in positions.groupby(["h", "phase"]):
        balance = Counter()
        spent = []
        assert not trades.duplicated(["entry", "code"]).any()
        assert (
            sorted(set(trades.entry))
            == days[loc["2019-06-03"] + phase : loc["2023-09-28"] + 1 - h : 20]
        )
        assert len(trades) == trades.entry.nunique() * 5
        for r in trades.itertuples():
            c = r.code
            i = loc[r.entry]
            b = rec[c, r.entry]
            ceiling = int(close(c, i - 1) * 105)
            lot = 0
            while (lot + 1) * ceiling + costs((lot + 1) * ceiling) <= 70000 / h:
                lot += 1
            if (
                not lot
                or pd.isna(b.open)
                or b.is_st
                or b.is_suspended
                or not b.volume
                or D(str(b.open)) > D(ceiling) / 100
                or D(str(b.open)) >= bound(b, 1)
            ):
                assert not r.shares
                continue
            assert lot * 100 == r.shares and ceiling == r.limit
            j = i + h
            while True:
                day = days[j]
                s = rec[c, day]
                if (
                    pd.notna(s.open)
                    and s.volume > 0
                    and not s.is_suspended
                    and D(str(s.open)) > bound(s, -1)
                ):
                    break
                j += 1
            assert day == r.exit
            for k in range(i, j):
                balance[k] += int(close(c, k) * 100) * r.shares
            mv = b.open * r.shares
            out = r.shares * s.open * (s.adj_factor / b.adj_factor)
            cost = (
                costs(mv) + costs(out) + out / (2000 if day >= "2023-08-28" else 1000)
            )
            carry = mv * (pd.Timestamp(day) - pd.Timestamp(r.entry)).days / 18250
            assert (
                max(abs(out - mv - r.gross), abs(cost - r.fees), abs(carry - r.carry))
                < 0.01
            )
            spent.append((r.entry, out - mv - cost - carry))
        awarded = []
        for r in orders[(orders.phase == phase) & (orders.h == h)].itertuples():
            t = loc[r.sub]
            base = sum(balance[t - k] for k in range(2, 22))
            assert base == r.window
            issue = inputs[r.code]
            size = min(int(issue["ONLINE_APPLY_UPPER"] / 500), 20, base // 10000000)
            if size < 2:
                size = 0
            assert size == r.width
            if not size:
                continue
            if (r.code, size) not in checked:
                terms = notices[r.code]["terms"] if r.code in notices else digits(issue)
                mass = counts(*span(issue), size, terms)
                assert mass == books[r.code][size]
                checked.add((r.code, size))
            qty = size * issue["ONLINE_ISSUE_NUM"] / (issue["ONLINE_VA_SHARES"] * 10000)
            sub = issue["ISSUE_PRICE"] * 500
            sale = issue["OPEN_PRICE"] * 500
            days_held = (
                pd.Timestamp(issue["LISTING_DATE"])
                - pd.Timestamp(issue["BALLOT_PAY_DATE"])
            ).days
            ret = (sale - sub - max(5, sale / 400) - sub * days_held / 18250) * qty - 1
            assert abs(ret - r.ipo) < 1e-6
            awarded.append((r.sub, ret))
        for segment, start in [("all", "2019"), ("recent", "2022")]:
            want = tests[str(h)][segment]["phases"][phase]
            actual = sum(v for d, v in spent + awarded if d >= start)
            err.append(abs(actual - want["net"]))
    for h in ["1", "5"]:
        audit[h] = {
            "delayed": int((positions[positions.h == int(h)].delay > 0).sum()),
            "adjusted": int(positions[positions.h == int(h)].adjusted.sum()),
        }
    assert max(err) < 0.01
    audit.update(
        maxError=max(err),
        phasePeriods=len(err),
        blocks=len(checked),
        orders=len(orders),
        positions=len(positions),
    )
    print(audit)
    (HERE / "audit.json").write_text(json.dumps(audit, indent=2) + "\n")


if __name__ == "__main__":
    check()
