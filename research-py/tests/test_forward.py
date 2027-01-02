"""前推记账 forward.py：只前推区、冻结行、哈希核对、撤下、Holm 三档（合成数据）。"""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone

import numpy as np
import pandas as pd
import pytest

from factorlab import forward
from factorlab.evaluate import candidate_spec, evaluate_factor, nw_tstat
from factorlab.forward import (CANDIDATES, TIER_FAIL, TIER_PASS, TIER_WEAK, build_rows_from_series,
                               empty_doc, frozen_violations, holm_judge, run_forward, save_forward,
                               tier_verdict, verify_frozen, withdraw_triggered)
from factorlab.guard import Lockbox, truncate_panel
from factorlab_synth import make_prereg_repo, market, tmp_ledger, use_lockbox  # noqa: F401


@pytest.fixture(autouse=True)
def freeze_forward_clock(monkeypatch):
    monkeypatch.setattr(forward, "_now_utc", lambda: datetime(2027, 3, 1, tzinfo=timezone.utc))


@pytest.fixture
def lockbox_file(tmp_path, tmp_ledger):
    p = tmp_path / "lockbox.json"
    p.write_text(json.dumps({
        "embargo_months": 1, "budget_candidates": 24, "explore_frac": 0.7,
        "markets": {"cn": {"start": "2016-01-01", "end": "2017-12-31"}},
    }))
    use_lockbox(p)
    return p


@pytest.fixture
def lockbox_with_first_period(lockbox_file):
    config = json.loads(lockbox_file.read_text())
    # A weekend lockbox keeps Dec 29's synthetic signal available for the January period.
    config["markets"]["cn"]["start"] = "2017-12-30"
    lockbox_file.write_text(json.dumps(config))


@pytest.fixture
def repo(tmp_path):
    d = tmp_path / "repo"
    hashes = make_prereg_repo(d, [
        ("docs/research/factorlab/PREREG-fwd.md",
         "# 预注册\n候选：size mom_12_1 cn_sue cn_sur turnover_vol_20d\n"),
    ])
    return d, hashes


def test_verify_frozen_ok_against_live_code():
    """当前仓库因子源码哈希应与 PREREG / CANDIDATES 一致。"""
    assert verify_frozen("cn") == []


def test_verify_frozen_rejects_mismatch(monkeypatch):
    bad = [{**CANDIDATES[0], "source_hash": "deadbeefdead"}]
    monkeypatch.setattr(forward, "CANDIDATES", bad)
    errs = verify_frozen("cn")
    assert errs and "source_hash" in errs[0] and "cn_sue" in errs[0]
    with pytest.raises(SystemExit, match="哈希"):
        run_forward("cn", dry_run=True)


def test_withdraw_triggered():
    assert withdraw_triggered(23, -2.0) is False
    assert withdraw_triggered(24, -1.0) is False
    assert withdraw_triggered(24, -1.01) is True
    assert withdraw_triggered(24, None) is False
    assert withdraw_triggered(30, -0.5) is False


def test_build_rows_and_withdraw_after_24_negative_months():
    """24 期持续负收益 → 累计 NW t < −1 → 末行 withdraw_trigger。"""
    rng = np.random.default_rng(0)
    # 均值约 −2%，噪声小，24 期 NW t 应远小于 −1
    idx = pd.date_range("2027-01-31", periods=24, freq="ME")
    rets = pd.Series(-0.02 + rng.normal(0, 0.002, 24), index=idx)
    rows = build_rows_from_series(rets)
    assert len(rows) == 24
    assert rows[0]["n_periods"] == 1 and rows[0]["withdraw_trigger"] is False
    assert rows[2]["nw_t"] is not None  # ≥3 期才有 t
    last = rows[-1]
    assert last["n_periods"] == 24
    assert last["nw_t"] < -1
    assert last["withdraw_trigger"] is True
    # 与引擎 nw_tstat 一致
    assert last["nw_t"] == pytest.approx(nw_tstat(rets), rel=1e-9)


