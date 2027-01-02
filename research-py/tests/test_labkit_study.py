"""研究流程状态机。真实仓库不参与：全部在临时 git 仓库里走。"""

from __future__ import annotations

import json
import os
import re
import signal
import subprocess
import sys
import textwrap
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from datetime import date
from threading import Barrier
from pathlib import Path

import pytest

from labkit import inputs as I
from labkit import registry as R
from labkit import study as S
from labkit.errors import FrozenViolation, HashMismatch, LabError, NotFrozen, ReplicationMismatch
from labkit_flow import DAY, FakeKernel, clone, commit, fill_plan, freeze_all, git, make_repo, make_study, set_meta, sync_registry

RESEARCH_PY = Path(S.__file__).resolve().parents[1]


@pytest.fixture
def lab(tmp_path):
    return make_repo(tmp_path)


@pytest.fixture(scope="session")
def built(tmp_path_factory):
    """三个阶段各建一份：草稿、已冻结、已运行一次。测试拿到的都是副本。"""
    base = tmp_path_factory.mktemp("built")
    draft = make_study(make_repo(base), base)
    frozen_at, ran_at = tmp_path_factory.mktemp("frozen"), tmp_path_factory.mktemp("ran")
    frozen = freeze_all(clone(draft, frozen_at), FakeKernel())
    done = clone(frozen, ran_at)
    S.run(done, FakeKernel())
    return {"draft": draft, "frozen": frozen, "ran": done}


@pytest.fixture
def study(built, tmp_path):
    return clone(built["draft"], tmp_path)


@pytest.fixture
def frozen(built, tmp_path):
    return clone(built["frozen"], tmp_path)


@pytest.fixture
def done(built, tmp_path):
    return clone(built["ran"], tmp_path)


def agree(study):
    """把第二实现换成直接回报主结果的样子（只测流程；真联调在 test_labkit_cli）。"""
    last = max((study.dir / "runs").iterdir(), key=lambda p: int(p.name))
    metrics = json.loads((last / "results.json").read_text())["metrics"]
    values = {k: metrics[k] for k in S.required_metrics(study)}
    (study.dir / "replicate.py").write_text(
        f"import json, sys\nfrom pathlib import Path\nPath(sys.argv[2]).write_text(json.dumps({values!r}))\n")


# ---------------------------------------------------------------- 立项
def row(**kw):
    return dict(dict(key="L-300", id="L-300", line=1, date="2027-01-10", title="均线持有", market="美股", method="ma", confirm=0,
                     explore=1, verdict="不通过", conclusion="落后", links=[], structured=True, warnings=[]), **kw)


def new(lab, **kw):
    return S.new(lab, **{**dict(slug="ma-demo", title="均线持有", market="US", kind="explore", engine="labkit", method="ma",
                                data="美股", today=DAY), **kw})


def test_plan_decision_matches_first_target_and_is_optional_for_legacy_studies(tmp_path):
    plan = tmp_path / "PREREG.md"
    plan.write_text("首次成交日：2006-01-03\n")
    S._check_plan_decision(plan, None)
    plan.write_text("- 首次决策日：2005-12-30\n首次成交日：2006-01-03\n")
    S._check_plan_decision(plan, "2005-12-30")
    with pytest.raises(S.Refused, match="未声明"):
        S._check_plan_decision(plan, None)
    plan.write_text("* 首次决策日: 2025-02-29\n")
    with pytest.raises(S.Refused, match="真实日期"):
        S._check_plan_decision(plan, "2025-02-28")
    plan.write_text("- 首次决策日：2005-12-30\n" * 2)
    with pytest.raises(S.Refused, match="重复"):
        S._check_plan_decision(plan, "2005-12-30")


@pytest.mark.parametrize("declaration", [
    "- **首次决策日**：`2005-12-30`",
    "+ **首次决策日：** 2005-12-30",
    "1. 首次决策日: **2005-12-30**",
    "  * __首次决策日__：2005-12-30",
    "| **首次决策日** | `2005-12-30` |",
    "首次决策日 | 2005-12-30 | 预备期收盘",
    "- *首次决策日*：2005-12-30",
])
def test_markdown_cannot_hide_or_duplicate_first_decision(tmp_path, declaration):
    plan = tmp_path / "PLAN.md"
    plan.write_text(declaration + "\n首次成交日：2006-01-03\n")
    S._check_plan_decision(plan, "2005-12-30")
    with pytest.raises(S.Refused, match="首次决策日.*2005-12-30.*2006-01-03"):
        S._check_plan_decision(plan, "2006-01-03")
    plan.write_text(declaration + "\n- 首次决策日：2005-12-30\n")
    with pytest.raises(S.Refused, match="重复"):
        S._check_plan_decision(plan, "2005-12-30")


def test_plan_date_table_rejects_an_empty_or_invalid_value_but_ignores_trade_day(tmp_path):
    plan = tmp_path / "PLAN.md"
    plan.write_text("| 首次成交日 | 2006-01-03 |\n| 备注 | 首次决策日按月末确定 |\n")
    S._check_plan_decision(plan, None)
    for value in ("", "2005-02-29", "下一交易日"):
        plan.write_text(f"| 首次决策日 | {value} |\n")
        with pytest.raises(S.Refused, match="真实日期"):
            S._check_plan_decision(plan, None)


def test_first_target_can_precede_start_but_cannot_follow_end(study):
    spec = S.load_spec(study.entry)
    replace(spec, expected_first_decision="2005-12-30")
    replace(spec, expected_first_decision=spec.end)
    with pytest.raises(ValueError, match="首次决策日.*研究结束日"):
        replace(spec, expected_first_decision="2099-01-01")


def test_new_makes_skeleton_without_touching_ledger(lab):
    before = lab.ledger.read_bytes()
    study, screening = new(lab)
    assert study.dir.name == "ma-demo-2027-02-01" and study.id == "L-407" and not study.meta["registered"]
    assert {p.name for p in study.dir.iterdir()} == {"study.json", "PLAN.md", "study_def.py", "replicate.py"}
    assert "{{" not in "".join(p.read_text() for p in study.dir.iterdir())
    assert lab.ledger.read_bytes() == before and screening.quota == 4
    with pytest.raises(LabError, match="已存在"):
        new(lab)


def test_new_adds_the_date_once_and_says_what_basis_to_fill(lab):
    study, _ = new(lab, slug="ma-demo-2027-02-01")
    assert study.dir.name == "ma-demo-2027-02-01" and study.meta["slug"] == "ma-demo"
    assert "total" in study.meta["data"]["strategy_basis"]


def test_check_blames_study_json_for_a_bad_limit(study):
    set_meta(study, data={**study.meta["data"], "limit": "主板 10%，创业板 20%"})
    got = S.check(S.open_study(study.lab, study.dir), FakeKernel()).problems
    assert len(got) == 1 and "data.limit" in got[0] and "study.json" in got[0]


def test_new_custom_and_factor_data(lab):
    study, _ = new(lab, engine="custom", factor_data=True)
    assert {p.name for p in study.dir.iterdir()} == {"study.json", "PREREG.md", "run.py", "replicate.py"}


def test_recently_rejected_idea_stops_until_reason_given(lab):
    sync_registry(lab, [row()])
    with pytest.raises(S.Refused, match="L-300"):
        new(lab)
    assert not list(lab.research.glob("ma-demo*"))
    with pytest.raises(S.Refused, match="reason"):
        new(lab, exception=["L-300"])
    study, _ = new(lab, exception=["L-300"], reason="用户点名要重做")
    assert study.meta["exception"] == ["L-300"] and study.meta["reason"] == "用户点名要重做"


@pytest.mark.parametrize("structured", [False, True])
def test_register_rechecks_cooldown_after_draft_and_honours_only_documented_exceptions(lab, monkeypatch, structured):
    class FixedDate(date):
        @classmethod
        def today(cls):
            return DAY

    monkeypatch.setattr(S, "date", FixedDate)
    draft, _ = new(lab, today=date(2026, 10, 1))
    mark = "〔市场=US；方法=ma；确认=0；探索=1〕" if structured else ""
    failure = f"| L-407 | 2027-01-31 | 均线持有 | x | 美股 {mark} | 1 | 不通过 |\n"
    lab.ledger.write_text(lab.ledger.read_text().replace("合计", failure + "合计"))
    files = [lab.ledger, draft.dir / "study.json", draft.plan]
    before = [p.read_bytes() for p in files]
    with pytest.raises(S.Refused, match="L-407"):
        S.register(draft)
    assert [p.read_bytes() for p in files] == before
    with pytest.raises(LabError, match="exception"):
        S.register(set_meta(draft, exception="L-4070", reason="草稿误填了字符串"))
    with pytest.raises(S.Refused, match="reason"):
        S.register(set_meta(draft, exception=["L-407"], reason=" "))
    reviewed = set_meta(draft, not_variant_of=["L-407"], exception=[], reason="同题，但样本不同")
    if structured:
        with pytest.raises(S.Refused, match="L-407"):
            S.register(reviewed)
        reviewed = set_meta(draft, not_variant_of=[], exception=["L-407"], reason="用户要求独立复核")
    assert S.register(reviewed) == "L-408"
    assert "| L-408 | 2027-02-01 |" in lab.ledger.read_text()
    assert S.open_study(lab, draft.dir).meta["date"] == "2026-10-01"


