"""独立审查 R2 的每条复现。编号与报告一致：B 阻塞，I 重要，M 小，X 第四节。"""

from __future__ import annotations

import json
import os
import shutil
import signal
import subprocess
import sys
from datetime import date
from pathlib import Path

import pandas as pd
import pytest

from labkit import cli
from labkit import inputs as I
from labkit import registry as R
from labkit import study as S
from labkit.doctor import CheckSpec, diagnose
from labkit.errors import EXIT_ERROR, EXIT_FROZEN, EXIT_OK, EXIT_REFUSED, LabError, NotFrozen
from labkit.hygiene import crowded
from labkit_flow import DAY, META, FakeKernel, clone, commit, freeze_all, git, make_repo, make_study, prices, set_meta, sync_registry

RESEARCH_PY = Path(S.__file__).resolve().parents[1]
REAL = RESEARCH_PY.parent
RUN_PY = '''import sys, json, pandas as pd
from pathlib import Path
r = json.loads((Path(__file__).parent/"params.json").read_text())["r"]; d = pd.bdate_range("2010-01-04", periods=60)
pd.DataFrame({"entry_date": d, "exit_date": d, "asset": "A", "net_ret": r}).to_csv(Path(sys.argv[2])/"trades.csv", index=False)'''


@pytest.fixture(scope="session")
def stages(tmp_path_factory):
    """各阶段建一份，测试拿副本。"""
    def at(name):
        return tmp_path_factory.mktemp(name)

    base, secret, own = at("draft"), at("secret"), at("own")
    draft = make_study(make_repo(base), base)
    frozen = freeze_all(clone(draft, at("frozen")), FakeKernel())
    ran = clone(frozen, at("ran"))
    S.run(ran, FakeKernel())
    commit(ran)
    custom = make_study(make_repo(own), own, engine="custom")
    (custom.dir / "run.py").write_text(RUN_PY)
    (custom.dir / "params.json").write_text('{"r": -0.01}')
    custom = set_meta(custom, custom={"checks": [{"id": "1", "label": "平均", "lhs": "e.mean", "op": ">", "rhs": 0}]})
    return {"draft": draft, "frozen": frozen, "ran": ran, "private": make_study(make_repo(secret), secret, private=True),
            "custom": freeze_all(custom, FakeKernel())}


@pytest.fixture
def at(stages, tmp_path):
    return lambda name: clone(stages[name], tmp_path)


@pytest.fixture
def go(capsys):
    def call(study, command, *more, kernel=None):
        code = cli.main([command, study.dir.name, *map(str, more)], lab=study.lab, kernel=kernel or FakeKernel())
        got = capsys.readouterr()
        return code, got.out + got.err
    return call


def reopen(study):
    return S.open_study(study.lab, study.dir)


def metrics_of(study, n=1):
    return json.loads((study.dir / f"runs/{n}/results.json").read_text())["metrics"]


def echo(study, head=""):
    values = {k: metrics_of(study)[k] for k in S.required_metrics(study)}
    (study.dir / "replicate.py").write_text(
        f"{head}import json, sys\nfrom pathlib import Path\nPath(sys.argv[2]).write_text(json.dumps({values!r}))\n")


def die_in(study, body):
    """在子进程里跑 body，由它自己在指定的一步 SIGKILL。"""
    code = ("import os, signal, sys\nfrom pathlib import Path\nfrom labkit import registry as R, study as S\nfrom labkit_flow import FakeKernel\n"
            f"s = S.open_study(R.Lab(Path({str(study.lab.root)!r})), {study.dir.name!r})\n"
            "def die(*a, **k): os.kill(os.getpid(), signal.SIGKILL)\n" + body)
    done = subprocess.run([sys.executable, "-B", "-c", code], cwd=RESEARCH_PY, capture_output=True, text=True,
                          env={**os.environ, "PYTHONPATH": f"{RESEARCH_PY}:{RESEARCH_PY / 'tests'}"})
    assert done.returncode == -signal.SIGKILL, done.stderr


# ---------------------------------------------------------------- 阻塞
def test_B1_params_file_read_by_run_py_is_frozen(at, go):
    s = at("custom")
    assert go(s, "run")[0] == EXIT_OK and metrics_of(s)["e.mean"] == pytest.approx(-0.01)
    (s.dir / "params.json").write_text('{"r": 0.02}')
    code, out = go(s, "run")
    assert code == EXIT_REFUSED and "params.json" in out and "amend" in out and not (s.dir / "runs/2").exists()


def test_B1_file_read_by_parse_is_frozen(at, go):
    s = at("draft")
    p = s.dir / "study_def.py"
    p.write_text(p.read_text().replace("def parse(paths):\n", 'def parse(paths):\n    import json, pathlib\n'
                                       '    json.loads((pathlib.Path(__file__).parent / "extra.json").read_text())\n'))
    (s.dir / "extra.json").write_text('{"k": 1}')
    s = freeze_all(s, FakeKernel())
    (s.dir / "extra.json").write_text('{"k": 2}')
    code, out = go(s, "run")
    assert code == EXIT_REFUSED and "extra.json" in out


