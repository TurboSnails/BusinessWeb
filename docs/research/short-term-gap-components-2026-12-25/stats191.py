"""Decompose the existing A-C contrasts using *identical* events and date weights."""

import json

import numpy as np
import pandas as pd

from components191 import HERE, NAMES, OLD, original

# isort: split
from scan import boot

COLS = ["net0", "stress0", "net1"]


def publication(v):
    f = v.assign(on_time=v.record.isin(["early", "between"])).groupby(["t", "j"]).on_time
    return pd.DataFrame({"B": f.any(), "S": f.all()})


def decompose(z, key):
    values = pd.DataFrame({"A": z[key], "M": z["mid_" + key], "C": z["ctrl_" + key]})
    values["A_M"] = values.A - values.M
    values["M_C"] = values.M - values.C
    values["A_C"] = values.A - values.C
    assert np.allclose(values.A_M + values.M_C, values.A_C, rtol=0, atol=1e-12)
    return values


def measure(z, cal, orders):
    daily = {k: decompose(z, k).groupby(z.day).mean() for k in COLS}
    data = daily["net0"]
    trim = data.drop(data.A_C.nlargest(10).index)
    out = {
        "n": len(z),
        "days": len(data),
        "count_by_year": data.groupby(data.index.year).size().to_dict(),
        "avgs": {k: d.mean().to_dict() for k, d in daily.items()},
        "without_top": trim.mean().to_dict(),
        "pre": data[data.index.year < 2017].mean().to_dict(),
        "post": data[data.index.year >= 2017].mean().to_dict(),
        "annual": data.groupby(data.index.year).mean().to_dict(),
        "balance": z.groupby("day")[[prefix + m for prefix in ("", "mid_", "ctrl_") for m in NAMES]]
        .mean()
        .mean()
        .to_dict(),
    }
    out["evidence"] = {}
    for name in ("A_M", "M_C", "A_C"):
        out["evidence"][name] = boot(data[name], pd.Series(1.0, index=data.index), cal, 10)
    matched = orders.join(decompose(z, "net0"), on="key", how="inner", validate="1:1")
    out["account"] = {
        "n": len(matched),
        "cost": matched.cost.sum(),
        "closed_pnl": matched.pnl.sum(),
        "pnl_at_original_cost": matched[["A", "M", "C", "A_M", "M_C", "A_C"]]
        .mul(matched.cost, axis=0)
        .sum()
        .to_dict(),
    }
    return out


def main():
    x = original()
    x["day"] = pd.to_datetime(x.day)
    u = pd.read_csv(HERE / "pairs.csv.gz", dtype={"code": str}, float_precision="round_trip")
    cal = pd.DatetimeIndex(json.loads((HERE / "days.json").read_text()))
    time = pd.read_csv(HERE / "timing.csv", dtype={"code": str})
    flags = publication(time)
    orders = pd.read_csv(OLD / "orders.csv", dtype={"code": str})
    assert len(orders) == 847 and orders.key.is_unique
    assert (x.loc[orders.key, "code"].to_numpy() == orders.code.to_numpy()).all()
    result = {"timing": time.record.value_counts().to_dict(), "unique_controls": len(flags)}
    for kind in ["S", "B"]:
        for dated in [False, True]:
            name = kind + ("_dated" if dated else "")
            f = u[u.kind == kind].join(flags[kind].rename("ontime"), on=["t", "j"])
            assert f.ontime.notna().all()
            if dated:
                f = f[f.ontime & x.dated.to_numpy()[f.key]]
            mapping = f.groupby("key")[COLS + NAMES].mean().add_prefix("mid_")
            z = x.join(mapping, how="inner")
            initial = len(z)
            z = z[z.n > 0]
            f = f[f.key.isin(z.index)]
            summary = measure(z, cal, orders)
            summary.update(
                before_C=initial,
                slots=len(f),
                unique=len(f.drop_duplicates(["t", "j"])),
                status=f.status0.value_counts().to_dict(),
                matched_counts=f.groupby("key").size().value_counts().to_dict(),
            )
            result[name] = summary
            print(name, summary["n"], summary["days"], summary["avgs"]["net0"], flush=True)
    (HERE / "results.json").write_text(
        json.dumps(result, ensure_ascii=False, indent=2, allow_nan=False) + "\n"
    )


if __name__ == "__main__":
    main()
