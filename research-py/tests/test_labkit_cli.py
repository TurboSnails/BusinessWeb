"""命令行：端到端走一遍、逐种违规的退出码、每步都提示下一步。"""

from __future__ import annotations

import json
import re
import subprocess
import sys
from pathlib import Path
from types import SimpleNamespace

import pandas as pd
import pytest

from labkit import cli, prof
from labkit import inputs as I
from labkit import registry as R
from labkit import study as S
from labkit.errors import EXIT_ERROR, EXIT_FROZEN, EXIT_MISMATCH, EXIT_OK, EXIT_REFUSED, LabError
from labkit_flow import (REPLICATE, STUDY_DEF, FakeKernel, fill_plan, git, make_repo, prices, set_meta, sync_registry)

RESEARCH_PY = Path(cli.__file__).resolve().parents[1]
REAL_LEDGER = RESEARCH_PY.parent / "docs/research/LEDGER.md"
LEAK = re.compile(r"年化|夏普|回撤|净值|信号\s*\d|\d+\.\d+\s*%")


@pytest.fixture
def lab(tmp_path):
    return make_repo(tmp_path)


def call(lab, capsys, kernel, *argv):
    code = cli.main([str(a) for a in argv], lab=lab, kernel=kernel)
    got = capsys.readouterr()
    return code, got.out + got.err


def save(lab):
    git(lab.root, "add", "-A"), git(lab.root, "commit", "-qm", "x")
    sync_registry(lab)


def start(lab, tmp_path, capsys, kernel, *, until="2024-12-30"):
    """new → lock → 填 PLAN 与策略。until 截短样本，真引擎跑得快些。"""
    code, out = call(lab, capsys, kernel, "new", "ma-demo", "--title", "均线持有", "--market", "US", "--kind", "explore",
                     "--engine", "labkit", "--method", "ma", "--data", "美股 2005 至 2024")
    assert code == EXIT_OK and "下一步" in out
    folder = next(lab.research.glob("ma-demo-*"))
    px, last = prices(), pd.Timestamp(until) + pd.offsets.BDay(1)
    px[px["date"] <= last].to_csv(tmp_path / "prices.csv", index=False)
    pd.DataFrame({"date": pd.bdate_range("2005-01-03", last + pd.offsets.BDay(8))}).to_csv(tmp_path / "calendar.csv", index=False)
    for name in ("prices.csv", "calendar.csv"):
        code, out = call(lab, capsys, kernel, "lock", folder.name, tmp_path / name, "--source-url", "https://example.com/x",
                         "--fetched-at", "2027-01-20T10:00:00+08:00", "--license", "CC0", "--redistributable", "yes")
        assert code == EXIT_OK and "下一步" in out
    study = set_meta(S.open_study(lab, folder), data={"survivorship": "不适用", "strategy_basis": "total", "benchmark_basis": "total"})
    fill_plan(study)
    (folder / "study_def.py").write_text(STUDY_DEF.replace("2024-12-30", until))
    (folder / "helper.py").write_text("WINDOW = 100\n")
    (folder / "replicate.py").write_text(REPLICATE.replace("2024-12-30", until))
    return study


def through_freeze(lab, tmp_path, capsys, kernel, **kw):
    study = start(lab, tmp_path, capsys, kernel, **kw)
    name = study.dir.name
    code, out = call(lab, capsys, kernel, "check", name)
    assert code == EXIT_OK and "通过" in out and "下一步" in out and not LEAK.search(out)
    code, out = call(lab, capsys, kernel, "register", name)
    assert code == EXIT_OK and "L-407" in out and "git add" in out and "git commit" in out
    assert "?? " in git(lab.root, "status", "--porcelain")                    # 只打印，不替用户提交
    save(lab)
    code, out = call(lab, capsys, kernel, "freeze", name)
    assert code == EXIT_OK and "git commit" in out
    save(lab)
    return study