def test_B1_what_is_left_out_of_the_freeze(at):
    s = at("draft")
    for name in ("CLARIFY-9.md", "__pycache__/x.pyc", "forward/state.json", "rep_help.py", "notes.md", "sub/deep.json", "inputs/loose.json"):
        (s.dir / name).parent.mkdir(exist_ok=True)
        (s.dir / name).write_text("{}" if name.endswith("json") else "")
    (s.dir / "replicate.py").write_text("import rep_help\n")
    got = {Path(n).relative_to(s.rel).as_posix() for n in S.protected_files(s)[0]}
    assert got == {"PLAN.md", "study.json", "inputs.lock.json", "study_def.py", "helper.py", "notes.md", "sub/deep.json",
                   "inputs/loose.json"}                                  # 没锁定的 inputs/ 文件没人核对哈希，也要算进来


def test_B1_old_freeze_keeps_its_own_file_list_and_new_files_are_reminded(at, go):
    s = at("custom")
    path = s.dir / "FREEZE.json"
    record = json.loads(path.read_text())
    record["protected"] = {k: v for k, v in record["protected"].items() if not k.endswith("params.json")}      # 旧版冻结记录的样子
    I.write_json(path, record)
    commit(s)
    code, out = go(s, "run")
    assert code == EXIT_OK and "提醒" in out and "params.json" in out and "amend" in out
    assert json.loads((s.dir / "runs/1/run-meta.json").read_text())["unfrozen"] == [f"{s.rel}/params.json"]
    commit(s)
    assert go(s, "amend", "--reason", "把参数文件算进冻结")[0] == EXIT_OK
    assert f"{s.rel}/params.json" in S.read_freeze(s)["protected"]


def test_B1_kernel_is_not_blamed_when_it_did_not_change(at, go):
    s = at("frozen")
    go(s, "run")
    code, out = go(s, "run", kernel=FakeKernel(edge=0.0009))              # 内核文件没变，结果却不同
    assert code == EXIT_OK and "内核或依赖更新" not in out and "随机" in out


def test_B2_kind_changed_after_register_cannot_be_frozen(at, go):
    s = at("draft")
    S.register(s)
    sync_registry(s.lab)
    s = set_meta(reopen(s), kind="confirm", confirm=1, explore=0)
    commit(s)
    code, out = go(s, "freeze", kernel=FakeKernel(edge=0.001))
    assert code == EXIT_REFUSED and "登记簿" in out and "确认" in out and not (s.dir / "FREEZE.json").exists()


@pytest.mark.parametrize("change", [dict(market="CN"), dict(method="other")])
def test_B2_market_and_method_must_match_the_ledger(at, go, change):
    s = at("draft")
    S.register(s)
    s = set_meta(reopen(s), **change)
    commit(s)
    code, out = go(s, "freeze")
    assert code == EXIT_REFUSED and "登记簿" in out


@pytest.mark.parametrize("change", [dict(kind="Explore"), dict(confirm=1), dict(kind="confirm"), dict(confirm="0"), dict(engine="Labkit")])
def test_B2_bad_kind_in_study_json_is_an_error(at, go, change):
    s = at("draft")
    I.write_json(s.dir / "study.json", {**s.meta, **change})
    code, out = go(s, "check")
    assert code == EXIT_ERROR and "study.json" in out and "Traceback" not in out


DAYS = [f"2010-{m:02d}-{d:02d}" for m in range(1, 11) for d in range(1, 29)]
MONTHS = [f"{y}-{m:02d}" for y in (2010, 2011) for m in range(1, 13)]
LEAKS = {
    "pairs.json": json.dumps([[d, 1 + i / 1000] for i, d in enumerate(DAYS)]),
    "nested.json": json.dumps({m: {"nav": 1.0} for m in MONTHS}),
    "rows.json": json.dumps([{"date": m, "mkt": 0.1} for m in MONTHS]),
    "text.json": json.dumps({"csv": "\n".join(f"{m},1.02" for m in MONTHS)}),
    "table.md": "| 月 | 收益 |\n|---|---|\n" + "\n".join(f"| {m} | 1.02% |" for m in MONTHS),
    "years.md": "\n".join(f"| {y} | {y % 7}.5% |" for y in range(2000, 2020)),
    "t.txt": "\n".join(f"{m} 1.02" for m in MONTHS),
    "t.jsonl": "\n".join(json.dumps({"date": m, "mkt": 0.1}) for m in MONTHS),
    "data.py": f"X = {[(m, 1.02) for m in MONTHS]!r}\n",
    "t.dat": "\n".join(f"{m} 1.02" for m in MONTHS),
    "t.sqlite": "SQLite",
    "t.webp": "RIFF",
}


@pytest.mark.parametrize("name", LEAKS)
def test_B3_series_in_any_common_shape_is_caught(at, name):
    s = at("private")
    assert S.hygiene(s) == []
    (s.dir / name).write_text(LEAKS[name])
    assert any(name in p and "local/" in p for p in S.hygiene(s)), S.hygiene(s)