def test_append_cumulative_stats_use_frozen_returns_after_revision_or_truncation():
    dates = pd.date_range("2027-01-31", periods=25, freq="ME")
    original = pd.Series(np.linspace(-0.02, -0.01, 25), index=dates)
    old = build_rows_from_series(original.iloc[:23])
    old_copy = json.loads(json.dumps(old))
    # The new snapshot drops the first 22 months and revises the last frozen month.
    retrieved = original.iloc[22:].copy()
    retrieved.iloc[0] = 0.50
    rows = build_rows_from_series(retrieved.iloc[::-1], old)
    assert rows[:23] == old == old_copy
    for n, row in enumerate(rows[23:], start=24):
        assert row["month"] == dates[n - 1].strftime("%Y-%m")
        assert row["n_periods"] == n
        assert row["cum_mean"] == pytest.approx(original.iloc[:n].mean())
        assert row["nw_t"] == pytest.approx(nw_tstat(original.iloc[:n]))
        assert row["withdraw_trigger"] is True
    assert build_rows_from_series(original.iloc[-2:], rows) == rows


@pytest.mark.parametrize("duplicate", [0.02, np.nan])
def test_monthly_records_reject_another_observation_for_a_frozen_month(duplicate):
    old = build_rows_from_series(pd.Series([0.01], index=pd.to_datetime(["2027-01-29"])))
    retrieved = pd.Series([0.01, duplicate, 0.02], index=pd.to_datetime([
        "2027-01-28", "2027-01-29", "2027-02-26",
    ]))
    with pytest.raises(ValueError, match="重复月份 2027-01"):
        build_rows_from_series(retrieved, old)


def test_multiple_contiguous_months_can_be_appended_at_once():
    dates = pd.to_datetime(["2027-01-29", "2027-02-26", "2027-03-31", "2027-04-30"])
    rets = pd.Series([0.01, 0.02, 0.03, 0.04], index=dates)
    old = build_rows_from_series(rets.iloc[:1])
    catchup = build_rows_from_series(rets.iloc[1:3], old)
    assert [r["n_periods"] for r in catchup] == [1, 2, 3]


@pytest.mark.parametrize("missing", ["omitted", "nan"])
def test_gap_in_incoming_months_refuses_to_append(missing):
    dates = pd.to_datetime(["2027-01-29", "2027-02-26", "2027-03-31", "2027-04-30"])
    rets = pd.Series([0.01, np.nan, 0.03, 0.04], index=dates)
    old = build_rows_from_series(rets.iloc[:1])
    assert build_rows_from_series(rets.iloc[1:2], old) == old
    incoming = rets.dropna() if missing == "omitted" else rets
    with pytest.raises(ValueError, match="不连续.*2027-02.*2027-03"):
        build_rows_from_series(incoming, old)


def test_gap_in_frozen_history_refuses_to_append_even_if_missing_month_is_available():
    rets = pd.Series([0.01, 0.02, 0.03, 0.04], index=pd.date_range("2027-01-31", periods=4, freq="ME"))
    old_with_gap = build_rows_from_series(rets.iloc[:2])
    old_with_gap[1].update(month="2027-03", period_end="2027-03-31")
    with pytest.raises(ValueError, match="冻结历史月份不连续.*2027-02.*2027-03"):
        build_rows_from_series(rets, old_with_gap)


@pytest.mark.parametrize(("fault", "message"), [
    ("duplicate", "重复月份"),
    ("reverse", "顺序错误"),
    ("period_end", "期末不一致"),
    ("ret", "ret 无效"),
    ("n_periods", "累计期数"),
    ("cum_mean", "累计均值"),
    ("nw_t", "累计 NW t"),
    ("withdraw_trigger", "撤下标志"),
])
def test_invalid_frozen_history_refuses_to_append(fault, message):
    dates = pd.date_range("2027-01-31", periods=4, freq="ME")
    rets = pd.Series([0.01, 0.03, -0.02, 0.02], index=dates)
    old = build_rows_from_series(rets.iloc[:3])
    if fault == "duplicate":
        old.insert(1, old[0])
    elif fault == "reverse":
        old[1].update(month="2026-12", period_end="2026-12-31")
    else:
        invalid = {
            "period_end": "2027-04-30", "ret": float("inf"), "n_periods": 4,
            "cum_mean": 0.4, "nw_t": None, "withdraw_trigger": True,
        }
        old[-1][fault] = invalid[fault]
    with pytest.raises(ValueError, match=message):
        build_rows_from_series(rets.iloc[-1:], old)


