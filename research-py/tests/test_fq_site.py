import copy
import json

import numpy as np
import pandas as pd
import pytest

from factorlab import backtest, evaluate, fq_site
from factorlab.calendar import month_end_dates
from factorlab.preprocess import standard_pipeline


NOW = "2026-12-05T13:00:00Z"
NEUTRAL_EP_NOTE = "行业中性低 PE 的判定说明"


@pytest.fixture
def screen_inputs():
    days = pd.bdate_range("2025-08-01", "2026-11-30")
    asof = days[-1]
    codes = pd.Index([f"{i:06d}" for i in range(20)])
    months = month_end_dates(days)
    keys = fq_site.FACTORS.keys() | {fq_site.registered_factor(key) for key in fq_site.PRESETS}
    needs = set().union(*(fq_site.get(k).needs for k in keys))
    daily = needs - set(fq_site.fin.PROVIDES)
    daily |= fq_site.UNIVERSE_FIELDS | {"is_st", "industry"}
    panel = {key: pd.DataFrame(10.0, index=days, columns=codes) for key in daily}
    panel.update({key: pd.DataFrame(1.0, index=months, columns=codes)
                  for key in needs & set(fq_site.fin.PROVIDES)})
    panel["is_suspended"] = pd.DataFrame(False, index=days, columns=codes)
    panel["is_st"] = pd.DataFrame(False, index=days, columns=codes)
    panel["industry"] = pd.DataFrame("机械设备", index=days, columns=codes)
    panel["industry"].loc[:, codes[-1]] = "银行"
    panel["amount"][:] = 1e7
    panel["mcap_float"].iloc[:, :] = (np.arange(len(codes)) + 1) * 1e8
    panel["fin_ni_ttm"].loc[asof, codes[10:13]] = [-1, np.nan, 0]
    panel["fin_roe"].loc[asof] = np.arange(len(codes)) / 100
    panel["fin_accruals"].loc[asof] = np.arange(len(codes)) / 200
    panel["fin_mcap"][:] = 10
    securities = pd.DataFrame({"code": codes, "name": codes, "list_date": days[0], "delist_date": pd.NaT})
    periods = pd.Series(pd.Timestamp("2026-09-30"), index=codes)
    return panel, securities, periods, asof


def test_percentiles_follow_direction_with_small_groups_and_missing():
    groups = pd.Series(["银行"] * 5 + ["石油石化"] * 3 + [None])
    values = pd.Series([1, 2, 3, 4, 5, 1, 2, np.nan, 3])
    pct, scope = fq_site.percentiles(values, -1, groups)
    assert pct.iloc[0] == 100
    assert pct.iloc[4] == 20
    assert pct.iloc[5] == pytest.approx(values.mul(-1).rank(pct=True).iloc[5] * 100)
    assert pd.isna(pct.iloc[7])
    assert scope.tolist() == [0] * 5 + [1] * 4


def test_preset_matches_engine_selection_with_ties_and_missing():
    cols = ["600008", "000007", "600003", "000004", "600005", "000006", "000003", "000002"]
    raw = pd.DataFrame([[1, 1, 2, np.nan, 1, 2, 2, 9]], columns=cols)
    pool = pd.DataFrame([[True, True, True, True, True, True, True, False]], columns=cols)
    caps = pd.Series([10, 10, 10, 10, 10, 10, np.nan, 10], index=cols)
    scores, rank, selected = fq_site.preset_selection(raw, pool, caps, 1)
    expected = standard_pipeline(raw, pool).iloc[0].where(caps > 0)
    keys = backtest.tie_keys(cols)
    np.testing.assert_array_equal(selected, backtest.select_top(expected.to_numpy(), keys, top_q=0.2))
    assert selected.sum() == 1
    assert rank[selected].tolist() == [1]
    assert scores.notna().sum() == 5