@pytest.mark.parametrize("names", [[f"e.ret_{y}" for y in range(1967, 2027)], [f"e.nav_{m.replace('-', '')}" for m in MONTHS]])
def test_B3_per_period_metrics_are_refused_before_anything_is_written(stages, tmp_path, go, names):
    s = clone(stages["private"], tmp_path)
    p = s.dir / "study_def.py"
    p.write_text(p.read_text().replace('extra=lambda ctx: {"e.trades": float(len(ctx.main.ledger))}', f"extra=lambda ctx: dict.fromkeys({names!r}, 0.1)"))
    s = freeze_all(s, FakeKernel())
    code, out = go(s, "run")
    assert code == EXIT_REFUSED and names[0] in out and not (s.dir / "runs/1/results.json").exists()


def test_B3_summaries_and_flow_files_are_not_mistaken_for_series(at):
    s = at("private")
    (s.dir / "RESULTS.md").write_text("\n".join(f"| {y} 年起 | 10.21% | 8.33% | +1.88 个百分点 |" for y in (2015, 2020, 2023)) * 6)
    I.write_json(s.dir / "verdict.json", {"results": [{"lhs": f"m{i}", "value": 0.1, "rhs": 0} for i in range(20)]})
    (s.dir / "runs.jsonl").write_text("\n".join(json.dumps({"n": n, "at": "2027-01-01T00:00:00"}) for n in range(20)))
    set_meta(s, custom={"checks": [{"id": str(i), "rhs": 0} for i in range(20)]})
    (s.dir / "ok.json").write_text(json.dumps({"a": 1, "b": {"c": 0.1}, "from2010": 1, "from2015": 2, "tickers": ["600519"] * 30}))
    assert S.hygiene(s) == []


GRIDS = {
    "两个参数": [f"e.ret_h{h}_top{k}" for h in (1, 3, 5, 10, 20) for k in (10, 20, 30)],
    "分位": [f"e.p{p}" for p in range(5, 100, 5)],
    "年代": [f"e.ret_{y}s" for y in range(1920, 2030, 10)],
}
PERIODS = {
    "逐年": [f"e.ret_{y}" for y in range(2000, 2020)],
    "逐季": [f"e.ret_{y}{q:02d}" for y in range(2010, 2015) for q in (3, 6, 9, 12)],
    "分开写的年和季末月": [f"e.ret_{y}_{q}" for y in range(2010, 2015) for q in (3, 6, 9, 12)],
    "连续编号": [f"e.ret_{i}" for i in range(1, 61)],
    "编号缺一个": [f"e.ret_{i}" for i in range(1, 61) if i != 30],
    "逐年里混进别的": [*(f"e.ret_{y}" for y in range(1970, 2020)), "e.ret_5"],
    "1890 年起逐月": [f"e.ret_{y}{m:02d}" for y in range(1890, 1893) for m in range(1, 13)],
    "一个月逐日": [f"{d.date()}" for d in pd.bdate_range("2010-03-01", "2010-03-31")],
    "半年逐周": [f"{d.date()}" for d in pd.date_range("2010-01-01", periods=26, freq="W-FRI")],
}


@pytest.mark.parametrize("name", [*GRIDS, *PERIODS])
def test_recheck_parameter_grids_are_not_series(name):
    names = {**GRIDS, **PERIODS}[name]
    assert bool(crowded(names)) == (name in PERIODS)


HOLED = [{"date": m, "mkt": None if i == 40 else 0.1} for i, m in enumerate(f"{y}-{m:02d}" for y in range(2010, 2020) for m in range(1, 13))]
SNEAKY = {
    "缺一个值.json": json.dumps(HOLED), "缺一个值.jsonl": "\n".join(map(json.dumps, HOLED)),
    "年份配整数.json": json.dumps([[y, 10000 + 13 * (y - 1970)] for y in range(1970, 2020)]),
    "递增点位.json": json.dumps({"level": [1000 + i * i for i in range(60)]}),
    "一个月逐日.json": json.dumps({str(d.date()): 0.1 for d in pd.bdate_range("2010-03-01", "2010-03-31")}),
}


@pytest.mark.parametrize("name", SNEAKY)
def test_recheck_one_odd_value_does_not_hide_the_rest(at, name):
    """第三轮复核：序列里夹一个空值或一个杂号，不能整串放行。"""
    s = at("private")
    (s.dir / name).write_text(SNEAKY[name])
    assert any(name in p and "逐期序列" in p for p in S.hygiene(s)), S.hygiene(s)


def test_recheck_grids_in_code_are_allowed_but_returns_are_not(at):
    s = at("private")
    (s.dir / "a.py").write_text(f"GRID = {list(range(10, 260, 10))}\nYEARS = {list(range(1967, 2027))}\n")
    assert S.hygiene(s) == []
    (s.dir / "a.py").write_text(f"X = {[round((-1) ** i * 0.01 * i, 4) for i in range(30)]}\n")
    assert any("逐期序列" in p and "引号" in p for p in S.hygiene(s))


def test_B3_real_L411_stays_clean():
    folder = REAL / "docs/research/yearend-consumption-2026-12-29"
    if not folder.exists():
        pytest.skip("没有这项研究")
    assert S.hygiene(S.open_study(R.Lab(REAL), folder)) == []


