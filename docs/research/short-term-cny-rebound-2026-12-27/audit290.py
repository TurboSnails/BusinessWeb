"""Recreate every state match from rolling level changes and audit effective exposure."""

import json
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path
from statistics import mean, median

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent
BASE = ROOT.parent


def close_check(a, b):
    np.testing.assert_allclose(a, b, rtol=1e-10, atol=1e-7)


def spot_check(saved):
    targets = json.loads((BASE / "etf-volume-2026-11-25/inputs.json").read_bytes())[
        "targets"
    ]
    px = pd.DataFrame(
        {
            k: {d: c for d, c, *_ in targets[code]["rows"]}
            for k, code in [("large", "H00300"), ("mid", "H00905")]
        }
    ).sort_index()
    px = px.loc["2004-12-31":]
    px = px.loc[~px.index.str.endswith("-01-01")].drop("2018-06-18")
    assert not px.isna().any().any() and px.index.is_unique
    known = pd.read_csv(BASE / "short-term-cny-calendar-2026-12-26/daily.csv")
    event = known.loc[(known.key == "mid") & (known.phase >= 0)]
    in_event = pd.Series(px.index.isin(event.day), index=px.index)
    ordinary = (in_event.rolling(66).sum().shift(-6) == 0) & (np.arange(len(px)) >= 60)
    rel = px.mid / px.large

    def logret(col, lag):
        return np.log(col / col.shift(lag)) * 100

    x = logret(px.large, 1)
    y = logret(rel, 1)
    slope = y.rolling(60).cov(x) / x.rolling(60).var()
    pred = 6 * (y.rolling(60).mean() - slope * x.rolling(60).mean()) - slope * logret(
        px.large, -6
    )
    data = pd.DataFrame(
        {
            "pos": np.arange(len(px)),
            "m": logret(px.large, 20) / 5,
            "s": logret(rel, 20) / 5,
            "v": 2 * np.log(x.rolling(20).std()),
            "y": -logret(rel, -6),
            "z": -logret(rel, -6) - pred,
        },
        index=px.index,
    )
    total = 0
    span = {"cny": [], "earlier": [], "same": []}
    after = 0
    for obj in saved:
        dates = event.loc[event.year == obj["year"], "day"]
        assert len(dates) == 6
        t = px.index.get_loc(dates.iloc[-1]) - 6
        row = data.iloc[t]
        assert (
            obj["event"]["start"] == row.name and obj["event"]["end"] == dates.iloc[-1]
        )

        def calendar(i):
            return (pd.Timestamp(px.index[i + 6]) - pd.Timestamp(px.index[i])).days

        span["cny"].append(calendar(t))
        close_check([row.y, row.z], [obj["event"]["y"], obj["event"]["residual"]])
        for key in ["earlier", "same"]:
            ref = obj[key]
            valid = (
                (data.pos + 6).between(t - 251, t)
                if key == "earlier"
                else (
                    (px.index.str[:4] == str(obj["year"]))
                    & (
                        pd.Series(px.index.str[:4], index=px.index).shift(-6)
                        == str(obj["year"])
                    )
                )
            )
            pool = data.loc[ordinary & valid]
            assert ref["pool"] == len(pool)
            dd = (pool[["m", "s", "v"]] - row[["m", "s", "v"]]).abs()
            dist = (dd**2).sum(axis=1) ** 0.5
            pos = []
            while len(pos) < 3 and len(dist):
                idx = dist.idxmin()
                i = int(data.loc[idx, "pos"])
                comp = ref["peers"][len(pos)]
                close_check(
                    [dist.loc[idx], data.iloc[i].y, data.iloc[i].z],
                    [comp["distance"], comp["y"], comp["residual"]],
                )
                assert idx == comp["start"] and px.index[i + 6] == comp["end"]
                assert (dd.loc[idx].max() <= 1) == comp["support"]
                pos.append(i)
                span[key].append(calendar(i))
                after += int(key == "same" and i >= t + 6)
                dist = dist.drop(px.index[i - 5 : i + 6], errors="ignore")
                total += 1
            assert len(pos) == ref["n"] == 3
            close_check(
                [
                    row.y - data.iloc[pos].y.mean(),
                    row.z - data.iloc[pos].z.mean(),
                    row.y - pool.y.mean(),
                ],
                [ref["gap"]["y"], ref["gap"]["residual"], ref["unadjusted"]],
            )
    return {
        "matched": total,
        "after": after,
        "spans": {
            k: {
                "n": len(v),
                "avg": mean(v),
                "median": median(v),
                "low": min(v),
                "high": max(v),
            }
            for k, v in span.items()
        },
    }


