"""factorlab 数据仓库：FACTORLAB_DATA 指向临时目录时的读写往返、受护栏的读取入口（合成数据）。"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from factorlab import store
from factorlab.cli import main as cli_main
from factorlab.data import load_market, snapshot_hash
from factorlab.evaluate import candidate_spec
from factorlab.guard import Lockbox, TrialLedger, split_codes, unseal
from factorlab.schema import Manifest
from factorlab.sources import cn_fin, hk_fin
from factorlab_synth import make_prereg_repo, market, tmp_ledger, to_long, use_lockbox  # noqa: F401


@pytest.fixture
def data_root(tmp_path, monkeypatch):
    d = tmp_path / "data"
    monkeypatch.setenv("FACTORLAB_DATA", str(d))
    return d


def _write(panel, sec, codes):
    sub = {k: v[codes] for k, v in panel.items()}
    long = to_long(sub)
    store.write_securities("cn", sec[sec["code"].isin(codes)])
    store.write_prices("cn", long)
    store.write_manifest(Manifest(market="cn", source="synthetic", survivorship="A",
                                  downloaded_at="2026-11-26T00:00:00Z",
                                  coverage=(str(long["date"].min().date()), str(long["date"].max().date())),
                                  rows=len(long), securities=len(codes), sha256={}))
    return sub, long


def test_store_round_trip(data_root):
    panel, sec = market()
    codes = list(panel["close_adj"].columns[:30])
    sub, long = _write(panel, sec, codes)
    assert (data_root / "cn" / "prices.parquet").exists()
    back = store.load_panel("cn", ["close_adj", "amount", "limit_up"], raw=True)
    exp = sub["close_adj"].dropna(how="all")
    pd.testing.assert_frame_equal(back["close_adj"][codes], exp, check_names=False, check_freq=False,
                                  check_column_type=False)
    s2 = store.read_securities("cn")
    assert set(s2["code"]) == set(codes)
    assert pd.api.types.is_datetime64_any_dtype(s2["delist_date"])
    m = store.read_manifest("cn")
    assert set(m["sha256"]) == {"prices.parquet", "securities.parquet"}
    h = snapshot_hash("cn")
    assert h and len(h) == 16


def test_guarded_loader_truncates_and_adds_open_adj(data_root, tmp_path):
    lb = tmp_path / "lockbox.json"
    lb.write_text(json.dumps({"markets": {"cn": {"start": "2016-01-01", "end": "2017-12-31"}}}))
    use_lockbox(lb)
    panel, sec = market()
    codes = list(panel["close_adj"].columns[:40])
    _write(panel, sec, codes)
    md = load_market("cn", ["close_adj", "open_adj", "mcap_float"])
    assert md.panel["close_adj"].index.max() < pd.Timestamp("2016-01-01")
    assert md.visible_end == pd.Timestamp("2016-01-01")
    assert set(md.panel["close_adj"].columns) == set(split_codes(codes, "explore"))   # 数据层只给 70%
    oa = md.panel["open_adj"]
    expected = md.panel["open"] * md.panel["close_adj"] / md.panel["close"]
    pd.testing.assert_frame_equal(oa, expected)
    assert md.securities is not None and md.snapshot
    with pytest.raises(PermissionError):
        load_market("cn", ["close_adj"], mode="confirm")
    with pytest.raises(PermissionError):
        load_market("cn", ["close_adj"], mode="forward")          # 没有预注册
    d = tmp_path / "repo"
    h = make_prereg_repo(d, [("docs/research/PREREG-1.md", "size")])
    fw = load_market("cn", ["close_adj"], mode="forward", prereg=h[0], repo=d)
    idx = fw.panel["close_adj"].index
    assert idx.max() > pd.Timestamp("2018-01-01")
    assert not ((idx >= pd.Timestamp("2016-01-01")) & (idx <= pd.Timestamp("2017-12-31"))).any()  # 锁箱区间被删


def test_cli_eval_and_ledger_from_store(data_root, tmp_ledger, capsys, tmp_path, monkeypatch):
    panel, sec = market()
    _write(panel, sec, list(panel["close_adj"].columns))
    assert cli_main(["list-factors"]) == 0
    assert cli_main(["eval", "--market", "cn", "--factor", "rev_1m", "--no-backtest",
                     "--json", str(tmp_path / "out.json")]) == 0
    out = capsys.readouterr().out
    assert "rev_1m" in out and "RankIC" in out
    rec = TrialLedger().trials("cn")[-1]
    assert rec["data_snapshot"] == snapshot_hash("cn")
    assert json.loads((tmp_path / "out.json").read_text())["summary"]["n_periods"] > 10
    assert cli_main(["ledger", "--market", "cn"]) == 0
    assert "评估 1 次" in capsys.readouterr().out


def test_store_reads_hide_lockbox_by_default(data_root, tmp_path):
    """直接读 store（不经 data.load_market）也看不到锁箱起点及以后的数据。"""
    dates = pd.to_datetime(["2023-10-30", "2023-10-31", "2023-11-01", "2024-06-03"])
    long = pd.DataFrame({"date": dates, "code": "600000", "close": 10.0, "close_adj": 10.0})
    store.write_prices("cn", long)
    cut = store.lockbox_start("cn")
    assert cut == pd.Timestamp("2023-11-01")
    assert store.read_prices("cn")["date"].max() < cut
    assert store.load_panel("cn", ["close_adj"])["close_adj"].index.max() < cut
    assert store.read_prices("cn", raw=True)["date"].max() == pd.Timestamp("2024-06-03")


@pytest.mark.parametrize("venue", ["cn", "hk", "us"])
@pytest.mark.parametrize("contents", [
    None, "", "{", "[]", "{}", '{"markets":null}', '{"markets":{}}',
    '{"markets":{"MARKET":null}}', '{"markets":{"MARKET":[]}}', '{"markets":{"MARKET":{}}}',
    '{"markets":{"MARKET":{"start":"2023-11-01"}}}',
    '{"markets":{"MARKET":{"start":2023,"end":"2026-11-30"}}}',
    '{"markets":{"MARKET":{"start":"2023-11-01","end":"2026"}}}',
    '{"markets":{"MARKET":{"start":"2023-11-01","end":"2026-02-30"}}}',
    '{"markets":{"MARKET":{"start":"2026-11-30","end":"2023-11-01"}}}',
    '{"markets":{"MARKET":{"start":"2023-11-01","end":"2262-04-11"}}}',
])
def test_bad_lockbox_refuses_before_stock_read_or_unseal(
    venue, contents, data_root, tmp_ledger, tmp_path, monkeypatch,
):
    config = tmp_path / "lockbox.json"
    if contents is not None:
        config.write_text(contents.replace("MARKET", venue), encoding="utf-8")
    monkeypatch.setattr(store, "LOCKBOX_FILE", config)
    use_lockbox(config)

    def unexpected_access(*args, **kwargs):
        pytest.fail("锁箱配置无效时不能接触市场数据")

    monkeypatch.setattr(store, "market_dir", unexpected_access)
    monkeypatch.setattr(store.pq, "read_table", unexpected_access)
    monkeypatch.setattr(pd, "read_parquet", unexpected_access)
    for read in (
        lambda: store.read_prices(venue),
        lambda: store.read_prices(venue, raw=True),
        lambda: store.read_securities(venue),
        lambda: store.load_panel(venue, ["close_adj"]),
        lambda: store.load_panel(venue, ["close_adj"], raw=True),
        lambda: load_market(venue, ["close_adj"]),
        lambda: load_market(venue, ["close_adj"], mode="confirm"),
        lambda: cli_main(["eval", "--market", venue, "--factor", "size"]),
    ):
        with pytest.raises(PermissionError, match="锁箱"):
            read()
    if venue in {"cn", "hk"}:
        source = cn_fin if venue == "cn" else hk_fin
        for raw in (False, True):
            with pytest.raises(PermissionError, match="锁箱"):
                source.load_fin_pit(raw=raw)
    with pytest.raises(PermissionError, match="锁箱"):
        unseal(venue, "synthetic", ["a" * 40], [candidate_spec(venue, "size")])
    assert not tmp_ledger.exists()


def test_valid_lockbox_allows_authorized_confirmation(data_root, tmp_path, monkeypatch):
    config = tmp_path / "lockbox.json"
    config.write_text('{"markets":{"cn":{"start":"2023-11-01","end":"2023-11-01"}}}')
    monkeypatch.setattr(store, "LOCKBOX_FILE", config)
    use_lockbox(config)
    dates = pd.to_datetime(["2023-10-31", "2023-11-01", "2023-11-02"])
    store.write_prices("cn", pd.DataFrame({"date": dates, "code": "600000", "close_adj": 10.0}))
    repo = tmp_path / "repo"
    preregs = make_prereg_repo(repo, [("docs/research/PREREG.md", "size")])
    token = unseal("cn", "synthetic", preregs, [candidate_spec("cn", "size")], repo=repo)

    with pytest.raises(PermissionError, match="凭证"):
        load_market("cn", ["close_adj"], mode="confirm")
    assert store.read_prices("cn")["date"].tolist() == dates[:1].tolist()
    confirmed = load_market("cn", ["close_adj"], mode="confirm", token=token)
    assert confirmed.panel["close_adj"].index.tolist() == dates[:2].tolist()
    assert store.read_prices("cn", raw=True)["date"].tolist() == dates.tolist()


def test_unprotected_stock_source_works_without_lockbox(data_root, tmp_path, monkeypatch):
    config = tmp_path / "missing-lockbox.json"
    monkeypatch.setattr(store, "LOCKBOX_FILE", config)
    use_lockbox(config)
    dates = pd.to_datetime(["2023-10-31", "2026-11-30"])
    store.write_prices("synthetic_2", pd.DataFrame({"date": dates, "code": "TEST", "close_adj": 10.0}))
    assert store.read_prices("synthetic_2")["date"].tolist() == dates.tolist()
    result = load_market("synthetic_2", ["close_adj"])
    assert result.panel["close_adj"].index.tolist() == dates.tolist()


@pytest.mark.parametrize("venue", ["cn/", "./cn", "hk/../cn", "../cn", "CN", "hK", "Us", "cn ", "", Path("cn")])
def test_noncanonical_market_refused_before_paths_or_budget(venue, data_root, tmp_ledger, monkeypatch):
    def unexpected_read(*args, **kwargs):
        pytest.fail("非规范市场代码不应读取 parquet")

    monkeypatch.setattr(pd, "read_parquet", unexpected_read)
    monkeypatch.setattr(store.pq, "read_table", unexpected_read)
    ledger = TrialLedger()
    for access in (
        lambda: store.market_dir(venue),
        lambda: store.read_prices(venue),
        lambda: store.load_panel(venue, ["close_adj"], raw=True),
        lambda: load_market(venue, ["close_adj"]),
        lambda: load_market(venue, ["close_adj"], mode="confirm"),
        lambda: load_market(venue, ["close_adj"], mode="forward"),
        lambda: unseal(venue, "synthetic", ["a" * 40], [candidate_spec("cn", "size")]),
        lambda: Lockbox().budget_used(venue),
        lambda: ledger.read(venue),
        lambda: ledger.append(venue, {"event": "data_access"}),
    ):
        with pytest.raises(ValueError, match="市场代码"):
            access()
    assert not data_root.exists()
    assert not tmp_ledger.exists()
