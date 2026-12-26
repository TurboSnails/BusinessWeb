"""Measure common positions, order conflicts and paired calendar-month increments."""

from math import ceil

import numpy as np
import pandas as pd

from book223 import OLD, ROOT, read, table, write


def data():
    orders = pd.read_csv(
        ROOT / "orders.csv.gz", dtype={"code": str}, float_precision="round_trip"
    )
    daily = pd.read_csv(ROOT / "daily.csv.gz", float_precision="round_trip")
    return orders, daily


def quotes():
    raw = {}
    for name in ("quotes.json.gz", "later_quotes.json.gz"):
        for k, rows in read(OLD / name).items():
            q = raw.setdefault(k, {})
            for d, o, c, v in rows:
                if min(o, c, v) > 0:
                    assert d not in q or q[d] == (o, c)
                    q[d] = (o, c)
    return raw


def expand(t, ds, q):
    index = {d: i for i, d in enumerate(ds)}
    rows = []
    for r in t.query("status=='fill'").itertuples():
        a, b = index[r.entry], index[r.end]
        last = r.buy
        total = 0
        for i in range(a, b):
            d = ds[i]
            o, c = q[r.code].get(d, (last, last))
            sell = q[r.code].get(ds[i + 1], (c, c))[0]
            fees = 0.0015 * ((o if i == a else 0) + (sell if i + 1 == b else 0))
            pnl = r.qty * (sell - o - fees)
            total += pnl
            rows.append(
                {
                    "code": r.code,
                    "day": d,
                    "following": ds[i + 1],
                    "qty": int(r.qty),
                    "open": o,
                    "close": c,
                    "out": sell,
                    "pnl": pnl,
                    "fees": fees * r.qty,
                }
            )
            last = c
        assert abs(total - r.pnl) < 1e-6
    f = pd.DataFrame(rows).set_index(["code", "day"])
    assert f.index.is_unique
    return f


def overlap(t, d):
    q = quotes()
    legs = {}
    paths = {}
    for leg in "NM":
        key = "all_15_" + leg
        a = d[d.book == key].set_index("day")
        f = t[t.book == key]
        legs[leg] = expand(f, list(a.index), q)
        paths[leg] = a
    x = legs["N"].join(legs["M"], how="inner", lsuffix="_N", rsuffix="_M")
    for col in ["open", "close", "out", "following"]:
        assert (x[col + "_N"] == x[col + "_M"]).all()
    x["shared_qty"] = x[["qty_N", "qty_M"]].min(axis=1)
    x["common_gross"] = x.shared_qty * (x.out_N - x.open_N)
    table("shared.csv.gz", x.reset_index())
    summary = {
        "overlap_days": len(x),
        "overlap_codes": x.index.get_level_values(0).nunique(),
        "overlap_dates": x.index.get_level_values(1).nunique(),
        "common_gross": x.common_gross.sum(),
    }
    for k in "NM":
        a = legs[k]
        summary[k] = {
            "bond_days": len(a),
            "shared_net": x["pnl_" + k].sum(),
            "rest_net": a.pnl.sum() - x["pnl_" + k].sum(),
            "fraction": x["pnl_" + k].sum() / a.pnl.sum(),
        }
    filled = t[(t.book.isin(["all_15_N", "all_15_M"])) & (t.status == "fill")]
    pairs = filled[filled.leg == "N"].merge(
        filled[filled.leg == "M"],
        on="code",
        suffixes=("_N", "_M"),
        validate="one_to_one",
    )
    same = (pairs.entry_N == pairs.end_M) | (pairs.entry_M == pairs.end_N)
    summary.update(
        pairs=len(pairs),
        touch=same.sum(),
        apart=len(pairs) - same.sum() - summary["overlap_codes"],
    )
    v = pd.DataFrame({k: p.nav for k, p in paths.items()})
    y = v.diff().fillna(v.iloc[0] - 1e6)
    both = pd.DataFrame(
        {k: (p.value > 0) | (p.value.shift(1) > 0) for k, p in paths.items()}
    ).all(axis=1)
    summary.update(
        day_corr=y.N.corr(y.M),
        month_corr=y.groupby(y.index.str[:7]).sum().corr().iloc[0, 1],
        active=both.sum(),
        active_corr=y.N[both].corr(y.M[both]),
        both_loss=((y.N < 0) & (y.M < 0) & both).sum(),
    )
    return summary


