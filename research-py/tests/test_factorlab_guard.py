"""factorlab 护栏：锁箱截断与 embargo、批量解封（一次、预算、季度）、多重检验、有效试验数、PBO（合成数据）。"""

from __future__ import annotations

import json
from datetime import datetime, timezone

import numpy as np
import pandas as pd
import pytest
from statsmodels.stats.multitest import multipletests

from factorlab import guard
from factorlab.data import guard_panel
from factorlab.evaluate import candidate_spec, evaluate_factor
from factorlab.guard import (Lockbox, TrialLedger, benjamini_hochberg, deflated_sharpe, effective_trials,
                             expected_max_sharpe, holm, holm_batch, pbo_cscv, probabilistic_sharpe, unseal)
from factorlab_synth import make_prereg_repo, market, tmp_ledger, use_lockbox  # noqa: F401

NAMES = "size mom_12_1 vol_60d rev_1m turnover_20d max_ret_21d"


@pytest.fixture
def lockbox_file(tmp_path, tmp_ledger):
    p = tmp_path / "lockbox.json"
    p.write_text(json.dumps({"embargo_months": 1, "budget_candidates": 3, "explore_frac": 0.7,
                             "markets": {"cn": {"start": "2016-01-01", "end": "2017-12-31"}}}))
    use_lockbox(p)
    return p


@pytest.fixture
def repo(tmp_path):
    d = tmp_path / "repo"
    hashes = make_prereg_repo(d, [(f"docs/research/factorlab/PREREG-{i}.md", f"# 预注册 {i}\n候选：{NAMES}\n")
                                  for i in range(4)])
    return d, hashes


def at(monkeypatch, *ymd):
    monkeypatch.setattr(guard, "_now", lambda: datetime(*ymd, tzinfo=timezone.utc))


def cands(*names, **kw):
    return [candidate_spec("cn", n, **kw) for n in names]


def test_default_lockbox_config():
    lb = Lockbox()
    for m in ("cn", "hk", "us", "us_kf"):
        assert lb.interval(m) == (pd.Timestamp("2023-11-01"), pd.Timestamp("2026-11-30"))
    assert lb.budget == 24 and lb.explore_frac == 0.7


def test_lockbox_truncates_panel_and_forward_returns(tmp_ledger, lockbox_file):
    panel, sec = market()
    g = guard_panel(panel, "cn", "explore")
    assert g["close_adj"].index.max() < pd.Timestamp("2016-01-01")
    res = evaluate_factor("cn", "size", panel=panel, securities=sec, run_backtest=True)
    assert pd.Timestamp(res.summary["last_period_end"]) < pd.Timestamp("2015-12-01")   # 按结束日截断 + 1 个月间隔
    assert res.factor.index.max() < pd.Timestamp("2016-01-01")
    assert res.series.index.max() < pd.Timestamp("2015-12-01")
    for b in res.backtests.values():
        assert b["top"].returns.index.max() < pd.Timestamp("2016-01-01")
    with pytest.raises(PermissionError):
        guard_panel(panel, "cn", "confirm")
    with pytest.raises(PermissionError):
        evaluate_factor("cn", "size", panel=panel, securities=sec, mode="confirm")
    with pytest.raises(PermissionError):
        evaluate_factor("cn", "size", panel=panel, securities=sec, mode="forward")


