"""Trade evidence and quarter-by-quarter forecast comparison, kept separate."""

import json

import numpy as np
import pandas as pd

from limit282 import DAYS, HERE, RULES, m, saveframe, write


def load():
    return pd.read_csv(HERE / "events.csv.gz", dtype={"code": str, "stock": str})


def daily(z):
    return z.groupby("day")[
        [
            "net",
            "main_diff",
            "double",
            "double_diff",
            "later",
            "later_diff",
            "free",
            "free_diff",
        ]
    ].mean()


def hac(x):
    y = x - x.mean(0)
    v = (y * y).sum(0)
    for k in range(1, 21):
        v += 2 * (1 - k / 21) * (y[k:] * y[:-k]).sum(0)
    return x.sum(0) / np.sqrt(v)


def infer(x):
    n = len(x)
    starts = np.random.default_rng(282).integers(n, size=(19999, (n + 20) // 21))
    sums = np.concatenate([np.zeros((1, x.shape[1])), np.tile(x, (2, 1)).cumsum(0)])
    t = hac(x)
    chunk = (sums[21:] - sums[:-21])[starts[:, :-1]].sum(1)
    last = starts[:, -1]
    chunk += sums[last + (n - 1) % 21 + 1] - sums[last]
    p = ((chunk >= 2 * x.sum(0)).sum(0) + 1) / 20000
    return t, p


def holm(p):
    order = np.argsort(p)
    return np.minimum(
        1, np.maximum.accumulate(np.array(p)[order] * np.arange(len(p), 0, -1))
    )[np.argsort(order)]


def screen(s):
    return bool(
        s["n"] >= 150
        and s["days"] >= 100
        and s["filled"] / s["n"] >= 0.8
        and s["paired"] / s["n"] >= 0.95
        and s["lost"] == 0
        and min(s["main"]) >= 0.002
        and min(s["t"]) >= 3
        and s["holm"] <= 0.05
        and s["account"]["profit"] > 0
        and all(
            min(s[tag]) > 0
            for tag in ["pre", "post", "sh", "sz", "trim", "double", "later"]
        )
    )


def scores(f):
    selection = json.loads((HERE / "selection.json").read_text())
    tests = {}
    panels = []
    for key in RULES:
        z = f[(f.leg == key[1]) & ((key[0] == "A") | (f.group == key[0]))]
        d = daily(z)

        def avg(data):
            return daily(data).iloc[:, :2].mean().tolist()

        a = d.iloc[:, :2]
        panels.append(a.reindex(DAYS).fillna(0).values)
        tests[key] = dict(
            n=len(z),
            days=len(d),
            paired=int(z.peers.notna().sum()),
            filled=int((z.status == "filled").sum()),
            limit=int((z.status == "limit").sum()),
            delayed=int((z.delay > 0).sum()),
            lost=int((z.sell == 0).sum()),
            main=a.mean().tolist(),
            pre=avg(z[z.day < "2021"]),
            post=avg(z[z.day >= "2021"]),
            sh=avg(z[z.code.str.startswith("11")]),
            sz=avg(z[z.code.str.startswith("12")]),
            trim=np.sort(a.values, axis=0)[:-10].mean(0).tolist(),
            win=float((a.net > 0).mean()),
            before_rule=avg(z[z.day < m.CHANGE]),
            after_rule=avg(z[z.day >= m.CHANGE]),
            account=selection["accounts"][key],
            **{
                k: d[[k, k + "_diff"]].mean().tolist()
                for k in ["double", "free", "later"]
            },
        )
    t, p = infer(np.hstack(panels))
    adj = holm(p.reshape(-1, 2).max(1))
    for i, (key, s) in enumerate(tests.items()):
        s.update(
            t=t[2 * i : 2 * i + 2].tolist(),
            p=p[2 * i : 2 * i + 2].tolist(),
            holm=float(adj[i]),
        )
        s["observe"] = screen(s)
        print(
            key,
            s["n"],
            s["days"],
            np.round(np.array(s["main"]) * 100, 3),
            np.round(s["t"], 2),
            s["holm"],
            s["observe"],
        )
    return tests


def mechanism(z):
    keys = [
        "stock_ret",
        "cb_ret",
        "equity_gap",
        "cb_gap",
        "equity_day",
        "cb_day",
        "cb_next",
        "net",
    ]

    def means(data):
        return {
            "n": len(data),
            "means": data[keys].mean().to_dict(),
            "available": data[keys].count().to_dict(),
        }

    out = {}
    for group, x in z.groupby("group"):
        out[group] = {
            "all": means(x),
            "missed": means(x[x.status != "filled"]),
            "filled": means(x[x.status == "filled"]),
            "by_day": means(x.groupby("day")[keys].mean().reset_index()),
        }
    piv = z.groupby(["day", "group"])[keys].mean().unstack()
    delta = piv.xs("E", axis=1, level=1) - piv.xs("L", axis=1, level=1)
    out["same_day"] = {
        "n": delta.count().to_dict(),
        "avg": delta.mean().to_dict(),
        "t": hac(delta.reindex(DAYS).fillna(0).values).tolist(),
        "cols": keys,
    }
    return out


def predict(x, target):
    x = x.dropna(subset=[target]).copy().sort_values(["day", "code"])
    x["quarter"] = pd.to_datetime(x.day).dt.to_period("Q")
    x["const"] = 1.0
    x["logp"] = np.log(x.parity)
    x["logratio"] = np.log1p(x.prev_premium / 10000)
    cols = ["const", "one", "repeat", "limit", "width", "logvol", "logp", "logratio"]
    pred = []
    for qt, valid in x.groupby("quarter"):
        train = x[x.quarter < qt]
        if len(train) < 200:
            continue
        r = valid[["day", "code", target]].rename(columns={target: "actual"}).copy()
        r["trained_through"] = train.day.max()
        r["ntrain"] = len(train)
        for name, features in [("base", cols), ("plus", cols + ["change"])]:
            coef = np.linalg.lstsq(
                train[features].to_numpy(float), train[target].values, rcond=None
            )[0]
            r[name] = valid[features].to_numpy(float) @ coef
            if name == "plus":
                r["slope"] = coef[-1]
        pred.append(r)
    df = pd.concat(pred)
    df["target"] = target
    return df


def compare(z):
    base = z.actual - z.base
    plus = z.actual - z.plus
    change = (base**2 - plus**2).groupby(z.day).mean()
    return {
        "n": len(z),
        "days": len(change),
        "start": z.day.min(),
        "end": z.day.max(),
        "mse_gain": 1 - float((plus**2).mean() / (base**2).mean()),
        "rmse": np.sqrt([(base**2).mean(), (plus**2).mean()]).tolist(),
        "mae": [base.abs().mean(), plus.abs().mean()],
        "daily_mse_gain": change.mean(),
        "t": float(hac(change.reindex(DAYS).fillna(0).values)),
    }


def main():
    f = load()
    result = scores(f)
    z = f[f.leg == "C"]
    y = pd.concat([predict(z, k) for k in ["equity_gap", "cb_day"]])
    saveframe(y, "predictions.csv.gz")
    forecasts = {
        k: {
            "all": compare(x),
            "pre": compare(x[x.day < m.CHANGE]),
            "post": compare(x[x.day >= m.CHANGE]),
        }
        for k, x in y.groupby("target")
    }
    write(
        HERE / "results.json",
        {"tests": result, "mechanism": mechanism(z), "forecasts": forecasts},
    )
    print(forecasts)


if __name__ == "__main__":
    main()