def test_frozen_violations_detect_rewrite_and_delete():
    prev = empty_doc("cn", "x")
    prev["candidates"]["cn_sue"]["rows"] = [{
        "month": "2027-01", "period_end": "2027-01-29", "ret": 0.01,
        "n_periods": 1, "cum_mean": 0.01, "nw_t": None,
        "withdraw_trigger": False, "frozen_at": "t0",
    }]
    nxt = json.loads(json.dumps(prev))
    assert frozen_violations(prev, nxt) == []
    nxt["candidates"]["cn_sue"]["rows"][0]["ret"] = 0.02
    assert any("改写" in x for x in frozen_violations(prev, nxt))
    nxt2 = json.loads(json.dumps(prev))
    nxt2["candidates"]["cn_sue"]["rows"] = []
    assert any("删除" in x for x in frozen_violations(prev, nxt2))


def test_save_forward_rejects_rewrite(tmp_path):
    path = tmp_path / "forward.json"
    doc = empty_doc("cn", "init")
    doc["candidates"]["cn_sue"]["rows"] = [{
        "month": "2027-01", "period_end": "2027-01-29", "ret": 0.01,
        "n_periods": 1, "cum_mean": 0.01, "nw_t": None,
        "withdraw_trigger": False, "frozen_at": "t0",
    }]
    save_forward(doc, path, previous=None)
    prev = json.loads(path.read_text())
    bad = json.loads(json.dumps(prev))
    bad["candidates"]["cn_sue"]["rows"][0]["cum_mean"] = 99.0
    with pytest.raises(SystemExit, match="冻结行"):
        save_forward(bad, path, previous=prev)


def test_holm_three_tiers():
    # ½·m* 用 CANDIDATES 表：K1=0.00137, K2=0.00153, K3=0.00226
    means = {"cn_sue": 0.0020, "cn_sur": 0.0020, "turnover_vol_20d": 0.0010}  # K3 不过 ½m*
    pvals = {"cn_sue": 0.01, "cn_sur": 0.04, "turnover_vol_20d": 0.02}
    res = holm_judge(means, pvals)
    assert res["turnover_vol_20d"]["verdict"] == TIER_FAIL
    # Holm：排序 p=0.01,0.02,0.04；adj ≈ 0.03, 0.04, 0.04 → 仅最小可能显著
    assert res["cn_sue"]["verdict"] in (TIER_PASS, TIER_WEAK)
    assert tier_verdict(0.002, 0.00137, 0.01) == TIER_PASS
    assert tier_verdict(0.002, 0.00137, 0.10) == TIER_WEAK
    assert tier_verdict(0.001, 0.00137, 0.01) == TIER_FAIL


def test_holm_cli_manual(capsys, tmp_path):
    code = forward.main([
        "holm", "--batch", "B-test",
        "--mean", "cn_sue=0.002", "--mean", "cn_sur=0.002", "--mean", "turnover_vol_20d=0.003",
        "--p", "cn_sue=0.01", "--p", "cn_sur=0.02", "--p", "turnover_vol_20d=0.03",
        "--json", str(tmp_path / "holm.json"),
    ])
    assert code == 0
    out = json.loads((tmp_path / "holm.json").read_text())
    assert set(out) == {"cn_sue", "cn_sur", "turnover_vol_20d"}
    assert all(v["verdict"] in (TIER_PASS, TIER_WEAK, TIER_FAIL) for v in out.values())


def test_forward_zone_only_no_lockbox_rows(tmp_ledger, lockbox_file, repo):
    """evaluate_factor(mode=forward) 的序列期末全在锁箱 end 之后；面板锁箱区间被删。"""
    d, h = repo
    panel, sec = market()
    lb = Lockbox()
    lo, hi = lb.interval("cn")
    end_ex, hidden = lb.window("cn", "forward", token=None, prereg_ok=True)
    clipped = truncate_panel(panel, end_ex, hidden)
    idx = clipped["close_adj"].index
    assert not ((idx >= lo) & (idx <= hi)).any()

    res = evaluate_factor("cn", "size", panel=panel, securities=sec, mode="forward",
                          prereg=h[0], repo=d, run_backtest=False)
    assert (res.series.index > hi).all()
    assert pd.Timestamp(res.summary["first_period"]) >= hi - pd.Timedelta(days=7)
    # Hiding the entire last lockbox month removes the signal for the required first period.
    assert res.series.index[0].strftime("%Y-%m") == "2018-02"