def test_screen_schema_financial_loss_and_missing(screen_inputs, monkeypatch):
    def forbidden(*args, **kwargs):
        pytest.fail("Publishing must not run a research evaluation")

    monkeypatch.setattr(evaluate, "evaluate_factor", forbidden)
    monkeypatch.setattr(backtest, "_backtest", forbidden)
    monkeypatch.setattr(backtest, "_backtest_vs_universe", forbidden)
    panel, securities, periods, asof = screen_inputs
    screen = fq_site.make_screen(panel, securities, periods, asof, NOW, dict(prices="prices", fin="fin"),
                                 neutral_ep_note=NEUTRAL_EP_NOTE)
    rows = screen["rows"]
    assert screen["schema"] == "fq-screen-cn/1"
    assert screen["universe"]["afterSizeCut"] == 14
    assert screen["universe"]["inUniverse"] == 20
    assert set(rows) == {"code", "name", "ind", "mcap", "mcapFloat", "amt20", "sizeTier", "flags", "reportPeriod",
                         "f8", "display", "pct", "pctScope", "scores", "rank", "top"}
    for key, column in rows.items():
        if isinstance(column, dict):
            assert set(column) == set(fq_site.FACTORS if key in {"display", "pct", "pctScope"} else fq_site.PRESETS)
            assert all(len(v) == 20 for v in column.values())
        else:
            assert len(column) == 20
    assert rows["flags"][-1] & fq_site.FLAG["FINANCIAL"]
    assert not rows["flags"][-1] & fq_site.FLAG["OUT_OF_UNIVERSE"]
    assert rows["display"]["cn_gpa_ttm"][-1] is None
    assert rows["display"]["cn_accruals"][-1] is None
    assert rows["pct"]["cn_gpa_ttm"][-1] is None
    assert rows["pct"]["cn_accruals"][-1] is None
    assert rows["display"]["cn_roe_ttm"][-1] == 19
    assert all(rows["display"]["cn_ep_ttm"][i] is None for i in (10, 11, 12))
    assert rows["flags"][10] & fq_site.FLAG["LOSS"]
    assert not rows["flags"][11] & fq_site.FLAG["LOSS"]
    assert rows["flags"][12] & fq_site.FLAG["LOSS"]
    assert rows["pct"]["cn_ep_ttm"][10] < rows["pct"]["cn_ep_ttm"][9]
    assert rows["pct"]["cn_ep_ttm"][11] is None
    assert rows["flags"][0] & fq_site.FLAG["SIZE_CUT"]
    assert all(rows["top"][key][0] == 0 and rows["rank"][key][0] is None for key in fq_site.PRESETS)
    json.dumps(screen, allow_nan=False)


def test_quality_keeps_registered_financial_inputs(screen_inputs):
    panel, securities, periods, asof = screen_inputs
    bank = panel["close_adj"].columns[-1]
    panel["fin_gpa"][bank] = np.nan  # The fundamentals provider already applies this restriction.
    panel["fin_accruals"][bank] = -1
    screen = fq_site.make_screen(panel, securities, periods, asof, NOW, dict(prices="prices", fin="fin"),
                                 neutral_ep_note=NEUTRAL_EP_NOTE)
    _, pool, _ = fq_site.universe_rows(panel, asof, securities)
    spec = fq_site.get("cn_quality")
    pct, rank, top = fq_site.preset_selection(spec(panel, [asof]), pool, panel["mcap_float"].loc[asof], spec.direction)
    rows = screen["rows"]
    assert rows["scores"]["cn_quality"] == fq_site.numbers(pct)
    assert rows["rank"]["cn_quality"] == [int(r) if np.isfinite(r) else None for r in rank]
    assert rows["top"]["cn_quality"] == top.astype(int).tolist()


