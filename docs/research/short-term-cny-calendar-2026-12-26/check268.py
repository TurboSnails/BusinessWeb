"""Direct regression, calendar and level replication. No calls to the main calculator."""

import gzip
import json
from decimal import ROUND_HALF_UP, Decimal
from itertools import combinations
from math import comb, log
from pathlib import Path
from statistics import mean

import numpy as np
import pandas as pd
import statsmodels.api as sm
from scipy.linalg import qr

ROOT = Path(__file__).resolve().parent
LAB = ROOT.parent


def fit(g, monthly=False, add=False):
    data = [(g.phase >= 0).to_numpy(dtype=float)]
    if add:
        data.extend([g.market.to_numpy(), g.prior.to_numpy()])
    dummies = np.column_stack(
        [
            pd.get_dummies(s, dtype=float)
            for s in [g.day.str[: 7 if monthly else 4], g.mmdd, g.dow]
        ]
    )
    _, r, p = qr(dummies, pivoting=True, mode="economic")
    rank = int((np.abs(np.diag(r)) > 1e-8).sum())
    x = np.column_stack([*data, dummies[:, p[:rank]]])
    model = sm.OLS(g.y.to_numpy(), x).fit(
        cov_type="cluster",
        cov_kwds={"groups": g.year.to_numpy(), "use_correction": True},
        use_t=True,
    )
    return {
        "n": len(g),
        "estimate": float(model.params[0] * 6),
        "se": float(model.bse[0] * 6),
        "ci": (model.conf_int()[0] * 6).tolist(),
    }


def diff(a, b):
    assert abs(a - b) < 1e-8, (a, b)
    return abs(a - b)


def permutation(values, mask):
    n = len(values)
    n1 = int(sum(mask))
    count = comb(n, n1)
    a = np.array(values)
    delta = mean(a[np.logical_not(mask)]) - mean(a[mask])
    sums = np.fromiter((sum(t) for t in combinations(values, n1)), float, count=count)
    changes = (a.sum() - sums) / (n - n1) - sums / n1
    return {
        "febMinusJan": delta,
        "n": count,
        "tail": float((np.abs(changes) >= abs(delta) - 1e-10).mean()),
    }


def prior(g, ratio, market):
    g = g.copy()
    shifted = np.log(ratio / ratio.shift(10)).shift(1) * 100
    ma = np.log(market / market.shift(10)).shift(1) * 100
    dates = g.day.copy()
    ev = g.phase >= 0
    dates[ev] = g[ev].groupby("year").day.transform("min")
    g["prior"] = dates.map(shifted)
    g["market"] = dates.map(ma)
    assert g.prior.isna().sum() == 10 and g.loc[ev, "prior"].notna().all()
    clean = g.dropna(subset=["prior", "market"])
    totals = g[ev].groupby("year").agg(prior=("prior", "first"), event=("y", "sum"))
    return {
        "groups": {
            str(k): {
                "n": len(sub),
                "mean": float(sub.event.mean()),
                "wins": int((sub.event > 0).sum()),
            }
            for k, sub in totals.groupby(totals.prior < 0)
        },
        "before": fit(clean),
        "withPrior": fit(clean, add=True),
        "r10": totals.prior.tolist(),
    }


def levels():
    data = json.loads((LAB / "etf-volume-2026-11-25/inputs.json").read_text())[
        "targets"
    ]
    frame = pd.DataFrame(
        {
            key: {
                d: p
                for d, p, *_ in data[k]["rows"]
                if d >= "2004-12-31"
                and d
                not in [
                    "2008-01-01",
                    "2012-01-01",
                    "2016-01-01",
                    "2018-06-18",
                    "2020-01-01",
                    "2024-01-01",
                ]
            }
            for key, k in [("base", "H00300"), ("mid", "H00905"), ("small", "H00852")]
        }
    )
    assert frame.index.is_monotonic_increasing
    return frame


def funds(cal):
    with gzip.open(LAB / "etf-adjust-audit-2026-11-30/inputs-raw.json.gz", "rt") as f:
        data = json.load(f)
    res = {}
    for s in ["510500", "510300"]:
        info = data["fhsp"][s]
        div = {r["ex"]: r["per10"] / 10 for r in info["dividends"]}
        bar = pd.DataFrame(
            [r[:3] for r in data["kline"][s + "_fqt0"]], columns=["day", "o", "c"]
        ).set_index("day")
        assert not {d for d in cal if d >= "2014" and d[5:7] <= "02"} - set(bar.index)
        bar["div"] = pd.Series(div).reindex(bar.index).fillna(0)
        res[s] = bar
    return res


