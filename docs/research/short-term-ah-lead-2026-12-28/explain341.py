"""Attribution only. Restore missing-industry observations without inserting them into the book."""

import json
import sys

import numpy as np
import pandas as pd
from study341 import HERE, TESTS, base, csv, lib

sys.path.insert(0, str(HERE.parent / "short-term-production-2026-12-28"))
from bridge339 import attribute


def read(name):
    return pd.read_csv(
        HERE / (name + ".csv.gz"),
        dtype={"code": str, "other_code": str},
        float_precision="round_trip",
    )


def enrich(e, m):
    j = m.codes.get_indexer(e.other_code)
    known = j >= 0
    t = e.t.values
    e["other_intraday"] = np.where(known, m.c[t + 1, j] / m.o[t + 1, j] - 1, np.nan)
    e["gap_diff"] = e.overnight - e.other_overnight
    e["intra_diff"] = e.nextDay - e.other_intraday
    e["vs_gross"] = e.net - e.other_gross
    e["vs_net"] = e.net - e.other_net
    e["oneDay"] = (pd.to_datetime(e.buy) - pd.to_datetime(e.day)).dt.days == 1
    return e


def all_events(m, e):
    z = read("selection")
    t = z.t.to_numpy()
    j = z.j.to_numpy()
    z["net"] = m.legs(t, j, t + 11)[1]
    z["inside"] = z.id.isin(e.id)
    z["industryKnown"] = m.ind[t, j] >= 0
    z["V"] = z.id.map(e.set_index("id").V)
    v, s = base.raw_tape(m)
    for day, g in z[~z.inside].groupby("t"):
        z.loc[g.index, "V"] = base.pattern(m, v, s, day, g.j.to_numpy())[1]
    for k in "HF":
        z[k] = z.kind == k
        z[k + "Q"] = z[k] & (
            (z.hvolume >= z.hmed * 2) if k == "H" else (z.avolume >= z.amed * 2)
        )
        z[k + "V"] = z[k] & z.V.astype(bool)
    assert z.V.notna().all()
    np.testing.assert_allclose(z.set_index("id").loc[e.id, "net"], e.net)
    csv(z[~z.inside], "missing")
    return z


def daily(x):
    return x.groupby("day").mean(numeric_only=True)


def gap(x, m):
    d = daily(x).gap_diff.dropna()
    d.index = pd.to_datetime(d.index)
    return base.boot(d, pd.Series(1.0, index=d.index), m.days, 10)


def cases(x, raw, m):
    top = x.code.value_counts().sort_index().idxmax()
    g = daily(x)
    both = x.dropna(subset=["other_net"])
    pairs = daily(both)
    good = both[both.clean]
    dates = both[both.oneDay]
    allStats = {}
    for label, w in [
        ("excluded", raw[~raw.inside]),
        ("all", raw),
        ("haitong", raw[raw.code == "600837"]),
        ("standard", x),
        ("clean", x[x.clean]),
        ("other", x[x.code != top]),
    ]:
        y = daily(w)
        allStats[label] = {"n": len(w), "days": len(y), "net": base.avg(y.net)}
    return {
        "topCode": top,
        "topCount": int(x.code.eq(top).sum()),
        "scenarios": allStats,
        "drop10": g.net.sort_values().iloc[:-10].mean(),
        "gap": gap(both, m),
        "cleanGap": gap(good, m),
        "oneDayGap": gap(dates, m),
        "matchN": len(both),
        "matchDays": len(pairs),
        "match": {
            col: float(pairs[col].mean())
            for col in [
                "araw",
                "other_araw",
                "gap_diff",
                "intra_diff",
                "vs_gross",
                "vs_net",
            ]
        },
        "clock": {
            col: float(g[col].mean())
            for col in [
                "araw",
                "hraw",
                "overnight",
                "nextDay",
                "gross",
                "net",
                "late_net",
            ]
        },
    }


def main():
    m = lib.Market()
    assert m.days[-1] < lib.CUT
    e = enrich(read("events"), m)
    raw = all_events(m, e)
    orders = read("orders")
    curves = read("curves")
    results = json.loads((HERE / "results.json").read_text())["tests"]
    parts = []
    out = {}
    op, ref = [lib.l182.matrix(m, k) for k in ["open", "ref_close"]]
    for k in TESTS:
        x = e[e[k]].copy()
        b = orders[orders.rule == k]
        flow, fills = attribute(
            m, x, b, curves[curves.rule == k], results[k]["account"], op, ref
        )
        parts.append(fills.assign(rule=k))
        book = b.merge(
            x[["code", "buy", "day", "t"]], on=["code", "buy"], validate="one_to_one"
        )
        book["late"] = m.days.get_indexer(pd.to_datetime(book.sell)) > book.t + 11
        w = book.groupby("code").pnl.sum()
        y = book.groupby(book.day.str[:4]).pnl.sum()
        out[k] = cases(x.dropna(subset=base.REFS), raw[raw[k]], m)
        out[k].update(
            flow=flow,
            delayed={
                "n": int(book.late.sum()),
                "pnl": book.loc[book.late, "pnl"].sum(),
            },
            yearPnl=y.to_dict(),
            bestYear=y.idxmax(),
            withoutYear=y.sum() - y.max(),
            bestStock=w.idxmax(),
            withoutStock=w.sum() - w.max(),
            without10=w.sum() - book.pnl.nlargest(10).sum(),
        )
    csv(pd.concat(parts, ignore_index=True), "fills")
    (HERE / "explain.json").write_text(
        json.dumps(out, indent=2, allow_nan=False, default=float) + "\n"
    )


if __name__ == "__main__":
    main()