def test_run_forward_appends_and_freezes(tmp_path, tmp_ledger, lockbox_with_first_period, repo, monkeypatch):
    d, h = repo
    panel, sec = market()
    spec = candidate_spec("cn", "size")
    monkeypatch.setattr(forward, "CANDIDATES", [{
        "id": "T1", "factor": "size", "metric": "tmu_cap",
        **{k: spec[k] for k in ("source_hash", "params_hash", "config_hash")},
        "half_m_star": 0.001, "m_star": 0.002,
    }])
    monkeypatch.setattr(forward, "CN_FORWARD_EXTRA", [])   # 合成面板上不跑真实 K4
    out = tmp_path / "forward.json"
    doc1 = run_forward("cn", prereg=h[0], out=out, panel=panel, securities=sec, repo=d)
    assert out.exists()
    n1 = len(doc1["candidates"]["size"]["rows"])
    assert n1 >= 3
    assert all(r["period_end"] > "2017-12-31" for r in doc1["candidates"]["size"]["rows"])

    # 再跑一次：行数不变（无新月份），旧行原样
    doc2 = run_forward("cn", prereg=h[0], out=out, panel=panel, securities=sec, repo=d)
    assert len(doc2["candidates"]["size"]["rows"]) == n1
    assert doc2["candidates"]["size"]["rows"] == json.loads(out.read_text())["candidates"]["size"]["rows"]

    # 篡改后写入应失败
    tampered = json.loads(out.read_text())
    tampered["candidates"]["size"]["rows"][0]["ret"] = -999
    with pytest.raises(SystemExit, match="冻结行"):
        save_forward(tampered, out, previous=json.loads(out.read_text()))


def test_run_forward_empty_when_no_forward_months(tmp_path, tmp_ledger, lockbox_file, repo, monkeypatch):
    """锁箱 end 贴近面板末尾 → 前推期不足 → 空结构 + 说明。"""
    d, h = repo
    panel, sec = market()
    # 把锁箱推到面板末尾附近，前推区不够 3 期
    end = str(panel["close_adj"].index.max().date())
    start = str((panel["close_adj"].index.max() - pd.Timedelta(days=400)).date())
    p = tmp_path / "lb2.json"
    p.write_text(json.dumps({
        "embargo_months": 1, "budget_candidates": 24, "explore_frac": 0.7,
        "markets": {"cn": {"start": start, "end": end}},
    }))
    use_lockbox(p)
    spec = candidate_spec("cn", "size")
    monkeypatch.setattr(forward, "CANDIDATES", [{
        "id": "T1", "factor": "size", "metric": "tmu_cap",
        **{k: spec[k] for k in ("source_hash", "params_hash", "config_hash")},
        "half_m_star": 0.001, "m_star": 0.002,
    }])
    monkeypatch.setattr(forward, "CN_FORWARD_EXTRA", [])
    out = tmp_path / "fwd-empty.json"
    doc = run_forward("cn", prereg=h[0], out=out, panel=panel, securities=sec, repo=d)
    assert doc["candidates"]["size"]["rows"] == []
    assert "前推" in doc["note"] or "不足" in doc["note"] or "ValueError" in doc["note"]


def test_status_and_cli_help(capsys):
    assert forward.main(["status", "--market", "cn", "--out", "/tmp/no-such-forward-l038.json"]) in (0, 1)
    # argparse help
    with pytest.raises(SystemExit):
        forward.main(["--help"])


def test_hk_status_reads_hk_record_and_checks_h1(tmp_path, monkeypatch, capsys):
    cn_out = tmp_path / "forward.json"
    hk_out = tmp_path / "forward-hk.json"
    cn_out.write_text(json.dumps({"market": "cn", "note": "cn marker"}))
    hk_out.write_text(json.dumps({
        "market": "hk",
        "prereg": "6dc801f9",
        "note": "hk marker",
        "candidates": {"hk_vqs52": {"rows": [
            {"month": "2026-12", "n_periods": 1, "cum_mean": 0.005, "nw_t": None},
        ]}},
    }))
    monkeypatch.setattr(forward, "DEFAULT_OUT", cn_out)
    monkeypatch.setattr(forward, "HK_STATUS_OUT", hk_out)
    assert forward.main(["status", "--market", "hk"]) == 0
    out = capsys.readouterr().out
    assert "哈希核对 OK" in out
    assert "hk marker" in out and "cn marker" not in out and "cn_sue" not in out
    assert "H1 hk_vqs52 metric=tmu_ew rows=1" in out

    assert forward.main(["status", "--market", "hk", "--out", str(cn_out)]) == 1
    captured = capsys.readouterr()
    assert "市场 'cn'" in captured.err and "cn marker" not in captured.out