def test_old_similar_rows_need_not_variant_of(lab):
    sync_registry(lab, [row(structured=False, method=None)])
    with pytest.raises(S.Refused, match="not-variant-of"):
        new(lab)
    study, _ = new(lab, not_variant_of=["L-300"], reason="那项是日频，这项是年频")
    assert study.meta["not_variant_of"] == ["L-300"]


def test_quota_full_only_allows_explore(lab):
    sync_registry(lab, [row(id=f"L-{i}", key=f"L-{i}", title="无关", method="x", verdict="进行中", confirm=2) for i in (1, 2)])
    with pytest.raises(S.Refused, match="探索"):
        new(lab, kind="confirm")
    new(lab, kind="explore")


def test_parallel_confirm_registrations_cannot_both_take_last_slot(lab, monkeypatch):
    class FixedDate(type(DAY)):
        @classmethod
        def today(cls):
            return DAY

    monkeypatch.setattr(S, "date", FixedDate)
    for slug, slots in (("used-a", 2), ("used-b", 1)):
        candidate, _ = new(lab, slug=slug, kind="confirm", confirm=slots)
        S.register(candidate)
        sync_registry(lab)
    drafts = [new(lab, slug=slug, kind="confirm")[0] for slug in ("candidate-a", "candidate-b")]
    start = Barrier(2)
    actual_register = R.register

    def register_together(*args, **kwargs):
        start.wait(timeout=10)
        return actual_register(*args, **kwargs)

    monkeypatch.setattr(R, "register", register_together)

    def attempt(candidate):
        try:
            return S.register(candidate)
        except S.Refused:
            return None

    with ThreadPoolExecutor(2) as pool:
        ids = list(pool.map(attempt, drafts))
    assert sum(id is not None for id in ids) == 1
    assert sum(R.own_row(lab, candidate.dir.name) is not None for candidate in drafts) == 1


@pytest.mark.parametrize("bad", [dict(kind="explore", confirm=1), dict(kind="confirm", confirm=3), dict(slug="Bad Slug"),
                                 dict(market="MARS"), dict(title="a|b")])
def test_new_rejects_bad_arguments(lab, bad):
    with pytest.raises(LabError):
        new(lab, **bad)


# ---------------------------------------------------------------- 检查
LEAK = re.compile(r"收益率?\s*[为是:：]|净值\s*[为是:：]|年化|夏普|回撤|信号\s*\d|\d+\s*次(?:信号|交易|决策)|[-+]?\d+\.\d+\s*%")


def test_check_passes_and_leaks_nothing(study):
    report = S.check(study, FakeKernel())
    assert report.problems == [] and not LEAK.search(report.text())
    assert not list(study.dir.glob("runs*")) and "通过" in report.text()
    assert any("extra" in msg and "rerun" in msg for msg in report.not_done)


def test_study_check_declines_cross_file_parse_before_loading_the_spec(study, monkeypatch):
    (study.lab.root / "shared_parser.py").write_text("def read(c):\n    return c.shift(-1)\n")
    source = study.entry.read_text().replace("parse=parse,", "parse=read,")
    study.entry.write_text("from shared_parser import read\n" + source)
    monkeypatch.setattr(S, "load_spec", lambda _: pytest.fail("先静态检查再读研究定义"))
    report = S.check(study, S.Kernel())
    assert any("shared_parser.py 第 2 行" in issue and "shift" in issue for issue in report.problems)
    assert not list(study.dir.glob("runs*")) and not LEAK.search(report.text())


def test_panel_builder_cannot_preprocess_the_replay_inputs_in_place(study):
    study.entry.write_text(study.entry.read_text().replace(
        'def build_panel(raw):', '''def build_panel(raw):
    raw["prices"]["future"] = raw["prices"]["close"].shift(-1)'''))

    class Capture(FakeKernel):
        def check_study(self, study_def, raw, *, parse_paths=None):
            self.columns = list(raw["prices"])
            return super().check_study(study_def, raw, parse_paths=parse_paths)

    kernel = Capture()
    assert not S.check(study, kernel).problems
    assert "future" not in kernel.columns


def test_check_reports_first_bad_date(study):
    for status, word in (("lookahead", "前视"), ("nondeterministic", "不确定")):
        report = S.check(study, FakeKernel(lookahead=status))
        text = report.text()
        assert word in text and "2010-06-30" in text and not LEAK.search(text)


@pytest.mark.parametrize("break_it, word", [
    (lambda s: s.plan.write_text(s.plan.read_text() + "\n【待填：x】"), "PLAN.md"),
    (lambda s: (s.dir / "study_def.py").write_text("SPEC = 1\n"), "SPEC"),
    (lambda s: (s.dir / "inputs/prices.csv").write_text("date,code,close\n2020-01-02,SPY,1\n"), "prices.csv"),
    (lambda s: set_meta(s, data={"survivorship": "B"}), "survivorship"),
    (lambda s: (s.dir / "x.py").write_text('P = "factor-data/cn/prices.parquet"\n'), "load_prices"),
    (lambda s: (s.dir / "helper.py").write_text("import nowhere_to_be_found\nWINDOW = 100\n"), "nowhere_to_be_found"),
    (lambda s: (s.dir / "notes.md").write_text("见 " + "/Us" + "ers/someone/x.csv"), "notes.md"),
    (lambda s: (s.dir / "notes.md").write_text("联系 someone" + "@" + "mail.com"), "邮箱"),
    (lambda s: (s.dir / "notes.md").write_text("AK" + "IA" + "ABCDEFGHIJKLMNOP"), "密钥"),
])
def test_check_catches(study, break_it, word):
    break_it(study)
    report = S.check(S.open_study(study.lab, study.dir), FakeKernel())
    assert report.problems and word in report.text()


def test_waiver_in_plan_downgrades_failure(study):
    study = set_meta(study, data={"survivorship": "B"})
    study.plan.write_text(study.plan.read_text() + "\n- 豁免 survivorship：只有一只指数基金\n")
    report = S.check(study, FakeKernel())
    assert not report.problems and "只有一只指数基金" in json.dumps(report.doctor, ensure_ascii=False)


def test_factor_data_requires_prereg_name(study, monkeypatch):
    entries = I.read_lock(study.dir)
    entries["market-cn.json"] = {**entries["prices.csv"], "stored": "factor-data", "market": "cn", "survivorship": "A"}
    monkeypatch.setattr(I, "read_lock", lambda _: entries)
    monkeypatch.setattr(I, "open_inputs", lambda _: {})
    assert any("PREREG.md" in p for p in S.check(study, FakeKernel()).problems)


def test_personal_path_in_json_names_the_field(study):
    (study.dir / "extra.json").write_text(json.dumps({"a": {"path": ["/Us" + "ers/someone/x"]}}))
    text = S.check(study, FakeKernel()).text()
    assert "extra.json" in text and "a.path[0]" in text and "someone" not in text


def test_private_series_staged_or_tracked_is_caught(lab, tmp_path):
    study = make_study(lab, tmp_path, private=True)
    assert S.check(study, FakeKernel()).problems == []
    (study.dir / "nav.csv").write_text("date,nav\n2020-01-02,1\n")
    git(lab.root, "add", "-A")
    (study.dir / "nav.csv").unlink()                                       # 只剩暂存区里有
    assert any("nav.csv" in p for p in S.check(study, FakeKernel()).problems)
    git(lab.root, "commit", "-qm", "误提交")
    assert any("nav.csv" in p for p in S.check(study, FakeKernel()).problems)      # 已跟踪也要查得出
    git(lab.root, "rm", "-q", "--cached", str(study.dir / "nav.csv"))
    (study.dir / "local").mkdir()
    (study.dir / "local/a.txt").write_text("x")
    git(lab.root, "add", "-f", str(study.dir / "local/a.txt"))
    assert any("local/" in p for p in S.check(study, FakeKernel()).problems)


def test_private_input_copied_elsewhere_is_caught(lab, tmp_path):
    study = make_study(lab, tmp_path, private=True)
    other = lab.root / "src/data"
    other.mkdir(parents=True)
    (other / "x.txt").write_bytes((tmp_path / "prices.csv").read_bytes())
    git(lab.root, "add", "src")
    assert any("src/data/x.txt" in p for p in S.check(study, FakeKernel()).problems)


# ---------------------------------------------------------------- 导入闭包
def test_import_closure(tmp_path):
    files = {
        "study/study_def.py": "import a\nfrom pkg import b\nfrom .rel import z\nimport importlib\nm = importlib.import_module('lit')\n"
                              "import numpy\nfrom labkit.types import Check\n",
        "study/a.py": "from pkg.c import thing\n", "study/pkg/__init__.py": "", "study/pkg/b.py": "", "study/pkg/c.py": "thing = 1\n",
        "study/rel.py": "z = 1\n", "study/lit.py": "", "study/unused.py": "", "research-py/engines/e9.py": "", "study/late.py": ""}
    files["study/a.py"] += "def f():\n    import engines.e9\n    import late\n"
    for name, text in files.items():
        (tmp_path / name).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / name).write_text(text)
    got = S.import_closure(tmp_path / "study/study_def.py", tmp_path)
    assert {p.relative_to(tmp_path).as_posix() for p in got.files} == {k for k in files if "unused" not in k}
    assert got.problems == [] and "numpy" in got.external and "labkit" in got.external
    assert any(p.name == "types.py" for p in got.kernel)


