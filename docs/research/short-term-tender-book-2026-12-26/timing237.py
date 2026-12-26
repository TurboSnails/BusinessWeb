"""Post hoc upper-bound completion dates. No change to decision or primary trades."""

import gzip
import json
import sys
from datetime import date, timedelta

import numpy as np
import pandas as pd

from fetch237 import HERE, OLD

sys.path[:0] = [str(OLD), str(HERE.parents[2] / "research-py")]
from factorlab.backtest import cost_model, slippage_model
from run236 import lib

# "As of" in the published settlement reports. These do not prove individual receipt dates.
BY = {
    "1204194384": "2017-12-05",
    "1204337947": "2018-01-17",
    "1204476617": "2018-03-13",
    "1205304608": "2018-08-17",
    "1205436697": "2018-09-14",
    "1205462681": "2018-09-21",
    "1205711339": "2019-01-04",
    "1206004566": "2019-04-09",
    "1206200560": "2019-04-29",
    "1207713784": "2020-05-06",
    "1214005706": "2022-07-08",
    "1215220741": "2022-11-25",
}


def main():
    with gzip.open(HERE / "notices.json.gz", "rt") as f:
        docs = json.load(f)
    assert set(BY) == {r["id"] for r in docs if "交割" in r["title"]}
    x = pd.read_csv(
        HERE / "trades.csv",
        dtype={"code": str, "id": str},
        parse_dates=["exit", "entry"],
    )
    x = x[x.scenario == "main"]
    assert lib.CUT <= pd.Timestamp("2023-11-01")
    quotes = pd.read_parquet(
        lib.store.market_dir("cn") / "prices.parquet",
        columns=[
            "date",
            "code",
            "open",
            "open_adj",
            "amount",
            "ref_close",
            "is_st",
            "is_suspended",
            "volume",
        ],
        filters=[
            ("code", "in", x.code.unique().tolist()),
            ("date", ">=", pd.Timestamp("2017-08-01")),
            ("date", "<", lib.CUT),
        ],
    )
    dates = pd.DatetimeIndex(
        pd.read_csv(OLD / "curves.csv.gz", usecols=["date"]).date.unique()
    ).sort_values()
    rows = []
    for r in x.itertuples():
        proof = [
            d
            for d in docs
            if d["code"] == r.code
            and r.release
            <= d["date"]
            <= str(date.fromisoformat(str(r.exit)[:10]) + timedelta(days=30))
        ]
        (clear,) = [d for d in proof if "清算" in d["title"]]
        if r.code == "600039":
            done = "2020-04-09"
            url = "https://static.cninfo.com.cn/finalpage/2020-09-12/1208429201.PDF"
        else:
            (d,) = [d for d in proof if d["id"] in BY]
            done = BY[d["id"]]
            url = "https://static.cninfo.com.cn/" + d["path"]
        when = max(
            dates.get_loc(r.exit), dates.searchsorted(pd.Timestamp(done), side="right")
        )
        y = quotes[quotes.code == r.code].set_index("date").reindex(dates)
        amount = y.amount.rolling(20, min_periods=10).median().shift().to_numpy()
        qty = r.qty - r.accepted
        net = 0
        if qty:
            while True:
                a = y.iloc[when]
                if (
                    a.is_suspended == False
                    and a.volume > 0
                    and a.open
                    > np.floor(a.ref_close * (95 if a.is_st else 90) + 0.500001) / 100
                    + 0.0049
                ):
                    break
                when += 1
            sale = qty * r.opening * a.open_adj / y.loc[r.entry, "open_adj"]
            net = sale * (1 - slippage_model("cn").rate(amount)[when]) - lib.fee(
                sale, cost_model("cn").rates(dates[when])[1]
            )
        pnl = r.tender_cash + net - r.paid
        if r.exit == dates[when]:
            assert abs(r.pnl - pnl) < 1e-6
        rows.append(
            {
                "id": r.id,
                "code": r.code,
                "take": r.take,
                "clear": "https://static.cninfo.com.cn/" + clear["path"],
                "evidence": url,
                "done_by": done,
                "planned": r.exit,
                "shifted": dates[when],
                "old": r.pnl,
                "pnl": pnl,
                "net": pnl / r.paid,
            }
        )
    df = pd.DataFrame(rows)
    df.to_csv(HERE / "timing.csv", index=False)
    print(
        df[df.planned != df.shifted]
        .drop(columns=["clear", "evidence"])
        .to_string(index=False)
    )
    print(df.net.mean(), df.pnl.sum(), df[df["take"]].pnl.sum())


if __name__ == "__main__":
    main()