def test_market_status_reports_frozen_candidates_without_record(tmp_path, monkeypatch, capsys):
    hk_out = tmp_path / "forward-hk.json"
    monkeypatch.setattr(forward, "HK_STATUS_OUT", hk_out)
    assert forward.main(["status", "--market", "hk"]) == 0
    out = capsys.readouterr().out
    assert "尚无本市场的前推记录" in out
    assert "H1 hk_vqs52 metric=tmu_ew rows=0" in out
    assert not hk_out.exists()

    assert forward.main(["status", "--market", "cn", "--out", str(tmp_path / "cn.json")]) == 0
    out = capsys.readouterr().out
    assert "K1 cn_sue" in out and "K4 cn_multi4" in out
    assert "hk_vqs52" not in out


# ---------------------------------------------------------------- L-043（K4）与 L-045（H1）前推写入
PREREG_DIR = forward.REPO / "docs/research/factorlab-confirm-2026Q4"


def _table_row(text: str, cid: str) -> list[str]:
    for line in text.splitlines():
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if cells and cells[0] == cid:
            return cells
    raise AssertionError(f"预注册里找不到候选 {cid} 的表格行")


@pytest.mark.parametrize("cid,doc", [
    ("K1", "PREREG.md"), ("K2", "PREREG.md"), ("K3", "PREREG.md"),
    ("K4", "PREREG-L043.md"), ("H1", "PREREG-L045-hk.md"),
])
def test_frozen_candidates_match_prereg_text(cid, doc):
    """程序里的冻结哈希、因子名、判定口径与预注册表格逐位一致。"""
    allc = {c["id"]: c for c in forward.forward_candidates("cn") + forward.forward_candidates("hk")}
    c = allc[cid]
    row = " | ".join(_table_row((PREREG_DIR / doc).read_text(encoding="utf-8"), cid))
    for k in ("source_hash", "params_hash", "config_hash"):
        assert c[k] in row, f"{cid} {k}={c[k]} 不在 {doc} 的表格行里"
    assert c["factor"] in row and f"`{c['metric']}`" in row


def test_frozen_thresholds_k4_h1_match_prereg():
    k4 = (PREREG_DIR / "PREREG-L043.md").read_text(encoding="utf-8")
    h1 = (PREREG_DIR / "PREREG-L045-hk.md").read_text(encoding="utf-8")
    assert "**+0.611%/月**" in k4 and "**+0.305%/月**" in k4
    assert forward.CN_K4["m_star"] == pytest.approx(0.00611) and forward.CN_K4["half_m_star"] == pytest.approx(0.00305)
    assert "**+0.536%/月**" in h1 and "**+0.268%/月**" in h1
    hk = forward.HK_CANDIDATES[0]
    assert hk["m_star"] == pytest.approx(0.00536) and hk["half_m_star"] == pytest.approx(0.00268)


def test_forward_candidate_sets_and_live_hashes():
    cn = forward.forward_candidates("cn")
    assert [c["id"] for c in cn] == ["K1", "K2", "K3", "K4"]
    assert [c["prereg"] for c in cn] == ["001087bd"] * 3 + ["24ce2039"]
    hk = forward.forward_candidates("hk")
    assert [(c["id"], c["factor"], c["prereg"]) for c in hk] == [("H1", "hk_vqs52", "6dc801f9")]
    # 当前代码与冻结值一致（只读源码，不读任何数据）
    assert verify_frozen("cn") == []
    assert verify_frozen("hk") == []
    # Holm 仍按 L-038 批内 3 个
    assert [c["id"] for c in CANDIDATES] == ["K1", "K2", "K3"]
    with pytest.raises(SystemExit):
        forward.forward_candidates("us")


def test_prereg_commits_list_their_candidates():
    """每个候选的预注册提交真实存在、且其预注册文件列出该因子（浅克隆里没有旧提交时跳过）。"""
    import subprocess

    from factorlab.guard import verify_prereg
    for c in forward.forward_candidates("cn") + forward.forward_candidates("hk"):
        r = subprocess.run(["git", "cat-file", "-e", f"{c['prereg']}^{{commit}}"], cwd=forward.REPO,
                           capture_output=True)
        if r.returncode != 0:
            pytest.skip("浅克隆：预注册提交不在本地")
        full, files = verify_prereg(c["prereg"], forward.REPO, [c["factor"]])
        assert full.startswith(c["prereg"]) and files