def test_neutral_ep_matches_repaired_engine_and_uses_same_day_industry(screen_inputs):
    panel, securities, periods, asof = screen_inputs
    codes = panel["close"].columns
    panel["fin_ni_ttm"].loc[asof] = np.sin(np.arange(len(codes)))
    panel["industry"].loc[asof, codes[10:15]] = "银行"
    panel["industry"].loc[asof, codes[-2]] = None  # Older industry still exists for display.
    screen = fq_site.make_screen(panel, securities, periods, asof, NOW, {}, neutral_ep_note=NEUTRAL_EP_NOTE)
    _, pool, _ = fq_site.universe_rows(panel, asof, securities)
    raw = fq_site.get("cn_ep_ttm")(panel, [asof])
    cap = panel["mcap_float"].loc[[asof]]
    values = standard_pipeline(raw, pool, 5, np.log(cap), panel["industry"].loc[[asof]], "zscore").iloc[0]
    keys = backtest.tie_keys(codes)
    ranks = {i: rank for rank, i in enumerate(backtest.order_desc(values.to_numpy(), keys), start=1)}
    rows = screen["rows"]
    key = fq_site.NEUTRAL_EP
    assert rows["scores"][key] == fq_site.numbers(values.rank(pct=True) * 100)
    assert rows["rank"][key] == [ranks.get(i) for i in range(len(codes))]
    assert rows["top"][key] == backtest.select_top(values.to_numpy(), keys, top_q=0.2).astype(int).tolist()
    assert rows["top"][key].count(1) == 3
    assert rows["ind"][-2] != -1
    assert rows["rank"][key][-2] is None
    panel["industry"].loc[asof] = None
    with pytest.raises(ValueError, match="需要点时行业"):
        fq_site.make_screen(panel, securities, periods, asof, NOW, {}, neutral_ep_note=NEUTRAL_EP_NOTE)


@pytest.mark.parametrize(("counts", "expected"), [
    ([100, 100, 97], "2026-11-26"),  # Above 95% of listings, below 98% of the prior day.
    ([95, 95, 94], "2026-11-26"),    # Above 98% of prior quotes, below 95% of listings.
    ([100, 100, 98], "2026-11-27"),  # Equality at 98% is accepted.
])
def test_screen_date_uses_both_quote_coverage_thresholds(counts, expected):
    days = pd.to_datetime(["2026-11-25", "2026-11-26", "2026-11-27"])
    securities = pd.DataFrame({"code": range(100), "list_date": days[0], "delist_date": pd.NaT})
    day, note = fq_site.screen_date(pd.Series(counts, index=days), securities, NOW)
    assert fq_site.iso(day) == expected
    assert ("2026-11-27 行情未完整更新" in note) == (expected == "2026-11-26")


def test_screen_date_rolls_back_at_most_five_sessions():
    days = pd.bdate_range("2026-11-18", periods=8)
    securities = pd.DataFrame({"code": range(100), "list_date": days[0], "delist_date": pd.NaT})
    counts = pd.Series([100, 100, 100, 90, 90, 90, 90, 90], index=days)
    day, note = fq_site.screen_date(counts, securities, NOW)
    assert day == days[-6]
    assert fq_site.iso(days[-1]) in note
    assert fq_site.iso(days[-5]) in note
    counts.iloc[2] = 90
    with pytest.raises(ValueError, match="行情完整性仍未达标"):
        fq_site.screen_date(counts, securities, NOW)


def test_screen_date_respects_cutoff_when_newer_bars_exist():
    days = pd.DatetimeIndex(["2026-11-25", "2026-11-26", "2026-11-27", "2026-11-30", "2026-12-01"])
    counts = pd.Series(100, index=days)
    securities = pd.DataFrame({"code": range(100), "list_date": days[0], "delist_date": pd.NaT})
    day, note = fq_site.screen_date(counts, securities, NOW, cutoff=days[1])
    assert day == days[1]
    assert note == "本次以 2026-11-26 为截面截止日。"


def test_only_listed_names_with_a_bar_in_lookback_get_inferred_suspension(screen_inputs):
    panel, securities, periods, asof = screen_inputs
    last_two = panel["close"].index[-2:]
    codes = panel["close"].columns
    for field in ("close", "close_adj", "volume"):
        panel[field].loc[asof, codes[[-1, -2, -3]]] = np.nan
        panel[field].loc[last_two[0], codes[-2]] = np.nan
        panel[field].loc[:, codes[-4]] = np.nan
    securities.loc[securities["code"] == codes[-3], "delist_date"] = asof
    screen = fq_site.make_screen(panel, securities, periods, asof, NOW, dict(prices="prices", fin="fin"),
                                 neutral_ep_note=NEUTRAL_EP_NOTE)
    flags = dict(zip(screen["rows"]["code"], screen["rows"]["flags"]))
    assert flags[codes[-1]] & fq_site.FLAG["SUSPENDED"]
    assert flags[codes[-1]] & fq_site.FLAG["OUT_OF_UNIVERSE"]
    assert flags[codes[-2]] & fq_site.FLAG["SUSPENDED"]
    assert not flags[codes[-4]] & fq_site.FLAG["SUSPENDED"]
    assert codes[-3] not in flags