def test_dynamic_import_cannot_be_hashed(tmp_path):
    (tmp_path / "s.py").write_text("import importlib\nname = 'x'\nimportlib.import_module(name)\n")
    assert "s.py:3" in S.import_closure(tmp_path / "s.py", tmp_path).problems[0]


# ---------------------------------------------------------------- 冻结
def test_freeze_needs_registered_and_committed(study):
    k = FakeKernel()
    with pytest.raises(NotFrozen, match="register"):
        S.freeze(study, k)
    S.register(study)
    sync_registry(study.lab)
    study = S.open_study(study.lab, study.dir)
    assert study.id == "L-407" and "L-407" in study.plan.read_text()
    with pytest.raises(NotFrozen, match="PLAN.md.*没有提交"):
        S.freeze(study, k)
    commit(study)
    study.plan.write_text(study.plan.read_text() + "\n改了")
    with pytest.raises(NotFrozen, match="PLAN.md.*又改"):
        S.freeze(study, k)
    git(study.lab.root, "checkout", "-q", "--", ".")
    S.freeze(study, k)
    protected = json.loads((study.dir / "FREEZE.json").read_text())["protected"]
    assert {Path(p).name for p in protected} == {"PLAN.md", "study.json", "inputs.lock.json", "study_def.py", "helper.py"}
    with pytest.raises(FrozenViolation, match="amend"):
        S.freeze(study, k)


@pytest.mark.parametrize("leftover", ["runs/1/results.json", "results.json", "nav.csv", "RESULTS.md", "local/x"])
def test_freeze_refuses_when_results_exist(study, leftover):
    S.register(study)
    p = study.dir / leftover
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text("{}")
    commit(study)
    with pytest.raises(NotFrozen, match="已有结果"):
        S.freeze(S.open_study(study.lab, study.dir), FakeKernel())


def test_freeze_runs_check(study):
    S.register(study)
    commit(study)
    with pytest.raises(S.Refused, match="前视"):
        S.freeze(S.open_study(study.lab, study.dir), FakeKernel(lookahead="lookahead"))
    assert not (study.dir / "FREEZE.json").exists()


def test_run_refuses_unless_freeze_is_in_head(study):
    k = FakeKernel()
    with pytest.raises(NotFrozen, match="freeze"):
        S.run(study, k)
    S.register(study)
    study = S.open_study(study.lab, study.dir)
    commit(study)
    S.freeze(study, k)
    with pytest.raises(NotFrozen, match="FREEZE.json.*提交"):
        S.run(study, k)
    commit(study)
    S.run(study, k)


@pytest.mark.parametrize("name", ["study_def.py", "helper.py", "PLAN.md", "study.json", "inputs.lock.json"])
def test_run_refuses_after_protected_change(frozen, name):
    k, study = FakeKernel(), frozen
    p = study.dir / name
    p.write_text(p.read_text() + "\n")
    commit(study, "偷偷改")
    with pytest.raises(NotFrozen, match=rf"{re.escape(name)}(.|\n)*amend"):
        S.run(study, k)


def test_changed_input_file_stops_run(frozen):
    study = frozen
    (study.dir / "inputs/prices.csv").write_text("x")
    with pytest.raises(HashMismatch):
        S.run(study, FakeKernel())


# ---------------------------------------------------------------- 运行
def test_main_run_rechecks_the_frozen_first_target_before_writing_results(study):
    study.entry.write_text(study.entry.read_text().replace(
        "SPEC = StudySpec(", 'SPEC = StudySpec(expected_first_decision="2005-12-30",'))
    # 替身检查通过，但替身主计算到 1 月末才给出目标。
    study = freeze_all(study, FakeKernel())
    with pytest.raises(S.Refused, match="首次决策日.*2005-12-30.*2006-01-31"):
        S.run(study, FakeKernel())
    assert not (study.dir / "runs/1/results.json").exists()


@pytest.mark.parametrize("call,target,reason", [
    ("2005-12-30", "2006-01-31", "首次调用"),
    ("2006-01-31", "2006-02-28", "首次目标"),
    ("2006-01-31", None, "首次目标"),
])
def test_run_checks_first_call_and_target_even_without_explicit_date(study, call, target, reason):
    class Timed(FakeKernel):
        def check_study(self, study_def, raw, *, parse_paths=None):
            report = super().check_study(study_def, raw, parse_paths=parse_paths)
            report.decision_dates = {"first_call": call, "first_target": target}
            return report

    study = freeze_all(study, Timed())
    assert S.read_freeze(study)["definition"]["decision_dates"] == {"first_call": call, "first_target": target}
    with pytest.raises(S.Refused, match=reason):
        S.run(study, FakeKernel())
    assert not (study.dir / "runs/1/results.json").exists()


def test_rerun_is_byte_identical_and_logged(done):
    study = done
    S.run(study, FakeKernel())
    a, b = ((study.dir / f"runs/{n}/results.json").read_bytes() for n in (1, 2))
    assert a == b
    results = json.loads(a)
    assert set(results) == {"metrics"} and all(v is None or isinstance(v, (int, float)) for v in results["metrics"].values())
    assert results["metrics"]["e.trades"] == 0
    meta = json.loads((study.dir / "runs/1/run-meta.json").read_text())
    assert {"commit", "started_at", "versions", "seed", "inputs", "protected", "recorded", "results_sha256"} <= set(meta)
    log = [json.loads(x) for x in (study.dir / "runs.jsonl").read_text().splitlines()]
    assert [(x["n"], x["status"]) for x in log] == [(1, "started"), (1, "ok"), (2, "started"), (2, "ok")]
    assert (study.dir / "runs/1/nav.csv").exists() and not (study.dir / "local").exists()


def test_failed_run_is_logged_too(frozen):
    class Broken(FakeKernel):
        def run(self, *a, **k):
            raise RuntimeError("坏了")

    study = frozen
    with pytest.raises(RuntimeError):
        S.run(study, Broken())
    S.run(study, FakeKernel())
    log = [json.loads(x) for x in (study.dir / "runs.jsonl").read_text().splitlines()]
    assert [(x["n"], x["status"]) for x in log] == [(1, "started"), (1, "failed"), (2, "started"), (2, "ok")]


def test_private_series_stay_local(lab, tmp_path):
    k = FakeKernel()
    study = freeze_all(make_study(lab, tmp_path, private=True), k)
    S.run(study, k)
    assert {p.name for p in (study.dir / "runs/1").iterdir()} == {"results.json", "run-meta.json"}
    assert (study.dir / "local/runs/1/nav.csv").exists()
    metrics = json.loads((study.dir / "runs/1/results.json").read_text())["metrics"]
    assert not any("@drop_best_year" in m for m in metrics)               # 去掉最好一年只留结论，数字能反推年度收益
    commit(study)
    assert "local" not in git(lab.root, "ls-files", str(study.dir))
    text = (study.dir / "runs/1/run-meta.json").read_text()
    assert str(tmp_path) not in text


# ---------------------------------------------------------------- 修订
def test_amend(frozen):
    k, study = FakeKernel(), frozen
    with pytest.raises(LabError, match="没有变化"):
        S.amend(study, k, reason="没事找事也要写理由")
    S.run(study, k)
    (study.dir / "helper.py").write_text("WINDOW = 120\n")
    commit(study)
    with pytest.raises(S.Refused, match="理由"):
        S.amend(study, k, reason=" ")
    S.amend(study, k, reason="窗口写错了，按 PLAN 应为 120")
    text = (study.dir / "CLARIFY-1.md").read_text()
    assert "窗口写错了" in text and "helper.py" in text and "已经有结果" in text
    with pytest.raises(NotFrozen):
        S.run(study, k)                                                   # 新的冻结记录也要先提交
    commit(study)
    S.run(study, k)
    assert (study.dir / "runs/1/results.json").exists() and (study.dir / "runs/2/results.json").exists()


# ---------------------------------------------------------------- 复算
def test_replicate_ok(done):
    study = done
    agree(study)
    S.replicate(study)
    got = json.loads((study.dir / "runs/1/replicate.json").read_text())
    assert got["ok"] and got["max_diff"] == 0 and set(got["compared"]) == {"s.cagr", "s.maxdd", "b.cagr", "b.maxdd"}


def test_replicate_mismatch_lists_items_and_blocks_judge(done):
    study = done
    agree(study)
    p = study.dir / "replicate.py"
    p.write_text(p.read_text() + "d = json.loads(Path(sys.argv[2]).read_text())\nd['s.cagr'] += 0.01\nPath(sys.argv[2]).write_text(json.dumps(d))\n")
    with pytest.raises(ReplicationMismatch, match=r"s\.cagr.*0\.01"):
        S.replicate(study)
    with pytest.raises(S.Refused, match="复算"):
        S.judge(study, FakeKernel())
    assert not (study.dir / "verdict.json").exists()