def end_to_end(lab, tmp_path, capsys, kernel, *, replicate=None, **kw):
    study = through_freeze(lab, tmp_path, capsys, kernel, **kw)
    name = study.dir.name
    code, out = call(lab, capsys, kernel, "run", name)
    assert code == EXIT_OK and "replicate" in out, out
    if replicate:
        replicate(study)
    code, out = call(lab, capsys, kernel, "replicate", name)
    assert code == EXIT_OK and "judge" in out, out
    code, out = call(lab, capsys, kernel, "judge", name)
    assert code == EXIT_OK and "等级" in out and "登记簿" in out, out
    assert (study.dir / "RESULTS.md").exists() and (study.dir / "verdict.json").exists()
    return study


def echo(study):
    metrics = json.loads((study.dir / "runs/1/results.json").read_text())["metrics"]
    values = {k: metrics[k] for k in ("s.cagr", "s.maxdd", "b.cagr", "b.maxdd")}
    (study.dir / "replicate.py").write_text(
        f"import json, sys\nfrom pathlib import Path\nPath(sys.argv[2]).write_text(json.dumps({values!r}))\n")


def test_end_to_end_and_violations_with_fake_engine(lab, tmp_path, capsys):
    k = FakeKernel()
    study = end_to_end(lab, tmp_path, capsys, k, replicate=echo)
    name = study.dir.name
    code, out = call(lab, capsys, k, "replicate", name)
    assert code == EXIT_OK and "已核对 4 个汇总数" in out and "未核对" in out and "@late" in out
    # 复算不一致 → 4；导入主实现 → 3；之后都不能判定
    p = study.dir / "replicate.py"
    good = p.read_text()
    p.write_text(good.replace("'s.cagr': ", "'s.cagr': 1 + "))
    code, out = call(lab, capsys, k, "replicate", name)
    assert code == EXIT_MISMATCH and "s.cagr" in out
    assert call(lab, capsys, k, "judge", name)[0] == EXIT_REFUSED
    p.write_text("import study_def\n")
    code, out = call(lab, capsys, k, "replicate", name)
    assert code == EXIT_REFUSED and "study_def" in out
    # 冻结后改策略 → 3；再冻结 → 2；修订后可以继续
    (study.dir / "helper.py").write_text("WINDOW = 50\n")
    save(lab)
    code, out = call(lab, capsys, k, "run", name)
    assert code == EXIT_REFUSED and "helper.py" in out and "amend" in out
    assert call(lab, capsys, k, "freeze", name)[0] == EXIT_FROZEN
    code, out = call(lab, capsys, k, "amend", name, "--reason", "窗口写错")
    assert code == EXIT_OK and "CLARIFY-1.md" in out


def test_run_before_freeze_and_results_before_freeze(lab, tmp_path, capsys):
    k = FakeKernel()
    study = start(lab, tmp_path, capsys, k)
    code, out = call(lab, capsys, k, "run", study.dir.name)
    assert code == EXIT_REFUSED and "freeze" in out
    call(lab, capsys, k, "register", study.dir.name)
    (study.dir / "results.json").write_text("{}")
    save(lab)
    code, out = call(lab, capsys, k, "freeze", study.dir.name)
    assert code == EXIT_REFUSED and "已有结果" in out


def test_preflight_stops_wrong_first_decision_and_freezes_coverage(lab, tmp_path, capsys):
    k = S.Kernel()
    study = start(lab, tmp_path, capsys, k, until="2006-02-28")
    name = study.dir.name
    study.entry.write_text(study.entry.read_text().replace(
        "SPEC = StudySpec(", 'SPEC = StudySpec(expected_first_decision="2006-01-31", lookahead_mode="full",'))
    code, out = call(lab, capsys, k, "check", name)
    assert code == EXIT_REFUSED and "首次决策日" in out and not LEAK.search(out)
    assert "2006-01-31" in out and "2005-12-30" in out
    assert call(lab, capsys, k, "register", name)[0] == EXIT_OK
    save(lab)
    code, out = call(lab, capsys, k, "freeze", name)
    assert code == EXIT_REFUSED and "首次决策日" in out and not LEAK.search(out)
    assert not (study.dir / "FREEZE.json").exists() and not (study.dir / "runs").exists()
    study.entry.write_text(study.entry.read_text().replace("2006-01-31", "2005-12-30"))
    save(lab)
    code, out = call(lab, capsys, k, "freeze", name)
    assert code == EXIT_OK, out
    notes = S.read_freeze(study)["check"]["reminders"]
    assert any("从 parse 开始" in line for line in notes)
    assert any("首次决策日" in line and "2005-12-30" in line for line in notes)
    assert any("逐个决策日" in line for line in notes)
    assert not LEAK.search(" ".join(notes))