def test_bse_migrated_codes_are_removed_from_rows_and_listed_count(screen_inputs):
    panel, securities, periods, asof = screen_inputs
    old = ["832317", "833874", "833994", "832171"]
    extra = pd.DataFrame({
        "code": [*old, "920171", "831000"],
        "name": ["观典防务", "泰祥股份", "翰博高新", "志晟信息", "志晟信息", "仍在市"],
        "exchange": "BSE",
        "list_date": pd.Timestamp("2021-11-15"),
        "delist_date": pd.NaT,
    })
    securities = pd.concat([securities, extra], ignore_index=True)
    codes = panel["close"].columns.append(pd.Index(extra["code"]))
    panel = {name: values.reindex(columns=codes) for name, values in panel.items()}
    screen = fq_site.make_screen(panel, securities, periods.reindex(codes), asof, NOW, {}, neutral_ep_note=NEUTRAL_EP_NOTE)
    assert screen["universe"]["listed"] == 22
    assert set(old).isdisjoint(screen["rows"]["code"])
    assert {"920171", "831000"}.issubset(screen["rows"]["code"])
    corrected = fq_site.screen_securities(securities).set_index("code")
    assert corrected.at["832171", "delist_date"] == pd.Timestamp("2025-10-09")
    assert pd.isna(corrected.at["831000", "delist_date"])
    assert securities["delist_date"].isna().all()


def trial(trial_id="record", **changes):
    return {
        "event": "evaluate", "trial_id": trial_id, "factor": "cn_ep_ttm", "source_hash": "hash",
        "mode": "explore", "status": "ok", "family": "R2-cn-value", "ts": "2026-11-25T00:00:00Z",
        "config": {"preprocess": {"neutralize": None}}, "config_hash": "conf", "params_hash": "params",
        "data_snapshot": "data", "stats": {"tmu_ew_t_nw": 0.0},
        "sample": {"first_period": "2005-01-31", "last_period_end": "2023-09-28", "n_periods": 224},
        "series_path": "series.csv", **changes,
    }


def published_ep(neutral=False, mode="explore"):
    pp = {"mad_n": 5, "neutralize": "size+industry"} if neutral else None
    _, identity, *_ = evaluate._identity("cn", "cn_ep_ttm", preprocess=pp)
    trial_id = "20261127T014535197884-cn_ep_ttm-cf047e-efc06e"
    if neutral:
        trial_id = ("20261127T022713189341-cn_ep_ttm-cf047e-300c91" if mode == "explore" else
                    "20261127T022924092742-cn_ep_ttm-cf047e-300c91")
    return trial(trial_id, **identity, market="cn", mode=mode, series_path=f"series/cn/{trial_id}.csv",
                 family=fq_site.NEUTRAL_FAMILY if neutral else "R2-cn-value",
                 data_snapshot="7d8ab44650c80957+03754c609093d483")


def test_evidence_does_not_inherit_reruns_or_new_validation():
    plain, neutral, validate = published_ep(), published_ep(True), published_ep(True, "validate")
    records = [plain, neutral, validate, dict(plain, trial_id="new-validation", mode="validate")]
    for rec in (plain, neutral, validate):
        for i, changes in enumerate(({}, {"params_hash": "other"}, {"config_hash": "other"})):
            records.append(dict(rec, trial_id=f"rerun-{i}", ts="2027-01-01T00:00:00Z", **changes))
    spec = fq_site.get("cn_ep_ttm")
    assert fq_site.evidence_records(records, spec, False) == (plain, None)
    assert fq_site.evidence_records(records, spec, True) == (neutral, validate)
    with pytest.raises(ValueError, match="validate"):
        fq_site.evidence_records([r for r in records if r is not validate], spec, True)
    with pytest.raises(ValueError, match="explore"):
        fq_site.evidence_records(records + [plain], spec, False)