@pytest.mark.parametrize("code, word", [
    ("import study_def\n", "study_def"), ("from labkit import engine\n", "labkit"), ("import via\n", "labkit"),
    ("import helper\n", "helper"), ("import importlib\nimportlib.import_module('study_def')\n", "study_def"),
    ("import statsmodels\n", "statsmodels"), ("import subprocess\n", "subprocess"), ("x = open('results.json')\n", "results.json"),
])
def test_replicate_must_be_independent(done, code, word):
    study = done
    (study.dir / "via.py").write_text("import labkit.metrics\n")
    (study.dir / "replicate.py").write_text(code)
    with pytest.raises(S.Refused, match=word):
        S.replicate(study)


@pytest.mark.parametrize("code, market, ok", [
    ("from labkit.inputs import load_prices\n", True, True),                       # 行情库不许直读，只能走这一个函数
    ("from labkit.inputs import load_prices\n", False, False),                     # 没引用行情库的，输入目录里什么都有
    ("from labkit.inputs import load_prices, open_inputs\n", True, False),
    ("import labkit.inputs\n", True, False),
    ("from labkit.inputs import load_prices\nfrom labkit import metrics\n", True, False),
])
def test_replicate_may_only_borrow_the_price_reader(done, monkeypatch, code, market, ok):
    monkeypatch.setattr(S.inputs, "uses_factor_data", lambda _: market)
    script = done.dir / "replicate.py"
    script.write_text(code)
    if ok:
        S._independent(done, script)
    else:
        with pytest.raises(S.Refused, match="labkit"):
            S._independent(done, script)


def test_replicate_needs_core_metrics_and_known_names(done):
    study = done
    head = "import json, sys\nfrom pathlib import Path\n"
    (study.dir / "replicate.py").write_text(head + "Path(sys.argv[2]).write_text('{\"s.cagr\": 0.1}')\n")
    with pytest.raises(LabError, match="b.maxdd"):
        S.replicate(study)
    agree(study)
    p = study.dir / "replicate.py"
    p.write_text(p.read_text() + "d = json.loads(Path(sys.argv[2]).read_text())\nd['s.typo'] = 1\nPath(sys.argv[2]).write_text(json.dumps(d))\n")
    with pytest.raises(LabError, match="s.typo"):
        S.replicate(study)


def test_replicate_compares_daily_nav(done):
    study = done
    agree(study)
    p = study.dir / "replicate.py"
    p.write_text(p.read_text() + "(Path(sys.argv[2]).parent / 'nav.csv').write_text('date,nav\\n2006-01-03,1\\n')\n")
    with pytest.raises(ReplicationMismatch, match="日期"):
        S.replicate(study)


def test_main_results_hidden_during_replicate_and_restored_on_failure(done, tmp_path):
    study = done
    (study.dir / "replicate.py").write_text(textwrap.dedent(f"""
        import os, sys
        from pathlib import Path
        Path({str(tmp_path / 'seen')!r}).write_text(' '.join(sorted(os.listdir(Path(__file__).parent))) + '|' + ' '.join(sorted(os.listdir(sys.argv[1]))))
        sys.exit(3)
        """))
    with pytest.raises(LabError, match="replicate.py"):
        S.replicate(study)
    here, inputs = (tmp_path / "seen").read_text().split("|")
    assert "runs" not in here.split() and "runs.jsonl" not in here.split() and "study.json" in here.split()
    assert inputs == "calendar.csv prices.csv"
    assert (study.dir / "runs/1/results.json").exists() and (study.dir / "runs.jsonl").exists()


SLOW = "import sys, time\nfrom pathlib import Path\nPath({flag!r}).write_text('x')\ntime.sleep(60)\n"


def _start_replicate(study, tmp_path):
    flag = tmp_path / "started"
    (study.dir / "replicate.py").write_text(SLOW.format(flag=str(flag)))
    code = (f"from pathlib import Path\nfrom labkit import registry as R, study as S\n"
            f"S.replicate(S.open_study(R.Lab(Path({str(study.lab.root)!r})), {study.dir.name!r}))")
    proc = subprocess.Popen([sys.executable, "-c", code], cwd=RESEARCH_PY, stderr=subprocess.PIPE, text=True, start_new_session=True)
    deadline = time.time() + 60
    while not flag.exists():
        assert time.time() < deadline and proc.poll() is None, proc.stderr.read()
        time.sleep(0.05)
    assert not (study.dir / "runs").exists()
    return proc


def test_child_killed_midway_restores_results(done, tmp_path):
    study = done
    proc = _start_replicate(study, tmp_path)
    child = subprocess.run(["pgrep", "-P", str(proc.pid)], capture_output=True, text=True).stdout.split()
    assert child
    [os.kill(int(p), signal.SIGKILL) for p in child]
    proc.wait(timeout=30)
    assert (study.dir / "runs/1/results.json").exists() and (study.dir / "runs.jsonl").exists()


def test_parent_killed_midway_is_recovered_by_next_command(done, tmp_path):
    study = done
    proc = _start_replicate(study, tmp_path)
    with pytest.raises(LabError, match="正在"):
        S.run(study, FakeKernel())                                         # 复算途中别的命令不得把结果搬回来
    os.killpg(proc.pid, signal.SIGKILL)
    proc.wait(timeout=30)
    assert not (study.dir / "runs").exists()
    agree_later = S.open_study(study.lab, study.dir)
    S.run(agree_later, FakeKernel())
    assert (study.dir / "runs/1/results.json").exists() and (study.dir / "runs/2/results.json").exists()


# ---------------------------------------------------------------- 判定
def judged(study, k):
    if not (study.dir / "FREEZE.json").exists():
        study = freeze_all(study, k)
    S.run(study, k)
    agree(study)
    S.replicate(study)
    S.judge(study, k)
    return study, json.loads((study.dir / "verdict.json").read_text()), (study.dir / "RESULTS.md").read_text()


def test_judge_writes_everything(frozen):
    study, verdict, text = judged(frozen, FakeKernel(edge=0.0002))
    assert verdict["grade"] == "线索" and len(verdict["results"]) == 8
    for word in ("线索", "不能据此采用", "年化差大于回撤加深", "成本翻倍", "晚一期", "去掉最好一年", "2015 年起", "2020 年起", "2023 年起",
                 "2008", "最坏回撤", "修订记录", "没做的检查", "复算"):
        assert word in text, word


def test_judge_uses_the_checks_frozen_before_a_shared_gate_changes(frozen, monkeypatch):
    from labkit import gates

    original = gates.objective_checks()
    monkeypatch.setattr(gates, "objective_checks", lambda: (replace(original[0], op=">="), *original[1:]))
    _, verdict, _ = judged(frozen, FakeKernel())
    assert verdict["results"][0]["op"] == original[0].op
    monkeypatch.setattr(gates, "objective_checks", lambda: (original[0], original[0]))
    assert not S.check(frozen, FakeKernel()).problems


@pytest.fixture
def holm_clock(monkeypatch):
    class BatchDate(date):
        current = DAY

        @classmethod
        def today(cls):
            return cls.current

    monkeypatch.setattr(S, "date", BatchDate)
    monkeypatch.setenv("GIT_COMMITTER_DATE", f"{DAY}T12:00:00+04:00")
    return BatchDate


def _holm_study(draft, slug, p_values, *, market="US", kind="confirm", seen_data=True, explicit=True, private=False):
    lab = draft.lab
    item, _ = new(lab, slug=slug, market=market, kind=kind,
                  confirm=len(p_values) if kind == "confirm" else 0, method=slug)
    for name in ("study_def.py", "helper.py", I.LOCK_NAME):
        (item.dir / name).write_bytes((draft.dir / name).read_bytes())
    (item.dir / "inputs").mkdir()
    for src in (draft.dir / "inputs").iterdir():
        (item.dir / "inputs" / src.name).write_bytes(src.read_bytes())
    if private:
        prices = item.dir / "inputs/prices.csv"
        entry = I.read_lock(item.dir)["prices.csv"]
        I.lock_file(item.dir, "prices.csv", prices, source_url=entry["source_url"], fetched_at=entry["fetched_at"],
                    license="禁止转发", redistributable=False)
        prices.unlink()
    fill_plan(item)
    item = set_meta(item, seen_data=seen_data, data=draft.meta["data"])
    checks = ", ".join(
        f'Check("R3.{i}", "候选 {i} 安慰剂", {name!r}, "<=", 0.10, "部分成立")'
        for i, name in enumerate(p_values, 1)
    )
    path = item.dir / "study_def.py"
    if explicit:
        path.write_text(path.read_text().replace('gate="objective",', f'gate="objective", checks=({checks},),'))
    item = freeze_all(item, FakeKernel())

    class Trial(FakeKernel):
        def robust_report(self, *args, **kw):
            out = super().robust_report(*args, **kw)
            out.metrics.update(p_values)
            return out

    S.run(item, Trial())
    return item


