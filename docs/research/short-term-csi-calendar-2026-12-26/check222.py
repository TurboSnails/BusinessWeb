"""Post-hoc influence and paired calendar rotations, excluded from screening."""

import gzip
import json
from datetime import date, timedelta

import numpy as np
import pandas as pd

from stats222 import describe, windows
from windows222 import HERE, MAIN, inputs, save, trade


def rotate(month, shift):
    return (month - 1 + shift) % 12 + 1


def placebo(f):
    days, bars, _ = inputs()
    anchor = {d[:7]: i for i, d in enumerate(days[:-1]) if d[:7] != days[i + 1][:7]}
    rows = []
    for a in f.itertuples():
        year = int(a.entry[:4])
        if not 2014 <= year <= 2025:
            continue
        month = int(a.anchor[5:7])
        assert month in [5, 11]
        for h in range(6):
            m = rotate(month, h)
            i = anchor[f"{year}-{m:02}"] + a.offset
            t = trade(bars[a.code], i)
            if h == 0:
                assert days[i] == a.entry and abs(t["net"] - a.net) < 1e-12
            rows.append(
                {
                    "code": a.code,
                    "year": year,
                    "month": month,
                    "shift": h,
                    "entry": days[i],
                    "filled": t["filled"],
                    "net": t["net"],
                }
            )
    x = pd.DataFrame(rows)
    assert len(x) == 288 and not x.duplicated(["code", "entry"]).any()
    x.to_csv(HERE / "placebos.csv", index=False)
    z = x.groupby(["year", "shift"]).net.mean().unstack().to_numpy()
    assert z.shape == (12, 6)
    indices = np.random.default_rng(222).integers(0, 6, size=(99999, 12))
    sims = z[np.arange(12), indices].mean(axis=1)
    actual = z[:, 0].mean()
    return {
        "actual": actual,
        "per_offset": z.mean(axis=0).tolist(),
        "by_fund": x.groupby(["code", "shift"]).net.mean().unstack().to_dict("index"),
        "fraction": float((sims >= actual - 1e-12).mean()),
        "quantiles": np.quantile(sims, [0.025, 0.5, 0.975]).tolist(),
        "unfilled": int((~x.filled).sum()),
    }


def influence(x, book):
    annual = {
        y: describe(x[~x.announced.str.startswith(y)])
        for y in sorted(x.announced.str[:4].unique())
    }
    main = x[x.entry == "2015-06-02"].iloc[0]
    z = x[x.entry != "2015-06-02"]
    orders = sorted(book["orders"], key=lambda v: v["pnl"], reverse=True)
    return {
        "without_2015_june": describe(z),
        "annual": annual,
        "share": (main.net - main.A) / (x.net - x.A).sum(),
        "top2": {r["entry"]: r["pnl"] for r in orders[:2]},
        "rest": sum(r["pnl"] for r in orders[2:]),
    }


def overlap():
    f = pd.read_csv(HERE / "legs.csv.gz", dtype={"code": str})
    f = f[(f["shift"] == 0) & (f.code == MAIN[0])]
    overlap = 0
    shifts = []
    for _, x in f.groupby("announced"):
        a = x.set_index("label").entry
        overlap += len(
            set(a[["prev_month", "next_month"]]) & set(a[["week2", "week4"]])
        )
        for key, n in [("week2", 14), ("week4", 28)]:
            shifts.append(
                (
                    date.fromisoformat(a[key])
                    - (date.fromisoformat(a["event"]) - timedelta(days=n))
                ).days
            )
    return {
        "reused_windows": overlap,
        "shifted": sum(v != 0 for v in shifts),
        "max_days": max(shifts),
    }


def main():
    f = windows()
    p = placebo(f)
    print(p, overlap())
    books = json.loads(gzip.decompress((HERE / "accounts.json.gz").read_bytes()))[
        "funds"
    ]
    data = {"calendar": p, "overlap": overlap()}
    for k in MAIN:
        x = data[k] = influence(f[f.code == k], books[k])
        print(k, {n: v for n, v in x.items() if n != "annual"}, x["annual"]["2015"])
    save("check.json", data)


if __name__ == "__main__":
    main()