def halve(s, factor=0.5, **data):
    px = prices()
    px.loc[3000:, "close"] *= factor
    lock = s.dir / "inputs/prices.csv"
    px.to_csv(lock, index=False)
    entries = I.read_lock(s.dir)
    entries["prices.csv"]["sha256"] = I.sha256_file(lock)
    I._write_lock(s.dir, entries)
    return set_meta(s, data=data)


def test_B4_unadjusted_split_blocks_check(at, go):
    s = halve(at("draft"), limit=0.1)
    code, out = go(s, "check")
    assert code == EXIT_REFUSED and "ret_extreme" in out and "SPY 2016-07-04" in out and "豁免" in out
    s.plan.write_text(s.plan.read_text() + "\n- 豁免 ret_extreme：2016-07-04 当天真实腰斩，已人工核对\n")
    code, out = go(s, "check")
    assert code == EXIT_OK and "已人工核对" in out


@pytest.mark.parametrize("n, reason, level", [
    (2, "2024-01-04 是真实大跌", "fail"), (2, "2024-01-04、2024-01-09 都是真实大跌", "warn"), (2, "都核对过了", "fail"),
    (7, "共 7 处，逐条核对过公告", "warn"), (7, "共 17 处，逐条核对过公告", "fail"), (7, "2024-01-04 是真实大跌", "fail")])