@pytest.mark.parametrize("violation", ["plan", "parse", "imported"])
def test_check_and_freeze_reject_conflicting_plan_or_future_rows(lab, tmp_path, capsys, violation):
    kernel = S.Kernel()
    study = start(lab, tmp_path, capsys, kernel, until="2006-01-05")
    name = study.dir.name
    day = "2006-01-03" if violation == "plan" else "2005-12-30"
    study.plan.write_text(study.plan.read_text() + f"\n- 首次决策日：{day}\n")
    source = study.entry.read_text().replace("SPEC = StudySpec(", 'SPEC = StudySpec(expected_first_decision="2005-12-30",')
    if violation == "parse":
        source = source.replace('pd.read_csv(paths["prices.csv"], parse_dates=["date"])',
                                'pd.read_csv(paths["prices.csv"], parse_dates=["date"]).assign(s=lambda x: x.close.shift(-1))')
    elif violation == "imported":
        (study.dir / "preprocess.py").write_text("def enrich(table):\n    return table.assign(s=table.close.shift(-1))\n")
        source = "import preprocess as prep\n" + source.replace('pd.read_csv(paths["prices.csv"], parse_dates=["date"])',
                                                              'prep.enrich(pd.read_csv(paths["prices.csv"], parse_dates=["date"]))')
    study.entry.write_text(source)
    for step in ("check", "freeze"):
        if step == "freeze":
            assert call(lab, capsys, kernel, "register", name)[0] == EXIT_OK
            save(lab)
        code, out = call(lab, capsys, kernel, step, name)
        assert code == EXIT_REFUSED and not LEAK.search(out), out
        if violation == "plan":
            assert "首次决策日" in out and day in out and "2005-12-30" in out
        else:
            assert "parse" in out and "shift" in out and "build_panel" in out
            if violation == "imported":
                assert "preprocess.py 第 2 行" in out
        assert not (study.dir / "FREEZE.json").exists() and not (study.dir / "runs").exists()


def test_freeze_rejects_parse_cache_even_when_first_target_date_matches(lab, tmp_path, capsys):
    kernel = S.Kernel()
    study = start(lab, tmp_path, capsys, kernel, until="2006-01-05")
    name = study.dir.name
    source = study.entry.read_text().replace(
        "def parse(paths):", """last_close = None
def parse(paths):
    global last_close
    last_close = pd.read_csv(paths["prices.csv"])["close"].iloc[-1]""")
    study.entry.write_text(source.replace("close.iloc[-1] > close.mean()", "last_close is not None and last_close > 0")
                           .replace("SPEC = StudySpec(", 'SPEC = StudySpec(expected_first_decision="2005-12-30",'))
    assert call(lab, capsys, kernel, "register", name)[0] == EXIT_OK
    save(lab)
    code, out = call(lab, capsys, kernel, "freeze", name)
    assert code == EXIT_REFUSED and "parse" in out and "2005-12-30" in out and "decide" in out, out
    assert not LEAK.search(out) and not (study.dir / "FREEZE.json").exists()


