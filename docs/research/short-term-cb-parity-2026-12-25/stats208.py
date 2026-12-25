"""Calendar-weighted summaries of L-208. No new trade selection or significance gate."""

import numpy as np
import pandas as pd

from parity208 import DIFF, HERE, PARTS, SRC, read, write


def table(name):
    return pd.read_csv(
        HERE / (name + ".csv"), dtype={"code": str}, float_precision="round_trip"
    )


def interval(s, months):
    y = s.reindex(months).to_numpy()
    assert np.isfinite(y).sum() == len(s)
    n = len(months)
    starts = np.random.default_rng(208).integers(n, size=(9999, (n + 2) // 3))
    ids = ((starts[:, :, None] + np.arange(3)) % n).reshape(len(starts), -1)[:, :n]
    vals = np.nanmean(y[ids], axis=1)
    assert np.isfinite(vals).all()
    return np.quantile(vals, [0.025, 0.975]).tolist()


def describe(z, months=None):
    if z.empty:
        return {"n": 0, "months": 0}
    cols = (
        DIFF
        + ["change"]
        + [p + f for f in [*PARTS, "premium_delta", "change"] for p in ["new_", "old_"]]
    )
    a = z.groupby("month")[cols].mean()
    out = {
        "n": len(z),
        "months": len(a),
        "means": a.mean().to_dict(),
        "positive": int(a.excess.gt(0).sum()),
    }
    if months:
        out["interval"] = {
            k: interval(a[k], months) for k in ["parity", "rerating", "excess"]
        }
    return out


def model_summary(z):
    cols = [
        "new_resid",
        "old_resid",
        "resid",
        "excess",
        "rerating",
        "parity",
        "fees",
        "first",
        "gap",
    ]
    x = z.dropna(subset=["resid"])
    if x.empty:
        return {"n": 0, "months": 0}
    a = x.groupby("month")[cols].mean()
    return {
        "n": len(x),
        "months": len(a),
        "means": a.mean().to_dict(),
        "positive": int(a.resid.gt(0).sum()),
    }


def summarize(x, calendar):
    g = x.groupby("month")[["gross", "net", "diff_a", "excess"]].mean()
    best = g.excess.nlargest(5).index
    good = x[x.complete]
    incl = x.excess.where(x.complete, 0).groupby(x.month).mean().mean()
    missing = x.excess.where(~x.complete, 0).groupby(x.month).mean().mean()
    assert abs(incl + missing - g.excess.mean()) < 1e-10
    periods = {
        "all": good,
        "stable": good[good.stable.eq(True)],
        "trim": good[~good.month.isin(best)],
        "early": good[good.month < "2024"],
        "later": good[good.month >= "2024"],
    }
    subs = {
        k: describe(z, calendar if k == "all" else None) for k, z in periods.items()
    }
    models = {k: model_summary(z) for k, z in periods.items()}
    models["inside"] = model_summary(good[good.in_range.eq(True)])
    annual = {y: model_summary(f) for y, f in good.groupby(good.month.str[:4])}
    return {
        "n": len(x),
        "calendar": len(calendar),
        "months": len(g),
        "positive": int(g.net.gt(0).sum()),
        "wins_b": int(g.excess.gt(0).sum()),
        "status": x.status.value_counts().to_dict(),
        "reason": x.reason.value_counts().to_dict(),
        "raw": g.mean().to_dict(),
        "best5": list(best),
        "complete_contrib": incl,
        "missing_contrib": missing,
        "segments": subs,
        "models": models,
        "annual": annual,
    }


def main():
    z = table("events")
    cash = table("cash")
    m = table("models")
    phases = {}
    summaries = []
    m["month"] = m.roll.str[:7]
    for flag, key in [(True, "before"), (False, "after")]:
        x = z[z.roll.lt("2020-03-06").eq(flag)]
        cal = m[m.roll.lt("2020-03-06").eq(flag)].copy()
        r = summarize(x, cal.month.tolist())
        phases[key] = r
        f = x.groupby("month")[["net", "diff_a", "excess"]].mean()
        count = x.groupby("month").size().rename("n")
        cc = x[x.complete].groupby("month")[DIFF[:-2] + ["resid"]].mean()
        sizes = (
            x.groupby("month")[["complete", "resid"]]
            .agg({"complete": "sum", "resid": "count"})
            .rename(columns={"resid": "n_model"})
        )
        a = cal.set_index("month")[["roll", "n_old", "fitted"]].join(
            [f, count, cc, sizes], how="left"
        )
        a["phase"] = key
        summaries.append(a)
        print(key, r["raw"], r["n"], r["months"], r["status"], r["missing_contrib"])
        print("decomposition", r["segments"]["all"])
        print("fit", r["models"]["all"])
        print(
            "annual",
            [
                (y, v.get("means", {}).get("resid"), v.get("months"))
                for y, v in r["annual"].items()
            ],
        )
    orig = read(SRC / "results.json")["M1P"]
    for k, want in [
        ("net", orig["net"]),
        ("diff_a", orig["A"]["diff"]),
        ("excess", orig["B"]["diff"]),
    ]:
        assert abs(want - phases["after"]["raw"][k]) < 1e-10
    assert abs(cash.pnl.sum() - orig["account"]["profit"]) < 1e-6
    cols = ["pnl", *PARTS, "fees", "other"]
    phases["cash"] = {
        "n": len(cash),
        "sums": cash[cols].sum().to_dict(),
        "by_year": cash.groupby(cash.month.str[:4])[cols].sum().to_dict(orient="index"),
    }
    pd.concat(summaries).to_csv(HERE / "monthly.csv")
    write(HERE / "results.json", phases)


if __name__ == "__main__":
    main()
