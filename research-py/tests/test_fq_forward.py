"""Synthetic forward publications only. No real prices, lockbox or ledger."""
from contextlib import contextmanager
from copy import deepcopy
from datetime import datetime
import json

import numpy as np
import pandas as pd
import pytest

from factorlab import forward, fq_site as fq

FIRST = "2026-12-05T13:00:00Z"
NEXT = "2027-01-05T13:00:00Z"
NOV = "2026-11-26"
DEC = "2026-12-31"
DAYS = pd.bdate_range("2026-05-01", "2027-01-05")


def screen(asof=NOV):
    return dict(asof=asof, rows=dict(code=["600000"], rank={k: [1] for k in fq.PRESETS},
                                     top={k: [1] for k in fq.PRESETS}))


@pytest.fixture
def inputs(tmp_path, monkeypatch):
    monkeypatch.setattr(fq, "ROOT", tmp_path)
    monkeypatch.setattr(fq, "OUT", tmp_path)
    monkeypatch.setattr(fq.guard.Lockbox, "__init__", lambda self: None)
    monkeypatch.setattr(fq.guard.Lockbox, "interval", lambda self, market: (None, pd.Timestamp("2026-11-30")))
    doc = forward.empty_doc("cn", "fixture")
    doc["generated_at"] = FIRST
    path = tmp_path / fq.OFFICIAL
    path.parent.mkdir(parents=True)
    path.write_text(json.dumps(doc))
    panel = {k: pd.DataFrame(10., index=DAYS, columns=["600000", "600001"]) for k in fq.FORWARD_FIELDS}
    panel["amount"][:] = 1e9
    panel["mcap_float"]["600000"] = 2e10
    for field in ("is_suspended", "limit_up", "limit_down"):
        panel[field][:] = 0
    sec = pd.DataFrame(dict(code=["600000", "600001"], list_date=DAYS[0], delist_date=pd.NaT))
    monkeypatch.setattr(fq.store, "read_securities", lambda market: sec)
    monkeypatch.setattr(fq, "price_panel", lambda fields, start, end: {
        k: panel[k].loc[start:end] for k in fields
    })
    return panel


@pytest.fixture
def first(inputs):
    return fq.export_forward(screen(), DAYS[DAYS <= "2026-12-04"], FIRST, {})


def official_doc():
    doc = json.loads((fq.ROOT / fq.OFFICIAL).read_text())
    doc["generated_at"] = NEXT
    doc["candidates"]["cn_multi4"]["rows"] = forward.build_rows_from_series(
        pd.Series([0.02], index=pd.to_datetime([DEC])), now=datetime.fromisoformat(NEXT))
    return doc


def publish(first):
    return fq.export_forward(screen(DEC), DAYS, NEXT, first)


def test_preserves_initial_fallback_and_adds_neutral_only_in_december(first):
    prev = deepcopy(first)
    (fq.ROOT / fq.OFFICIAL).write_text(json.dumps(official_doc()))
    nxt = publish(first)
    assert first == prev
    nov, dec = nxt["snapshots"]
    assert nov["asof"] == NOV and nov["frozenAt"] == FIRST
    assert fq.NEUTRAL_EP not in nov["realized"]["byPreset"]
    assert nov["realized"]["periodEnd"] == DEC
    assert fq.NEUTRAL_EP in dec["holdings"] and "realized" not in dec
    assert nxt["official"][0]["months"] == [dict(period="2026-12", value=0.02)]
    assert publish(nxt) == nxt
    for value in [0.01, None]:
        doc = official_doc()
        c = doc["candidates"]["cn_multi4"]
        if value is None:
            c["rows"].clear()
        else:
            c["rows"][0].update(ret=value, cum_mean=value)
        (fq.ROOT / fq.OFFICIAL).write_text(json.dumps(doc))
        with pytest.raises(ValueError, match="正式"):
            publish(nxt)


