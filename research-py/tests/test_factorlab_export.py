"""网站导出只用临时登记簿与数据集清单。"""

from __future__ import annotations

import json

import pytest

from factorlab import export_site, multiple


CANDIDATE = {"factor": "alpha", "source_hash": "a" * 12, "params_hash": "b" * 12, "config_hash": "c" * 12}
WINDOW = {"start": "2023-11-01", "end": "2026-11-30"}


@pytest.fixture
def ledger(tmp_path, monkeypatch):
    lockbox = tmp_path / "lockbox.json"
    lockbox.write_text(json.dumps({"budget_candidates": 24, "explore_frac": 0.7, "embargo_months": 1,
                                  "markets": {market: WINDOW for market in ("cn", "hk", "us", "us_kf")}}))
    monkeypatch.setattr(export_site, "LEDGER", tmp_path)
    monkeypatch.setattr(export_site, "LOCKBOX", lockbox)
    monkeypatch.setattr(export_site, "OUT", tmp_path / "factorlab.json")
    return tmp_path


def unseal(market="cn", batch="2026Q4-cn", candidates=None):
    return {"market": market, "batch_id": batch, "candidates": [CANDIDATE] if candidates is None else candidates,
            "preregs": ["d" * 40], "note": "/private/note"}


def confirm(**overrides):
    return {"event": "evaluate", "mode": "confirm", "status": "ok", "market": "cn", "batch_id": "2026Q4-cn",
            **CANDIDATE, "series_path": "/private/monthly.csv", "stats": {"p_tmu": 0.01}, **overrides}


def write_unseals(ledger, *rows):
    (ledger / "unseals.json").write_text(json.dumps(rows))


def write_events(ledger, market, *events):
    (ledger / f"{market}.jsonl").write_text("".join(json.dumps(row) + "\n" for row in events))


def test_confirmations_use_exact_success_and_keep_custom_batch_budget(ledger):
    write_unseals(ledger, unseal(), unseal("us_kf", "L042-2026Q4"), unseal("us_kf", "2027Q1-kf"))
    write_events(ledger, "cn", confirm(), confirm(status="error"), confirm(status="refused"),
                 confirm(mode="forward"), confirm(event="confirm"))
    write_events(ledger, "us_kf", confirm(event="unseal", market="us_kf", batch_id="L042-2026Q4"))

    result = export_site.guard_summary()
    assert result["confirmations"] == [
        {"market": "cn", "batchId": "2026Q4-cn", "factor": "alpha", "sourceHash": "a" * 12,
         "paramsHash": "b" * 12, "configHash": "c" * 12, "status": "confirmed"},
        {"market": "us_kf", "batchId": "2027Q1-kf", "factor": "alpha", "sourceHash": "a" * 12,
         "paramsHash": "b" * 12, "configHash": "c" * 12, "status": "pending"},
    ]
    assert result["customBatches"] == [{"market": "us_kf", "batchId": "L042-2026Q4"}]
    assert result["markets"]["us_kf"] == {**WINDOW, "used": 2, "batches": 2}
    assert result["budget"] == 24
    assert result["confirmationsUnavailable"] is False
    assert "/private" not in json.dumps(result)
    assert "p_tmu" not in json.dumps(result)


@pytest.mark.parametrize(("record", "filename", "status"), [
    (confirm(status="error"), "cn", "pending"),
    (confirm(status=None), "cn", "pending"),
    (confirm(event=None), "cn", "pending"),
    (confirm(batch_id="another-batch"), "cn", "pending"),
    (confirm(batch_id=None), "cn", "invalid"),
    (confirm(market=None), "cn", "invalid"),
    (confirm(market="hk"), "cn", "invalid"),
    (confirm(), "hk", "invalid"),
    (confirm(source_hash="wrong"), "cn", "invalid"),
    (confirm(params_hash=None), "cn", "invalid"),
    (confirm(config_hash=["wrong"]), "cn", "invalid"),
    (confirm(test_override=True), "cn", "invalid"),
    (confirm(factor_kind="registered", config={"nw_lag": 0}, version=1, params={}), "cn", "invalid"),
])
def test_unmatched_confirmations_are_never_promoted(ledger, record, filename, status):
    write_unseals(ledger, unseal())
    write_events(ledger, "cn")
    write_events(ledger, filename, record)

    assert export_site.guard_summary()["confirmations"][0]["status"] == status


def test_other_batches_and_self_consistent_other_markets_are_isolated(ledger):
    other = {**CANDIDATE, "source_hash": "e" * 12}
    write_unseals(ledger, unseal(), unseal(batch="2027Q1-cn", candidates=[other]),
                  unseal("hk", "2026Q4-cn"))
    write_events(ledger, "cn", confirm(), confirm(batch_id="2027Q1-cn", source_hash=other["source_hash"]))
    write_events(ledger, "hk", confirm(market="hk"))

    assert [row["status"] for row in export_site.guard_summary()["confirmations"]] == ["confirmed"] * 3