def test_unseal_batch_once_logged_and_confirm(tmp_ledger, lockbox_file, repo, monkeypatch):
    d, h = repo
    panel, sec = market()
    led = TrialLedger()
    at(monkeypatch, 2027, 2, 1)
    with pytest.raises(ValueError):
        unseal("cn", "B1", ["deadbeef"], cands("size"), repo=d)          # 提交不存在
    tok = unseal("cn", "B1", [h[0]], cands("size", "mom_12_1"), repo=d)
    at(monkeypatch, 2027, 5, 1)
    with pytest.raises(PermissionError):
        unseal("cn", "B1", [h[1]], cands("vol_60d"), repo=d)              # 批次重复
    with pytest.raises(PermissionError):
        unseal("cn", "B2", [h[0]], cands("vol_60d"), repo=d)              # 预注册重复
    at(monkeypatch, 2027, 3, 1)
    with pytest.raises(PermissionError):
        unseal("cn", "B2", [h[1]], cands("vol_60d"), repo=d)              # 同一季度
    at(monkeypatch, 2027, 5, 1)
    with pytest.raises(PermissionError):
        unseal("cn", "B2", [h[1]], cands("rev_1m", "turnover_20d"), repo=d)   # 超预算（3）
    rows = json.loads((tmp_ledger / "unseals.json").read_text())
    assert len(rows) == 1 and rows[0]["batch_id"] == "B1" and rows[0]["quarter"] == "2027Q1"
    assert rows[0]["candidates"][0]["factor"] == "size" and rows[0]["candidates"][0]["config_hash"]
    assert [r["event"] for r in led.read("cn")] == ["unseal"]

    res = evaluate_factor("cn", "size", panel=panel, securities=sec, mode="confirm", token=tok)
    assert pd.Timestamp(res.summary["last_period_end"]) <= pd.Timestamp("2017-12-31")
    first_end = res.series.index.min()
    assert first_end >= pd.Timestamp("2016-01-01")
    assert res.factor.index.max() <= pd.Timestamp("2017-12-31")
    assert res.record["batch_id"] == "B1"
    evaluate_factor("cn", "mom_12_1", panel=panel, securities=sec, mode="confirm", token=Lockbox().token("cn", "B1"))
    with pytest.raises(PermissionError):   # 不在本批候选里
        evaluate_factor("cn", "vol_60d", panel=panel, securities=sec, mode="confirm", token=tok)
    adj = holm_batch("cn", "B1")
    assert set(adj) == {"size", "mom_12_1"} and all(0 <= v <= 1 for v in adj.values())
    # 第三个候选用完预算后锁箱作废
    unseal("cn", "B2", [h[1]], cands("vol_60d"), repo=d)
    assert Lockbox().is_void("cn")
    at(monkeypatch, 2027, 8, 1)
    with pytest.raises(PermissionError):
        unseal("cn", "B3", [h[2]], cands("max_ret_21d"), repo=d)
    assert sum(r["event"] == "unseal" for r in led.read("cn")) == 2
    # 前推区：给出存在、含预注册文件的提交才行
    res_f = evaluate_factor("cn", "size", panel=panel, securities=sec, mode="forward", prereg=h[3], repo=d,
                            run_backtest=False)
    assert pd.Timestamp(res_f.summary["first_period"]) >= pd.Timestamp("2017-12-24")


def test_forged_token_rejected(tmp_ledger, lockbox_file):
    from factorlab.guard import UnsealToken

    panel, sec = market()
    fake = UnsealToken("cn", "BX", ("0" * 40,), ("size",), "2027-01-01")
    with pytest.raises(PermissionError):
        evaluate_factor("cn", "size", panel=panel, securities=sec, mode="confirm", token=fake)


def test_multiple_testing_helpers():
    p = np.array([0.01, 0.04, 0.03, 0.005, 0.2])
    a, r = benjamini_hochberg(p, 0.05)
    a2 = multipletests(p, 0.05, "fdr_bh")[1]
    assert np.allclose(a, a2)
    h, hr = holm(p, 0.05)
    assert np.allclose(h, multipletests(p, 0.05, "holm")[1])
    assert hr.tolist() == multipletests(p, 0.05, "holm")[0].tolist()
    assert holm([0.025, 1.0], 0.05)[1].tolist() == [True, False]
    # DSR：一次试验 = PSR(0)；试验越多 DSR 越低
    assert deflated_sharpe(0.2, 1, 0.01, 120) == pytest.approx(probabilistic_sharpe(0.2, 0.0, 120))
    assert deflated_sharpe(0.2, 100, 0.01, 120) < deflated_sharpe(0.2, 10, 0.01, 120) < deflated_sharpe(0.2, 1, 0.01, 120)
    assert expected_max_sharpe(1, 0.01) == 0.0 and expected_max_sharpe(50, 0.01) > 0.2


@pytest.fixture
def batch(tmp_ledger):
    """只在临时目录构造批次清单和确认记录。"""
    tmp_ledger.mkdir()
    candidates = [dict(factor=n, source_hash="src", params_hash="params", config_hash="cfg") for n in "ABCD"]
    manifest = {"market": "cn", "batch_id": "B1", "candidates": candidates}
    (tmp_ledger / "unseals.json").write_text(json.dumps([manifest]))
    rows = [dict(c, market="cn", mode="confirm", batch_id="B1", status="ok", stats={"p_tmu": p})
            for c, p in zip(candidates, [0.02, 0.01, 0, 1])]

    def write(*records):
        (tmp_ledger / "cn.jsonl").write_text("".join(json.dumps(r) + "\n" for r in records))

    return rows, write