def test_k4_or_h1_hash_drift_refuses_run(monkeypatch, tmp_path):
    monkeypatch.setattr(forward, "CN_FORWARD_EXTRA", [{**forward.CN_K4, "params_hash": "000000000000"}])
    with pytest.raises(SystemExit, match="cn_multi4: params_hash"):
        run_forward("cn", dry_run=True, out=tmp_path / "x.json")
    monkeypatch.setattr(forward, "HK_STATUS_CANDIDATES", [{**forward.HK_CANDIDATES[0], "config_hash": "000000000000"}])
    with pytest.raises(SystemExit, match="hk_vqs52: config_hash"):
        run_forward("hk", dry_run=True, out=tmp_path / "y.json")


class _FakeRes:
    def __init__(self, idx, metric):
        self.series = pd.DataFrame({metric: np.linspace(0.001, 0.004, len(idx))}, index=idx)


def _fake_evaluate(calls, end="2026-11-30"):
    """模拟 evaluate_factor：只返回锁箱 end 之后的合成月度序列，不读任何真实数据。"""
    def fake(market, name, **kw):
        calls.append((market, name, kw.get("mode"), kw.get("prereg")))
        idx = pd.DatetimeIndex(["2026-12-31", "2027-01-29", "2027-02-26"])
        assert (idx > pd.Timestamp(end)).all()
        metric = {c["factor"]: c["metric"] for c in forward.forward_candidates(market)}[name]
        return _FakeRes(idx, metric)
    return fake


def test_cli_run_dry_run_cn_records_k4_with_its_own_prereg(monkeypatch, tmp_path, capsys):
    calls = []
    monkeypatch.setattr(forward, "evaluate_factor", _fake_evaluate(calls))
    out = tmp_path / "forward.json"
    assert forward.main(["run", "--market", "cn", "--dry-run", "--out", str(out)]) == 0
    assert not out.exists()
    printed = capsys.readouterr().out
    assert "[dry-run] 未写入" in printed
    assert [(m, n, mode, p) for m, n, mode, p in calls] == [
        ("cn", "cn_sue", "forward", "001087bd"), ("cn", "cn_sur", "forward", "001087bd"),
        ("cn", "turnover_vol_20d", "forward", "001087bd"), ("cn", "cn_multi4", "forward", "24ce2039"),
    ]
    doc = json.loads(printed[:printed.index("[dry-run]")])
    k4 = doc["candidates"]["cn_multi4"]
    assert k4["id"] == "K4" and k4["prereg"] == "24ce2039" and k4["metric"] == "tmu_ew"
    assert [r["month"] for r in k4["rows"]] == ["2026-12", "2027-01", "2027-02"]
    assert doc["market"] == "cn" and doc["prereg"] == "001087bd"


def test_cli_run_dry_run_hk_targets_forward_hk(monkeypatch, tmp_path, capsys):
    calls = []
    monkeypatch.setattr(forward, "evaluate_factor", _fake_evaluate(calls))
    hk_out = tmp_path / "forward-hk.json"
    monkeypatch.setattr(forward, "HK_STATUS_OUT", hk_out)
    assert forward.main(["run", "--market", "hk", "--dry-run"]) == 0
    assert not hk_out.exists()
    printed = capsys.readouterr().out
    assert f"[dry-run] 未写入 {hk_out}" in printed
    assert calls == [("hk", "hk_vqs52", "forward", "6dc801f9")]
    doc = json.loads(printed[:printed.index("[dry-run]")])
    assert doc["market"] == "hk" and doc["prereg"] == "6dc801f9" and set(doc["candidates"]) == {"hk_vqs52"}
    assert doc["candidates"]["hk_vqs52"]["rows"][-1]["n_periods"] == 3


def test_run_hk_writes_and_refuses_cn_file(monkeypatch, tmp_path):
    calls = []
    monkeypatch.setattr(forward, "evaluate_factor", _fake_evaluate(calls))
    hk_out = tmp_path / "forward-hk.json"
    doc = run_forward("hk", out=hk_out)
    assert json.loads(hk_out.read_text())["market"] == "hk"
    assert len(doc["candidates"]["hk_vqs52"]["rows"]) == 3
    # 再跑：行原样，冻结
    doc2 = run_forward("hk", out=hk_out)
    assert doc2["candidates"]["hk_vqs52"]["rows"] == doc["candidates"]["hk_vqs52"]["rows"]
    # 不能把 A 股记进港股文件，反之亦然
    with pytest.raises(SystemExit, match="市场 'hk'"):
        run_forward("cn", out=hk_out)
    cn_out = tmp_path / "forward.json"
    cn_out.write_text(json.dumps(empty_doc("cn", "init")))
    with pytest.raises(SystemExit, match="市场 'cn'"):
        run_forward("hk", out=cn_out, dry_run=True)