def test_real_engine_end_to_end(lab, tmp_path, capsys):
    """真引擎、真统计、独立写的第二实现（含逐日净值）。"""
    pytest.importorskip("labkit.engine")
    pytest.importorskip("labkit.lookahead")
    study = end_to_end(lab, tmp_path, capsys, S.Kernel(), until="2008-12-30")
    replica = json.loads((study.dir / "runs/1/replicate.json").read_text())
    assert replica["ok"] and replica["nav"]["days"] > 700 and replica["max_diff"] < 1e-9
    assert call(lab, capsys, S.Kernel(), "run", study.dir.name)[0] == EXIT_OK
    assert (study.dir / "runs/1/results.json").read_bytes() == (study.dir / "runs/2/results.json").read_bytes()

    # 违规：复算不一致 → 4，之后不能判定 → 3；冻结后改策略 → 3；重复冻结 → 2
    def expect(command, code, *words):
        got, out = call(lab, capsys, S.Kernel(), command, study.dir.name)
        assert got == code and all(w in out for w in words), out
        print(f"{command} → 退出码 {got}\n{out}")

    p = study.dir / "replicate.py"
    p.write_text(p.read_text().replace("nav *= 1 - 0.001", "nav *= 1 - 0.002"))
    expect("replicate", EXIT_MISMATCH, "s.cagr", "逐日净值")
    expect("judge", EXIT_REFUSED, "复算")
    (study.dir / "helper.py").write_text("WINDOW = 50\n")
    save(lab)
    expect("run", EXIT_REFUSED, "helper.py", "amend")
    expect("freeze", EXIT_FROZEN, "amend")


def test_real_engine_refuses_run_before_freeze_and_results_before_freeze(lab, tmp_path, capsys):
    study, k = start(lab, tmp_path, capsys, S.Kernel(), until="2008-12-30"), S.Kernel()
    code, out = call(lab, capsys, k, "run", study.dir.name)
    assert code == EXIT_REFUSED and "freeze" in out and not (study.dir / "runs").exists()
    print(f"run → 退出码 {code}\n{out}")
    call(lab, capsys, k, "register", study.dir.name)
    (study.dir / "results.json").write_text("{}")
    save(lab)
    code, out = call(lab, capsys, k, "freeze", study.dir.name)
    assert code == EXIT_REFUSED and "已有结果" in out and not (study.dir / "FREEZE.json").exists()
    print(f"freeze → 退出码 {code}\n{out}")


def test_new_and_plan_explain_non_redistributable_inputs(lab, capsys):
    code, out = call(lab, capsys, FakeKernel(), "new", "kf", "--title", "行业", "--market", "US", "--kind", "explore", "--engine",
                     "labkit", "--method", "x", "--data", "美股")
    plan = next(lab.research.glob("kf-*/PLAN.md")).read_text(encoding="utf-8")
    assert all("Ken French" in t and "--redistributable no" in t for t in (out, plan))


