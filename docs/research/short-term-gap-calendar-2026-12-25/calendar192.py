"""Broad filing dates. Financial values are deliberately absent."""

import json
import sys
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent
GAP = HERE.parent / "short-term-gap-audit-2026-12-25"
SECOND = HERE.parent / "short-term-gap-components-2026-12-25"
sys.path[:0] = [str(GAP), str(HERE.parent / "short-term-events-2026-12-25")]
from scan import CUT, Market, store


def write(name, obj):
    (HERE / name).write_text(json.dumps(obj, ensure_ascii=False, indent=2, allow_nan=False) + "\n")


def raw_reports():
    assert CUT <= pd.Timestamp("2023-11-01")
    return pd.read_parquet(
        store.market_dir("cn") / "fin_pit.parquet",
        columns=[
            "code",
            "report_period",
            "announce_date",
            "avail_date",
            "doc_type",
            "version",
            "announce_rule",
            "is_restated",
        ],
        filters=[("avail_date", "<", CUT), ("item", "==", "net_income_parent")],
    )


def prices(m):
    return pd.read_parquet(
        store.market_dir("cn") / "prices.parquet",
        columns=["date", "code", "open", "ref_close", "limit_up"],
        filters=[("date", ">=", m.days[0]), ("date", "<", CUT)],
    )


def build():
    m = Market()
    f = raw_reports()
    f = (
        f[f.report_period.dt.is_quarter_end]
        .sort_values(["code", "report_period", "avail_date", "version"])
        .drop_duplicates(["code", "report_period"])
    )
    f = f[
        (~f.is_restated)
        & (f.doc_type == "periodic")
        & (f.announce_rule != "statutory_deadline")
        & (f.report_period < f.announce_date)
    ].copy()
    f["t"] = m.days.searchsorted(f.announce_date)
    f["j"] = m.codes.get_indexer(f.code)
    f = f[
        (f.j >= 0)
        & (f.t >= m.days.searchsorted("2010-01-04"))
        & (f.t <= m.days.searchsorted("2023-08-15", side="right") - 1)
    ]
    f = f[m.days.searchsorted(f.avail_date) <= f.t + 1].copy()
    f["day"] = m.days[f.t]
    f["buy"] = m.days[f.t + 1]
    t = f.t.to_numpy()
    j = f.j.to_numpy()
    lu = prices(m)
    up = pd.MultiIndex.from_frame(f[["day", "code"]]).isin(
        pd.MultiIndex.from_frame(lu.loc[lu.limit_up.fillna(False), ["date", "code"]])
    )
    ok = m.pool[t, j] & (m.o[t, j] / m.close_ff[t - 1, j] - 1 >= 0.02) & (m.c[t, j] >= m.o[t, j]) & ~up
    z = f[ok].sort_values(["day", "code", "report_period"])
    print(
        "all dates, candidate reports, stocks/days, days",
        f.day.nunique(),
        len(z),
        len(z.drop_duplicates(["t", "j"])),
        z.day.nunique(),
        flush=True,
    )
    z[["code", "report_period", "announce_date", "avail_date", "day", "buy", "t", "j"]].to_csv(
        HERE / "reports.csv", index=False
    )


if __name__ == "__main__":
    build()