def test_run_cn_keeps_frozen_k1_rows_when_adding_k4(monkeypatch, tmp_path):
    """旧 forward.json 只有 K1–K3（含已冻结行）时，加入 K4 不改动旧行。"""
    out = tmp_path / "forward.json"
    prev = empty_doc("cn", "init")
    del prev["candidates"]["cn_multi4"]
    frozen = {"month": "2026-12", "period_end": "2026-12-31", "ret": 0.01, "n_periods": 1,
              "cum_mean": 0.01, "nw_t": None, "withdraw_trigger": False, "frozen_at": "t0"}
    prev["candidates"]["cn_sue"]["rows"] = [frozen]
    out.write_text(json.dumps(prev))
    calls = []
    monkeypatch.setattr(forward, "evaluate_factor", _fake_evaluate(calls))
    doc = run_forward("cn", out=out)
    assert doc["candidates"]["cn_sue"]["rows"][0] == frozen
    assert [r["month"] for r in doc["candidates"]["cn_sue"]["rows"]] == ["2026-12", "2027-01", "2027-02"]
    assert len(doc["candidates"]["cn_multi4"]["rows"]) == 3


def test_run_cn_reports_rejected_candidate_and_still_appends_others(monkeypatch, tmp_path):
    out = tmp_path / "forward.json"
    dates = pd.to_datetime(["2026-12-31", "2027-01-29"])
    frozen = build_rows_from_series(pd.Series([0.01, 0.02], index=dates))
    frozen[1].update(month="2027-02", period_end="2027-02-26")
    prev = empty_doc("cn", "init")
    prev["candidates"]["cn_sue"]["rows"] = frozen
    out.write_text(json.dumps(prev))
    monkeypatch.setattr(forward, "evaluate_factor", _fake_evaluate([]))

    doc = run_forward("cn", out=out)
    saved = json.loads(out.read_text())
    assert saved == doc
    assert saved["candidates"]["cn_sue"]["rows"] == frozen
    assert "冻结历史月份不连续" in saved["candidates"]["cn_sue"]["last_error"]
    assert len(saved["candidates"]["cn_sur"]["rows"]) == 3


@pytest.mark.parametrize("market_name", ["cn", "hk"])
def test_run_requires_the_first_month_after_lockbox(monkeypatch, tmp_path, market_name):
    def fake(market, name, **kw):
        metric = {c["factor"]: c["metric"] for c in forward.forward_candidates(market)}[name]
        return _FakeRes(pd.to_datetime(["2027-01-29", "2027-02-26"]), metric)

    monkeypatch.setattr(forward, "evaluate_factor", fake)
    doc = run_forward(market_name, out=tmp_path / "forward.json")
    assert all(not c["rows"] for c in doc["candidates"].values())
    assert all("应为 2026-12，实际 2027-01" in c["last_error"] for c in doc["candidates"].values())


@pytest.mark.parametrize("market_name", ["cn", "hk"])
def test_run_waits_for_utc_calendar_month_end(monkeypatch, tmp_path, market_name):
    monkeypatch.setattr(forward, "evaluate_factor", _fake_evaluate([]))
    out = tmp_path / "forward.json"
    asia_time = timezone(timedelta(hours=8))
    before_utc_month_end = datetime(2027, 3, 1, 7, 59, tzinfo=asia_time)
    after_utc_month_end = datetime(2027, 3, 1, 8, 0, tzinfo=asia_time)

    before = run_forward(market_name, out=out, now=before_utc_month_end)["candidates"]
    after = run_forward(market_name, out=out, now=after_utc_month_end)["candidates"]
    for name, candidate in before.items():
        assert [row["month"] for row in candidate["rows"]] == ["2026-12", "2027-01"]
        rows = after[name]["rows"]
        assert rows[:-1] == candidate["rows"]
        assert rows[-1]["month"] == "2027-02"
        assert rows[-1]["frozen_at"] == "2027-03-01T00:00:00+00:00"