def test_recheck_waiver_only_covers_the_moves_it_names(n, reason, level):
    days = pd.bdate_range("2024-01-01", periods=3 * (n + 1))
    close = [10.0 * 0.5 ** (i // 3) for i in range(len(days))]
    spec = CheckSpec(survivorship="A", strategy_basis="total", benchmark_basis="total")
    report = diagnose(pd.DataFrame({"date": days, "code": "a", "close": close}), spec)
    before, after = ({i.id: i for i in r.items}["ret_extreme"] for r in (report, report.waive({"ret_extreme": reason})))
    assert (before.level, before.n, after.level) == ("fail", n, level)
    assert level == "warn" or "豁免没写全" in after.note


@pytest.mark.parametrize("factor, limit, level", [
    (1 / 2, None, "fail"), (1 / 3, None, "fail"), (1 / 5, None, "fail"), (1 / 10, None, "fail"), (2, None, "fail"), (10, None, "fail"),
    (2 / 3, 0.1, "fail"), (1 / 1.3, 0.1, "fail"), (1.3, 0.1, "fail"), (1.5, 0.1, "fail"), (0.5 * 1.015, 0.1, "fail"),
    (0.57, 0.1, "warn"), (1.42, 0.1, "warn"), (2 / 3, None, "ok"), (1.3, 0.3, "ok")])
def test_B4_ratios(factor, limit, level):
    days = pd.bdate_range("2024-01-01", periods=6)
    close = [10.0] * 3 + [10.0 * factor] * 3
    table = pd.DataFrame({"date": days, "code": "a", "close": close, "close_adj": close})                # 两列一起断开
    spec = CheckSpec(survivorship="A", strategy_basis="total", benchmark_basis="total", limit=limit)
    got = {i.id: i for i in diagnose(table, spec).items}
    assert got["ret_extreme"].level == level and got["adj_jump"].level == "ok"


# ---------------------------------------------------------------- 重要
@pytest.fixture(scope="session")
def real_product(tmp_path_factory):
    """真实登记簿 + 真实生成脚本的产物，放在临时仓库里。"""
    if not shutil.which("node") or not (REAL / "scripts/build-research-registry.mjs").exists():
        pytest.skip("没有 Node 或解析器")
    root = tmp_path_factory.mktemp("real") / "repo"
    (root / "docs/research").mkdir(parents=True)
    shutil.copytree(REAL / "scripts/lib", root / "scripts/lib")
    shutil.copy(REAL / "scripts/build-research-registry.mjs", root / "scripts")
    for name in ("LEDGER.md", "short-term-studies.csv"):
        shutil.copy(REAL / "docs/research" / name, root / "docs/research")
    git(root.parent, "init", "-q", str(root))
    return R.Lab(root)


def test_I1_search_reaches_the_second_half_of_long_conclusions(real_product):
    rows, texts = R.load(real_product)
    assert set(texts) == {r["key"] for r in rows}
    full = [r for r in rows if len(texts[r["key"]]) > 160]
    assert len(full) > 50
    for r in full:
        tail = texts[r["key"]][-12:].split()[-1]
        assert r["key"] in {x["key"] for x in R.search(rows, texts, tail)}, tail


def _killed_replicate(s):
    (s.dir / "replicate.py").write_text("print(1)\n")
    die_in(s, "S._script = die\nS.replicate(s)\n")
    assert not (s.dir / "runs").exists()


def test_I2_check_brings_back_results_after_a_killed_replicate(at, go):
    s = at("ran")
    _killed_replicate(s)
    code, out = go(s, "check")
    assert code == EXIT_OK and "搬回" in out
    assert (s.dir / "runs/1/results.json").exists() and " D " not in git(s.lab.root, "status", "--porcelain")


def test_I3_another_worktree_never_takes_the_hidden_results(at, tmp_path, go):
    a = at("ran")
    git(a.lab.root, "worktree", "add", "-q", str(tmp_path / "wt"), "-b", "b")
    b = S.open_study(R.Lab(tmp_path / "wt"), a.dir.name)
    _killed_replicate(a)
    assert go(b, "run")[0] == EXIT_OK
    shutil.rmtree(b.dir / "runs")
    go(b, "check")
    assert not (b.dir / "runs").exists() and not (a.dir / "runs").exists()
    assert go(a, "check")[0] == EXIT_OK and (a.dir / "runs/1/results.json").exists()


def test_I4_register_interrupted_after_the_ledger_can_be_repeated(tmp_path, monkeypatch, go):
    class Dec(date):
        @classmethod
        def today(cls):
            return cls(2026, 12, 29)

    monkeypatch.setattr(S, "date", Dec)
    lab = make_repo(tmp_path)
    s = make_study(lab, tmp_path, kind="confirm", confirm=2)
    I.write_json(s.dir / "study.json", {**s.meta, "date": "2026-12-29"})
    s = reopen(s)
    with monkeypatch.context() as m:
        m.setattr(S, "write_json", lambda *a: (_ for _ in ()).throw(KeyboardInterrupt))
        with pytest.raises(KeyboardInterrupt):
            S.register(s)
    mine = dict(key="L-407", id="L-407", line=9, date="2026-12-29", title="均线持有", market="美股", method="ma", confirm=2, explore=0,
                verdict="进行中", conclusion="", links=[], structured=True, warnings=[])
    sync_registry(lab, [mine])
    code, out = go(s, "register")
    assert code == EXIT_OK and "L-407" in out and reopen(s).meta["registered"]


def test_I5_results_written_but_not_logged_still_count_as_seen(at, go):
    s = at("frozen")
    die_in(s, "real = S.write_json\ndef w(p, d):\n    real(p, d)\n    if p.name == 'results.json': die()\nS.write_json = w\nS.run(s, FakeKernel())\n")
    assert (s.dir / "runs/1/results.json").exists()
    assert [json.loads(x)["status"] for x in (s.dir / "runs.jsonl").read_text().splitlines()] == ["started"]
    before = (s.dir / "runs/1/results.json").read_bytes()
    (s.dir / "helper.py").write_text("WINDOW = 120\n")
    commit(s)
    assert go(s, "amend", "--reason", "窗口写错了")[0] == EXIT_OK
    assert "已经有结果" in (s.dir / "CLARIFY-1.md").read_text() and S.read_freeze(s)["revisions"][0]["results_seen"]
    commit(s)
    assert go(s, "run")[0] == EXIT_OK and (s.dir / "runs/2/results.json").exists()
    assert (s.dir / "runs/1/results.json").read_bytes() == before


def test_I6_interrupted_amend_can_be_repeated_without_reusing_a_number(at, go):
    s = at("frozen")
    (s.dir / "helper.py").write_text("WINDOW = 120\n")
    commit(s)
    die_in(s, "real = S.write_json\ndef w(p, d):\n    die() if p.name == 'FREEZE.json' else real(p, d)\nS.write_json = w\nS.amend(s, FakeKernel(), reason='窗口写错了')\n")
    assert (s.dir / "CLARIFY-1.md").exists() and S.read_freeze(s)["revisions"] == []
    assert go(s, "amend", "--reason", "窗口写错了")[0] == EXIT_OK
    (s.dir / "CLARIFY-2.md").unlink()                                      # 旧版留下的样子：记录里有，说明没写成
    (s.dir / "helper.py").write_text("WINDOW = 130\n")
    commit(s)
    assert go(s, "amend", "--reason", "窗口又写错了")[0] == EXIT_OK
    assert [r["n"] for r in S.read_freeze(s)["revisions"]] == [2, 3]


def test_I7_broken_line_in_runs_jsonl_is_explained(at, go):
    s = at("ran")
    with open(s.dir / "runs.jsonl", "a") as f:
        f.write('{"n": 2, "sta')
    lines = len((s.dir / "runs.jsonl").read_text().splitlines())
    for command in ("run", "judge"):
        code, out = go(s, command)
        assert code == EXIT_ERROR and "runs.jsonl" in out and f"第 {lines} 行" in out


def test_I7_somebody_elses_broken_study_json_is_skipped(at, capsys):
    s = at("frozen")
    other = s.lab.research / "other-2027-01-01"
    other.mkdir()
    (other / "study.json").write_text('{"id": "L-1",\n')
    assert S.open_study(s.lab, "L-407").dir == s.dir
    err = capsys.readouterr().err
    assert "other-2027-01-01" in err and "跳过" in err


def test_I8_changed_helper_of_the_replica_needs_a_new_replicate(at, go):
    s = at("ran")
    echo(s, "import rep_help\n")
    (s.dir / "rep_help.py").write_text("X = 1\n")
    assert go(s, "replicate")[0] == EXIT_OK
    (s.dir / "rep_help.py").write_text("raise SystemExit(9)\n")
    code, out = go(s, "judge")
    assert code == EXIT_REFUSED and "replicate" in out and "rep_help.py" in out


def test_recheck_data_file_read_by_the_replica_is_recorded(at, go):
    s = at("ran")
    echo(s, 'from pathlib import Path\nEXTRA = Path(__file__).with_name("rep.json").read_text()\n')
    (s.dir / "rep.json").write_text('{"a": 1}')
    assert go(s, "replicate")[0] == EXIT_OK
    (s.dir / "rep.json").write_text("{}")
    code, out = go(s, "judge")
    assert code == EXIT_REFUSED and "rep.json" in out


def test_I8_old_replica_record_without_file_list_still_counts(at, go):
    s = at("ran")
    echo(s)
    go(s, "replicate")
    path = s.dir / "runs/1/replicate.json"
    old = json.loads(path.read_text())
    old.pop("replicate_files")
    old["replicate_sha256"] = I.sha256_file(s.dir / "replicate.py")
    I.write_json(path, old)
    assert go(s, "judge")[0] == EXIT_REFUSED  # 修改新记录不能伪装成旧格式绕过摘要
    # 旧版流水没有复算事件，也未声明要核对摘要。
    log = s.dir / "runs.jsonl"
    entries = [json.loads(line) for line in log.read_text().splitlines()]
    for entry in entries:
        entry.pop("replication_log", None)
        entry.pop("series_sha256", None)
    log.write_text("".join(json.dumps(e) + "\n" for e in entries if e["status"] in ("started", "ok")))
    # 旧版的运行元数据同样没有时序摘要。
    meta_path = s.dir / "runs/1/run-meta.json"
    meta = json.loads(meta_path.read_text())
    meta.pop("series_sha256", None)
    I.write_json(meta_path, meta)
    assert go(s, "judge")[0] == EXIT_OK


@pytest.mark.parametrize("cast", ["int64", "float64", "str"])
def test_I9_whole_number_dates_are_read_as_days(cast):
    days = pd.bdate_range("2026-12-01", "2026-12-29")
    table = pd.DataFrame({"date": pd.Series(days.strftime("%Y%m%d")).astype("int64").astype(cast), "code": "a", "close": 10.0})
    spec = CheckSpec(survivorship="A", strategy_basis="total", benchmark_basis="total", fetched_at="2026-12-29T13:00:00+08:00",
                     tz="Asia/Shanghai", close_time=pd.Timedelta(15, unit="h"))
    got = {i.id: i for i in diagnose(table, spec).items}
    assert got["last_bar"].level == "fail" and got["last_bar"].samples == ("2026-12-29",)
    early = {i.id: i for i in diagnose(table, spec.replace(fetched_at="2026-12-20T18:00:00+08:00")).items}["last_bar"]
    assert early.level == "fail" and "晚于抓取日" in early.note


@pytest.mark.parametrize("bad", [[1, 2], ["abc", "def"], [17000101, 17000102]])
def test_I9_impossible_dates_are_an_error(bad):
    spec = CheckSpec(survivorship="A", strategy_basis="total", benchmark_basis="total")
    with pytest.raises(LabError, match="date"):
        diagnose(pd.DataFrame({"date": bad, "close": [1.0, 1.0]}), spec)


def test_recheck_data_before_1900_is_accepted():
    spec = CheckSpec(survivorship="A", strategy_basis="total", benchmark_basis="total")
    table = pd.DataFrame({"date": pd.date_range("1871-01-01", periods=60, freq="MS"), "close": 4.5})
    assert not [i for i in diagnose(table, spec).items if i.level == "fail" and i.id != "return_basis"]
    assert I.to_days(pd.Series([18710101, 18720101]), "date").dt.year.tolist() == [1871, 1872]


def test_I9_custom_output_with_whole_number_dates(at, go):
    s = at("custom")
    (s.dir / "run.py").write_text(RUN_PY.replace("; d = pd", "\nd = pd").replace(
        '"entry_date": d, "exit_date": d', '"entry_date": d.strftime("%Y%m%d"), "exit_date": d.strftime("%Y%m%d")'))
    commit(s)
    assert go(s, "amend", "--reason", "日期写成整数")[0] == EXIT_OK
    commit(s)
    assert go(s, "run")[0] == EXIT_OK and "2010-01-04" in (s.dir / "runs/1/trades.csv").read_text()


def test_I10_two_worktrees_never_get_the_same_number(tmp_path):
    lab = make_repo(tmp_path)
    git(lab.root, "worktree", "add", "-q", str(tmp_path / "wt"), "-b", "b")

    def entry(slug):
        return R.Entry(f"{slug}-2027-02-01", "PLAN.md", "2027-02-01", "题目", "US", "x", "美股", 0, 1)

    other = R.Lab(tmp_path / "wt")
    assert [R.register(lab, entry("a")), R.register(other, entry("b")), R.register(lab, entry("a"))] == ["L-407", "L-408", "L-407"]


SECRET = "0123456789abcdef" * 4
ME = "/Us" + "ers/"
HITS = [
    ("a.py", f'ts.set_token("{SECRET[:56]}")\n', "密钥"), ("a.py", f"ts.pro_api('{SECRET[:56]}')\n", "密钥"),
    ("a.md", "Authorization: Bear" + f"er {SECRET[:30]}", "密钥"), ("a.md", f"https://x.test/q?ke" + f"y={SECRET[:24]}", "密钥"),
    ("a.md", "AI" + "za" + "SyA1234567890abcdefghijklmnopqrstuv", "密钥"), ("a.py", 'tok' + 'en = "abcdefghijklmnopqrstuv"\n', "密钥"),
    ("a.md", "sk" + "-ant-api03-" + SECRET[:40], "密钥"), ("a.md", "sk" + "-proj-" + SECRET[:40], "密钥"),
    ("a.md", "sk" + "-ant-api03-Ab1-Cd2_Ef3-Gh4-Ij5-Kl6-Mn7-Op8", "密钥"), ("a.md", "sk" + "-" + SECRET[:40], "密钥"),
    ("a.md", "C:/Us" + "ers/someone/x.csv", "主目录"), ("a.md", f"path:{ME}someone/x", "主目录"),
    ("a.py", "# 联系 someone" + "@" + "mail.com\n", "邮箱"), ("a.py", 'X = f"someone' + '@' + 'mail.com {1}"\n', "邮箱"),
]


@pytest.mark.parametrize("name, text, word", HITS)
def test_I12_common_secrets_are_caught(at, name, text, word):
    s = at("draft")
    (s.dir / name).write_text(text)
    assert any(word in p and name in p for p in S.hygiene(s))


@pytest.mark.parametrize("text", ["r = w@cov.values\n", "r = a@b.dot(c)\n", "token = get_token_from_keychain()\n",
                                  "token = load_token_v2_from_keychain()\n", 'H = f"Bearer {os.environ[\'MY_LONG_TOKEN_NAME\']}"\n',
                                  'U = f"https://x.test/q?key={os.environ[\'MY_KEY\']}"\n',
                                  "# https://x.test/news/sk-hynix-adr-pricing-details-2026\n"])
def test_I12_ordinary_code_is_not_a_secret(at, text):
    s = at("draft")
    (s.dir / "a.py").write_text(text)
    assert S.hygiene(s) == []


# ---------------------------------------------------------------- 小
def test_M1_check_names_the_step_that_comes_next(at, go):
    def after(s):
        return go(s, "check")[1].split("下一步：")[1]

    s = at("draft")
    assert after(s).startswith("register")
    S.register(s)
    sync_registry(s.lab)
    s = reopen(s)
    assert after(s).startswith("freeze")
    commit(s)
    S.freeze(s, FakeKernel())
    assert "提交" in after(s) and "FREEZE.json" in after(s)
    commit(s)
    assert after(s).startswith("run")
    S.run(s, FakeKernel())
    assert after(s).startswith("replicate")
    echo(s)
    S.replicate(s)
    assert after(s).startswith("judge")
    S.judge(s, FakeKernel())
    assert "RESULTS.md" in after(s)
    (s.dir / "helper.py").write_text("WINDOW = 120\n")
    assert "amend" in after(s)


def test_M1_lost_results_are_the_next_step_not_an_error(at, go):
    s = at("ran")
    shutil.rmtree(s.dir / "runs")
    code, out = go(s, "check")
    assert code == EXIT_OK and "不见了" in out.split("下一步：")[1]


@pytest.mark.parametrize("value", ["[1.0, 2.0]", "'好'", "{}"])
def test_M4_extra_returning_a_non_number_names_the_metric(at, go, value):
    s = at("draft")
    p = s.dir / "study_def.py"
    p.write_text(p.read_text().replace('{"e.trades": float(len(ctx.main.ledger))}', f'{{"e.bad": {value}}}'))
    s = freeze_all(s, FakeKernel())
    code, out = go(s, "run")
    assert code == EXIT_ERROR and "e.bad" in out


@pytest.mark.parametrize("title", ["大盘[沪深300](x)择时", "收尾 ]"])
def test_M5_square_brackets_in_title(tmp_path, title):
    with pytest.raises(LabError, match="方括号"):
        S.new(make_repo(tmp_path), "x", title=title, market="CN", kind="explore", engine="labkit", method="m", data="A 股", today=DAY)


@pytest.mark.parametrize("field", ["id", "label"])
def test_M6_pipe_in_gate_label(at, go, field):
    s = at("custom")
    s = set_meta(s, custom={"checks": [{"id": "1", "label": "平均", "lhs": "e.mean", "op": ">", "rhs": 0, field: "平均|每笔"}]})
    code, out = go(s, "check")
    assert code == EXIT_REFUSED and "平均|每笔" in out and "竖线" in out


def test_M7_helper_linked_outside_the_repo(at, go, tmp_path):
    s = at("draft")
    (tmp_path / "far.py").write_text("WINDOW = 100\n")
    (s.dir / "helper.py").unlink()
    (s.dir / "helper.py").symlink_to(tmp_path / "far.py")
    S.register(s)
    sync_registry(s.lab)
    commit(s)
    for command in ("check", "freeze"):
        code, out = go(s, command)
        assert code != EXIT_OK and "放进仓库" in out and "far.py" in out


def test_M8_plan_as_symlink_is_refused(at, go):
    s = at("draft")
    S.register(s)
    sync_registry(s.lab)
    s.plan.rename(s.lab.root / "real-plan.md")
    s.plan.symlink_to(s.lab.root / "real-plan.md")
    commit(s)
    code, out = go(s, "freeze")
    assert code == EXIT_REFUSED and "PLAN.md" in out and "链接" in out


def test_M9_judge_names_the_first_freeze_commit(at, go):
    s = at("ran")
    first = S.read_freeze(s)["commit"]
    for window in (120, 130):
        (s.dir / "helper.py").write_text(f"WINDOW = {window}\n")
        commit(s)
        S.amend(s, FakeKernel(), reason="窗口写错了")
        commit(s)
    S.run(s, FakeKernel())
    echo(s)
    S.replicate(s)
    code, out = go(s, "judge")
    assert code == EXIT_OK and f"`{first[:9]}`" in out and S.read_freeze(s)["commit"] != first


def test_M10_changed_study_table_makes_the_product_stale(tmp_path, monkeypatch):
    lab = make_repo(tmp_path)
    csv = lab.studies
    csv.write_text("编号,组别\nL-406,观察中\n")
    sync_registry(lab)
    monkeypatch.setattr(shutil, "which", lambda _: None)
    R.load(lab)
    csv.write_text("编号,组别\nL-406,亏损或落后\n")
    with pytest.raises(LabError, match="Node"):
        R.load(lab)
    for path in (lab.registry, lab.texts):
        product = json.loads(path.read_text())
        path.write_text(json.dumps({**product, "studiesSha256": None}))
    with pytest.raises(LabError, match="Node"):
        R.load(lab)


def test_M10_real_product_is_rebuilt_when_one_file_is_missing(real_product):
    real_product.registry.unlink(missing_ok=True)
    rows, _ = R.load(real_product)
    assert len(rows) > 400


def test_M11_public_inputs_must_be_committed_before_freeze(at, go):
    s = at("draft")
    S.register(s)
    sync_registry(s.lab)
    commit(s)
    git(s.lab.root, "rm", "-q", "--cached", f"{s.rel}/inputs/prices.csv")
    git(s.lab.root, "commit", "-qm", "x")
    code, out = go(s, "freeze")
    assert code == EXIT_REFUSED and "prices.csv 没有提交" in out


# ---------------------------------------------------------------- 第四节
@pytest.mark.parametrize("name", ["out/results.json", "equity.csv", "summary.json", "a/b/nav_daily.csv", "trades-1.json", "my-equity.csv"])
def test_X2_results_under_other_names_stop_the_freeze(at, go, name):
    s = at("draft")
    S.register(s)
    sync_registry(s.lab)
    (s.dir / name).parent.mkdir(parents=True, exist_ok=True)
    (s.dir / name).write_text("{}")
    commit(s)
    code, out = go(s, "freeze")
    assert code == EXIT_REFUSED and "已有结果" in out and name in out


def test_X2_inputs_and_other_names_are_allowed(at, go):
    s = at("draft")
    S.register(s)
    sync_registry(s.lab)
    for name in ("inputs/summary.csv", "trading-calendar.csv", "navigation.json"):
        (s.dir / name).write_text("{}")
    commit(s)
    assert go(s, "freeze")[0] == EXIT_OK


@pytest.mark.parametrize("code, word", [
    ('import os\nos.popen("git show HEAD:x").read()\n', "os.popen"), ("import os as o\no.system('ls')\n", "os.system"),
    ("from os import execvp\n", "os.execvp"), ("import os\nos.spawnlp(0, 'a', 'a')\n", "os.spawnlp"),
    ('from pathlib import Path\nPath("../../../.git").glob("*.hidden")\n', ".git")])
def test_X3_X4_replica_cannot_shell_out_or_look_into_git(at, go, code, word):
    s = at("ran")
    echo(s, code)
    got, out = go(s, "replicate")
    assert got == EXIT_REFUSED and word in out


# ---------------------------------------------------------------- 经理补充：前视提醒与模板
def test_notes_of_the_lookahead_check_are_printed_and_kept(at, go):
    class Noted(FakeKernel):
        def check_study(self, *a, **kwargs):
            r = super().check_study(*a, **kwargs)
            r.notes = ("parse 里有跨行计算 shift，第 9 行",)
            return r

    s = at("draft")
    code, out = go(s, "check", kernel=Noted())
    assert code == EXIT_OK and "提醒" in out and "跨行计算 shift" in out


def test_verdict_always_says_what_the_lookahead_check_cannot_see(at, go):
    s = at("ran")
    echo(s)
    go(s, "replicate")
    assert go(s, "judge")[0] == EXIT_OK
    text = (s.dir / "RESULTS.md").read_text()
    assert "跨行计算" in text and "极少数决策日" in text
    assert "extra" in text and "rerun" in text
    assert any("extra" in msg for msg in json.loads((s.dir / "verdict.json").read_text())["not_done"])


def test_template_states_when_a_table_is_known():
    text = (S.TEMPLATES / "study_def.py").read_text()
    assert 'KnownAt("date", "close")' in text and "next_session" in text and "新上市" in text