@pytest.mark.parametrize("changes", [
    {"status": "error"}, {"mode": "confirm"}, {"market": "us"}, {"source_hash": "other"},
    {"family": "R2-cn-listed-only"}, {"config": {"rebalance": "W"}}, {"config_hash": "other"},
    {"params_hash": "other"}, {"data_snapshot": "other"}, {"sample": {"last_period_end": "2023-10-01"}},
    {"series_path": "series/cn/other.csv"},
])
def test_evidence_rejects_invalid_published_trial(changes):
    with pytest.raises(ValueError, match="explore"):
        fq_site.evidence_records([dict(published_ep(), **changes)], fq_site.get("cn_ep_ttm"), False)


def test_evidence_fields():
    stats = fq_site.evidence_stats(trial())
    assert stats["tmuEwT"] is None
    assert stats["bt"]["cap"]["topMaxdd"] is None
    assert set(stats) == ({"trialId", "mode", "sourceHash", "paramsHash", "configHash", "dataSnapshot",
                           "firstPeriod", "lastPeriodEnd", "nPeriods", "bt"} | fq_site.STAT_FIELDS.keys())


def test_neutral_ep_note_uses_ledger_t_statistics():
    explore = trial(stats={"tmu_cap_t_nw": 2.3030817657379345})
    validate = trial(stats={"tmu_cap_t_nw": 2.1455930730447066})
    assert "市值加权超额 t 2.30，换另一批股票 2.15" in fq_site.neutral_ep_verdict_note(explore, validate)


def test_series_preserves_month_and_returns_when_rank_ic_is_missing():
    dates = pd.DatetimeIndex(["2023-07-31", "2023-08-31", "2023-09-28", "2023-10-31"])
    frame = pd.DataFrame(0.01, index=dates, columns=list(fq_site.SERIES_FIELDS.values()))
    frame.loc["2023-08-31", "rank_ic"] = np.nan
    frame.loc["2023-08-31", "top_cap"] = -0.025

    class Ledger:
        def load_series(self, path, *, sha256=None):
            assert path == "series.csv"
            assert sha256 is None
            return frame

    rec = trial()
    rec["sample"]["n_periods"] = 2
    series = fq_site.evidence_series(Ledger(), rec)
    assert series["date"] == ["2023-07-31", "2023-08-31", "2023-09-28"]
    assert series["rankIc"] == [0.01, None, 0.01]
    assert series["topCap"] == [0.01, -0.025, 0.01]
    assert all(len(values) == 3 for values in series.values())


def test_evidence_checks_recorded_series_digest(tmp_path, monkeypatch):
    ledger = fq_site.guard.TrialLedger()
    monkeypatch.setattr(ledger, "root", tmp_path)
    frame = pd.DataFrame(0.01, index=pd.DatetimeIndex(["2023-09-28"]), columns=list(fq_site.SERIES_FIELDS.values()))
    path = tmp_path / "series.csv"
    frame.to_csv(path)
    rec = trial(series_sha256=fq_site.hashlib.sha256(path.read_bytes()).hexdigest())
    rec["sample"]["n_periods"] = 1
    assert fq_site.evidence_series(ledger, rec)["date"] == ["2023-09-28"]
    path.write_bytes(path.read_bytes() + b"\n")
    with pytest.raises(ValueError, match="摘要"):
        fq_site.evidence_series(ledger, rec)


def test_forward_freeze_allows_only_additions():
    first = {"asof": "2026-11-30", "frozenAt": NOW, "holdings": {"cn_ep_ttm": {"code": ["600000"], "wCap": [1]}}}
    fresh = {**first, "realized": {"periodEnd": "2026-12-31", "univCap": 0.02}}
    fq_site.ensure_frozen([first], [fresh, {"asof": "2026-12-31"}])
    changed = copy.deepcopy(fresh)
    changed["realized"]["univCap"] = 0.03
    with pytest.raises(ValueError, match="已冻结月份"):
        fq_site.ensure_frozen([fresh], [changed])
    with pytest.raises(ValueError, match="已冻结月份"):
        fq_site.ensure_frozen([first], [{**first, "asof": "2026-11-27"}])
    with pytest.raises(ValueError, match="已冻结月份"):
        fq_site.ensure_frozen([first], [])