def test_real_forward_continues_and_reports_revisions(lab, tmp_path, capsys, monkeypatch):
    pytest.importorskip("labkit.forward")
    study = start(lab, tmp_path, capsys, FakeKernel(), until="2008-12-30")
    k, name = S.Kernel(), study.dir.name
    monkeypatch.setattr(S, "_require_frozen", lambda _: {})                 # 冻结另有测试，这里只看前推
    freeze = study.dir / "FREEZE.json"
    freeze.write_text("{}")
    fresh = tmp_path / "fresh"
    fresh.mkdir()
    (fresh / "calendar.csv").write_bytes((tmp_path / "calendar.csv").read_bytes())
    px = pd.read_csv(tmp_path / "prices.csv")

    def forward(table, *more):
        table.to_csv(fresh / "prices.csv", index=False)
        return call(lab, capsys, k, "forward", name, "--data-dir", fresh, *more)

    code, out = forward(px[px["date"] < "2008-10-10"], "--start", "2008-06-02")
    assert code == EXIT_OK and "推进到 2008-10-09" in out, out
    history = study.dir / "forward"
    before = {f.name: f.read_bytes() for f in history.iterdir()}
    freeze.write_text('{"revision": 1}')
    code, out = forward(px)
    assert code == EXIT_FROZEN and "freeze_sha256" in out, out
    assert {f.name: f.read_bytes() for f in history.iterdir()} == before
    freeze.write_text("{}")
    p = study.dir / "study_def.py"
    original = p.read_text()
    p.write_text(original.replace("> close.mean() else {}", "<= close.mean() else {}"))
    code, out = forward(px)
    assert code == EXIT_FROZEN and "规则" in out, out
    assert {f.name: f.read_bytes() for f in history.iterdir()} == before
    p.write_text(original)
    code, out = forward(px)                                                # 第二次不用再给起始日
    assert code == EXIT_OK and "推进到 2008-12-31" in out and "没有发现改动" in out, out
    code, out = forward(px.assign(close=px["close"].where(px["date"] != "2008-06-30", px["close"] * 1.01)))
    assert code == EXIT_OK and "数据修订" in out, out                       # 数据商改旧价：报告，但不算违规
    assert "次因旧数据被改过没法核对" in out, out                             # 没核对到的次数要说出来
    p.write_text(p.read_text().replace("> close.mean() else {}", "<= close.mean() else {}"))
    code, out = forward(px)
    assert code == EXIT_FROZEN and "规则" in out, out
    before = {f.name: f.read_bytes() for f in (study.dir / "forward").iterdir()}
    code, out = forward(px, "--start", "2008-07-01")
    assert code == EXIT_FROZEN and "2008-06-02" in out and "不能改" in out, out
    assert {f.name: f.read_bytes() for f in (study.dir / "forward").iterdir()} == before
    p.write_text(p.read_text().replace("<= close.mean() else {}", "> close.mean() else {}"))
    assert forward(px, "--start", "2008-06-02")[0] == EXIT_OK              # 给出同一天不算改


@pytest.mark.parametrize("code", [EXIT_OK, EXIT_FROZEN])
def test_forward_returns_the_check_exit_code(lab, capsys, monkeypatch, code):
    """退出码只听核对结果的，不由命令行自己推断。"""
    advanced = SimpleNamespace(last_date="2027-01-04", new_days=(), new_decisions=(), late_decisions=())
    checked = SimpleNamespace(checked=0, unchecked=0, revisions=(), rule_changes=(), exit_code=code)
    monkeypatch.setattr(S, "open_study", lambda *_: SimpleNamespace(dir=Path("demo")))
    monkeypatch.setattr(S, "forward", lambda *a, **k: (advanced, checked))
    assert call(lab, capsys, FakeKernel(), "forward", "demo", "--data-dir", ".")[0] == code


def test_real_check_catches_lookahead(lab, tmp_path, capsys):
    pytest.importorskip("labkit.lookahead")
    study = start(lab, tmp_path, capsys, FakeKernel(), until="2008-12-30")
    p = study.dir / "study_def.py"
    p.write_text(p.read_text().replace(".sort_index()\n", ".sort_index()\n    close = close / close.mean()\n", 1))
    code, out = call(lab, capsys, S.Kernel(), "check", study.dir.name)
    assert code == EXIT_REFUSED and "前视" in out and not LEAK.search(out)


def test_untouched_templates_do_not_pass(lab, tmp_path, capsys):
    call(lab, capsys, FakeKernel(), "new", "ma-demo", "--title", "均线持有", "--market", "US", "--kind", "explore", "--engine", "labkit",
         "--method", "ma", "--data", "美股")
    folder = next(lab.research.glob("ma-demo-*"))
    code, out = call(lab, capsys, FakeKernel(), "check", folder.name)
    assert code == EXIT_REFUSED and "待填" in out and "lock" in out