def test_run_forward_hk_synthetic_panel_forward_zone_only(tmp_path, tmp_ledger, repo, monkeypatch, capsys):
    """港股前推在合成面板上：只记锁箱 end 之后、dry-run 不写文件、正式写入后冻结。"""
    d, h = repo
    p = tmp_path / "lb-hk.json"
    p.write_text(json.dumps({
        "embargo_months": 1, "budget_candidates": 24, "explore_frac": 0.7,
        # Leave the Dec 29 synthetic signal available so January has a completed period.
        "markets": {"hk": {"start": "2017-12-30", "end": "2017-12-31"}},
    }))
    use_lockbox(p)
    panel, sec = market()
    spec = candidate_spec("hk", "size")
    monkeypatch.setattr(forward, "HK_STATUS_CANDIDATES", [{
        "id": "H-T", "factor": "size", "prereg": h[0], "metric": "tmu_ew",
        **{k: spec[k] for k in ("source_hash", "params_hash", "config_hash")},
        "half_m_star": 0.001, "m_star": 0.002,
    }])
    out = tmp_path / "forward-hk.json"
    dry = run_forward("hk", out=out, dry_run=True, panel=panel, securities=sec, repo=d)
    assert not out.exists() and "[dry-run]" in capsys.readouterr().out
    rows = dry["candidates"]["size"]["rows"]
    assert len(rows) >= 3 and all(r["period_end"] > "2017-12-31" for r in rows)
    doc = run_forward("hk", out=out, panel=panel, securities=sec, repo=d)
    assert doc["candidates"]["size"]["rows"] == [{**r, "frozen_at": doc["candidates"]["size"]["rows"][i]["frozen_at"]}
                                                 for i, r in enumerate(rows)]
    saved = json.loads(out.read_text())
    assert saved["market"] == "hk" and saved["candidates"]["size"]["prereg"] == h[0]


def test_run_forward_cn_per_candidate_prereg(tmp_path, tmp_ledger, lockbox_with_first_period, monkeypatch):
    """不给 --prereg 时每个候选用自己的预注册提交；提交里没列该因子则该候选记错误、不出行。"""
    d = tmp_path / "repo2"
    h = make_prereg_repo(d, [
        ("docs/research/factorlab/PREREG-a.md", "# 预注册 a\n候选：size\n"),
        ("docs/research/factorlab/PREREG-b.md", "# 预注册 b\n候选：mom_12_1\n"),
    ])
    panel, sec = market()
    mk = lambda cid, f, pr: {"id": cid, "factor": f, "prereg": pr, "metric": "tmu_ew",
                             **{k: candidate_spec("cn", f)[k] for k in ("source_hash", "params_hash", "config_hash")},
                             "half_m_star": 0.001, "m_star": 0.002}
    monkeypatch.setattr(forward, "CANDIDATES", [mk("T1", "size", h[0])])
    monkeypatch.setattr(forward, "CN_FORWARD_EXTRA", [mk("T4", "mom_12_1", h[0])])   # 错配：a 里没有 mom_12_1
    out = tmp_path / "forward.json"
    doc = run_forward("cn", dry_run=True, out=out, panel=panel, securities=sec, repo=d)
    assert doc["candidates"]["size"]["rows"] and not doc["candidates"]["mom_12_1"]["rows"]
    assert "没有列出候选" in doc["candidates"]["mom_12_1"]["last_error"]
    monkeypatch.setattr(forward, "CN_FORWARD_EXTRA", [mk("T4", "mom_12_1", h[1])])
    doc = run_forward("cn", dry_run=True, out=out, panel=panel, securities=sec, repo=d)
    assert doc["candidates"]["mom_12_1"]["rows"] and doc["candidates"]["mom_12_1"]["prereg"] == h[1]


def test_run_reports_missing_last_return_while_preserving_complete_months(monkeypatch, tmp_path):
    fake = _fake_evaluate([])

    def trailing_nan(*args, **kw):
        result = fake(*args, **kw)
        result.series.iloc[-1] = np.nan
        return result

    out = tmp_path / "forward-hk.json"
    monkeypatch.setattr(forward, "evaluate_factor", trailing_nan)
    candidate = run_forward("hk", out=out)["candidates"]["hk_vqs52"]
    assert "缺少判定口径收益" in candidate["last_error"]
    assert [r["month"] for r in candidate["rows"]] == ["2026-12", "2027-01"]
    monkeypatch.setattr(forward, "evaluate_factor", fake)
    recovered = run_forward("hk", out=out)["candidates"]["hk_vqs52"]
    assert "last_error" not in recovered
    assert recovered["rows"][:-1] == candidate["rows"]
    assert recovered["rows"][-1]["month"] == "2027-02"
