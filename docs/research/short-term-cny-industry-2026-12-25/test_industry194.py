import json
from collections import Counter
from statistics import mean

import numpy as np
import pandas as pd
import pytest

from industry194 import CAL, ETF, HERE, STEPS, store

F = pd.read_csv(
    HERE / "stocks.csv.gz", dtype={"code": str}, float_precision="round_trip"
)
Y = pd.read_csv(HERE / "years.csv", float_precision="round_trip")
S = json.loads((HERE / "results.json").read_text())


def test_preselected_universe():
    assert len(F) == 36 * 800 and not F.duplicated(["pick", "code"]).any()
    for _, g in F.groupby("pick"):
        ordered = g.sort_values(["mcap_float", "code"], ascending=[False, True])
        assert ordered["rank"].tolist() == list(range(1, 801))
        assert ordered.group.tolist() == ["large"] * 300 + ["mid"] * 500
        assert (
            g.pick.iloc[0]
            < g.start.iloc[0]
            < g["last"].iloc[0]
            < g.resume.iloc[0]
            < g.end.iloc[0]
        )


def test_dates():
    dates = json.loads(CAL.read_text())["cny"]["dates"]
    cutoff = store.lockbox_start("cn")
    days = pd.read_parquet(
        store.market_dir("cn") / "prices.parquet",
        columns=["date"],
        filters=[
            ("date", ">=", pd.Timestamp("2005-01-01")),
            ("date", "<", min(pd.Timestamp("2023-11-01"), cutoff)),
        ],
    )
    cal = pd.DatetimeIndex(days.date.unique()).sort_values().strftime("%F").tolist()
    for row in Y.itertuples():
        day = (
            str(row.year) + "-10-01"
            if row.holiday == "oct"
            else next(s for s in dates if s.startswith(str(row.year)))
        )
        before = [d for d in cal if d < day]
        after = [d for d in cal if d > day]
        assert [row.pick, row.start, row.last, row.resume, row.end] == [
            before[-5],
            before[-4],
            before[-1],
            after[0],
            after[2],
        ]


def test_endpoint_mark():
    assert (F.loc[F.c_missing, "b"] == F.loc[F.c_missing, "c"]).all()
    assert F.complete.equals(
        ~F[["a_missing", "b_missing", "c_missing", "d_missing"]].any(axis=1)
    )
    assert np.allclose(F.six, F.d / F.a - 1)
    assert np.allclose((1 + F.before) * (1 + F.gap) * (1 + F.post), 1 + F.six)


def returns(rows, matched):
    n = Counter((r.industry, r.group) for r in rows if isinstance(r.industry, str))
    bygroup = {}
    for side in ("mid", "large"):
        nav = np.zeros(4)
        for r in rows:
            if r.group != side:
                continue
            weight = 1.0
            if matched:
                depth = min(n[r.industry, "mid"], n[r.industry, "large"])
                if depth < 3:
                    continue
                weight = depth / n[r.industry, side]
            nav += weight * np.array([r.a, r.b, r.c, r.d]) / r.a
        bygroup[side] = np.array(
            [nav[3] / nav[0], nav[1] / nav[0], nav[2] / nav[1], nav[3] / nav[2]]
        )
    return bygroup["mid"] - bygroup["large"]


@pytest.mark.parametrize("holiday", ["cny", "oct"])
def test_direct_shares(holiday):
    for row in Y[Y.holiday == holiday].itertuples():
        sample = F[F.pick == row.pick]
        rows = list(sample.itertuples())
        for prefix in ["raw", "neutral"]:
            ret = returns(rows, prefix == "neutral")
            assert np.allclose(
                ret, [getattr(row, prefix + "_" + k) for k in STEPS], rtol=0, atol=1e-12
            )
        assert (
            abs(
                returns([r for r in rows if r.complete], True)[0] - row.complete_neutral
            )
            < 1e-12
        )


def test_annual_pairs():
    for k in [
        "raw_six",
        "neutral_six",
        "neutral_gap",
        "neutral_before",
        "neutral_post",
    ]:
        byyear = Y.pivot(index="year", columns="holiday", values=k)
        diff = byyear.cny - byyear.oct
        assert S["contrast"][k]["mean"] == pytest.approx(diff.mean())
        assert S["contrast"][k]["wins"] == sum(diff > 0)
        assert S["contrast"][k]["trim"] == pytest.approx(mean(sorted(diff)[:-2]))
    assert np.allclose(Y.raw_six, Y.coverage + Y.composition + Y.neutral_six)


def test_etf_dates():
    data = json.loads(ETF.read_text())["510500"]["rows"]
    assert len(Y[Y.etf.notna()]) == 10
    for row in Y[Y.etf.notna()].itertuples():
        rec = next(r for r in data if r["start"] == row.start and r["end"] == row.end)
        assert rec["mid"]["gross"] - rec["base"]["gross"] == pytest.approx(row.etf)


def test_chart_labels():
    import xml.etree.ElementTree as ET

    svg = ET.parse(HERE / "years.svg")
    labels = [t.text for t in svg.findall(".//{*}text")]
    assert (
        f"行业权重相同后，中盘股在 18 个春节里有 {S['cny']['neutral_six']['wins']} 次领先"
        in labels
    )
    by_date = Y.set_index(["year", "holiday"])
    for year in range(2006, 2024):
        start = labels.index(str(year)) + 1
        cny = by_date.loc[year, "cny"]
        oct_row = by_date.loc[year, "oct"]
        values = [cny.neutral_six, oct_row.neutral_six, cny.neutral_post, cny.etf]
        expected = [f"{100 * x:+.2f}" if np.isfinite(x) else "—" for x in values]
        assert labels[start : start + 4] == expected