def _holm_replicate(study, *names):
    metrics = json.loads((study.dir / "runs/1/results.json").read_text())["metrics"]
    values = {key: metrics[key] for key in (*S.required_metrics(study), *names)}
    # Holm 测试用独立公式还原 FakeKernel 合成路径，并提供所有非 p 值门槛。
    nav_code = ""
    if not study.custom:
        values.update({key: value for key, value in metrics.items() if key.startswith("x.")})
        nav_code = """
import pandas as pd
p = pd.read_csv(Path(sys.argv[1]) / "prices.csv", parse_dates=["date"]).set_index("date")
px = p.loc["2006-01-03":"2024-12-30", "close"]
bench = px / px.iloc[0]
strategy = (px.pct_change() + 1.0002).fillna(1).cumprod()
pd.DataFrame({"nav": strategy, "bench_nav": bench}).to_csv(Path(sys.argv[2]).parent / "nav.csv")
"""
    (study.dir / "replicate.py").write_text(
        f"import json, sys\nfrom pathlib import Path\nPath(sys.argv[2]).write_text(json.dumps({values!r}))\n" + nav_code)
    S.replicate(study)


def _holm_report(study):
    return json.loads((study.dir / "verdict.json").read_text())["quarterly_holm"]


def test_judge_applies_quarterly_holm_across_two_studies(study, holm_clock):
    first = _holm_study(study, "first", {"p.shift": 0.06}, explicit=False)
    second = _holm_study(study, "second", {"p.shift": 0.20})
    for item in (first, second):
        _holm_replicate(item, "p.shift")
    result = S.judge(first, FakeKernel())
    assert next(r for r in result.results if r.check.id == "R3").value is None
    assert S.ledger_conclusion(first, result).startswith("待算")
    assert S.provisional_holm(result)
    assert all("缺指标" not in note for note in result.notes if note.startswith("R3"))
    assert _holm_report(first)["open"]
    holm_clock.current = date(2027, 4, 1)
    assert "重新运行 judge" in S.next_step(first)
    result = S.judge(first, FakeKernel())
    r3 = next(r for r in result.results if r.check.id == "R3")
    assert r3.value == pytest.approx(0.12) and not r3.passed
    assert [m["id"] for m in _holm_report(first)["candidates"]] == [first.id, second.id]
    assert "季度 Holm 校正" in (first.dir / "RESULTS.md").read_text()


def test_holm_counts_missing_independent_p_and_pairs_multiple_candidates(study, holm_clock):
    first = _holm_study(study, "first", {"p.shift": 0.01, "e.other_p": 0.06})
    second = _holm_study(study, "second", {"p.shift": 0.02})
    _holm_replicate(first, "p.shift", "e.other_p")
    _holm_replicate(second)                     # 通过核心复算，但没有独立校对 p 值
    commit(second, "仅复算核心指标")
    holm_clock.current = date(2027, 4, 1)
    result = S.judge(first, FakeKernel())
    values = [r.value for r in result.results if r.check.id.startswith("R3.")]
    assert values == pytest.approx([0.03, 0.12])
    assert _holm_report(first)["candidates"][-1]["raw_p"] is None
    _holm_replicate(second, "p.shift")
    commit(second, "补交独立复算的原始指标")
    assert "重新运行 judge" in S.next_step(first)
    result = S.judge(first, FakeKernel())
    assert [r.value for r in result.results if r.check.id.startswith("R3.")] == pytest.approx([0.03, 0.06])


def test_quarterly_holm_excludes_exploration_fresh_data_and_other_families(study, holm_clock, monkeypatch):
    first = _holm_study(study, "in-batch", {"p.shift": 0.06})
    _holm_study(study, "explore", {"p.shift": 0.20}, kind="explore")
    _holm_study(study, "fresh-data", {"p.shift": 0.20}, seen_data=False)
    _holm_study(study, "other-market", {"p.shift": 0.20}, market="CN")
    _holm_replicate(first, "p.shift")
    holm_clock.current = date(2027, 4, 1)
    monkeypatch.setenv("GIT_COMMITTER_DATE", "2027-04-01T10:00:00+04:00")
    _holm_study(study, "next-quarter", {"p.shift": 0.20})
    S.judge(first, FakeKernel())
    candidates = _holm_report(first)["candidates"]
    assert [(r["id"], r["adjusted_p"]) for r in candidates] == [(first.id, 0.06)]


def test_holm_and_quota_follow_prereg_commit_across_quarters(study, holm_clock, monkeypatch):
    holm_clock.current = date(2027, 3, 31)
    # 登记在 Q1，提交已经是本地 Q2，UTC 仍是 3 月。后来的提交不能挪动已占的名额。
    monkeypatch.setenv("GIT_COMMITTER_DATE", "2027-04-01T00:05:00+04:00")
    first = _holm_study(study, "before-midnight", {"p.shift": 0.06}, explicit=False)
    holm_clock.current = date(2027, 4, 1)
    second = _holm_study(study, "after-midnight", {"p.shift": 0.20})
    for item in (first, second):
        _holm_replicate(item, "p.shift")
    holm_clock.current = date(2027, 7, 1)
    monkeypatch.setenv("GIT_COMMITTER_DATE", "2027-07-01T10:00:00+04:00")
    commit(first, "补交复算")
    verdict = S.judge(first, FakeKernel())
    assert _holm_report(first)["quarter"] == "2027Q2"
    r3 = next(r for r in verdict.results if r.check.id == "R3")
    assert r3.value == pytest.approx(0.12) and not r3.passed
    holm_clock.current = date(2027, 4, 2)
    S.register(new(study.lab, slug="last-two", kind="confirm", confirm=2)[0])
    sync_registry(study.lab)
    with pytest.raises(S.Refused, match="已用 4"):
        S.register(new(study.lab, slug="too-many", kind="confirm")[0])


def test_cross_quarter_prereg_cannot_freeze_in_a_full_quarter(lab, tmp_path, holm_clock, monkeypatch):
    holm_clock.current = date(2027, 3, 31)
    late = make_study(lab, tmp_path, kind="confirm")
    S.register(late)
    sync_registry(lab)
    # 新季度先预占完四个名额，再将上季的预注册一起提交。
    holm_clock.current = date(2027, 4, 1)
    monkeypatch.setenv("GIT_COMMITTER_DATE", "2027-04-01T12:00:00+04:00")
    for slug in ("used-a", "used-b"):
        item, _ = new(lab, slug=slug, kind="confirm", confirm=2, today=holm_clock.current)
        S.register(item)
        sync_registry(lab)
    commit(late)
    with pytest.raises(S.Refused, match="跨季.*名额"):
        S.freeze(S.open_study(lab, late.dir), FakeKernel())
    assert not (late.dir / "FREEZE.json").exists()
    assert sum(r.count for r in R.confirmation_family(lab, item.dir.name)) == 4
    late = set_meta(late, exception=["quota"], reason="用户要求")
    S.register(late)
    assert "超预算 · 用户要求" in lab.ledger.read_text()
    commit(late)
    S.freeze(late, FakeKernel())
    assert sum(r.count for r in R.confirmation_family(lab, item.dir.name)) == 5


@pytest.mark.parametrize("fresh", [False, True])
def test_prereg_requires_its_own_ledger_row_in_head(lab, tmp_path, holm_clock, monkeypatch, fresh):
    candidate = make_study(lab, tmp_path, kind="confirm")
    if fresh:
        candidate = set_meta(candidate, seen_data=False)
    S.register(candidate)
    git(lab.root, "add", candidate.rel)
    git(lab.root, "commit", "-qm", "没有登记簿")
    with pytest.raises(S.Refused, match="登记簿"):
        S.freeze(S.open_study(lab, candidate.dir), FakeKernel())
    if not fresh:
        monkeypatch.setenv("GIT_COMMITTER_DATE", "2027-04-01T00:00:01+04:00")
        commit(candidate, "跨季补交登记行")
        assert R.confirmation_family(lab, candidate.dir.name)[0].quarter == "2027Q2"


def test_uncommitted_reservation_is_not_a_submitted_holm_candidate(study, holm_clock):
    first = _holm_study(study, "submitted", {"p.shift": 0.06})
    _holm_replicate(first, "p.shift")
    S.register(new(study.lab, slug="reserved", kind="confirm")[0])
    holm_clock.current = date(2027, 4, 1)
    S.judge(first, FakeKernel())
    assert [r["adjusted_p"] for r in _holm_report(first)["candidates"]] == [0.06]