@pytest.mark.parametrize("change", [
    lambda s: s.update(frozenAt="2026-11-26T06:59:59Z"),
    lambda s: s.update(frozenAt="2026-12-05"),
    lambda s: s.update(frozenAt=NEXT),
    lambda s: s.update(asof="2026-11-26 00:00:00"),
    lambda s: s.update(asof="2026-11-28"),
    lambda s: s["holdings"].pop("cn_ep_ttm"),
    lambda s: s["holdings"].update(cn_ep_ttm_neutral=s["holdings"]["cn_ep_ttm"]),
    lambda s: s["holdings"]["cn_ep_ttm"].update(wCap=[True]),
    lambda s: s["holdings"]["cn_ep_ttm"].update(wCap=[0.1]),
    lambda s: s["holdings"]["cn_ep_ttm"].update(wCap=[0.5, 0.5], code=["600000"] * 2),
    lambda s: s["holdings"]["cn_ep_ttm"].update(code=["600099"]),
])
def test_invalid_published_snapshots_do_not_get_replayed(first, change):
    change(first["snapshots"][0])
    with pytest.raises(ValueError):
        publish(first)


def test_no_duplicate_missing_or_reordered_snapshots(first):
    nov, dec = publish(first)["snapshots"]
    for rows in ([nov, nov], [dec], [dec, nov], [nov, dict(dec, asof="2027-01-29")]):
        with pytest.raises(ValueError):
            fq.ensure_frozen([], rows)
        with pytest.raises(ValueError):
            publish(dict(first, snapshots=rows))
    with pytest.raises(ValueError):
        publish({})


@pytest.mark.parametrize("patch", [
    dict(netOfCost=1), dict(univEw=None), dict(univCap=True), dict(byPreset={}),
    dict(periodEnd="2026-12-30"), dict(periodEnd="2027-01-01"),
])
def test_invalid_realized_not_silently_overwritten(first, patch):
    nxt = publish(first)
    nxt["snapshots"][0]["realized"].update(patch)
    with pytest.raises(ValueError):
        publish(nxt)


@pytest.mark.parametrize("change", [
    lambda r: r.update(frozen_at="2026-12-31T23:59:59Z"),
    lambda r: r.update(frozen_at="2027-01-06T00:00:00Z"),
    lambda r: r.update(frozen_at="2027-01-01"),
    lambda r: r.update(period_end="2027-01-01"),
    lambda r: r.update(month="2027-01", period_end="2027-01-29"),
    lambda r: r.update(n_periods=True), lambda r: r.update(ret=np.nan),
    lambda r: r.update(cum_mean=0.03), lambda r: r.update(top_ret=0.05, univ_ret=0.04),
])
def test_official_rejects_bad_rows(first, change):
    doc = official_doc()
    change(doc["candidates"]["cn_multi4"]["rows"][0])
    (fq.ROOT / fq.OFFICIAL).write_text(json.dumps(doc))
    with pytest.raises(ValueError):
        publish(first)


@pytest.mark.parametrize("patch", [
    dict(prereg="other"), dict(metric="tmu_cap"), dict(source_hash="changed"), dict(last_error="error"),
    dict(withdrawn=True), dict(rows=None),
])
def test_official_rejects_mismatched_source(first, patch):
    doc = official_doc()
    doc["candidates"]["cn_multi4"].update(patch)
    (fq.ROOT / fq.OFFICIAL).write_text(json.dumps(doc))
    with pytest.raises(ValueError):
        publish(first)


def test_rejects_bad_selection_and_future_or_unfinished_signals(first):
    for bad in ([(0, 1)], [(1, True)], [(1, 0)], [(1, 1), (2, 0)]):
        bad_screen = screen(DEC)
        bad_screen["rows"]["rank"]["cn_ep_ttm"] = [rank for rank, _ in bad]
        bad_screen["rows"]["top"]["cn_ep_ttm"] = [top for _, top in bad]
        with pytest.raises(ValueError):
            fq.export_forward(bad_screen, DAYS, NEXT, first)
    for asof, now in (("2026-12-30", NEXT), (DEC, FIRST), (DEC, "2027-02-01T00:00:00Z")):
        with pytest.raises(ValueError):
            fq.export_forward(screen(asof), DAYS, now, first)


def test_no_month_end_freeze_while_utc_month_open(first):
    days = DAYS[DAYS <= DEC]
    now = "2026-12-31T16:01:00Z"
    doc = fq.export_forward(screen(), days, now, first)
    assert "realized" not in doc["snapshots"][0]


