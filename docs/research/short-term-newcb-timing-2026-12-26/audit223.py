"""Check allocation, tick limits and settlement independently in ten-millionths of RMB."""

import json
from collections import defaultdict

import pandas as pd

from book223 import OLD, ROOT, table, write
from compare223 import data, quotes

SCALE = 10**7
START = 10**6 * SCALE
TICKET = 10**5 * SCALE
CHANGE = "2022-08-01"


def tick(p):
    return round(p * 1000)


def test_buy(row, ds, ix, q):
    i = ix[row.entry]
    d = ds[i]
    p = q[row.code]
    previous = p.get(ds[i - 1])
    if not previous or d not in p:
        return None
    ref = tick(previous[1])
    cap = ref * 105 // 100
    if row.leg == "N":
        first = tick(p[ds[i - 2]][1])
        cap = first * 105 // 100
        if ref > cap or (ds[i - 1] >= CHANGE and ref >= (12 * first + 5) // 10):
            return None
    buy = tick(p[d][0])
    if d >= CHANGE:
        ceiling = (ref * 12 + 5) // 10
        if buy >= ceiling:
            return None
        cap = min(cap, ceiling)
    if buy > cap:
        return None
    return buy, cap


def verify(t, d, q, ds, ix):
    _, cost, priority = t.book.iloc[0].split("_")
    bp = int(cost)
    cash = START
    owned = {}
    err = 0.0
    queue = defaultdict(list)
    for r in t.itertuples():
        queue[r.entry].append(r)
    for z in d.itertuples():
        day = z.day
        today = set()
        budget = cash
        additions = {}
        for r in sorted(
            queue[day], key=lambda r: (-r.size, r.code, priority.index(r.leg))
        ):
            k = r.code
            if k in owned:
                assert r.status == ("handoff" if owned[k][0].end == day else "held")
                continue
            if k in today:
                assert r.status == "same_open"
                continue
            if budget < TICKET:
                assert r.status == "cash"
                continue
            today.add(k)
            budget -= TICKET
            quote = test_buy(r, ds, ix, q)
            if not quote:
                assert r.status == "no_fill"
                continue
            buy, cap = quote
            qty = TICKET // (cap * (10000 + bp) * 10) * 10
            paid = qty * buy * (10000 + bp)
            assert (
                r.status == "fill"
                and r.qty == qty
                and r.buy == buy / 1000
                and r.cap == cap / 1000
            )
            assert abs(paid / SCALE - r.cost) < 1e-6
            cash -= paid
            additions[k] = (r, qty, buy, paid)
        assert cash >= 0
        owned.update(additions)
        value = 0
        for k, (r, qty, last, paid) in list(owned.items()):
            bar = q[k].get(day)
            if (
                bar
                and ix[day] - ix[r.entry] >= (10 if r.leg == "N" else 5)
                and (day < CHANGE or tick(bar[0]) > (last * 8 + 5) // 10)
            ):
                assert r.end == day and r.sell == bar[0]
                earned = qty * tick(bar[0]) * (10000 - bp)
                assert abs((earned - paid) / SCALE - r.pnl) < 1e-6
                cash += earned
                del owned[k]
            else:
                last = tick(bar[1]) if bar else last
                value += qty * last * 10000
                owned[k] = (r, qty, last, paid)
        err = max(
            err,
            abs(z.cash - cash / SCALE),
            abs(z.value - value / SCALE),
            abs(z.nav - (cash + value) / SCALE),
        )
    assert err < 1e-6 and not owned
    return {
        "error": err,
        "orders": len(t),
        "days": len(d),
        "profit": (cash - START) / SCALE,
    }


def execution(t):
    src = ROOT.parent / "short-term-cb-fill-2026-12-25"
    n = (
        pd.read_csv(src / "trades.csv", dtype={"code": str})
        .query("minutes==60 and used")
        .rename(
            columns={
                "orig_pnl": "reference",
                "both15_pnl": "late",
                "both_filled": "filled",
                "adverse15_pnl": "worst",
            }
        )
    )
    m = (
        pd.read_csv(
            ROOT.parent / "short-term-cb-index-2026-12-25/fill.csv", dtype={"code": str}
        )
        .query("start=='ok' and stop=='ok'")
        .rename(columns={"pnl": "reference"})
    )
    keys = ["leg", "code", "entry", "end", "qty"]
    cols = keys + ["reference", "late", "worst", "filled"]
    paired = pd.concat([n.assign(leg="N")[cols], m.assign(leg="M")[cols]])
    test = t[
        t.book.isin(["recent_15_N", "recent_15_M", "recent_15_NM"])
        & t.status.eq("fill")
    ]
    panel = test.merge(paired, how="left", on=keys, validate="many_to_one")
    table("execution.csv", panel)
    res = {}
    months = {}
    for key, part in panel.groupby("book"):
        f = part.dropna(subset=["late"])
        months[key] = f.groupby(f.entry.str[:7])[["pnl", "late", "worst"]].sum()
        assert (f.pnl - f.reference).abs().max() < 1e-6
        missed = f.filled.eq(False)
        values = months[key].late
        res[key] = {
            "n": len(part),
            "matched": len(f),
            "miss": int(missed.sum()),
            "missed_pnl": f.pnl[missed].sum(),
            "change": (f.late - f.pnl)[~missed].sum(),
            "net": f.pnl.sum(),
            "late": f.late.sum(),
            "worst": f.worst.sum(),
            "trim": values.sort_values().iloc[:-5].sum(),
            "missing": part[part.late.isna()].code.tolist(),
        }
    for k in "NM":
        diff = months["recent_15_NM"].subtract(months["recent_15_" + k], fill_value=0)
        res["vs_" + k] = dict(
            diff.sum().to_dict(), trim=diff.late.sort_values().iloc[:-5].sum()
        )
    return res


def main():
    t, d = data()
    ds = sorted(
        set(
            json.loads((OLD / "calendar.json").read_text())
            + json.loads((OLD / "later_calendar.json").read_text())
        )
    )
    ix = {v: i for i, v in enumerate(ds)}
    q = quotes()
    checks = {}
    for key, orders in t.groupby("book"):
        nav = d[d.book == key]
        assert list(nav.day) == ds[ix[nav.day.iloc[0]] : ix[nav.day.iloc[-1]] + 1]
        checks[key] = verify(orders, nav, q, ds, ix)
    info = execution(t)
    write("audit.json", {"accounts": checks, "execution": info})
    print(max(v["error"] for v in checks.values()), info)


if __name__ == "__main__":
    main()