def financial_check(data):
    cross = json.loads(
        (LAB / "short-term-cny-cross-2026-12-25/results.json").read_text()
    )["510500"]["rows"]
    portfolio = json.loads(
        (LAB / "short-term-cny-spread-2026-12-26/results.json").read_text()
    )["runs"]["open"]["rows"]
    bar = pd.read_csv(
        LAB / "short-term-futures-basis-2026-12-26/contracts.csv.gz"
    ).set_index(["day", "code"])
    vals = levels()
    etfs = funds(vals.index)
    loss = []
    records = []
    for ev in cross:
        yr = int(ev["start"][:4])
        for key, field in [("close", "c"), ("open", "o")]:
            gross = []
            for frame in etfs.values():
                lag = int(field == "o")
                i, j = [frame.index.get_loc(ev[k]) + lag for k in ["start", "end"]]
                assert frame.iloc[i + 1 : j + 1]["div"].sum() == 0 and j - i == 6
                gross.append(frame.iloc[j][field] / frame.iloc[i][field])
                dates = frame.index[i - lag + 1 : j - lag + 1]
                assert (
                    list(dates)
                    == data[
                        (data.key == key) & (data.year == yr) & (data.phase >= 0)
                    ].day.tolist()
                )
            loss.append(
                diff(
                    log(gross[0] / gross[1]) * 100,
                    data[
                        (data.key == key) & (data.year == yr) & (data.phase >= 0)
                    ].y.sum(),
                )
            )
            loss.append(
                diff(
                    gross[0] * (0.999 / 1.001) ** 2 - gross[1],
                    ev["net" if key == "close" else "next_open"],
                )
            )
            if key == "open" and yr >= 2016:
                codes = [prefix + str(yr)[2:] + "03" for prefix in ["IC", "IF"]]
                x = [int(frame.index[t].replace("-", "")) for t in [i, j]]
                p = [[bar.loc[(d, c), "open"] for d in x] for c in codes]
                check = 100 * log(p[0][1] * p[1][0] / p[0][0] / p[1][1])
                loss.append(
                    diff(
                        check,
                        data[
                            (data.key == "future")
                            & (data.year == yr)
                            & (data.phase >= 0)
                        ].y.sum(),
                    )
                )
                pnl = 0
                for (entry, exit_), m in zip(p, [200, -300], strict=True):
                    pnl += (exit_ - entry) * m
                    for value in (entry, exit_):
                        broker = (Decimal(str(value)) * abs(m) / 10000).quantize(
                            Decimal(".01"), rounding=ROUND_HALF_UP
                        )
                        pnl -= float(broker) + 0.4 * abs(m)
                loss.append(diff(pnl, portfolio[yr - 2016]["net"]))
                records.append({"year": yr, "net": round(pnl, 2), "days": x})
    return {"maxAbsError": max(loss), "fundWindows": 2 * len(cross), "futures": records}


def main():
    frame = levels()
    res = json.loads((ROOT / "results.json").read_text())
    data = pd.read_csv(ROOT / "daily.csv")
    anchors = res["anchors"]
    report = {"funds": financial_check(data), "cases": {}}
    for k, g in data.groupby("key"):
        primary = res["cases"][k]
        info = {}
        for monthly, label in [(False, "year"), (True, "month")]:
            test = fit(g, monthly)
            src = primary["monthly" if monthly else "year"]["combined"]
            diff(test["estimate"], src["value"])
            diff(test["se"], src["se"])
            info[label] = test
        blocks = g[g.phase >= 0]
        joined = blocks.merge(
            g[g.phase < 0][["year", "mmdd", "y"]],
            on="mmdd",
            suffixes=("_treated", "_control"),
        )
        assert (joined.year_treated != joined.year_control).all()
        same = (
            joined.groupby(["year_treated", "phase"])
            .y_control.mean()
            .groupby(level=0)
            .sum()
        )
        info["checks"] = len(joined)
        rows = primary["annual"]
        for year, value in same.items():
            diff(value, rows[year - rows[0]["year"]]["sameBase"])
        mask = np.array([anchors[r["year"] - 2005][5:7] == "01" for r in rows])
        info["timing"] = permutation([float(r["sameDiff"]) for r in rows], mask)
        if k in ("mid", "small"):
            ratio = frame[k] / frame.base
            errors = []
            for i, y in enumerate(range(2005, 2027)):
                for j, d in enumerate(anchors):
                    anchor = str(y) + d[4:]
                    pre = ratio[ratio.index < anchor].iloc[-4]
                    post = ratio[ratio.index >= anchor].iloc[2]
                    errors.append(
                        diff(
                            100 * log(post / pre),
                            primary["permutation"]["matrix"][i][j],
                        )
                    )
            info["matrix"] = {"n": len(errors), "maxError": max(errors)}
            info["controls"] = prior(g, ratio, frame.base)
        report["cases"][k] = info
        print(k, info["timing"], info.get("controls", {}))
    (ROOT / "check.json").write_text(
        json.dumps(report, allow_nan=False, indent=2) + "\n"
    )


if __name__ == "__main__":
    main()
