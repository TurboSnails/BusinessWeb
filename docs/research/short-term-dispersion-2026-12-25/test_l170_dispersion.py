"""Unit and snapshot checks for L-170."""
import json

import numpy as np
import pandas as pd
import pytest

import l170_dispersion as study


def test_adjusted_open_and_bad_quotes():
    bar = dict(open=[100], high=[102], low=[99], close=[101], volume=[200])
    data = {"chart": {"result": [dict(meta={"symbol": "X"}, timestamp=[1625160600],
            indicators=dict(quote=[bar], adjclose=[{"adjclose": [50.5]}]))]}}
    assert study.quotes(data, "X").adj_open.iloc[0] == 50
    for value in [0, 103, None, float("inf")]:
        bar["open"] = [value]
        with pytest.raises(ValueError):
            study.quotes(data, "X")


def test_prior_252_only_population_sd_and_strict_tie():
    close = pd.DataFrame(np.ones((255, 9)), index=pd.bdate_range("1999-01-01", periods=255))
    close.iloc[-1, 0] = 1.09
    _, s = study.signals(close)
    assert s.cutoff.iloc[:253].isna().all()
    assert s.cutoff.iloc[253] == 0 and not s.trigger.iloc[253] and not s.up.iloc[253]
    assert s.trigger.iloc[-1] and s.up.iloc[-1]
    assert s.sigma.iloc[-1] == pytest.approx(np.sqrt(8) * .01)
    close.iloc[235, 1] = np.nan
    assert pd.isna(study.signals(close)[1].cutoff.iloc[-1])


def test_rank_ties_and_cost():
    r = np.array([[0, 1, 1, 1, 0, 0, 0, 0, 0]])
    assert study.pick(r, "weak").tolist() == [[0, 4]]
    assert study.pick(r, "strong").tolist() == [[1, 2]]
    assert study.net(.1, .001) == pytest.approx(1.1 * .999 / 1.001 - 1)


def test_B_uses_only_same_year_same_sign_nontriggers():
    f = pd.DataFrame(dict(year=[2012] * 5 + [2013, 2013],
                          up=[False, False, True, True, True, True, True],
                          trigger=[True, False, True, False, False, False, True],
                          gross=[9, 1, 9, 2, 4, 5, 9]))
    assert study.matched_control(f).tolist() == [1, 1, 3, 3, 3, 5, 5]
    with pytest.raises(ValueError):
        study.matched_control(f.drop(index=1))


def test_hac_calendar_spacing_and_holm_monotonicity():
    x = np.array([0., 2.])
    assert study.hac(x, np.array([1, 12]))["se"] == pytest.approx(np.sqrt(2) / 2)
    assert study.hac(x, np.array([1, 2]))["se"] == pytest.approx(np.sqrt(2 / 11) / 2)
    assert study.holm([.02, .01, .011, .9]) == pytest.approx([.04, .04, .04, .9])


@pytest.fixture(scope="module")
def inputs():
    close, op, _ = study.load()
    returns, s = study.signals(close)
    return close, op, returns, s


def test_dates_and_prices_for_both_lags(inputs):
    close, op, returns, s = inputs
    t = close.index.searchsorted("2001-01-01")
    assert s.cutoff.iloc[t] == pytest.approx(np.quantile(s.sigma.iloc[t-252:t], .9))
    for lag in (1, 2):
        f = study.window(s, returns.to_numpy(), op.to_numpy(), "strong", lag)
        assert len(f) == len(s) - t - lag - 5
        assert f.exit.iloc[-1] == len(s) - 1
        for day in (t, f[f.trigger].day.iloc[0], f.day.iloc[-1]):
            row = f.loc[close.index[day]]
            gross = op.iloc[day + lag + 5] / op.iloc[day + lag] - 1
            names = returns.iloc[day].nlargest(2).index
            assert row.gross == pytest.approx(gross[names].mean())
            assert row.A == pytest.approx(gross.mean())


def test_independent_daily_cash_and_units_ledger(inputs):
    close, op, returns, s = inputs
    o, c = op.to_numpy(), close.to_numpy()
    f = study.window(s, returns.to_numpy(), o, "weak", 1)
    events = f[f.trigger]
    lo = f.day.iloc[0]
    cash = np.full(5, .2)
    units = np.zeros((5, 9))
    book = {r.entry: [r.i, r.j] for r in events.itertuples()}
    expected = [1.]
    rollovers = 0
    for day in range(lo, len(op)):
        slot = day % 5
        if units[slot].any():
            cash[slot] = (units[slot] @ o[day]) * .9995
            units[slot] = 0
            rollovers += day in book
        if day in book:
            pair = book[day]
            units[slot, pair] = cash[slot] / 2 / 1.0005 / o[day, pair]
            cash[slot] = 0
        expected.append(cash.sum() + (units @ c[day]).sum())
    assert rollovers > 0 and not units.any()
    nav = study.account(events, o, c, lo, len(op) - 1, .0005)
    np.testing.assert_allclose(nav, expected, rtol=1e-12, atol=1e-12)


def test_exported_controls_and_decisions():
    result, tables = study.run()
    assert len(result["candidates"]) == 6
    assert result["raw_triggers"] == 743
    assert json.loads((study.HERE / "results.json").read_text()) == result
    daily = json.loads((study.HERE / "windows.json").read_text())
    for name, data in tables.items():
        assert daily[name] == json.loads(json.dumps(data))
        if name.endswith("_controls"):
            continue
        controls = daily[name + "_controls"]
        groups = {}
        for date, up, gross in controls["rows"]:
            groups.setdefault((date[:4], up), []).append(gross)
        assert len(groups) == 52
        assert len(data["rows"]) == 740
        for values in data["rows"]:
            e = dict(zip(data["columns"], values))
            assert e["B"] == pytest.approx(np.mean(groups[e["date"][:4], e["up"]]))
    for row in result["candidates"].values():
        main = row["cases"]["base"]
        assert row["p"] == max(main["A"]["p"], main["B"]["p"])
        assert not row["observe"]
        assert row["holm"] > .05