def test_forward_open_constraints_and_costs(monkeypatch):
    days = pd.DatetimeIndex(["2026-11-27", "2026-11-30", "2026-12-01", "2026-12-02"])
    codes = ["600001", "600002", "600003"]
    panel = {field: pd.DataFrame(10.0, index=days, columns=codes) for field in fq_site.FORWARD_FIELDS}
    panel["amount"][:] = 1e9
    for field in ("is_suspended", "limit_up", "limit_down"):
        panel[field][:] = 0
    panel["limit_up"].loc[days[2], codes[0]] = 1
    panel["is_suspended"].loc[days[2], codes[1]] = 1
    panel["open"].loc[days[2], codes[2]] = 12
    panel["close"].loc[days[2], codes[2]] = 15
    panel["close_adj"] = panel["close"].copy()
    securities = pd.DataFrame({"code": codes, "delist_date": pd.NaT})
    holdings = dict(code=codes, wCap=[0.5, 0.25, 0.25])
    snap = {"asof": "2026-11-27", "holdings": {key: holdings for key in fq_site.PRESETS}}
    entries = fq_site.calendar_entries(days, [snap], days[1])
    assert list(entries) == [days[2]]
    entries = {day: {**s["holdings"], "universe": holdings} for day, s in entries.items()}

    def forbidden(*args, **kwargs):
        pytest.fail("Forward replay must not run a research evaluation")

    monkeypatch.setattr(evaluate, "evaluate_factor", forbidden)
    monkeypatch.setattr(backtest, "_backtest", forbidden)
    monkeypatch.setattr(backtest, "_backtest_vs_universe", forbidden)
    result = fq_site.simulate_portfolios(panel, securities, entries)
    cost = 0.00026 + 0.004  # No 10 valid prior observations yet.
    assert result.loc[days[2], ("cn_ep_ttm", "Cap")] == pytest.approx(15 / 12 * (1 - cost))
    assert result.loc[days[2], ("universe", "Ew")] == pytest.approx(15 / 12 * (1 - cost))
    assert days[1] not in result.index


def test_forward_output_schema_and_no_unfinished_realized(monkeypatch):
    days = pd.DatetimeIndex(["2026-11-27", "2026-11-30", "2026-12-01", "2026-12-04"])
    screen = {"asof": "2026-11-30", "rows": {"code": ["600000"], "rank": {k: [1] for k in fq_site.PRESETS},
                                              "top": {k: [1] for k in fq_site.PRESETS}}}
    cap = pd.DataFrame([[4e9]], index=[days[1]], columns=["600000"])
    monkeypatch.setattr(fq_site, "price_panel", lambda *args: {"mcap_float": cap})
    monkeypatch.setattr(fq_site.store, "read_securities", lambda _market: pd.DataFrame())
    monkeypatch.setattr(fq_site, "official_forward", lambda *args: [])
    result = fq_site.export_forward(screen, days, NOW, {})
    assert result["schema"] == "fq-forward-cn/1"
    assert set(result) == {"schema", "generatedAt", "note", "official", "snapshots"}
    assert set(result["snapshots"][0]) == {"asof", "frozenAt", "holdings"}
    assert result["snapshots"][0]["holdings"]["cn_multi4"] == {"code": ["600000"], "wCap": [1.0]}
    assert fq_site.NEUTRAL_EP not in result["snapshots"][0]["holdings"]
    json.dumps(result, allow_nan=False)