def stress(rows):
    m = sum(z["residual"] for z in rows)
    changes = [z["unit"] for z in rows]
    return {
        "n": len(rows),
        "uniformBound": m / sum(map(abs, changes)) if any(changes) else None,
        "constant": m / sum(changes) if sum(changes) else None,
        "medianSplit": median(z["split"] for z in rows),
        "meanResidual": m / len(rows),
        "adverse": mean(z["low"] for z in rows),
        "adverseWins": sum(z["low"] > 0 for z in rows),
    }


def contract_check(saved):
    bars = pd.read_csv(
        BASE / "short-term-futures-basis-2026-12-26/contracts.csv.gz",
        dtype={"day": str},
    )
    assert not bars.duplicated(["day", "code"]).any()
    price = bars.pivot(index="day", columns="code", values="open")
    volume = bars.pivot(index="day", columns="code", values="volume")
    windows = json.loads(
        (BASE / "short-term-cny-spread-2026-12-26/results.json").read_bytes()
    )["runs"]["open"]["rows"]
    count = 0
    sensitivity = []
    for old, case in zip(windows, saved, strict=True):
        assert old["year"] == case["year"]
        for name, ref in old["windows"].items():
            data = case["windows"][name]
            legs = ref["legs"]
            codes = [leg["contract"] for leg in legs]
            a, b = legs[0]["start"], legs[0]["end"]
            assert price.index.get_loc(b) - price.index.get_loc(a) == 6
            history = price.loc[:a, codes].iloc[-62:-1]
            assert (
                history.shape == (61, 2)
                and (volume.loc[history.index, codes] > 0).all().all()
            )
            assert data["prev"] == [history.index[0], history.index[-1]]
            r = history.pct_change(fill_method=None).dropna()

            def beta(returns):
                return float(
                    returns.iloc[:, 0].cov(returns.iloc[:, 1])
                    / returns.iloc[:, 1].var()
                )

            slope = beta(r)
            alpha = float(r.iloc[:, 0].mean() - slope * r.iloc[:, 1].mean())
            nom = price.loc[[a, b], codes] * [200, 300]
            amounts = [Decimal(str(round(v, 2))) for v in nom.to_numpy().flatten()]
            fee = (
                sum(
                    (v / 10000).quantize(Decimal(".01"), rounding=ROUND_HALF_UP)
                    for v in amounts
                )
                + 400
            )
            net = float(amounts[2] - amounts[0] + amounts[1] - amounts[3] - fee)
            c, f = map(float, amounts[:2])
            unit = c * (float(amounts[3] / amounts[1]) - 1)
            residual = (
                float(amounts[2]) - c * (1 + 6 * alpha) - slope * unit - float(fee)
            )
            close_check(
                [slope, alpha, net, residual, 0.01 * (slope * c - f)],
                [
                    data["beta"],
                    data["alpha"],
                    data["net"],
                    data["residual"],
                    data["perPoint"],
                ],
            )
            if name == "cny":
                early, late = beta(r.iloc[:30]), beta(r.iloc[30:])
                drift = max(abs(early - slope), abs(late - slope))
                sensitivity.append(
                    {
                        "year": old["year"],
                        "net": net,
                        "unit": unit,
                        "residual": residual,
                        "beta": slope,
                        "early": early,
                        "late": late,
                        "split": abs(early - late),
                        "drift": drift,
                        "low": residual - abs(unit) * drift,
                    }
                )
            count += 1
    assert count == 55
    return {
        "checked": count,
        "sensitivity": sensitivity,
        "all": stress(sensitivity),
        "drop2": stress(sorted(sensitivity, key=lambda x: x["net"])[:-2]),
    }


if __name__ == "__main__":
    data = json.loads((ROOT / "windows.json").read_bytes())
    stats = {
        "index": spot_check(data["years"]),
        "future": contract_check(data["futures"]),
    }
    (ROOT / "audit.json").write_text(
        json.dumps(stats, indent=2, allow_nan=False) + "\n"
    )
    print(stats["index"], stats["future"]["all"], stats["future"]["drop2"])