def test_holm_peer_evidence_survives_clean_checkout(study, holm_clock, tmp_path):
    first = _holm_study(study, "first", {"p.shift": 0.06}, explicit=False)
    second = _holm_study(study, "second", {"p.shift": 0.02})
    for item in (first, second):
        _holm_replicate(item, "p.shift")
    holm_clock.current = date(2027, 4, 1)
    kernel = FakeKernel()
    root = first.lab.root
    # 暂存、只保存在本机的证据都不能改变另一份研究的正式结果。
    git(root, "add", second.rel)
    pending = S.judge(first, kernel)
    assert pending.grade == "部分成立"
    assert _holm_report(first)["candidates"][-1]["raw_p"] is None
    git(root, "add", first.rel)
    git(root, "commit", "-qm", "只提交第一项", "--", first.rel)
    clean = tmp_path / "clean"
    git(tmp_path, "clone", "-q", "--no-hardlinks", str(root), str(clean))
    fresh = S.open_study(R.Lab(clean), first.dir.name)
    assert S.judge(fresh, kernel).grade == pending.grade
    assert _holm_report(fresh) == _holm_report(first)
    git(root, "commit", "-qm", "提交第二项复算")
    assert "重新运行 judge" in S.next_step(first)
    assert S.judge(first, kernel).grade == "历史未证伪"
    saved = _holm_report(first)
    assert saved["candidates"][-1]["raw_p"] == 0.02
    # 重新复算时，即使已有可用提交也不能在锁争用时写下一个新判定。
    previous = (first.dir / "verdict.json").read_bytes()
    with S.study_lock(second), S._hidden_results(second):
        with pytest.raises(LabError, match="正在处理"):
            S.judge(first, kernel)
    assert (first.dir / "verdict.json").read_bytes() == previous
    (second.dir / "runs/1/replicate.json").unlink()
    (second.dir / "runs/1/decisions.csv").unlink()
    (second.dir / "replicate.py").write_text("# 本地正在修订")
    first.lab.ledger.write_text(first.lab.ledger.read_text().replace("2027-02-01", "2027-04-01"))
    S.judge(first, kernel)
    assert _holm_report(first) == saved


def test_new_committed_replica_dependency_invalidates_peer_evidence(study, holm_clock):
    first = _holm_study(study, "first", {"p.shift": 0.06}, explicit=False)
    second = _holm_study(study, "second", {"p.shift": 0.02})
    _holm_replicate(first, "p.shift")
    _holm_replicate(second, "p.shift")
    script = second.dir / "replicate.py"
    script.write_text(script.read_text() +
                      'config = Path(__file__).with_name("correction.txt")\n'
                      'if config.exists():\n'
                      '    output = Path(sys.argv[2])\n'
                      '    output.write_text(json.dumps({**json.loads(output.read_text()), "p.shift": float(config.read_text())}))\n')
    S.replicate(second)
    commit(second, "提交复算")
    holm_clock.current = date(2027, 4, 1)
    assert S.judge(first, FakeKernel()).grade == "历史未证伪"
    (second.dir / "correction.txt").write_text("0.20")
    commit(second, "新增复算输入")
    assert S.judge(first, FakeKernel()).grade == "部分成立"
    assert _holm_report(first)["candidates"][-1]["raw_p"] is None


def test_holm_rejects_a_relaxed_replica_tolerance(study, holm_clock):
    item = _holm_study(study, "frozen-tol", {"p.shift": 0.02})
    _holm_replicate(item, "p.shift")
    path = item.dir / "runs/1/replicate.json"
    replica = json.loads(path.read_text())
    replica["tol"] = 0.5
    replica["compared"]["p.shift"]["second"] = 0.35
    I.write_json(path, replica)
    with pytest.raises(S.Refused, match="容差"):
        S.judge(item, FakeKernel())


@pytest.mark.parametrize("gate", ["offense", "defense"])
def test_builtin_r3_respects_explicit_p_names(lab, gate):
    item, _ = new(lab, kind="confirm", confirm=2)
    names = ["e.first", "e.second"]
    item = set_meta(item, gate_options={"single_market": True, "drop_crisis": "e.drop", "holm_p_values": names})
    checks = S._gate_checks(item, gate, ())
    assert [c.lhs for c in checks if S._r3(c)] == names
    assert S._p_value_metrics(item, checks) == tuple(names)


def test_builtin_r3_also_checks_second_declared_candidate(lab):
    item, _ = new(lab, kind="confirm", confirm=2)
    item = set_meta(item, gate_options={"single_market": True, "holm_p_values": ["p.shift", "e.second"]})
    checks = S._gate_checks(item, "offense", ())
    assert [check.lhs for check in checks if check.id.startswith("R3")] == ["p.shift", "e.second"]


def test_failed_gate_is_not_upgraded(frozen):
    _, verdict, text = judged(frozen, FakeKernel(edge=-0.001))
    alone = next(x for x in verdict["not_done"] if x.startswith("第二份计算没有覆盖"))
    assert "x.cagr_pp@cost2x" in alone and "x.cagr_pp、" not in alone
    assert verdict["grade"] == "不通过" and "未过" in text


def test_judge_requires_replication_of_latest_run(done):
    study = done
    k = FakeKernel()
    with pytest.raises(S.Refused, match="replicate"):
        S.judge(study, k)
    agree(study)
    S.replicate(study)
    p = study.dir / "replicate.py"
    p.write_text(p.read_text() + "# 复算之后又改\n")
    with pytest.raises(S.Refused, match="replicate"):
        S.judge(study, k)


def test_judge_lists_amendments_and_keeps_human_text(frozen):
    k = FakeKernel()
    study, _, _ = judged(frozen, k)
    p = study.dir / "RESULTS.md"
    p.write_text(p.read_text() + "\n我手写的一段\n")
    (study.dir / "helper.py").write_text("WINDOW = 120\n")
    commit(study)
    S.amend(study, k, reason="窗口写错了")
    commit(study)
    with pytest.raises(S.Refused, match="run"):
        S.judge(study, k)                                                  # 旧结果不能拿来给新规则定级
    S.run(study, k)
    S.replicate(study)
    S.judge(study, k)
    text = p.read_text()
    assert "窗口写错了" in text and "当时已经有结果" in text and "我手写的一段" in text and text.count("labkit:begin") == 1


def test_private_verdict_hides_best_year_numbers(lab, tmp_path):
    study, verdict, text = judged(make_study(lab, tmp_path, private=True), FakeKernel())
    hidden = [r for r in verdict["results"] if "@drop_best_year" in r["lhs"]]
    assert hidden and all(r["value"] is None and "只存本机" in r["note"] for r in hidden)
    assert "只存本机" in text


def test_missing_gfc_reason_is_shown(frozen):
    class Short(FakeKernel):
        def robust_report(self, *a, **k):
            rep = super().robust_report(*a, **k)
            for m in [m for m in rep.metrics if m.endswith("@gfc")]:
                rep.metrics[m], rep.missing[m] = None, "净值从 2012 年开始"
            return rep

    _, _, text = judged(frozen, Short())
    assert "净值从 2012 年开始" in text


# ---------------------------------------------------------------- 自带脚本
TRADES = '''import sys
from pathlib import Path
import numpy as np, pandas as pd
px = pd.read_csv(Path(sys.argv[1]) / "prices.csv", parse_dates=["date"])
px = px.iloc[::21]
t = pd.DataFrame({"entry_date": px["date"].iloc[:-1].values, "exit_date": px["date"].iloc[1:].values, "asset": "SPY",
                  "net_ret": px["close"].pct_change().iloc[1:].values - 0.001})
t.to_csv(Path(sys.argv[2]) / "trades.csv", index=False)
t.assign(net_ret=t.net_ret - 0.001).to_csv(Path(sys.argv[2]) / "trades-cost2x.csv", index=False)
'''
NAV = '''import sys
from pathlib import Path
import pandas as pd
px = pd.read_csv(Path(sys.argv[1]) / "prices.csv", parse_dates=["date"])
nav = px["close"] / px["close"].iloc[0]
pd.DataFrame({"date": px["date"], "nav": 1 + 0.5 * (nav - 1), "bench_nav": nav}).to_csv(Path(sys.argv[2]) / "nav.csv", index=False)
'''


def custom(lab, tmp_path, code, **settings):
    study = make_study(lab, tmp_path, engine="custom")
    (study.dir / "run.py").write_text(code)
    return set_meta(study, custom=settings)


def test_event_study_goes_through_same_flow(lab, tmp_path):
    study = custom(lab, tmp_path, TRADES, output="trades", gate="none", replicate_tol=1e-9,
                   checks=[{"id": "E1", "label": "平均每笔为正", "lhs": "e.mean", "op": ">", "rhs": 0},
                           {"id": "E2", "label": "成本翻倍仍为正", "lhs": "e.mean@cost2x", "op": ">", "rhs": 0, "on_fail": "部分成立"}])
    study = freeze_all(study, FakeKernel())
    S.run(study, FakeKernel())
    metrics = json.loads((study.dir / "runs/1/results.json").read_text())["metrics"]
    assert metrics["e.n"] > 200 and metrics["e.mean"] > metrics["e.mean@cost2x"]
    assert metrics["e.mean@late"] is None and metrics["e.mean@from2015"] is not None
    agree(study)
    S.replicate(study)
    S.judge(study, FakeKernel())
    text = (study.dir / "RESULTS.md").read_text()
    assert "前视检查：未做" in text and "trades-late.csv" in text


