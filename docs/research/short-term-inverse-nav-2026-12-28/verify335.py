"""Cross-check all balances with additive lot P&L and a separate payment ledger."""

import gzip
import json

import numpy as np
import pandas as pd
from fetch335 import orders
from final335 import changes, corrected
from nav335 import HERE, OLD, book, funding, paths


def rates():
    z = json.loads(gzip.decompress((OLD / "rates.json.gz").read_bytes()))
    df = pd.DataFrame([r for series in z for page in series for r in page["rows"]])
    dt = pd.to_datetime(df.fundingTime, unit="ms")
    assert (dt.dt.second < 60).all()
    df["hour"] = dt.dt.floor("h")
    df["coin"] = df.symbol.str[:3]
    raw = pd.read_csv(
        OLD / "bars.csv.gz", names=["coin", "market", "t", "open", "h", "l"]
    )
    fix = pd.DataFrame(
        [
            r
            for q in json.loads((OLD / "repairs.json").read_text())
            for r in q["recovered"]
        ],
        columns=raw.columns,
    )
    hourly = pd.concat([raw, fix]).query("market=='mark'").copy()
    hourly["hour"] = pd.to_datetime(hourly.t.astype("int64"), unit="ms")
    d = df.merge(
        hourly[["hour", "coin", "open"]], on=["coin", "hour"], validate="one_to_one"
    )
    assert len(d) == len(df) == 13690
    price = (
        pd.to_numeric(d.markPrice, errors="coerce")
        .replace(0, np.nan)
        .fillna(d.open.astype(float))
    )
    d["amount"] = d.fundingRate.astype(float) / price
    return d.set_index(["coin", "hour"]).amount.sort_index()


def independent(c, row, bars, pay, start):
    # Mark the spot position and each linear combination of inverse lots separately.
    ix = bars.index
    s = bars.spot_c.to_numpy()
    m = bars.mark_c.to_numpy()
    value = np.full(len(ix), float(start))
    unit = {"BTC": 100, "ETH": 10}[c]
    total = sum(leg[1] * unit for leg in row["records"]["short"])
    cash = 0
    for kind, legs in row["records"].items():
        for minute, n, amt, _ in legs:
            day = row["day"] if kind in ("short", "spotBuy") else row["exit"]
            i = ix.get_loc(pd.Timestamp(day) + pd.offsets.Minute(minute + 4))
            if kind in ("short", "cover"):
                long = kind == "cover"
                change = (1 if long else -1) * (amt - n * unit / m[i:]) - amt * 0.00065
                value[i:] += change * s[i:]
            else:
                buy = kind == "spotBuy"
                cash += amt * (-1.00115 if buy else 0.99885)
                value[i:] += n * s[i:] * (1 if buy else -1) + amt * (
                    -1.00115 if buy else 0.99885
                )
    fees = pay.loc[c].loc[ix[0] : ix[-1]]
    assert len(fees) == 30
    value += (
        fees.cumsum().reindex(ix, method="ffill", fill_value=0).to_numpy()
        * total
        * np.nan_to_num(s)
    )
    value[-1] = start + cash
    return value


def main():
    a = changes()
    p = rates()
    src = paths()
    pay = funding()
    output = {}
    plans = orders()
    truth = json.loads((HERE / "final.json").read_text())
    for c, b in truth.items():
        market = corrected(c, a)
        damaged = set(a[(a.coin == c) & a["diff"]].minute.dt.floor("5min"))
        for k, report in b.items():
            running = 10000.0
            values = []
            diff = []
            for i, r in enumerate(src[k][c]):
                for kind, legs in r["records"].items():
                    day = r["day"] if kind in ("short", "spotBuy") else r["exit"]
                    for minute, *_ in legs:
                        assert (
                            pd.Timestamp(day) + pd.offsets.Minute(minute) not in damaged
                        )
                assert pd.Timestamp(r["day"] + " 16:55") not in damaged
                d = book(c, r, market, pay, running)
                test = independent(c, r, market.loc[d.index], p, running)
                np.testing.assert_allclose(
                    test, d.mark, atol=1e-7, rtol=0, equal_nan=True
                )
                diff.append(np.nanmax(np.abs(test - d.mark.to_numpy())))
                values.append(pd.Series(test, index=d.index))
                running = test[-1]
                if k == "base":
                    assert abs(running - plans[plans.coin == c].iloc[i].nav) < 1e-7
                assert (
                    abs(
                        running
                        - (
                            report["trades"][i]["initial"]
                            + report["trades"][i]["profit"]
                        )
                    )
                    < 1e-7
                )
            curve = pd.concat(values).dropna()
            for g, h in [("all", curve), ("late", curve.loc["2023":])]:
                dd = h / h.cummax() - 1
                peak = report[g]["draws"]["mark"]
                assert abs(dd.min() - peak["drawdown"]) < 1e-11 and len(dd) == peak["n"]
                assert dd.idxmin() == pd.Timestamp(peak["trough"]["time"])
            output[c + k] = {
                "samples": len(curve),
                "orders": len(values),
                "end": running,
                "peakError": float(max(diff)),
            }
    print(output)
    (HERE / "verification.json").write_text(json.dumps(output, indent=2) + "\n")


if __name__ == "__main__":
    main()
