"""Reprice every fill and reconstruct cash and holdings from daily prices, independently of Market."""

from collections import Counter

import numpy as np
import pandas as pd
from original343 import BOOKS, A, B, S, lib, read, write


def raw_quotes(b):
    assert lib.CUT <= pd.Timestamp("2023-11-01")
    data = pd.read_parquet(
        lib.store.market_dir("cn") / "prices.parquet",
        filters=[("date", ">=", pd.Timestamp("2008-01-01")), ("date", "<", lib.CUT)],
        columns=[
            "date",
            "code",
            "open",
            "ref_close",
            "open_adj",
            "close_adj",
            "amount",
            "volume",
            "is_st",
            "is_suspended",
        ],
    )
    dates = pd.DatetimeIndex(data.date.unique()).sort_values()
    assert (dates[b.i] == pd.to_datetime(b.buy)).all() and (
        dates[b.o] == pd.to_datetime(b.sold)
    ).all()
    groups = data.groupby("code")
    table = {}
    for code, g in b.groupby("code"):
        block = groups.get_group(code).set_index("date").reindex(dates)
        live = (
            (block.volume > 0)
            & block.is_suspended.fillna(True).eq(False)
            & (block.open_adj > 0)
            & (block.close_adj > 0)
        )
        ratio = np.where(block.is_st.fillna(False).astype(bool), 0.05, 0.10)
        if code.startswith(("300", "301")):
            ratio[dates >= "2020-08-24"] = 0.2
        if code.startswith(("688", "689")):
            ratio[:] = 0.2
        if code.startswith(("4", "8", "92")):
            ratio[:] = 0.3
        can = (
            live
            & (
                block.open
                > (
                    np.floor(block.ref_close * (1 - ratio) * 100 + 0.500001) / 100
                    + 0.0049
                )
            )
        ).to_numpy()
        adv = block.amount.shift().rolling(20, min_periods=10).median()
        slip = np.select(
            [adv >= 1e9, adv >= 2e8, adv >= 5e7], [0.0005, 0.001, 0.002], default=0.004
        )
        a = block.open_adj.to_numpy()
        mark = block.close_adj.ffill().to_numpy()
        for i, o in g[["i", "o"]].drop_duplicates().itertuples(index=False, name=None):
            assert can[o] and not can[i + 10 : o].any()
            unit = block.open.iloc[i] / a[i]
            table[code, i] = (
                block.open.iloc[i],
                int(block.ref_close.iloc[i] * 1.05 * 100) / 100,
                unit * a[i : o + 1],
                unit * mark[i:o],
                slip[i : o + 1],
                can[i : o + 1],
                live.to_numpy()[i : o + 1],
            )
    return dates, table


def trade(amount, rate, tax=0, sell=False):
    charge = max(5.0, amount * 0.00025) + amount * (0.00001 + rate + tax)
    return amount - charge if sell else amount + charge


