"""Independent vectorized replay of the L-402 daily orders from L-398's local input."""

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent


def prepare(root):
    data = pd.read_csv(root / "market.csv", dtype={"day": str})
    data["issuer"] = data.security.str[:4]
    data = data[
        (data.security.str.slice(6, 12) == ("BR" + data.issuer))
        & (
            ((data.kind == "ON") & (data.security.str[4] == "3"))
            | ((data.kind == "PN") & (data.security.str[4] == "4"))
        )
    ]
    assert not data.duplicated(["day", "security"]).any()
    days = (root / "calendar.txt").read_text().splitlines()
    data = data.assign(i=data.day.map({d: i for i, d in enumerate(days)}))
    single = data.drop_duplicates(["i", "issuer", "kind"], keep=False).copy()
    single.sort_values(["security", "i"], inplace=True)
    by = single.groupby("security")
    single["amount"] = by.amt.transform(lambda v: v.shift().rolling(20).median())
    single = single[(single.i - by.i.shift(20) == 20) & (single.i < len(days) - 2)]
    return data, single


def future(left, book, h):
    tmp = book[["i", "security", "op", "hi", "lo", "last"]].copy()
    tmp["i"] -= h
    f = left[["i", "security", "last"]].merge(
        tmp,
        on=["i", "security"],
        how="left",
        suffixes=("_now", ""),
        validate="one_to_one",
    )
    ratio = (f["last"] / f.op).where(f.hi > f.lo)
    fee = ratio * 0.9985 / 1.0015 - 1
    edge = (f.op == f.hi) | (f.op == f.lo)
    out = pd.DataFrame(
        {
            "gross": ratio - 1,
            "net": fee,
            "double": ratio * 0.997 / 1.003 - 1,
            "tradable": ratio.notna().astype(int),
            "edgeNet": fee.mask(edge),
            "edgeGross": (ratio - 1).mask(edge),
        }
    ).fillna(0)
    out["gap"] = (f.op / f.last_now - 1).where(
        (5 * f.op > 4 * f.last_now) & (5 * f.op < 6 * f.last_now)
    )
    return out


def audit(root):
    book, d = prepare(root)
    counts = d.groupby(["i", "issuer"]).size()
    assert (counts == 2).sum() == 48871
    d = d[(d.hi > d.lo) & (d.amount >= 1e8)]
    on = d[d.kind == "ON"]
    pn = d[d.kind == "PN"]
    pairs = on.merge(pn, on=["i", "issuer"], suffixes=("A", "B"), validate="one_to_one")
    # Integer cross-products avoid floating-point ties exactly at 1%.
    spread = pairs.lastA * pairs.opB - pairs.lastB * pairs.opA
    ok = (spread.abs() * 100 >= pairs.opA * pairs.opB) & (
        pairs.amountA != pairs.amountB
    )
    weak = spread[ok] < 0
    legs = []
    for choose in (weak, ~weak):
        side = pairs.loc[ok, ["i", "issuer"]].copy()
        for field in ["kind", "last", "security", "amount", "op", "day"]:
            side[field] = pairs.loc[ok, field + "A"].where(
                choose, pairs.loc[ok, field + "B"]
            )
        legs.append(side.reset_index(drop=True))
    a, b = legs
    x, y = future(a, book, 1), future(b, book, 1)
    orders = pd.DataFrame(
        {
            "day": a.day,
            "issuer": a.issuer,
            "kind": a.kind,
            "rule": np.where(a.amount < b.amount, "E1", "E2"),
            "filled": x.tradable,
            "otherFilled": y.tradable,
            "gross": x.gross,
            "net": x.net,
            "bench": y.gross,
            "gap": x.gap - y.gap,
            "diff": x.net - y.gross,
            "same": x.net - y.net,
            "raw": x.gross - y.gross,
            "separation": b["last"] / b.op - a["last"] / a.op,
            "double": x.double - y.gross,
            "edge": x.edgeNet - y.edgeGross,
            "delay": future(a, book, 2).net - future(b, book, 2).gross,
        }
    )
    result = json.loads((ROOT / "results.json").read_text())
    ref = (
        pd.read_csv(ROOT / "daily.csv.gz", dtype={"day": str})
        .set_index(["rule", "day"])
        .sort_index()
    )
    grouped = orders.groupby(["rule", "day"])
    daily = grouped.mean(numeric_only=True)
    daily["n"] = grouped.size()
    assert daily.index.equals(ref.index)
    np.testing.assert_allclose(
        daily[ref.columns], ref, rtol=0, atol=1e-12, equal_nan=True
    )
    for k, v in orders.groupby("rule"):
        r = result["rules"][k]
        assert v.issuer.value_counts().to_dict() == r["counts"]
        for key, vals in [
            ("main", v),
            ("ON", v[v.kind == "ON"]),
            ("PN", v[v.kind == "PN"]),
            ("pre", v[v.day < "2020"]),
            ("post", v[v.day >= "2020"]),
            ("recent", v[v.day >= "2022"]),
            ("exclude", v[v.issuer != r["top"]]),
        ]:
            t = vals.groupby("day").mean(numeric_only=True)
            expected = r[key]
            assert len(vals) == expected["n"] and len(t) == expected["days"]
            assert (
                vals.filled.sum() == expected["fills"]
                and vals.otherFilled.sum() == expected["benchFills"]
            )
            for field in ref.columns.drop("n"):
                assert abs(t[field].mean() - expected[field]) < 1e-12, (k, key, field)
            nav = np.r_[1.0, (1 + t.net).cumprod()]
            assert (
                abs(np.min(nav / np.maximum.accumulate(nav)) - 1 - expected["drawdown"])
                < 1e-12
            )
            assert abs(nav[-1] - 1 - expected["cumulative"]) < 1e-12
    print("records", len(orders), "daily", len(daily), "subsets", 14)


if __name__ == "__main__":
    audit(Path(sys.argv[1]))