def test_invalid_grade_in_old_freeze_is_refused(frozen):
    record = S.read_freeze(frozen)
    record["definition"]["checks"][0]["on_fail"] = "部分通过"
    with pytest.raises(LabError, match="on_fail"):
        S._definition(frozen, record)


def test_custom_invalid_failure_grade_cannot_be_frozen(lab, tmp_path, holm_clock):
    item = make_study(lab, tmp_path, engine="custom", kind="confirm")
    (item.dir / "run.py").write_text(TRADES)
    item = set_meta(item, custom={"checks": [{"id": "R3", "label": "安慰剂", "lhs": "e.permutation",
                                              "op": "<=", "rhs": 0.1, "on_fail": "部分通过"}]})
    with pytest.raises(S.Refused, match="R3.*on_fail"):
        freeze_all(item, FakeKernel())
    assert not (item.dir / "FREEZE.json").exists()


def test_custom_quarterly_holm_reads_declared_raw_p_values(lab, tmp_path, holm_clock):
    item = make_study(lab, tmp_path, engine="custom", kind="confirm")
    code = TRADES + '\n(Path(sys.argv[2]) / "p-values.json").write_text(\'{"e.permutation": 0.04}\')\n'
    (item.dir / "run.py").write_text(code)
    item = set_meta(item, custom={"checks": [{"id": "R3", "label": "安慰剂", "lhs": "e.permutation",
                                              "op": "<=", "rhs": 0.1, "on_fail": "部分成立"}]})
    item = freeze_all(item, FakeKernel())
    S.run(item, FakeKernel())
    _holm_replicate(item, "e.permutation")
    holm_clock.current = date(2027, 4, 1)
    result = S.judge(item, FakeKernel())
    assert result.results[0].value == pytest.approx(0.04)
    assert result.results[0].passed


def test_custom_holm_generates_all_declared_r3_without_extra_checks(lab, tmp_path, holm_clock):
    item = make_study(lab, tmp_path, engine="custom", kind="confirm", confirm=2)
    names = ["e.permutation.C1", "e.permutation.C2"]
    item = set_meta(item, gate_options={"holm_p_values": names})
    p_values = json.dumps(dict(zip(names, [0.06, 0.01])))
    (item.dir / "run.py").write_text(TRADES + f'\n(Path(sys.argv[2]) / "p-values.json").write_text({p_values!r})\n')
    item = freeze_all(item, FakeKernel())
    S.run(item, FakeKernel())
    _holm_replicate(item, *names)
    holm_clock.current = date(2027, 4, 1)
    result = S.judge(item, FakeKernel())
    assert [r.check.lhs for r in result.results] == ["p.holm." + name for name in names]
    assert [r.value for r in result.results] == pytest.approx([0.06, 0.02])


def test_custom_nav(lab, tmp_path):
    basis = {"years": "calendar", "periods_per_year": 252, "excess_over": "zero"}
    study = freeze_all(custom(lab, tmp_path, NAV, output="nav", gate="objective", replicate_tol=1e-9, basis=basis, checks=[]), FakeKernel())
    S.run(study, FakeKernel())
    m = json.loads((study.dir / "runs/1/results.json").read_text())["metrics"]
    assert m["s.maxdd"] > m["b.maxdd"] and m["s.maxdd@gfc"] is not None and m["x.cagr_pp@late"] is None


@pytest.mark.parametrize("settings, word", [
    (dict(output="other"), "output"), (dict(output="nav", gate="objective"), "basis"),
    (dict(output="trades", gate="objective"), "nav"), (dict(output="trades", gate="none", checks=[]), "门槛"),
])
def test_custom_settings_are_checked_before_freeze(lab, tmp_path, settings, word):
    study = custom(lab, tmp_path, TRADES, **settings)
    assert any(word in p for p in S.check(study, FakeKernel()).problems)


# ---------------------------------------------------------------- 前推
def test_forward_refuses_factor_data(frozen, tmp_path, monkeypatch):
    study = frozen
    monkeypatch.setattr(I, "uses_factor_data", lambda _: True)
    with pytest.raises(LabError, match="factor-data"):
        S.forward(study, FakeKernel(), data_dir=tmp_path, start="2027-02-01")


def test_forward_passes_fresh_data(frozen, tmp_path):
    assert S.read_freeze(frozen)["definition"]["market_clock"] == {
        "tz": "America/New_York", "close_time_ns": 57_600_000_000_000}
    seen = {}

    class K(FakeKernel):
        def advance(self, dir, strategy, panel, cfg, *, start, now, freeze_sha256, at):
            seen.update(dir=dir, start=start, last=panel.close.index[-1], digest=freeze_sha256, at=at)
            return "推进"

        def replay_check(self, dir, strategy, panel, cfg, *, freeze_sha256, at):
            assert freeze_sha256 == seen["digest"] == I.sha256_file(frozen.dir / "FREEZE.json")
            assert at is seen["at"]
            return "核对"

    study = frozen
    fresh = tmp_path / "fresh"
    fresh.mkdir()
    for n in ("prices.csv", "calendar.csv"):
        (fresh / n).write_bytes((study.dir / "inputs" / n).read_bytes())
    assert S.forward(study, K(), data_dir=fresh, start="2025-01-02") == ("推进", "核对")
    assert seen["dir"] == study.dir / "forward" and seen["start"] == "2025-01-02"
    (fresh / "prices.csv").unlink()
    with pytest.raises(LabError, match="prices.csv"):
        S.forward(study, K(), data_dir=fresh, start=None)


def test_nothing_in_the_flow_writes_to_git(study, monkeypatch):
    seen, real = [], R.subprocess.run

    def spy(cmd, *a, **k):
        seen.append(list(map(str, cmd)))
        return real(cmd, *a, **k)

    monkeypatch.setattr(R.subprocess, "run", spy)
    k = FakeKernel()
    study, _, _ = judged(study, k)
    mine = [c for c in seen if c[0] == "git" and "user.name=t" not in c]
    # 探索登记也要查其他工作区的冷却记录。只允许原样列出工作区，不能放行整个 worktree 子命令。
    listing = ["git", "worktree", "list", "--porcelain", "-z"]
    assert listing in mine
    assert all(c[1] in R._READ_ONLY_GIT or c == listing for c in mine)


@pytest.mark.parametrize("name, value, text", [
    ("x.dd_worse_pp", -2.2e-14, "+0.00 个百分点"),
    ("e.dd_worse_pp.from2001", 2.2e-14, "+0.00 个百分点"),
    ("e.cagr_pp.from2010h2", 0.6502355, "+0.65 个百分点"),
    ("e.level.cagr", 0.1025, "10.25%"),
    ("e.s_maxdd.2020", -0.342, "-34.20%"),
    ("s.maxdd", -1e-9, "0.00%"),
    ("p.shift", 1 / 6, "0.1667"),
    ("e.exits", 6.0, "6"),
])
def test_numbers_in_the_report_are_readable(name, value, text):
    assert S._fmt(name, value) == text


@pytest.mark.parametrize("bad", [float("inf"), float("nan"), True, -0.1])
def test_tolerance_must_be_a_finite_nonnegative_number(study, bad):
    with pytest.raises(ValueError, match="replicate_tol"):
        replace(S.load_spec(study.entry), replicate_tol=bad)
    custom_meta = {"custom": {"output": "trades", "gate": "none", "replicate_tol": bad}}
    with pytest.raises(LabError, match="replicate_tol"):
        S._custom_settings(replace(study, meta=custom_meta))


def test_new_confirmation_requires_both_daily_paths_and_frozen_gate_inputs(study, holm_clock):
    item = _holm_study(study, "confirm-evidence", {"p.shift": 0.04}, seen_data=False)
    agree(item)
    S.replicate(item)
    with pytest.raises(S.Refused, match="复算.*cost2x.*bench_nav"):
        S.judge(item, FakeKernel())
    assert not (item.dir / "verdict.json").exists()
    _holm_replicate(item, "p.shift")
    assert S.judge(item, FakeKernel()).grade == "历史通过"
    summary = json.loads((item.dir / "verdict.json").read_text())["replication"]
    assert not summary["missing_metrics"]
    assert summary["nav_columns"] == ["nav", "bench_nav"]
    assert "策略与基准" in (item.dir / "RESULTS.md").read_text()
    p = item.dir / "replicate.py"
    p.write_text(p.read_text().replace('"bench_nav": bench', '"wrong": bench'))
    S.replicate(item)
    with pytest.raises(S.Refused, match="bench_nav"):
        S.judge(item, FakeKernel())


def test_replicate_rejects_a_changed_benchmark_curve(study, holm_clock):
    item = _holm_study(study, "bad-benchmark", {"p.shift": 0.04}, seen_data=False)
    _holm_replicate(item, "p.shift")
    script = item.dir / "replicate.py"
    script.write_text(script.read_text().replace('"bench_nav": bench', '"bench_nav": bench * 1.1'))
    with pytest.raises(ReplicationMismatch, match="bench_nav"):
        S.replicate(item)
    with pytest.raises(S.Refused, match="复算"):
        S.judge(item, FakeKernel())