def simulate(b, tickets, dates, quotes, mult, changed=None, lag=1, resize=False):
    start = dates.get_loc("2010-01-04")
    stop = dates.get_loc("2023-09-28")
    buys = Counter()
    sales = Counter()
    marks = np.zeros(len(dates))
    changes = (
        {} if changed is None else {(r.code, r.i): r for r in changed.itertuples()}
    )
    cash = nav = 1e6
    trail = []
    count = 0
    bought = {}
    seen = 0
    for r in b.itertuples():
        bought.setdefault(r.i, []).append(r)
    for i in range(start, stop + 1):
        budget = min(nav * 0.02, cash / max(1, tickets.get(i, 0)))
        for r in bought.get(i, []):
            op, limit, prices, closing, slip, can, live = quotes[r.code, i]
            qty = int(budget / 1.01 / limit / 100) * 100 if resize else r.qty
            if qty < (200 if r.code.startswith(("688", "689")) else 100):
                assert resize
                continue
            assert op <= limit
            cost = trade(qty * op, mult * slip[0])
            d = r.o - i
            hit = changes.get((r.code, i))
            if hit:
                seen += 1
                planned = hit.t + lag - i
                d = planned + int(np.flatnonzero(can[planned:])[0])
                assert hit.exit == i + d and hit.early == str(dates[i + d].date())
                assert hit.first == (
                    "open" if can[planned] else "limit" if live[planned] else "inactive"
                )
            stamp = 0.0005 if dates[i + d] >= pd.Timestamp("2023-08-28") else 0.001
            received = trade(qty * prices[d], mult * slip[d], stamp, True)
            if not resize:
                assert abs(cost - r.paid) < 1e-6
                assert abs(received - r.received - (hit.gain if hit else 0)) < 1e-6
            marks[i : i + d] += qty * closing[:d]
            buys[i] += cost
            sales[i + d] += received
            count += 1
        assert buys[i] <= cash + 1e-6
        cash = cash - buys[i] + sales[i]
        nav = cash + marks[i]
        trail.append([cash, nav])
    assert abs(cash - nav) < 1e-6 and (resize or seen == len(changes))
    curve = np.array(trail)
    return curve, {
        "end": nav,
        "buys": count,
        "dd": min(curve[:, 1] / np.maximum.accumulate(curve[:, 1])) - 1,
    }


def audit():
    inventory = read("inventory")
    original = read("original")
    curves = read("curves")
    changes = read("decisions")
    notices = pd.read_csv(
        A / "events.csv.gz",
        dtype={"code": str, "id": str},
        usecols=["t", "id", "code", "kind"],
    )
    roster = pd.concat(
        [
            pd.read_csv(f, usecols=["t", label]).rename(columns={label: "book"})
            for f, label in [(S / "roster.csv", "book"), (B / "events.csv.gz", "rule")]
        ]
    )
    dates, table = raw_quotes(inventory)
    out = {}
    for book in BOOKS:
        tickets = (
            (roster[roster.book == book].t + 1).value_counts().clip(upper=5).to_dict()
        )
        for src, mult in [("base", 1), ("stress", 2)]:
            b = inventory[(inventory.book == book) & (inventory["mode"] == src)]
            baseline = original[(original.book == book) & (original["mode"] == src)]
            traj, _ = simulate(b, tickets, dates, table, mult)
            np.testing.assert_allclose(
                traj, baseline[["cash", "nav"]], rtol=0, atol=1e-5
            )
            if src == "base":
                same, _ = simulate(b, tickets, dates, table, mult, resize=True)
                np.testing.assert_allclose(same, traj, rtol=0, atol=1e-5)
            all_hits = (
                b.merge(notices, on="code")
                .query("0<=t-i<=8")
                .sort_values("t")
                .drop_duplicates(["buy", "code", "kind"])
            )
            for suffix, kind in [("P", "U"), ("M", "D")]:
                k = book + suffix
                hits = all_hits[all_hits.kind == kind]
                for mode in ["base", "late"] if src == "base" else ["stress"]:
                    h = changes[(changes.rule == k) & (changes["mode"] == mode)]
                    assert set(hits.id) == set(h.id) and len(hits) == len(h)
                    path = curves[(curves.rule == k) & (curves["mode"] == mode)]
                    line, _ = simulate(
                        b,
                        tickets,
                        dates,
                        table,
                        mult,
                        h,
                        lag=2 if mode == "late" else 1,
                    )
                    np.testing.assert_allclose(
                        line, path[["cash2", "nav2"]], rtol=0, atol=1e-5
                    )
                    if mode == "base":
                        _, resize = simulate(
                            b, tickets, dates, table, mult, h, resize=True
                        )
                        resize["gain"] = resize["end"] - traj[-1, 1]
                        out[k] = resize
        print(book, flush=True)
    out["sameTrade"] = int(
        changes[changes["mode"] == "base"]
        .assign(book=lambda x: x.rule.str[:-1])
        .duplicated(["code", "buy", "book"])
        .sum()
    )
    write("resize", out)


if __name__ == "__main__":
    audit()