def test_missing_trading_day_or_invalid_growth_cannot_be_silently_skipped(first, inputs, monkeypatch):
    with monkeypatch.context() as m:
        m.setitem(inputs, "close_adj", inputs["close_adj"].drop(pd.Timestamp("2026-12-15")))
        with pytest.raises(ValueError):
            publish(first)
    real = fq.simulate_portfolios

    def missing(*args):
        daily = real(*args)
        daily.iloc[0, 0] = np.nan
        return daily

    monkeypatch.setattr(fq, "simulate_portfolios", missing)
    with pytest.raises(ValueError):
        publish(first)


@pytest.mark.parametrize("field", ["open", "close_adj"])
def test_missing_trade_price_does_not_turn_into_flat_return(first, inputs, field):
    inputs[field].loc["2026-12-01", "600000"] = np.nan
    with pytest.raises(ValueError, match="报价"):
        publish(first)


def test_frozen_signal_cannot_use_screen_generated_after_export(first):
    bad = dict(screen(DEC), generatedAt="2027-01-06T12:00:00Z")
    with pytest.raises(ValueError, match="生成时间"):
        fq.export_forward(bad, DAYS, NEXT, first)


@pytest.mark.parametrize("change", ["delete", "replace"])
@pytest.mark.parametrize("file", ["screen-cn.json", "forward-cn.json", fq.OFFICIAL, "securities.parquet", "prices"])
def test_main_rechecks_inputs_under_lock(tmp_path, first, monkeypatch, file, change):
    envelope = fq._envelope()
    monkeypatch.setattr(fq, "_envelope", lambda: envelope)
    monkeypatch.setattr(envelope, "now_iso", lambda: NEXT)
    monkeypatch.setattr(envelope, "write_enveloped", lambda *a, **kw: pytest.fail("stale publish"))
    market = tmp_path / "prices"
    market.touch()
    monkeypatch.setattr(fq, "price_path", lambda: market)
    monkeypatch.setattr(fq, "price_bar_counts", lambda: pd.Series(1, index=DAYS))
    monkeypatch.setattr(fq.store, "market_dir", lambda _: tmp_path)
    (tmp_path / "securities.parquet").touch()
    published_screen = dict(screen(DEC), generatedAt=NEXT, asOf=DEC, schema="fq-screen-cn/1",
                            presets=[fq.preset_meta(key, "") for key in fq.PRESETS])
    (tmp_path / "screen-cn.json").write_text(json.dumps(published_screen))
    (tmp_path / "forward-cn.json").write_text(json.dumps(first))

    @contextmanager
    def locked(self):
        path = tmp_path / file
        if change == "delete":
            path.unlink()
        else:
            path.write_text(json.dumps({"new": True}))
        yield

    monkeypatch.setattr(fq.guard.TrialLedger, "locked", locked)
    with pytest.raises(RuntimeError, match="变动"):
        fq.main(["forward"])


def test_forward_requires_matching_published_screen_decisions():
    screen_doc = dict(screen(DEC), generatedAt=NEXT, asOf=DEC, schema="fq-screen-cn/1",
                      presets=[fq.preset_meta(key, "") for key in fq.PRESETS])
    fq._check_published_screen(screen_doc)
    for patch in ({"verdict": "lockbox_passed"}, {"components": []}, {"verdictMetric": "tmu_cap"},
                  {"verdictSource": "other"}, {"posthoc": False}):
        modified = deepcopy(screen_doc)
        next(p for p in modified["presets"] if p["key"] == "cn_multi4").update(patch)
        with pytest.raises(ValueError, match="cn_multi4"):
            fq._check_published_screen(modified)
    with pytest.raises(ValueError, match="数据日"):
        fq._check_published_screen(dict(screen_doc, asOf=NOV))


def test_freeze_before_next_month_then_settle_without_moving_freeze_time(first):
    close_batch = "2026-12-31T09:30:00Z"
    frozen = fq.export_forward(screen(DEC), DAYS[DAYS <= DEC], close_batch, first)
    assert len(frozen["snapshots"]) == 2
    assert all("realized" not in row for row in frozen["snapshots"])
    settled = publish(frozen)
    assert settled["snapshots"][0]["realized"]["periodEnd"] == DEC
    assert settled["snapshots"][1] == frozen["snapshots"][1]
    assert settled["snapshots"][1]["frozenAt"] == close_batch
