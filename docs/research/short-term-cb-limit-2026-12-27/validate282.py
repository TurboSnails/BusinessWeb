"""Independent signal enumeration from the underlying rows, plus price and inference checks."""

import hashlib
import json
import sys

import numpy as np
import pandas as pd

from limit282 import DAYS, DS, HERE, IX, STOCK, market, write
from stats282 import load


def verify_stocks(f, q, em, info):
    a = pd.read_parquet(
        STOCK,
        filters=[
            ("date", ">=", pd.Timestamp("2018-01-01")),
            ("date", "<", pd.Timestamp("2023-11-01")),
            (
                "code",
                "in",
                sorted({z["stock"] for z in info.values() if z["listed"] <= DAYS[-1]}),
            ),
        ],
        columns=[
            "code",
            "date",
            "close",
            "open",
            "ref_close",
            "is_st",
            "is_suspended",
            "volume",
            "limit_up",
            "no_limit_inferred",
            "limit_ratio",
        ],
    )
    assert a.date.max() < pd.Timestamp("2023-11-01")
    a = a[
        (a.volume > 0)
        & (a.close > 0)
        & (a.open > 0)
        & (a.ref_close > 0)
        & (~a.is_suspended)
    ].copy()
    a["label"] = a.date.dt.strftime("%Y-%m-%d")
    clean = a[~a.is_st]
    live = set(zip(clean.code, clean.label, strict=True))
    issues = {}
    for k, t in info.items():
        if k in q and k[:2] in ["11", "12"] and t["size"] and t["size"] > 0:
            issues.setdefault(t["stock"], []).append(k)
    picked = []
    dayset = set(DAYS)
    for r in clean[
        clean.limit_up.eq(True) & (~clean.no_limit_inferred) & clean.limit_ratio.notna()
    ].itertuples():
        s = r.label
        if s not in IX:
            continue
        i = IX[s] + 1
        d = DS[i]
        b = DS[i - 2]
        if d not in dayset or (r.code, b) not in live:
            continue
        for k in issues.get(r.code, []):
            z = info[k]
            start = DS[i - 21]
            if (
                start < z["listed"]
                or start not in q[k]
                or (z["notice"] and z["notice"] <= s)
            ):
                continue
            if any(
                t not in q[k]
                or t not in em[k]
                or abs(q[k][t][1] - em[k][t][0]) > 0.005 * em[k][t][0]
                for t in [b, s]
            ):
                continue
            p1, p2 = [round(em[k][t][0] * 10000 / em[k][t][1]) for t in [b, s]]
            picked.append((d, k, "E" if p2 > p1 else "L"))
    assert sorted(picked) == sorted(zip(f.day, f.code, f.group, strict=True))
    r = f.merge(
        a,
        left_on=["day", "stock"],
        right_on=["label", "code"],
        how="left",
        validate="many_to_one",
    )
    np.testing.assert_allclose(
        r.equity_gap, r.open / r.ref_close - 1, atol=1e-12, equal_nan=True
    )
    return hashlib.sha256(json.dumps(sorted(picked)).encode()).hexdigest()


def calc(quotes, i, leg):
    prev = quotes[DS[i - 1]][1]
    if DS[i] not in quotes:
        return 0.0, 0.0
    op = quotes[DS[i]][0]
    if round(op * 1000) * 100 > round(prev * 1000) * 105:
        return 0.0, 0.0
    if DS[i] >= "2022-08-01" and op >= round(prev * 1.2 + 1e-9, 3):
        return 0.0, 0.0
    for j in range(i, i + 12):
        if DS[j] not in quotes:
            continue
        o, c, _ = quotes[DS[j]]
        sell = c if leg == "C" else o
        if (leg == "C" or i != j) and (
            DS[j] < "2022-08-01" or sell > round(prev * 0.8 + 1e-9, 3)
        ):
            return (sell - op) / op, (sell * 0.9985 - op * 1.0015) / (op * 1.0015)
        prev = c
    return -1.0, -1.0