def test_holm_batch_keeps_missing_candidates(batch):
    (a, b, c, d), write = batch
    assert holm_batch("cn", "B1") == dict.fromkeys("ABCD")
    write(a, dict(b, stats={"p_tmu": None}), dict(c, stats={}), dict(d, status="error"))
    assert holm_batch("cn", "B1") == {"A": 0.08, "B": None, "C": None, "D": None}
    write(a, b, dict(c, stats=None), dict(d, status="refused"))
    assert holm_batch("cn", "B1") == {"A": 0.06, "B": 0.04, "C": None, "D": None}


def test_holm_batch_uses_given_ledger_and_key(batch, tmp_path):
    rows, write = batch
    ledger = TrialLedger()
    guard.set_test_overrides(ledger_root=tmp_path / "different")
    write(*reversed(rows), dict(rows[0], mode="forward"), dict(rows[0], batch_id="B2"),
          dict(rows[0], status="error"), dict(rows[0], status="refused"))
    assert holm_batch("cn", "B1", ledger) == {"A": 0.04, "B": 0.03, "C": 0.0, "D": 1.0}
    write(dict(rows[0], stats={"other": 0.01}), rows[1])
    assert holm_batch("cn", "B1", ledger, "other") == {"A": 0.04, "B": None, "C": None, "D": None}
    with pytest.raises(ValueError):
        holm_batch("cn", "B1")  # 当前目录没有清单


@pytest.mark.parametrize("p", [-0.01, 1.01, float("nan"), float("inf"), -float("inf"), True, "0.01", []])
def test_holm_batch_rejects_invalid_p(batch, p):
    rows, write = batch
    write(dict(rows[0], stats={"p_tmu": p}))
    with pytest.raises(ValueError, match="p_tmu"):
        holm_batch("cn", "B1")


def test_holm_batch_rejects_duplicate_and_mismatched_confirmations(batch):
    rows, write = batch
    a = rows[0]
    write(dict(a, stats={}), a)
    with pytest.raises(ValueError, match="重复"):
        holm_batch("cn", "B1")
    for field in (*guard.CANDIDATE_FIELDS, "market", "status", "stats"):
        write(dict(a, **{field: "invalid"}))
        with pytest.raises(ValueError):
            holm_batch("cn", "B1")


def test_holm_batch_requires_unique_batch_and_candidates(batch, tmp_ledger):
    path = tmp_ledger / "unseals.json"
    entry, = json.loads(path.read_text())
    a = entry["candidates"][0]
    for entries in ([dict(entry, market="hk")], [dict(entry, batch_id="B2")], [entry, entry],
                    [dict(entry, candidates=[])], [dict(entry, candidates=[a, dict(a, config_hash="other")])],
                    [dict(entry, candidates=[dict(a, params_hash=None)])]):
        path.write_text(json.dumps(entries))
        with pytest.raises(ValueError):
            holm_batch("cn", "B1")


def test_effective_trials_and_pbo():
    rng = np.random.default_rng(3)
    T = 240
    base = rng.standard_normal((T, 3))
    cols = {}
    for k in range(3):
        for j in range(4):
            cols[f"c{k}_{j}"] = base[:, k] + 0.2 * rng.standard_normal(T) * (1 if j % 2 else -1)
    cols["c0_neg"] = -base[:, 0]                       # 反号视为同一信号
    m = pd.DataFrame(cols, index=pd.date_range("2000-01-31", periods=T, freq="ME"))
    e = effective_trials(matrix=m)
    assert e["n_raw"] == 13 and e["n_effective"] == 3
    noise = pd.DataFrame(rng.standard_normal((T, 20)) * 0.04)
    assert 0.25 < pbo_cscv(noise, 10)["pbo"] < 0.75
    good = noise.copy()
    good[0] = good[0] + 0.03
    assert pbo_cscv(good, 10)["pbo"] < 0.1


def test_effective_trials_from_ledger(tmp_ledger):
    panel, sec = market()
    for name in ("mom_12_1", "rev_1m", "size"):
        evaluate_factor("cn", name, panel=panel, securities=sec, run_backtest=False)
    evaluate_factor("cn", "mom_12_1", panel=panel, securities=sec, run_backtest=False, params={})
    led = TrialLedger()
    mat = led.series_matrix("cn")
    assert mat.shape[1] == 3
    e = effective_trials("cn", led)
    assert 1 <= e["n_effective"] <= 3
