"""Post-result checks. Pool attrition, implied total capital, incremental controls."""

import json

import numpy as np
import pandas as pd
from audit359 import store
from study359 import DATES, HERE, assemble, fit, funds, read, sample


def universe():
    gone = set(read("delisted.csv").code)
    cutoff = min(store.lockbox_start("cn"), pd.Timestamp("2023-11-01"))
    data = pd.read_parquet(
        store.market_dir("cn") / "prices.parquet",
        columns=[
            "date",
            "code",
            "total_shares",
            "volume",
            "open",
            "open_adj",
            "close_adj",
            "close",
            "amount",
            "mcap_float",
            "is_suspended",
            "industry",
            "is_st",
        ],
        filters=[("date", ">=", pd.Timestamp("2008-01-01")), ("date", "<", cutoff)],
    )
    assert data.date.max() < cutoff
    dates = pd.DatetimeIndex(data.date.unique()).sort_values()
    indexes = dates.searchsorted(pd.to_datetime(DATES), side="right") - 1
    data = data.sort_values(["date", "code"])
    data["history"] = data.close_adj.gt(0).groupby(data.code).cumsum()
    data = data[
        data.date.isin(dates[(indexes[:, None] + np.arange(-20, 1)).ravel()])
    ].copy()
    data["sign"] = np.sign(data.close - data.open)
    data["live"] = (
        ~data.is_suspended.fillna(True)
        & data.volume.gt(0)
        & data.open_adj.gt(0)
        & data.close_adj.gt(0)
    )
    data["dir"] = data.sign.where(data.live)
    data = data.set_index("date").sort_index()
    stages = {}
    source = []
    expected = read("trades.csv.gz")
    for t, period in zip(indexes, DATES, strict=True):
        w = data.loc[dates[t - 20] : dates[t]]
        d = data.loc[dates[t]].set_index("code").copy()
        source.append(d.total_shares.rename(period))
        if period == DATES[0]:
            continue
        d["adv"] = (
            w[w.index < dates[t]]
            .groupby("code")
            .amount.agg(lambda z: z.median() if z.count() >= 10 else np.nan)
        )
        d["momentum"] = data.loc[dates[t - 20]].set_index("code").close_adj
        k = w[w.index >= dates[t - 10]].pivot(columns="code", values="dir")
        shape = (
            k.notna().all()
            & (k.iloc[1:].gt(0).sum() >= 3)
            & (k.iloc[1:].lt(0).sum() >= 3)
        )
        code = d.index.str.startswith(("00", "30", "60", "68"))
        live = d.live & ~d.is_st.fillna(False)
        eligible = live & (d.adv >= 3e6) & (d.mcap_float > 0) & (d.history >= 120)
        cutoff_cap = d.mcap_float[eligible].quantile(0.3)
        subset = pd.Series(True, index=d.index)
        for label, flag in [
            ("code", code),
            ("live", live),
            ("liquid", eligible),
            ("size", d.mcap_float >= cutoff_cap),
            ("momentum", d.momentum > 0),
            ("industry", d.industry.notna()),
            ("shape", shape.reindex(d.index, fill_value=False)),
        ]:
            subset &= flag
            stages.setdefault(label, []).extend(d.index[subset])
        assert set(d.index[subset]) == set(
            expected.loc[expected.period == period, "code"]
        ), period
    groups = {
        k: {
            "rows": len(v),
            "codes": len(set(v)),
            "delisted": len(gone.intersection(v)),
            "delistedRows": sum(code in gone for code in v),
        }
        for k, v in stages.items()
    }
    return pd.concat(source, axis=1), groups


def sequence(x):
    y = x.increase.to_numpy(float)
    z = [x.hit.astype(float).to_numpy(), np.ones(len(x))]

    def reg():
        return float((np.linalg.lstsq(np.column_stack(z), y, rcond=None)[0])[0])

    stages = [reg()]
    z.append(pd.get_dummies(x.industry, drop_first=True, dtype=float).to_numpy())
    stages.append(reg())
    for cols in [["cap", "astake"], ["early"], ["recent"]]:
        z.append(x[cols].rank(pct=True).to_numpy())
        stages.append(reg())
    z.append(x[["pos", "neg"]].to_numpy(float))
    stages.append(reg())
    assert abs(stages[-1] - fit(x)["increase"]) < 1e-9
    return stages


def main():
    share, groups = universe()
    print(groups, flush=True)
    panel, _ = assemble()
    raw, _ = funds()
    rows = []
    errors = []
    for i, key in enumerate(DATES):
        z = raw[(raw.period == key) & raw.ok].set_index("code")
        actual = share[key].reindex(z.index)
        ok = actual > 0
        errors.extend((100 * z.shares / actual - z.stake).abs()[ok].tolist())
        if not i:
            continue
        a = sample(panel[panel.period == key], "current")
        start = a.code.map(share[DATES[i - 1]])
        end = a.code.map(share[key])
        b = a[(start > 0) & (end > 0)].copy()
        b["astake"] = 100 * b.ashares / start.loc[b.index]
        b["bstake"] = 100 * b.bshares / end.loc[b.index]
        b["increase"] = 100.0 * (b.bstake > b.astake)
        rows.append(
            {
                "date": key,
                "steps": sequence(a),
                "n": len(b),
                "adjusted": fit(b)["increase"],
                "flips": int((a.loc[b.index, "increase"] != b.increase).sum()),
            }
        )
    out = {
        "groups": groups,
        "compared": len(errors),
        "within": sum(v <= 0.01 for v in errors),
        "maxError": max(errors),
        "series": rows,
        "steps": np.mean([r["steps"] for r in rows], axis=0).tolist(),
        "adjusted": float(np.mean([r["adjusted"] for r in rows])),
        "flips": sum(r["flips"] for r in rows),
        "n": sum(r["n"] for r in rows),
    }
    (HERE / "check.json").write_text(json.dumps(out, indent=2) + "\n")
    print({k: v for k, v in out.items() if k not in ("groups", "series")})


if __name__ == "__main__":
    main()