def test_repeated_success_and_same_batch_impostor_are_invalid(ledger):
    write_unseals(ledger, unseal())
    for impostor in (confirm(), confirm(params_hash="wrong"), confirm(market=None)):
        write_events(ledger, "cn", confirm(), impostor)
        assert export_site.guard_summary()["confirmations"][0]["status"] == "invalid"


@pytest.mark.parametrize("rows", [
    [unseal(), unseal()],
    [unseal(candidates=[CANDIDATE, {**CANDIDATE, "source_hash": "e" * 12}])],
    [unseal(candidates=[CANDIDATE, {**CANDIDATE, "source_hash": "/private/factor.py"}])],
])
def test_duplicate_or_malformed_manifest_cannot_confirm(ledger, rows):
    write_unseals(ledger, *rows)
    write_events(ledger, "cn", confirm())

    result = export_site.guard_summary()
    assert {row["status"] for row in result["confirmations"]} == {"invalid"}
    assert "/private" not in json.dumps(result)
    assert result["markets"]["cn"]["used"] == 2


def test_same_name_conflict_invalidates_the_batch(ledger):
    write_unseals(ledger, unseal(candidates=[CANDIDATE, CANDIDATE, {**CANDIDATE, "factor": "beta"}]))
    write_events(ledger, "cn", confirm(), confirm(factor="beta"))

    result = export_site.guard_summary()
    assert [(row["factor"], row["status"]) for row in result["confirmations"]] == [
        ("alpha", "invalid"), ("beta", "invalid"),
    ]


def test_missing_or_unreadable_local_ledger_and_manifest(ledger):
    assert export_site.guard_summary()["confirmationsUnavailable"] is True
    write_unseals(ledger, unseal())
    (ledger / "cn.jsonl").write_text(json.dumps(confirm()) + "\n{truncated")

    for missing in (False, True):
        if missing:
            (ledger / "cn.jsonl").unlink()
        result = export_site.guard_summary()
        assert result["confirmationsUnavailable"] is True
        assert result["confirmations"][0]["status"] == "pending"
        assert result["markets"]["cn"]["used"] == 1

    (ledger / "unseals.json").write_text("{truncated")
    result = export_site.guard_summary()
    assert result["confirmationsUnavailable"] is True
    assert result["confirmations"] == []
    write_unseals(ledger)
    assert export_site.guard_summary()["confirmationsUnavailable"] is False


@pytest.mark.parametrize("key", ["data", "datasets"])
def test_merge_marks_only_carried_rows_and_build_lists_uncovered_markets(ledger, monkeypatch, key):
    old = [{"market": "cn", "downloadedAt": "2026-12-05"}, {"market": "hk", "downloadedAt": "2026-12-12"}]
    export_site.OUT.write_text(json.dumps({key: old}))
    current = {"market": "hk", "downloadedAt": "2026-12-17"}
    write_unseals(ledger)
    monkeypatch.setattr(export_site, "data_summary", lambda: [current])
    monkeypatch.setattr(export_site, "rounds_summary", lambda: [])
    monkeypatch.setattr(export_site, "multiple_testing_summary", lambda: {"partial": True})

    result = export_site.build()
    assert result["datasets"] == [{**old[0], "retained": True}, current]
    assert result["missingDatasets"] == ["us", "us_kf", "us_sec"]
    assert result["multipleTesting"] == {"partial": True}
    assert json.loads(export_site.OUT.read_text()) == {key: old}


@pytest.mark.parametrize("local_date", ["2026-11-27", "2026-11-31", "", None])
def test_merge_preserves_newer_snapshot_when_local_date_is_old_or_invalid(ledger, local_date):
    saved = {"market": "cn", "downloadedAt": "2026-12-05", "rows": 25}
    export_site.OUT.write_text(json.dumps({"datasets": [saved]}))
    assert export_site._merge_data([{"market": "cn", "downloadedAt": local_date, "rows": 5}]) == [
        {**saved, "retained": True},
    ]


def test_merge_replaces_retained_row_with_current_row_at_same_date(ledger):
    current = {"market": "cn", "downloadedAt": "2026-12-05", "rows": 60}
    export_site.OUT.write_text(json.dumps({"datasets": [{**current, "retained": True, "rows": 25}]}))
    assert export_site._merge_data([current]) == [current]


def test_multiple_testing_failure_does_not_export_private_details(monkeypatch):
    def fail():
        raise FileNotFoundError("/Users/private/research/returns.csv")

    monkeypatch.setattr(multiple, "build", fail)
    result = export_site.multiple_testing_summary()
    assert result["unavailable"] is True
    assert "/Users" not in json.dumps(result)