def validate():
    f = load()
    z = f[f.leg == "C"]
    info, q, em, _ = market()
    result = json.loads((HERE / "results.json").read_text())
    stats = {}
    for r in f.itertuples():
        i = IX[r.day]
        g, n = calc(q[r.code], i, r.leg)
        controls = r.peers.split(",")
        assert len(set(controls)) == 5 and all(
            p[:2] == r.code[:2] and info[p]["stock"] != r.stock for p in controls
        )
        diff = n - sum(calc(q[p], i, r.leg)[0] for p in controls) / 5
        assert (
            abs(n - r.net) < 1e-10
            and abs(g - r.gross) < 1e-10
            and abs(diff - r.main_diff) < 1e-10
        )
    for k, t in result["tests"].items():
        rows = f[(f.leg == k[1]) & ((f.group == k[0]) | (k[0] == "A"))]
        vals = rows.groupby("day")[["net", "main_diff"]].mean().reindex(DAYS).fillna(0)
        np.testing.assert_allclose(vals.sum().values / t["days"], t["main"])
        for i, col in enumerate(vals.values.T):
            sigma = np.linalg.norm(
                np.convolve(col - col.mean(), np.ones(21))
            ) / np.sqrt(21)
            assert abs(col.sum() / sigma - t["t"][i]) < 1e-10
    pred = pd.read_csv(HERE / "predictions.csv.gz", dtype={"code": str})
    special = []
    for (target, quarter), w in pred.groupby(
        ["target", pd.to_datetime(pred.day).dt.to_period("Q")]
    ):
        a = z[z[target].notna()].copy()
        a["lp"] = np.log(a.parity)
        a["lr"] = np.log(10000 + a.prev_premium)
        tr = a[a.day < str(quarter.start_time.date())]
        te = a[pd.to_datetime(a.day).dt.to_period("Q") == quarter]
        assert (
            tr.day.max() == w.trained_through.iat[0]
            and len(tr) == w.ntrain.iat[0]
            and len(te) == len(w)
        )
        assert te.code.tolist() == w.code.tolist() and te.day.tolist() == w.day.tolist()
        cols = ["one", "repeat", "limit", "width", "logvol", "lp", "lr"]
        for name, features in [("base", cols), ("plus", cols + ["change"])]:
            train = tr[features].values.astype(float)
            test = te[features].values.astype(float)
            coef = np.linalg.pinv(train - train.mean(0)) @ (
                tr[target].values - tr[target].mean()
            )
            y = tr[target].mean() + (test - train.mean(0)) @ coef
            # Historical training had no 20% limit before 2020Q3. A centered fit
            # suppresses the constant feature, unlike min-norm OLS with an explicit intercept.
            shared = te.limit.isin(tr.limit.unique()).values
            np.testing.assert_allclose(y[shared], w[name].values[shared], atol=1e-9)
            if not shared.all():
                assert str(quarter) == "2020Q3" and not tr.limit.eq(0.2).any()
                special.append(
                    {
                        "target": target,
                        "method": name,
                        "n": int((~shared).sum()),
                        "max_abs_diff": float(abs(y - w[name]).max()),
                    }
                )
            # Verify all predictions using the same coordinate system, an SVD pseudoinverse.
            unscaled = train.copy()
            future = test.copy()
            unscaled[:, 6] -= np.log(10000)
            future[:, 6] -= np.log(10000)
            coef = (
                np.linalg.pinv(
                    np.column_stack([np.ones(len(train)), unscaled]), rcond=1e-12
                )
                @ tr[target].values
            )
            np.testing.assert_allclose(coef[0] + future @ coef[1:], w[name], atol=1e-9)
    stats["constant_feature"] = special
    stats["without_new_board"] = {}
    for key, g in pred.groupby("target"):
        excluded = z.loc[(z.limit == 0.2) & (z.day < "2020-10"), ["day", "code"]]
        r = g.merge(excluded, how="left", indicator=True)
        r = r[r["_merge"] == "left_only"]
        stats["without_new_board"][key] = float(
            1 - ((r.plus - r.actual) ** 2).sum() / ((r.base - r.actual) ** 2).sum()
        )
    stats.update(
        checked_outcomes=len(f),
        checked_predictions=2 * len(pred),
        price_reconciliation_gt_50bp=int(
            (abs(np.log1p(z.cb_ret) - np.log1p(z.stock_ret) - z.change) > 0.005).sum()
        ),
    )
    if "--stocks" in sys.argv:
        stats["stock_signal_sha256"] = verify_stocks(z, q, em, info)
        write(HERE / "validation.json", stats)
    print(stats)


if __name__ == "__main__":
    validate()
