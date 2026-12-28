"""Freeze the 2018 selection and the daily bars for L-377. No bars after Oct 2023."""

import gzip
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent
PRICES = HERE.parents[2] / "research-py/factor-data/cn/prices.parquet"
COLS = [
    "date",
    "code",
    "open",
    "close",
    "ref_close",
    "open_adj",
    "adj_factor",
    "limit_ratio",
    "is_st",
    "is_suspended",
    "volume",
    "amount",
]


def save(df, name):
    (HERE / (name + ".csv.gz")).write_bytes(
        gzip.compress(df.to_csv(index=False).encode(), mtime=0)
    )


def load(name):
    return pd.read_csv(
        HERE / (name + ".csv.gz"), dtype={"code": str}, float_precision="round_trip"
    )


def select(frame):
    ok = (
        frame.code.str.startswith("60")
        & frame.is_suspended.eq(False)
        & (frame.volume > 0)
        & (frame.amount > 0)
        & (frame.open > 0)
        & (frame.close > 0)
    )
    x = frame[ok]
    eligible = x.loc[x.date.eq(frame.date.max()) & x.is_st.eq(False), "code"]
    ranks = (
        x[x.code.isin(eligible)]
        .groupby("code")
        .amount.agg(["median", "size"])
        .reset_index()
    )
    return ranks[ranks["size"] >= 220].sort_values(
        ["median", "code"], ascending=[False, True], ignore_index=True
    )


if __name__ == "__main__":
    cut = pd.Timestamp("2023-11-01")

    def read(a, b, other, cols):
        assert pd.Timestamp(b) <= cut
        return pd.read_parquet(
            PRICES,
            columns=cols,
            filters=[
                ("date", ">=", pd.Timestamp(a)),
                ("date", "<", pd.Timestamp(b)),
                *other,
            ],
        )

    x = read("2018-01-01", "2019-01-01", [], COLS)
    ranks = select(x)
    print(ranks.head(7), len(ranks))
    save(ranks, "ranks")
    names = ranks.code.head(5).tolist()
    cal = (
        read("2019-04-01", "2023-11-01", [], ["date"])
        .drop_duplicates()
        .sort_values("date")
    )
    q = read("2019-04-01", "2023-11-01", [("code", "in", names)], COLS)
    assert not q.duplicated(["date", "code"]).any()
    full = cal.merge(pd.DataFrame({"code": names}), how="cross").merge(
        q, how="left", on=["date", "code"]
    )
    print(
        len(full), full.isna().sum(), full.is_suspended.sum(), full.limit_ratio.unique()
    )
    save(full, "bars")