def test_judge_rechecks_evidence_even_if_record_claims_ok(done):
    agree(done)
    S.replicate(done)
    path = done.dir / "runs/1/replicate.json"
    evidence = json.loads(path.read_text())
    del evidence["compared"]["s.cagr"]
    I.write_json(path, evidence)
    with pytest.raises(S.Refused, match="复算"):
        S.judge(done, FakeKernel())
    assert S.next_step(done).startswith("replicate")


def test_replication_protects_main_daily_data(done):
    agree(done)
    file = done.dir / "runs/1/nav.csv"
    file.write_text(file.read_text().replace(",1.0,1.0", ",1.0,2.0", 1))
    with pytest.raises(FrozenViolation, match="nav.csv"):
        S.replicate(done)


@pytest.mark.parametrize("name,remove", [("decisions.csv", False), ("decisions.csv", True), ("trades-ledger.csv", True)])
def test_recorded_decisions_and_trades_are_checked_before_judgment(done, name, remove):
    agree(done)
    S.replicate(done)
    path = done.dir / "runs/1" / name
    if remove:
        path.unlink()
    else:
        content = path.read_text()
        assert "2006-01-31" in content
        path.write_text(content.replace("2006-01-31", "2006-02-01", 1))
    with pytest.raises(FrozenViolation, match=name):
        S.judge(done, FakeKernel())


@pytest.mark.parametrize("remove_from", ["log", "meta", "both"])
def test_first_decision_cannot_be_dropped_from_series_manifest(done, remove_from):
    agree(done)
    S.replicate(done)
    if remove_from in ("log", "both"):
        log = done.dir / "runs.jsonl"
        rows = [json.loads(line) for line in log.read_text().splitlines()]
        for row in rows:
            if row["status"] == "ok":
                row["series_sha256"].pop("decisions.csv")
        log.write_text("".join(json.dumps(row) + "\n" for row in rows))
    if remove_from in ("meta", "both"):
        path = done.dir / "runs/1/run-meta.json"
        meta = json.loads(path.read_text())
        meta["series_sha256"].pop("decisions.csv")
        I.write_json(path, meta)
    with pytest.raises(FrozenViolation, match="时序清单"):
        S.judge(done, FakeKernel())
    assert not (done.dir / "verdict.json").exists()


def test_replica_derived_pp_gap_is_compared_in_percentage_points(done):
    agree(done)
    script = done.dir / "replicate.py"
    script.write_text(script.read_text().replace("'s.cagr': ", "'s.cagr': 5e-10 + "))
    with pytest.raises(ReplicationMismatch, match="x.cagr_pp"):
        S.replicate(done)


def test_holm_adjustment_cannot_hide_disagreement_across_the_gate(study, holm_clock):
    item = _holm_study(study, "near-limit", {"p.shift": 0.05})
    _holm_study(study, "peer", {"p.shift": 0.2})
    _holm_replicate(item, "p.shift")
    script = item.dir / "replicate.py"
    script.write_text(script.read_text().replace("'p.shift': 0.05", "'p.shift': 0.0500000001"))
    S.replicate(item)
    holm_clock.current = date(2027, 4, 1)
    with pytest.raises(ReplicationMismatch, match="Holm.*R3"):
        S.judge(item, FakeKernel())
    assert not (item.dir / "verdict.json").exists()


def test_custom_cannot_omit_loss_dates_in_cost_stress(lab, tmp_path):
    code = NAV + """
p = Path(sys.argv[2])
pd.read_csv(p / 'nav.csv').iloc[:-1].to_csv(p / 'nav-cost2x.csv', index=False)
"""
    basis = {"years": "calendar", "periods_per_year": 252, "excess_over": "zero"}
    item = freeze_all(custom(lab, tmp_path, code, output="nav", gate="objective", basis=basis), FakeKernel())
    with pytest.raises(LabError, match="nav-cost2x.*日期"):
        S.run(item, FakeKernel())
    assert not (item.dir / "runs/1/results.json").exists()


def test_interrupted_replica_invalidates_previous_success_even_with_identical_code(done, monkeypatch):
    agree(done)
    S.replicate(done)
    S.judge(done, FakeKernel())
    with monkeypatch.context() as patch:
        def crash(*args, **kwargs):
            raise LabError("复算进程异常")
        patch.setattr(S, "_script", crash)
        with pytest.raises(LabError, match="复算进程异常"):
            S.replicate(done)
    assert S.next_step(done).startswith("replicate")
    with pytest.raises(S.Refused, match="中断"):
        S.judge(done, FakeKernel())
    S.replicate(done)
    assert S.next_step(done).startswith("judge")
    S.judge(done, FakeKernel())
    assert "已经判定" in S.next_step(done)


@pytest.mark.parametrize("filename", ["replicate.json", "decisions.csv", "trades-ledger.csv", "runs.jsonl"])
def test_tampered_committed_peer_cannot_improve_holm_rank(study, holm_clock, filename):
    first = _holm_study(study, "first", {"p.shift": 0.06})
    peer = _holm_study(study, "second", {"p.shift": 0.02})
    for item in (first, peer):
        _holm_replicate(item, "p.shift")
    commit(peer, "合法复算")
    holm_clock.current = date(2027, 4, 1)
    assert S.judge(first, FakeKernel()).grade == "历史未证伪"
    path = peer.dir / "runs/1" / filename
    if filename == "trades-ledger.csv":
        path.unlink()
    elif filename == "runs.jsonl":
        path = peer.dir / filename
        records = [json.loads(line) for line in path.read_text().splitlines()]
        for record in records:
            if "series_sha256" in record:
                record["series_sha256"].pop("decisions.csv")
        path.write_text("".join(json.dumps(record) + "\n" for record in records))
    else:
        path.write_text(path.read_text() + "\n")
    commit(peer, "改动已登记的运行产物")
    assert S.judge(first, FakeKernel()).grade == "部分成立"
    slot = _holm_report(first)["candidates"][-1]
    assert slot["raw_p"] is slot["replica_raw_p"] is None
    if filename != "replicate.json":
        assert slot["metric"] == "p.shift"


def test_holm_does_not_read_invalid_manifest_paths(study, holm_clock, monkeypatch):
    first = _holm_study(study, "first", {"p.shift": 0.06})
    peer = _holm_study(study, "second", {"p.shift": 0.02})
    for item in (first, peer):
        _holm_replicate(item, "p.shift")
    path = peer.dir / "runs.jsonl"
    records = [json.loads(line) for line in path.read_text().splitlines()]
    filename = "../../outside.csv"
    sha = "0" * 64
    for record in records:
        if "series_sha256" in record:
            record["series_sha256"][filename] = sha
    path.write_text("".join(json.dumps(record) + "\n" for record in records))
    meta_path = peer.dir / "runs/1/run-meta.json"
    meta = json.loads(meta_path.read_text())
    meta["series_sha256"][filename] = sha
    I.write_json(meta_path, meta)
    commit(peer, "非法时序清单")
    committed = R.committed_bytes

    def read(lab, revision, path):
        assert "outside.csv" not in path
        return committed(lab, revision, path)

    monkeypatch.setattr(R, "committed_bytes", read)
    holm_clock.current = date(2027, 4, 1)
    assert S.judge(first, FakeKernel()).grade == "部分成立"
    slot = _holm_report(first)["candidates"][-1]
    assert slot["metric"] == "p.shift" and slot["raw_p"] is None


@pytest.mark.parametrize("private", [True, False])
def test_holm_uses_private_peer_and_legacy_peer_without_public_series(study, holm_clock, private):
    first = _holm_study(study, "first", {"p.shift": 0.06})
    peer = _holm_study(study, "second", {"p.shift": 0.02}, private=private)
    for item in (first, peer):
        _holm_replicate(item, "p.shift")
    if not private:
        path = peer.dir / "runs.jsonl"
        records = [json.loads(line) for line in path.read_text().splitlines()]
        for record in records:
            record.pop("series_sha256", None)
        path.write_text("".join(json.dumps(record) + "\n" for record in records))
        meta_path = peer.dir / "runs/1/run-meta.json"
        meta = json.loads(meta_path.read_text())
        meta.pop("series_sha256")
        I.write_json(meta_path, meta)
        (peer.dir / "runs/1/decisions.csv").unlink()
    else:
        assert not (peer.dir / "runs/1/decisions.csv").exists()
        assert (peer.dir / "local/runs/1/decisions.csv").is_file()
    commit(peer, "提交可公开的复算证据")
    holm_clock.current = date(2027, 4, 1)
    assert S.judge(first, FakeKernel()).grade == "历史未证伪"
    assert _holm_report(first)["candidates"][-1]["raw_p"] == 0.02


@pytest.mark.parametrize("filename", ["nav.csv", "decisions.csv", "trades-ledger.csv"])
def test_recompute_needs_only_locked_inputs_and_public_summary(lab, tmp_path, filename):
    k = FakeKernel()
    item = freeze_all(make_study(lab, tmp_path, private=True), k)
    S.run(item, k)
    (item.dir / "local/runs/1" / filename).unlink()
    assert S.recompute(item, k)[1] == []
    with pytest.raises(FrozenViolation, match=filename):
        S.replicate(item)