def changes(t):
    keys = ["code", "entry", "leg"]
    cols = keys + ["status", "qty", "pnl"]
    solo = t[t.book.isin(["all_15_N", "all_15_M"])][cols]
    shared = t[t.book == "all_15_NM"][cols]
    x = solo.merge(shared, on=keys, suffixes=("_solo", "_joint"), validate="one_to_one")
    assert len(x) == len(solo) == len(shared)
    x["delta"] = x.pnl_joint.fillna(0) - x.pnl_solo.fillna(0)
    table("conflicts.csv", x[x.status_solo != x.status_joint])
    res = {}
    for k, z in x.groupby("leg"):
        res[k] = {}
        for (a, b), v in z.groupby(["status_solo", "status_joint"]):
            if "fill" in (a, b):
                res[k][a + "-" + b] = {
                    "n": len(v),
                    "solo": v.pnl_solo.sum(),
                    "joint": v.pnl_joint.sum(),
                    "delta": v.delta.sum(),
                }
    return res


def bootstrap(v, ix):
    draws = v[ix].mean(axis=1)
    return {
        "total": v.sum(),
        "mean": v.mean(),
        "interval": np.quantile(draws, [0.025, 0.975]).tolist(),
        "positive": (v > 1e-6).sum(),
        "negative": (v < -1e-6).sum(),
        "trim5": np.sort(v)[:-5].sum(),
    }


def differences(t, d):
    out = {}
    panels = []
    for label in ("all", "recent"):
        ds = d[d.book == label + "_15_N"].day
        months = ds.str[:7].unique()
        n = len(months)
        starts = np.random.default_rng(223).integers(n, size=(9999, ceil(n / 3)))
        ix = ((starts[:, :, None] + np.arange(3)) % n).reshape(9999, -1)[:, :n]
        for bp in (15, 30, 50):
            prefix = f"{label}_{bp}_"
            frame = pd.DataFrame(index=months)
            frame.index.name = "month"
            for leg in ("N", "M", "NM", "MN"):
                rows = t[(t.book == prefix + leg) & (t.status == "fill")]
                f = (
                    rows.groupby(rows.entry.str[:7])[["pnl", "benchmark"]]
                    .sum()
                    .reindex(months, fill_value=0)
                )
                frame[leg] = f.pnl
                frame[leg + "_ex"] = f.pnl - f.benchmark
                out[prefix + leg] = {
                    s or "raw": bootstrap(frame[leg + s].to_numpy(), ix)
                    for s in ("", "_ex")
                }
            panels.append(frame.reset_index().assign(period=label, bp=bp))
            for joint in ("NM", "MN"):
                for leg in "NM":
                    out[prefix + joint + "-" + leg] = {
                        s or "raw": bootstrap(
                            (frame[joint + s] - frame[leg + s]).to_numpy(), ix
                        )
                        for s in ("", "_ex")
                    }
    table("months.csv", pd.concat(panels))
    return out


def main():
    t, d = data()
    out = {
        "shared": overlap(t, d),
        "allocation": changes(t),
        "months": differences(t, d),
    }
    write("comparison.json", out)
    print(out["shared"], out["allocation"])
    for k in (
        "all_15_NM",
        "all_15_NM-N",
        "all_15_NM-M",
        "recent_15_NM-M",
        "all_50_NM-M",
    ):
        print(k, out["months"][k])


if __name__ == "__main__":
    main()
