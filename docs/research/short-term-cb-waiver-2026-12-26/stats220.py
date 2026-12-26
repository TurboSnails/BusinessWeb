"""Retain original event denominators and calendar for R5 accounting."""

import json

import numpy as np
import pandas as pd

from waiver220 import FIELDS, HERE

# isort: split
from stats209 import DATES


def load(which):
    return pd.read_csv(
        HERE / (which + ".csv.gz"),
        dtype={"id": str, "code": str, "symbol": str, "target": str},
        float_precision="round_trip",
    )


def interval(s):
    n = len(DATES)
    v = s.reindex(DATES)
    assert len(s) == v.count() and len(s) > 0
    idx = np.random.default_rng(220).integers(n, size=(9999, (n + 20) // 21))
    width = np.full(idx.shape[1], 21)
    width[-1] = n - 21 * (len(width) - 1)

    def total(x):
        cs = np.r_[0, np.cumsum(np.r_[x, x[:21]])]
        return (cs[idx + width] - cs[idx]).sum(axis=1)

    den = total(v.notna().to_numpy(float))
    return np.quantile(
        total(v.fillna(0).to_numpy())[den > 0] / den[den > 0], [0.025, 0.975]
    ).tolist()


def compare(x):
    sizes = x.groupby("id").size()
    assert len(sizes) == 843 and (sizes == 6).all()
    x = x.copy()
    x["pre_change"] = x.premium_1 - x.premium_0
    x["post_change"] = x.premium_4 - x.premium_1
    f = x[x.role == "T"].set_index("id")[["entry", "code", "state"]].copy()
    g = x.groupby("id")
    f["group"] = g.state.agg(
        lambda a: next(
            (
                reason
                for reason in ["missing", "limit", "delayed", "bad_close"]
                if reason in set(a)
            ),
            "ok",
        )
    )
    for col in ["stable", "inside"]:
        f[col] = x[col].eq(True).groupby(x.id).sum() == 6
    f["opening"] = g.whole_stock.count() == 6
    f["fitted"] = g.residual.count() == 6
    keys = [
        "gross",
        "net",
        "fee",
        "jump",
        *FIELDS,
        "early",
        "early_parity",
        "early_rerating",
        "pre_change",
        "post_change",
        "residual",
        "interaction",
        *[
            c + "_" + v
            for c in ("before", "first", "middle", "final", "whole")
            for v in ("stock", "revalue")
        ],
    ]
    t = x[x.role == "T"].set_index("id")[keys]
    p = x[x.role == "B"].groupby("id")[keys]
    b = p.mean().where(p.count() == 5)
    delta = t - b
    f = pd.concat([f, t.add_prefix("T_"), b.add_prefix("B_"), delta], axis=1)
    f["excess"] = f.T_net - f.B_gross
    f["weight"] = 1 / (f.entry.nunique() * f.groupby("entry").entry.transform("size"))
    f["contribution"] = f.weight * f.excess
    return f.reset_index()


def summarize(f, keys):
    assert len(f) and not f[keys].isna().any().any()
    z = f.groupby("entry")[keys].mean()
    return {
        "n": len(f),
        "days": len(z),
        "codes": f.code.nunique(),
        **z.mean().to_dict(),
    }


def main():
    x = load("legs")
    f = compare(x)
    f.to_csv(
        HERE / "pairs.csv.gz", index=False, compression={"method": "gzip", "mtime": 0}
    )
    basic = ["T_net", "B_gross", "B_net", "excess", "net", "T_gross"]
    parts = [
        "jump",
        *FIELDS,
        "T_fee",
        "early",
        "early_parity",
        "early_rerating",
        "pre_change",
        "post_change",
    ]
    keys = (
        basic
        + parts
        + [side + "_" + k for side in ("T", "B") for k in parts if k != "T_fee"]
    )
    o = [
        "before_stock",
        "before_revalue",
        "first_stock",
        "first_revalue",
        "middle_stock",
        "middle_revalue",
        "final_stock",
        "final_revalue",
        "whole_stock",
        "whole_revalue",
        "interaction",
    ]
    ok = f[f.group == "ok"]
    top = f.groupby("entry").excess.mean().nlargest(10).index
    first = f.sort_values(["entry", "id"]).drop_duplicates("code")
    g = {
        "complete": ok,
        "pre": ok[ok.entry < "2024"],
        "post": ok[ok.entry >= "2024"],
        "stable": ok[ok.stable],
        "trim": ok[~ok.entry.isin(top)],
        "first": first[first.group == "ok"],
    }
    data = {
        "all": summarize(f, basic),
        "groups": {k: summarize(y, keys) for k, y in g.items() if len(y)},
        "coverage": {},
        "intervals": {},
        "yearly": {},
    }
    for k, a in f.groupby("group"):
        data["coverage"][k] = {
            "n": len(a),
            "weight": a.weight.sum(),
            "contrib": a.contribution.sum(),
        }
    assert abs(f.contribution.sum() - data["all"]["excess"]) < 1e-12
    data["by_code"] = ok.groupby("code")[keys].mean().mean().to_dict()
    for year, y in ok.groupby(ok.entry.str[:4]):
        data["yearly"][year] = summarize(y, keys)
    for k in ["excess", *FIELDS, "early_rerating", "post_change", "T_rerating"]:
        data["intervals"][k] = interval(ok.groupby("entry")[k].mean())
    op = ok[ok.opening]
    data["opening"] = summarize(
        op, keys + o + [side + "_" + k for side in ("T", "B") for k in o]
    )
    for k in ["whole_stock", "whole_revalue", "before_revalue"]:
        data["intervals"][k] = interval(op.groupby("entry")[k].mean())
    for k, y in [
        ("fitted", ok[ok.fitted]),
        ("inside", ok[ok.inside]),
        ("stable_fit", ok[ok.fitted & ok.stable]),
    ]:
        if len(y):
            data[k] = summarize(y, keys + ["residual", "T_residual", "B_residual"])
            data["intervals"][k] = interval(y.groupby("entry").residual.mean())
    cash = load("cash")

    def account(z):
        return {
            "n": len(z),
            **z[[*FIELDS, "fee", "pnl", "carry", "other"]].sum().to_dict(),
        }

    data["cash"] = {
        "all": account(cash),
        "trim": account(
            cash[~cash.entry.isin(cash.groupby("entry").pnl.sum().nlargest(20).index)]
        ),
        **{year: account(y) for year, y in cash.groupby(cash.entry.str[:4])},
    }
    assert np.allclose(ok[FIELDS].sum(axis=1) + ok.T_fee, ok.excess, atol=1e-12, rtol=0)
    assert np.allclose(
        op.whole_stock + op.whole_revalue + op.T_fee, op.excess, atol=1e-12, rtol=0
    )
    (HERE / "results.json").write_text(
        json.dumps(data, indent=2, allow_nan=False, default=float) + "\n"
    )
    print(data["coverage"])
    for k, y in {
        **data["groups"],
        **{k: data[k] for k in ["opening", "fitted", "inside"]},
    }.items():
        print(
            k,
            y["n"],
            y["days"],
            {
                h: round(100 * y[h], 4)
                for h in [
                    "excess",
                    *FIELDS,
                    "early_rerating",
                    "whole_stock",
                    "whole_revalue",
                    "residual",
                ]
                if h in y
            },
        )
    print({k: [round(v * 100, 3) for v in y] for k, y in data["intervals"].items()})


if __name__ == "__main__":
    main()
