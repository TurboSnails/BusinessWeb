"""Rebuild both sides from raw daily opens, using Decimal bounds and the L-254 coupon calendar."""

from collections import defaultdict
from decimal import ROUND_HALF_UP, Decimal

import numpy as np
import pandas as pd
from study353 import DS, HERE, IX, RULES, read, src, write

COUPON = HERE.parent / "short-term-cb-coupon-2026-12-26/schedule.csv"


def table(name):
    return pd.read_csv(
        HERE / f"{name}.csv.gz", dtype={"code": str, "id": str, "stock": str}
    )


def limit(p, side):
    return float(
        (Decimal(str(p)) * Decimal(side)).quantize(
            Decimal(".001"), rounding=ROUND_HALF_UP
        )
    )


def verify():
    events, legs = table("events"), table("legs")
    z = table("selection")
    info, q, em, _ = src.market()
    coupons = defaultdict(list)
    for row in pd.read_csv(COUPON, dtype={"code": str}).itertuples():
        coupons[row.code].append((row.ex, row.coupon))
    dates = np.array(DS)
    assert np.array_equal(dates[dates.searchsorted(z.day, side="right")], z.entry)
    assert not z.id.duplicated().any() and set(z[z.reason == "matched"].id) == set(
        events.id
    )
    assert (
        events.groupby("code")
        .entry.apply(lambda x: x.map(IX).diff().dropna().gt(20).all())
        .all()
    )
    assert legs.set_index(["id", "code", "delay"]).index.is_unique
    reference = events.set_index("id").entry.map(IX).to_dict()
    regular = legs[legs.delay == 0].set_index(["id", "code"])
    marked_gross = regular.gross.to_dict()
    checks = 0
    for r in legs.itertuples():
        book = q[r.code]
        i = reference[r.id] + r.delay
        p = book[DS[reference[r.id] - 1]][1]
        assert p == r.base and DS[i] == r.sellDay
        j = i - 1
        while DS[j] not in book:
            j -= 1
        ok = DS[i] in book and book[DS[i]][0] > limit(book[DS[j]][1], "0.80")
        assert r.sold == ok
        if not ok:
            assert r.net == r.gross == r.pnl == 0
            continue
        sell = book[DS[i]][0]
        days = [k for k in range(i, i + 16) if DS[k] in book]
        first = next(
            (
                u
                for f, u in enumerate(days)
                if u >= i + 5
                and book[DS[u]][0] < limit(book[DS[days[f - 1]]][1], "1.20")
            ),
            None,
        )
        assert (first is None) == r.stuck
        t = first if first is not None else i + 15
        buy = book[DS[t]][0] if first is not None else sell * 2
        assert r.buyDay == DS[t] and buy == r.buy and sell == r.sell
        interest = sum(v for dt, v in coupons[r.code] if DS[i] < dt <= DS[t])
        if r.target and r.delay == 0:
            assert abs(r.coupon * p - interest) < 1e-8, (
                r.code,
                r.id,
                r.coupon * p,
                interest,
            )
            checks += int(interest > 0)
        if r.stuck and not r.delay:
            marked_gross[r.id, r.code] = (sell - book[DS[days[-1]]][1]) / p - r.coupon
        value = sell * 0.9985 - buy * 1.0015 - r.coupon * p
        assert abs(value / p - r.net) < 1e-10 and abs(value * 100 - r.pnl) < 1e-6
        assert abs((sell - buy) / p - r.coupon - r.gross) < 1e-10
    excluded = z.dropna(subset=["code"]).groupby("entry").code.agg(set).to_dict()
    for r in events.itertuples():
        assert (
            r.prev == DS[IX[r.entry] - 1]
            and r.name in r.title
            and r.stock == info[r.code]["stock"]
        )
        a, b = em[r.code][r.prev]
        assert round((a / b - 1) * 10000) == round(r.premium * 10000) and r.H == (
            r.premium >= 0.05
        )
        for keys, value in [(r.A, r.Agross), (r.B, r.Bgross)]:
            ids = keys.split()
            assert len(set(ids)) == 5 and not set(ids) & excluded[r.entry]
            assert (
                abs(sum(regular.at[(r.id, k), "gross"] for k in ids) / 5 - value)
                < 1e-10
            )
        assert abs(regular.at[(r.id, r.code), "net"] - r.net) < 1e-10
    vendor = pd.read_csv(HERE / "check.csv", dtype={"id": str})
    tail = (
        set(events.nlargest(5, "pnl").id)
        | set(events.nsmallest(5, "pnl").id)
        | set(events[events.lateDays > 0].id)
    )
    assert (
        set(vendor.id) == tail
        and vendor[["sellDiff", "buyDiff"]].abs().le(0.001).all().all()
    )
    summary = read(HERE / "results.json")
    out = {
        "prices": len(vendor) * 2,
        "coupon": checks,
        "legs": len(legs),
        "stuck": len(regular[regular.stuck]),
        "scenarios": {},
    }
    for k in RULES:
        e = events[events[k]].copy()
        r = summary[k]
        e["markB"] = [
            sum(marked_gross[a.id, u] for u in a.B.split()) / 5 for a in e.itertuples()
        ]
        d = e.groupby("entry").mean(numeric_only=True)
        for f, ctrl in [("hold", 0), ("A", d.Agross), ("B", d.Bgross)]:
            assert abs((d.net - ctrl).mean() - r[f]["diff"]) < 1e-10
        assert abs(e.pnl.sum() - r["profit"]) < 1e-6
        e["topUp"] = 100 * (e.buy * 1.0015 - e.sell * 0.9985)
        top = e.topUp.clip(lower=0).groupby(e.buyDay).sum()
        out["scenarios"][k] = {
            "lastB": (d.net - d.markB).mean(),
            "missingB": int(e.Bstuck.gt(0).sum()),
            "maxDay": top.idxmax(),
            "topUp": top.max(),
            "single": e.topUp.max(),
            "cashCount": int(e.topUp.gt(0).sum()),
            "positive": int(d.net.gt(0).sum()),
            "gain": d.net[d.net > 0].mean(),
            "loss": d.net[d.net <= 0].mean(),
            "byYear": d.net.groupby(d.index.str[:4]).mean().to_dict(),
            "dropWorst": d.net.sort_values().iloc[10:].mean(),
            "withoutLate": e[e.lateDays == 0].groupby("entry").net.mean().mean(),
        }
    write(HERE / "audit.json", out)
    print(out)


if __name__ == "__main__":
    verify()