def test_template_runs_after_markers_are_removed(lab, tmp_path, capsys):
    call(lab, capsys, FakeKernel(), "new", "t", "--title", "模板", "--market", "US", "--kind", "explore", "--engine", "labkit",
         "--method", "ma", "--data", "美股")
    study = S.open_study(lab, next(lab.research.glob("t-*")).name)
    fill_plan(study)
    study.entry.write_text(S.PLACEHOLDER.sub("", study.entry.read_text()))
    prices().to_csv(tmp_path / "p.csv", index=False)
    pd.DataFrame({"date": pd.bdate_range("2005-01-03", "2025-01-10")}).to_csv(tmp_path / "c.csv", index=False)
    for name, src in (("prices.csv", "p.csv"), ("calendar.csv", "c.csv")):
        I.lock_file(study.dir, name, tmp_path / src, source_url="x", fetched_at="2027-01-20T10:00:00+08:00", license="CC0", redistributable=True)
    study = set_meta(study, data={"survivorship": "不适用", "strategy_basis": "total", "benchmark_basis": "total"})
    assert S.check(study, FakeKernel()).problems == []


def test_search_prints_matches(lab, capsys):
    row = dict(key="L-093", id="L-093", line=3, date="2026-11-30", title="可转债双低", market="A股", method=None, confirm=1, explore=0,
               verdict="部分成立", conclusion="见报告", links=[{"label": "报告", "path": "docs/research/x/RESULTS.md"}], structured=False, warnings=[])
    sync_registry(lab, [row])
    code, out = call(lab, capsys, FakeKernel(), "search", "可转债")
    assert code == EXIT_OK and "L-093" in out and "部分成立" in out and "docs/research/x/RESULTS.md" in out and "下一步" in out
    code, out = call(lab, capsys, FakeKernel(), "search", "没有的词")
    assert code == EXIT_OK and "没有" in out


def test_errors_say_how_to_fix(lab, capsys):
    code, out = call(lab, capsys, FakeKernel(), "run", "nope")
    assert code == EXIT_ERROR and "new" in out and "Traceback" not in out


def test_help_lists_all_commands():
    done = subprocess.run([sys.executable, "-m", "labkit", "--help"], cwd=RESEARCH_PY, capture_output=True, text=True)
    assert done.returncode == 0
    for name in ("search", "new", "lock", "check", "register", "freeze", "amend", "run", "replicate", "judge", "forward", "profile"):
        assert name in done.stdout


def test_profile_without_tools_says_how_to_install(lab, capsys, monkeypatch):
    monkeypatch.setattr(prof, "find_spec", lambda _: None)
    code, out = call(lab, capsys, FakeKernel(), "profile", "--tool", "memray", "--", "search", "x")
    assert code == EXIT_ERROR and "uv sync --group profile" in out


def test_profile_builds_the_right_command(tmp_path, monkeypatch):
    seen = []
    monkeypatch.setattr(prof, "find_spec", lambda _: True)

    def fake(cmd, **k):
        seen.append(cmd)
        if "-o" in cmd:
            Path(cmd[cmd.index("-o") + 1]).write_text("x")
        return subprocess.CompletedProcess(cmd, 0)

    monkeypatch.setattr(prof.subprocess, "run", fake)
    for tool in prof.TOOLS:
        prof.profile(tool, ["check", "demo"], tmp_path)
    (tmp_path / "x.py").write_text("")
    prof.profile("pyinstrument", [str(tmp_path / "x.py"), "--a"], tmp_path)
    assert all(c[0] == sys.executable for c in seen)
    assert ["-m", "labkit", "check", "demo"] == seen[0][-4:] and seen[-1][-2:] == [str(tmp_path / "x.py"), "--a"]
    monkeypatch.setattr(prof.subprocess, "run", lambda cmd, **k: subprocess.CompletedProcess(cmd, 1))
    with pytest.raises(LabError, match="没写出报告"):
        prof.profile("viztracer", ["check", "demo"], tmp_path / "empty")


def test_real_ledger_is_never_touched(lab, tmp_path, capsys):
    before = REAL_LEDGER.read_bytes()
    end_to_end(lab, tmp_path, capsys, FakeKernel(), replicate=echo)
    assert R.Lab(lab.root).ledger != REAL_LEDGER and "ma-demo" not in REAL_LEDGER.read_text(encoding="utf-8")
    assert not list((REAL_LEDGER.parent).glob("ma-demo-*")) and len(REAL_LEDGER.read_bytes()) >= len(before)