def test_forward_fills_complete_month_and_carries_positions(monkeypatch):
    days = pd.bdate_range("2026-05-01", "2027-02-01")
    dec = pd.Timestamp("2026-12-31")
    nov = pd.Timestamp("2026-11-30")
    jan = pd.Timestamp("2027-01-29")
    monkeypatch.setattr(fq_site.guard.Lockbox, "__init__", lambda self: None)
    monkeypatch.setattr(fq_site.guard.Lockbox, "interval", lambda self, market: (None, nov))
    codes = ["600000", "600001"]
    panel = {field: pd.DataFrame(10.0, index=days, columns=codes) for field in fq_site.FORWARD_FIELDS}
    panel["amount"][:] = 1e9
    panel["mcap_float"].loc[:, codes[1]] = 2e10
    for field in ("is_suspended", "limit_up", "limit_down"):
        panel[field][:] = 0
    securities = pd.DataFrame({"code": codes, "list_date": days[0], "delist_date": pd.NaT})
    monkeypatch.setattr(fq_site, "price_panel", lambda fields, start, end: {
        field: panel[field].loc[start:end] for field in fields
    })
    snapshots = [
        {"asof": date.date().isoformat(), "holdings": fq_site.snapshot_holdings({
            "asof": date.date().isoformat(),
            "rows": {"code": [codes[1]], "rank": {k: [1] for k in fq_site.PRESETS},
                     "top": {k: [1] for k in fq_site.PRESETS}},
        }, panel["mcap_float"].loc[date])}
        for date in (nov, dec, jan)
    ]
    fq_site.fill_realized(days, snapshots, securities, now="2027-02-01T12:00:00Z")
    assert snapshots[0]["realized"]["periodEnd"] == "2026-12-31"
    assert snapshots[0]["realized"]["byPreset"]["cn_ep_ttm"] == {"topCap": -0.00076, "topEw": -0.00076}
    assert fq_site.NEUTRAL_EP not in snapshots[0]["realized"]["byPreset"]
    assert snapshots[1]["realized"]["periodEnd"] == "2027-01-29"
    assert snapshots[1]["realized"]["byPreset"]["cn_ep_ttm"] == {"topCap": 0, "topEw": 0}
    assert snapshots[1]["realized"]["byPreset"][fq_site.NEUTRAL_EP] == {"topCap": -0.00076, "topEw": -0.00076}
    assert "realized" not in snapshots[2]


def test_screen_rejects_unclosed_future_and_duplicate_bars():
    days = pd.to_datetime(["2026-11-25", "2026-11-26"])
    counts = pd.Series([100, 100], index=days)
    securities = pd.DataFrame({"code": range(100), "list_date": days[0], "delist_date": pd.NaT})
    with pytest.raises(ValueError, match="未收盘"):
        fq_site.screen_date(counts, securities, "2026-11-26T06:59:59Z")
    assert fq_site.screen_date(counts, securities, "2026-11-26T07:00:00Z")[0] == days[-1]
    with pytest.raises(ValueError, match="截止日"):
        fq_site.screen_date(counts, securities, NOW, cutoff=pd.Timestamp("2027-01-31"))
    with pytest.raises(ValueError, match="重复"):
        fq_site.screen_date(pd.concat([counts, counts]), securities, NOW)


@pytest.mark.parametrize("field", ["report_period", "close", "fin_roe"])
def test_screen_rejects_future_inputs_before_scoring(screen_inputs, field):
    panel, securities, periods, asof = screen_inputs
    if field == "report_period":
        periods.iloc[0] = asof + pd.offsets.Day(1)
    else:
        panel[field].loc[asof + pd.offsets.Day(1)] = 1
    with pytest.raises(ValueError, match="未来数据"):
        fq_site.make_screen(panel, securities, periods, asof, NOW, {}, neutral_ep_note=NEUTRAL_EP_NOTE)


@pytest.mark.parametrize("defect", ["gap", "duplicate", "end", "rank_ic", "top_ew", "univ_cap"])
def test_evidence_does_not_publish_broken_monthly_history(defect):
    frame = pd.DataFrame(0.01, index=pd.to_datetime(["2023-07-31", "2023-08-31", "2023-09-28"]),
                         columns=list(fq_site.SERIES_FIELDS.values()))
    rec = trial()
    if defect == "gap":
        frame = frame.iloc[[0, 2]]
    elif defect == "duplicate":
        frame = pd.concat([frame, frame.iloc[:1]])
    elif defect == "end":
        frame = frame.iloc[:2]
    else:
        frame.loc["2023-08-31", defect] = np.nan
    rec["sample"]["n_periods"] = len(frame)

    class Ledger:
        def load_series(self, path, *, sha256=None):
            return frame

    with pytest.raises(ValueError, match="月度"):
        fq_site.evidence_series(Ledger(), rec)
