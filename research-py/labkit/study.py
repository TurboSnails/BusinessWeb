"""研究流程的状态机：立项 → 检查 → 登记 → 冻结 → 运行 → 复算 → 判定 → 前推。

防疏忽，不防故意。git 一律只读：该提交时只打印命令。
目录里的文件即状态：FREEZE.json 在不在 HEAD、受保护哈希变没变、runs.jsonl 有没有成功的一次。
"""

from __future__ import annotations

import dataclasses
import hashlib
import importlib.util
import json
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile
from collections.abc import Iterator, Mapping, Sequence
from contextlib import contextmanager
from dataclasses import asdict, dataclass, field
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

from . import doctor, inputs, registry, replication
from .closure import FLOW_DIRS, FLOW_FILES, KERNEL, PRICE_READER, changed_files, hashes, import_closure, protected_files
from .errors import FrozenViolation, LabError, NotFrozen, Refused, ReplicationMismatch
from .hygiene import crowded, hygiene, tracked_names
from .inputs import sha256_file, to_days, write_atomic, write_json
from .registry import Lab, git
from .replica_nav import compare_nav
from .types import Basis, Check, CheckResult, Result, StudySpec, Verdict, valid_tolerance
from .variant_windows import validate_variant_window

TEMPLATES = Path(__file__).parent / "templates"
PLACEHOLDER = re.compile(r"【待填[^】]*】")
RESULT_FILES = ("runs", "runs.jsonl", "local", "verdict.json", "RESULTS.md")          # 复算期间要藏起来的
RESULT_GLOBS = ("runs", "runs.jsonl", "results*.json", "verdict.json", "RESULTS.md", "nav*.csv", "trades*.csv", "local/*")
RESULT_WORDS = {"result", "results", "equity", "nav", "trades", "summary"}        # 冻结前，任何子目录里叫这些名字的 json / csv 都算结果
CORE_METRICS = {"nav": ("s.cagr", "s.maxdd", "b.cagr", "b.maxdd"), "trades": ("e.n", "e.mean")}
HIDDEN_WHEN_PRIVATE = "@drop_best_year"        # 与全期一减就是最好那年的收益，接近原数据的年度文件
HOLM_PREFIX = "p.holm."
VARIANTS = {"cost2x": "成本翻倍", "late": "晚一期", "drop_best_year": "去掉最好一年", "half1": "前半段", "half2": "后半段",
            "from2015": "2015 年起", "from2020": "2020 年起", "from2023": "2023 年起", "gfc": "2008 年危机（2007-10 至 2009-03）"}
BLIND_SPOTS = ("输入的可知时间是否如实申报（要人工对照输入锁里的出处）", "样本是否漏掉已消失的标的（体检只看申报的等级）",
               "数据商事后有没有改过历史数值", "定规则之前是否已经看过这段数据",
               "parse 里的跨行计算有没有用到未来（静态检查只能拦截部分写法）",
               "极少数决策日发生的前视仍可能漏检，例如未来数据变化没有改变被比较的字段、目标或策略状态")
MARKET_CLOCK = {"CN": ("Asia/Shanghai", 15), "HK": ("Asia/Hong_Kong", 16), "US": ("America/New_York", 16)}
BOOTSTRAP_DRAWS = 2000
BASIS_HINT = "填 price 或 total（含息），没有基准写 不适用"        # 不改就过不了体检
RECOMPUTE_TOL = 1e-9             # 换电脑重算：不同处理器末位会有差，与 tests/test_labkit_parity.py 同一阈值


class Kernel:
    """引擎、统计各模块的入口。用到才导入；测试传入假实现。"""

    def run(self, *a, **k):
        from .engine import run
        return run(*a, **k)

    def run_targets(self, *a, **k):
        from .engine import run_targets
        return run_targets(*a, **k)

    def robust_report(self, *a, **k):
        from .robust import robust_report
        return robust_report(*a, **k)

    def check_study(self, *a, **k):
        from .lookahead import check_study
        return check_study(*a, **k)

    def check_strategy_source(self, *a, **k):
        from .lookahead import check_strategy_source
        return check_strategy_source(*a, **k)

    def judge(self, *a, **k):
        from .gates import judge
        return judge(*a, **k)

    def advance(self, *a, **k):
        from .forward import advance
        return advance(*a, **k)

    def replay_check(self, *a, **k):
        from .forward import replay_check
        return replay_check(*a, **k)


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _read_json(path: Path, where: str = "") -> Any:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as e:
        raise LabError(f"{where or path.name} 第 {e.lineno} 行不是合法 JSON；多半是少了逗号、引号或括号，也可能没写完。"
                       "照上一版改好，或用 git 找回") from e


# ---------------------------------------------------------------- 研究目录
@dataclass(frozen=True)
class Study:
    lab: Lab
    dir: Path
    meta: dict[str, Any]

    @property
    def id(self) -> str:
        return self.meta["id"]

    @property
    def plan(self) -> Path:
        return self.dir / self.meta["plan"]

    @property
    def custom(self) -> bool:
        return self.meta["engine"] == "custom"

    @property
    def entry(self) -> Path:
        return self.dir / ("run.py" if self.custom else "study_def.py")

    @property
    def rel(self) -> str:
        return self.dir.relative_to(self.lab.root).as_posix()

    @property
    def private(self) -> bool:
        return inputs.is_private(self.dir)


def _find(lab: Lab, id: str) -> Path:
    """按登记编号找研究目录。别人的 study.json 写坏了不该连累这一项：跳过并提醒。"""
    same, broken = [], []
    for path in sorted(lab.research.glob("*/study.json")):
        try:
            if _read_json(path).get("id") == id:
                same.append(path.parent)
        except (LabError, AttributeError):
            broken.append(path.parent.name)
    if broken:
        print(f"提醒：跳过了 study.json 读不出来的研究 {'、'.join(broken)}；要用它们先改好那份文件", file=sys.stderr)
    if len(same) != 1:
        raise LabError(f"找不到研究 {Path(id).name!r}；给出 docs/research 下的目录名，或先用 new 立项" if not same else
                       f"{id} 对应 {len(same)} 个目录：{'、'.join(p.name for p in same)}；改用目录名")
    return same[0]


def _check_kind(kind: Any, engine: Any, confirm: Any, explore: Any, where: str = "") -> None:
    """性质与候选数要相符：探索的等级上限、确认的名额都靠这几个字段。"""
    if kind not in ("confirm", "explore") or engine not in ("labkit", "custom"):
        raise LabError(f"{where}kind 只能是 confirm / explore，engine 只能是 labkit / custom（小写）；收到 {kind!r}、{engine!r}")
    if type(confirm) is not int or type(explore) is not int or explore < 0 or (
            confirm != 0 or explore < 1 if kind == "explore" else not 1 <= confirm <= registry.MAX_CONFIRM):
        raise LabError(f"{where}候选数不对（confirm {confirm!r}，explore {explore!r}）：探索研究须 0 个确认、至少 1 个探索；"
                       f"确认研究须 1 到 {registry.MAX_CONFIRM} 个确认")


def open_study(lab: Lab, ref: str | Path) -> Study:
    """ref：目录、目录名或登记编号。"""
    folder = next((p for p in (Path(ref), lab.research / str(ref)) if (p / "study.json").is_file()), None)
    folder = (folder or _find(lab, str(ref))).resolve()
    meta = _read_json(folder / "study.json")
    missing = {"id", "slug", "title", "market", "method", "kind", "engine", "confirm", "explore", "plan", "data", "registered"} - set(meta)
    if missing:
        raise LabError(f"study.json 缺字段 {sorted(missing)}；照 new 生成的样子补上")
    _check_kind(meta["kind"], meta["engine"], meta["confirm"], meta["explore"], "study.json 的 ")
    if not folder.is_relative_to(lab.root.resolve()):
        raise LabError("研究目录不在这个仓库里；在研究所在的仓库运行")
    return Study(Lab(lab.root.resolve()), folder, meta)


@contextmanager
def study_lock(study: Study) -> Iterator[bool]:
    """同一研究同时只跑一条命令；拿到锁后先把上次复算被强行中断时藏起来的结果搬回来，给出有没有搬过。"""
    with registry.file_lock(registry.lock_path(study.lab, f"study-{study.dir.name}"),
                            busy=f"另一条命令正在处理 {study.dir.name}；等它结束再跑"):
        yield _unhide(study)


# ---------------------------------------------------------------- 立项
def new(lab: Lab, slug: str, *, title: str, market: str, kind: str, engine: str, method: str, data: str,
        confirm: int | None = None, explore: int | None = None, not_variant_of: Sequence[str] = (),
        exception: Sequence[str] = (), reason: str = "", factor_data: bool = False,
        today: date | None = None, seen_data: bool = True) -> tuple[Study, registry.Screening]:
    """查重后生成目录骨架，编号是暂定的；不写登记簿。"""
    today = today or date.today()
    slug = re.sub(r"-\d{4}-\d{2}-\d{2}$", "", slug)           # 日期由这里统一加
    if not re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", slug):
        raise LabError(f"目录名 {slug!r} 只能用小写英文、数字和横线，例如 yearend-consumption")
    confirm = (1 if kind == "confirm" else 0) if confirm is None else confirm
    explore = (0 if kind == "confirm" else 1) if explore is None else explore
    _check_kind(kind, engine, confirm, explore)
    folder = lab.research / f"{slug}-{today.isoformat()}"
    plan = "PREREG.md" if factor_data else "PLAN.md"          # factorlab 的护栏只认文件名含 PREREG 的预注册
    registry.Entry(folder.name, plan, today.isoformat(), title, market, method, data, confirm, explore).check()
    if folder.exists():
        raise LabError(f"{folder.name} 已存在；换个目录名，或直接在里面继续")

    rows, _ = registry.load(lab)
    screening = registry.screen(rows, title=title, market=market, method=method, confirm=confirm if seen_data else 0,
                                today=today, lab=lab)
    registry.ConflictReview(not_variant_of, exception, reason).check(screening)

    id = f"L-{registry.next_number(lab, lab.ledger.read_text(encoding='utf-8')):03d}"
    meta = {"schema": 1, "id": id, "registered": False, "slug": slug, "date": today.isoformat(), "title": title, "market": market,
            "method": method, "kind": kind, "engine": engine, "confirm": confirm, "explore": explore, "plan": plan,
            "data_note": data, "seen_data": seen_data, "not_variant_of": list(not_variant_of), "exception": list(exception),
            "reason": reason, "data": {"survivorship": "", "strategy_basis": BASIS_HINT, "benchmark_basis": BASIS_HINT, "limit": None}}
    if engine == "custom":
        meta["custom"] = {"output": "trades", "gate": "none", "basis": None, "replicate_tol": 1e-9, "checks": []}
    entry = "run.py" if engine == "custom" else "study_def.py"
    core = CORE_METRICS["trades" if engine == "custom" else "nav"]
    words = {**{k: str(v) for k, v in meta.items()}, "entry": "study.json 的 custom" if engine == "custom" else entry,
             "decision_line": ("【待填：把本行换成「- 首次决策日：YYYY-MM-DD」，填首次给出目标的日期，"
                               "与 expected_first_decision 一致】\n\n" if engine == "labkit" else ""),
             "required": "、".join(core)}
    folder.mkdir(parents=True)
    for template, target in (("PLAN.md", plan), (entry, entry), ("replicate.py", "replicate.py")):
        text = (TEMPLATES / template).read_text(encoding="utf-8")
        write_atomic(folder / target, re.sub(r"\{\{(\w+)\}\}", lambda m: words[m.group(1)], text))
    write_json(folder / "study.json", meta)
    return open_study(lab, folder), screening


# ---------------------------------------------------------------- 读研究定义
def load_spec(path: Path) -> StudySpec:
    """按路径加载 study_def.py。用完把它带进来的本地模块清掉，免得两项研究的同名文件串在一起。"""
    folder, before = path.parent.resolve(), set(sys.modules)
    sys.path.insert(0, str(folder))
    try:
        spec = importlib.util.spec_from_file_location(f"_study_{abs(hash(str(folder)))}", path)
        module = importlib.util.module_from_spec(spec)
        sys.modules[spec.name] = module                      # dataclass 等按模块名回查定义
        spec.loader.exec_module(module)
    finally:
        sys.path.remove(str(folder))
        for name in set(sys.modules) - before:
            origin = getattr(sys.modules[name], "__file__", None)
            if origin and Path(origin).resolve().is_relative_to(folder):
                del sys.modules[name]
    found = getattr(module, "SPEC", None)
    if not isinstance(found, StudySpec):
        raise LabError(f"{path.name} 里没有 SPEC = StudySpec(...)；照模板补上")
    return found


def _custom_settings(study: Study) -> dict[str, Any]:
    """study.json 的 custom：输出形式、门槛、口径、复算阈值、附加条件。"""
    c = study.meta.get("custom") or {}
    if c.get("output") not in ("trades", "nav"):
        raise LabError("study.json 的 custom.output 只能是 trades 或 nav")
    gate = c.get("gate", "none")
    if gate not in ("objective", "offense", "defense", "none"):
        raise LabError("study.json 的 custom.gate 只能是 objective、offense、defense 或 none")
    if gate != "none" and c["output"] == "trades":
        raise LabError("custom.gate 要用净值算；逐笔输出只能写 none 加自己的 checks，或改成输出 nav")
    basis = None
    if c["output"] == "nav":
        try:
            basis = Basis(**(c.get("basis") or {}))
        except TypeError as e:
            raise LabError('custom.basis 要写全，例如 {"years": "calendar", "periods_per_year": 252, "excess_over": "zero"}') from e
    tol = c.get("replicate_tol")
    if not valid_tolerance(tol):
        raise LabError("custom.replicate_tol 要写一个有限的非负数：第二份计算允许差多少")
    try:
        checks = tuple(Check(**x) for x in c.get("checks", []))
    except TypeError as e:
        raise LabError("custom.checks 每条要有 id、label、lhs、op、rhs，可选 on_fail") from e
    return {"output": c["output"], "gate": gate, "basis": basis, "tol": float(tol), "checks": checks}


def _checked_grades(checks: tuple[Check, ...]) -> tuple[Check, ...]:
    from . import gates

    try:
        gates.validate_failure_grades(checks)
    except ValueError as err:
        raise LabError(str(err)) from err
    return checks


def _gate_checks(study: Study, gate: str, extra: Sequence[Check]) -> tuple[Check, ...]:
    from . import gates

    options = study.meta.get("gate_options") or {}
    metrics = options.get("holm_p_values")
    placebo = options.get("placebo", "p.shift")
    if _historical_confirmation(study) and isinstance(metrics, list) and metrics:
        # 声明的首个候选承接内置 R3，不能再额外生成一个默认 p.shift。
        if "placebo" in options and placebo not in metrics:
            raise LabError("gate_options.placebo 必须包含在 holm_p_values 中")
        placebo = options.get("placebo", metrics[0])
    if gate in ("offense", "defense") and "single_market" not in options:
        raise LabError(f"门槛 {gate} 要在 study.json 加 gate_options，至少写 single_market（单一市场 true，对现行策略 false）；"
                       "defense 还要写 drop_crisis（去掉最大危机后的回撤差指标名）")
    if gate == "objective":
        main = gates.objective_checks()
    elif gate == "offense":
        main = gates.offense_checks(single_market=options["single_market"], placebo=placebo)
    elif gate == "defense":
        if not options.get("drop_crisis"):
            raise LabError("defense 门槛要在 gate_options 写 drop_crisis：去掉最大危机后的回撤差指标名，由 extra 算出")
        main = gates.defense_checks(single_market=options["single_market"], placebo=placebo,
                                    d3=options.get("d3", "cagr"), drop_crisis=options["drop_crisis"])
    else:
        main = ()
    checks = (*main, *extra)
    if _historical_confirmation(study):
        tested = {check.lhs for check in checks if _r3(check) and isinstance(check.lhs, str)}
        if metrics is None and not tested and not study.custom and study.meta["confirm"] == 1:
            metrics = [placebo]
        if not tested and (not isinstance(metrics, list) or not metrics):
            raise LabError("历史确认需要预注册 R3 原始 p 值；请填写 gate_options.holm_p_values")
        if isinstance(metrics, list):
            checks += tuple(Check("R3" if not tested and len(metrics) == 1 else f"R3.Holm{i}", "安慰剂 p ≤ 0.10",
                                  name, "<=", 0.10, "部分成立")
                            for i, name in enumerate(metrics, 1) if isinstance(name, str) and name not in tested)
    if not checks:
        raise LabError("没有任何门槛；选一个 gate，或至少写一条 checks，否则判不出等级")
    for c in checks:
        if re.search(r"[|\n\r]", f"{c.id}{c.label}"):
            raise LabError(f"门槛 {c.label!r}（编号 {c.id!r}）不能含竖线或换行：会弄乱判定书和登记簿的表格；换个写法")
    ids = [c.id for c in checks]
    if len(ids) != len(set(ids)):
        raise LabError(f"门槛编号重复：{sorted({i for i in ids if ids.count(i) > 1})}；改名")
    return _checked_grades(checks)


def _definition(study: Study, frozen: Mapping[str, Any] | None = None) -> tuple[tuple[Check, ...], float]:
    """（全部门槛，复算阈值）。"""
    if frozen is not None and frozen.get("schema", 1) >= 2:
        saved = frozen["definition"]
        checks = tuple(Check(**item) for item in saved["checks"])
        if not valid_tolerance(saved.get("replicate_tol")):
            raise Refused("冻结记录里的复算容差 replicate_tol 无效，须是有限的非负数")
        return _checked_grades(checks), saved["replicate_tol"]
    if study.custom:
        c = _custom_settings(study)
        return _gate_checks(study, c["gate"], c["checks"]), c["tol"]
    spec = load_spec(study.entry)
    return _gate_checks(study, spec.gate, spec.checks), spec.replicate_tol


def _r3(check: Check) -> bool:
    return check.id == "R3" or check.id.startswith("R3.")


def _historical_confirmation(study: Study) -> bool:
    return study.meta["kind"] == "confirm" and study.meta.get("seen_data", True)


def _p_value_metrics(study: Study, checks: Sequence[Check], frozen: Mapping[str, Any] | None = None) -> tuple[str, ...]:
    """一个名字对应一个确认候选的原始 p 值。"""
    if frozen is not None and "p_value_metrics" in frozen.get("definition", {}):
        return tuple(frozen["definition"]["p_value_metrics"])
    r3 = tuple(check for check in checks if _r3(check))
    names = tuple(dict.fromkeys(check.lhs for check in r3 if isinstance(check.lhs, str)))
    declared = (study.meta.get("gate_options") or {}).get("holm_p_values")
    if any(not isinstance(check.lhs, str) for check in r3):
        raise LabError("R3 须指定原始 p 值的指标名")
    if declared is not None:
        if (not isinstance(declared, list) or any(not isinstance(name, str) or not name for name in declared)
                or len(set(declared)) != len(declared) or not set(names) <= set(declared)):
            raise LabError("gate_options.holm_p_values 要列出不同的原始 p 值指标，并包含所有 R3 条件使用的指标")
        names = tuple(declared)
    if _historical_confirmation(study):
        if not names or set(names) != {check.lhs for check in r3}:
            raise LabError("每个季度确认候选都须有 R3 门槛；旧冻结记录可用 amend 登记后重新运行")
        if names and len(names) != study.meta["confirm"]:
            raise LabError("季度 Holm 需要为每个确认候选分别指定原始 p 值；可用 R3、R3.候选 或 gate_options.holm_p_values")
        if any(check.op not in ("<", "<=") or type(check.rhs) not in (float, int)
               or not 0 <= check.rhs <= 1 for check in r3):
            raise LabError("季度 Holm 的 R3 条件须把原始 p 值与 0 到 1 的上限比较")
        if any(not re.fullmatch(r"[A-Za-z0-9_.@-]+", name) or name.startswith(HOLM_PREFIX)
               or study.private and HIDDEN_WHEN_PRIVATE in name for name in names):
            raise LabError("季度 Holm 需要可公开的原始 p 值指标；p.holm.* 留给系统生成的校正值")
    return names


def required_metrics(study: Study) -> tuple[str, ...]:
    """第二份计算至少要给出的指标。"""
    return CORE_METRICS[_custom_settings(study)["output"] if study.custom else "nav"]


# ---------------------------------------------------------------- 检查
@dataclass
class CheckReport:
    problems: list[str] = field(default_factory=list)
    not_done: list[str] = field(default_factory=list)
    reminders: list[str] = field(default_factory=list)               # 不挡流程，但要让人看见
    doctor: dict[str, list[dict]] = field(default_factory=dict)      # 表名 → 体检项
    definition: tuple[tuple[Check, ...], float] | None = None
    market_clock: dict[str, str | int] | None = None
    decision_dates: dict[str, str | None] | None = None

    def text(self) -> str:
        """只有通过与否、第一个不一致的日期和要改的地方；不含任何收益、净值或信号次数。"""
        lines = [f"✗ {p}" for p in self.problems] or ["通过：没有发现必须先改的问题"]
        lines += [f"提醒 {x}" for x in self.reminders]
        lines += [f"提醒 [{table}] {i['id']}：{i['note']}（{i['n']} 处" + (f"，例如 {'、'.join(i['samples'])}" if i["samples"] else "") + "）"
                  for table, items in self.doctor.items() for i in items if i["level"] == "warn"]
        return "\n".join(lines + [f"没查 {x}" for x in self.not_done])


def _tables_in(folder: Path) -> dict[str, pd.DataFrame]:
    """自带脚本的研究没有 parse，这里只挑能直接认出是价格表的输入做体检。"""
    out = {}
    for path in sorted(folder.iterdir()):
        try:
            table = pd.read_parquet(path) if path.suffix == ".parquet" else pd.read_csv(path) if path.name.endswith((".csv", ".csv.gz")) else None
        except Exception:  # noqa: BLE001  原始文件格式五花八门，读不了就当不是价格表
            continue
        if table is not None and {"date", "close"} <= set(table.columns) and len(table):
            out[path.name] = table
    return out


def _doctor(study: Study, tables: Mapping[str, pd.DataFrame], panel=None) -> dict[str, list[dict]]:
    lock, data = inputs.read_lock(study.dir), study.meta["data"]
    grades = [e["survivorship"] for e in lock.values() if e["stored"] == "factor-data"]
    tz, hour = MARKET_CLOCK.get(study.meta["market"], (None, None))
    limit = data.get("limit")
    if limit is not None and (isinstance(limit, bool) or not isinstance(limit, (int, float)) or not 0 < limit < 1):
        raise LabError(f"study.json 的 data.limit 是单日涨跌幅上限，填小数，例如 0.1；各板不同就填最大的；没有涨跌停写 null。收到 {limit!r}")
    spec = doctor.CheckSpec(
        survivorship=data.get("survivorship") or (max(grades) if grades else ""), strategy_basis=data.get("strategy_basis", ""),
        benchmark_basis=data.get("benchmark_basis", ""), limit=limit, tz=tz,
        close_time=None if hour is None else pd.Timedelta(hour, unit="h"))
    try:
        waivers = doctor.parse_waivers(study.plan.read_text(encoding="utf-8"))
    except ValueError as e:
        raise LabError(f"{study.plan.name} 的豁免写错了：{e}") from e

    def fetched(names):
        return min((lock[n]["fetched_at"] for n in names if n in lock), default=None, key=pd.Timestamp)

    reports = {}
    for name, table in tables.items():
        if {"date", "close"} <= set(table.columns) and len(table):
            reports[name] = doctor.diagnose(table, spec.replace(fetched_at=fetched([name] if name in lock else lock)))
    if panel is not None:
        if spec.strategy_basis and panel.meta.basis != spec.strategy_basis:
            raise LabError(f"study.json 写策略用 {spec.strategy_basis} 口径，build_panel 写 {panel.meta.basis}；改成一致")
        reports["面板收盘价"] = doctor.diagnose(doctor.long_prices(panel.close), spec.replace(
            tz=panel.meta.tz, close_time=panel.meta.close_time, fetched_at=fetched(panel.meta.sources or lock)))
    if not reports:
        reports["申报信息"] = doctor.diagnose(None, spec)
    return {name: [asdict(i) for i in r.waive(waivers).items] for name, r in reports.items()}


def check(study: Study, kernel: Kernel) -> CheckReport:
    """冻结前后都能跑。不输出、不落盘任何收益。"""
    with study_lock(study) as restored:
        frozen = read_freeze(study) if (study.dir / "FREEZE.json").exists() else None
        changed, added = changed_files(study, frozen["protected"]) if frozen is not None else ([], [])
        # 检查待修订的工作区时仍要校验新定义。原版本只按已冻结的门槛检查。
        out = _check(study, kernel, frozen if not changed else None)
        if restored:
            out.reminders.insert(0, "上次复算中途被终止，已把当时藏起来的结果搬回研究目录；要继续就重跑 replicate")
        out.reminders += unfrozen_note(added)
        return out


def unfrozen_note(names: Sequence[str]) -> list[str]:
    if not names:
        return []
    return [f"这些文件不在冻结记录里，改了也不会被发现：{'、'.join(Path(n).name for n in names)}。计算要用到就提交它们再跑 amend --reason；用不到可以不管"]


def _check(study: Study, kernel: Kernel, frozen: Mapping[str, Any] | None = None) -> CheckReport:
    out = CheckReport()
    if not study.plan.is_file() or not study.entry.is_file():
        out.problems.append(f"缺 {study.plan.name} 或 {study.entry.name}；照 new 生成的样子补上")
        return out
    for path in (study.plan, study.entry):
        if PLACEHOLDER.search(path.read_text(encoding="utf-8")):
            out.problems.append(f"{path.name} 里还有「待填」没写完")
    if inputs.uses_factor_data(study.dir) and study.plan.name != "PREREG.md":
        out.problems.append("用了 factor-data 行情，预注册文件要叫 PREREG.md；改文件名，并改 study.json 的 plan")
    if not inputs.read_lock(study.dir):
        out.problems.append("还没锁定任何输入；用 lock 命令逐个锁定数据文件")
        return out
    out.problems += inputs.direct_reads(study.dir)
    out.problems += import_closure(study.entry, study.lab.root).problems
    out.problems += hygiene(study)
    try:
        if not study.custom:
            # _definition 会导入研究模块。先静态检查，避免执行含有已知前视操作的解析代码。
            from .lookahead import check_parse_source

            parse_problems, _ = check_parse_source(study.entry, study.lab.root)
            if parse_problems:
                out.problems.extend(parse_problems)
                return out
        with inputs.linked_inputs(study.dir) as folder:
            out.definition = _definition(study, frozen)
            _p_value_metrics(study, out.definition[0], frozen)
            if study.custom:
                out.doctor = _doctor(study, _tables_in(folder))
                out.not_done.append("前视检查：未做（自带脚本的研究没有统一的决策入口可供重放）")
            else:
                _check_labkit(study, kernel, folder, out)
    except LabError as e:
        out.problems.append(str(e))
    except Exception as e:  # noqa: BLE001  研究代码自己的错：报出位置，不带数据内容
        out.problems.append(f"{study.entry.name} 跑不起来：{_error_place(study, e)}")
    for table, items in out.doctor.items():
        out.problems += [f"体检 [{table}] {i['id']}：{i['note']}" + (f"，例如 {'、'.join(i['samples'])}" if i["samples"] else "")
                         for i in items if i["level"] == "fail"]
        out.not_done += [f"体检 [{table}] {i['id']}：{i['note']}" for i in items if i["level"] == "skip"]
    return out


def _error_place(study: Study, e: Exception) -> str:
    frame, place = e.__traceback__, ""
    while frame:
        path = Path(frame.tb_frame.f_code.co_filename)
        if path.is_relative_to(study.dir):
            place = f"{path.name} 第 {frame.tb_lineno} 行，"
        frame = frame.tb_next
    return f"{place}{type(e).__name__}：{str(e)[:200]}"


def _market_clock(panel) -> dict[str, str | int]:
    from .align import _cutoffs

    _cutoffs(panel.calendar, panel.meta.close_time)
    return {"tz": panel.meta.tz, "close_time_ns": panel.meta.close_time.value}


def _check_plan_decision(plan: Path, expected: str | None) -> None:
    """只认独立的日期声明，不从旧方案的自由文本或首次成交日期推断决策日。"""
    # Markdown 加粗标签、行内代码日期和有序列表同样是独立声明，不能因为排版跳过核对。
    text = re.sub(r"(\*\*|__|`)([^\n]+?)\1", r"\2", plan.read_text(encoding="utf-8"))
    text = re.sub(r"([*_])首次决策日\1", "首次决策日", text)
    declared = re.findall(r"^[ \t]*(?:(?:[-*+]|\d+[.)])[ \t]+)?首次决策日[ \t]*[：:](.*)$", text, re.M)
    # 表格中只认首列字段和紧邻的日期列，忽略备注列及正文中提到的决策日。
    declared.extend(re.findall(r"^[ \t]*\|?[ \t]*首次决策日[ \t]*\|([^|\n]*)", text, re.M))
    if not declared:
        return
    if len(declared) != 1:
        raise Refused(f"{plan.name} 中首次决策日重复，请只保留一行")
    day = declared[0].strip()
    try:
        if date.fromisoformat(day).isoformat() != day:
            raise ValueError
    except ValueError:
        raise Refused(f"{plan.name} 的首次决策日请单独写成 YYYY-MM-DD 的真实日期") from None
    if day != expected:
        raise Refused(f"{plan.name} 的首次决策日为 {day}，与 expected_first_decision（{expected or '未声明'}）不一致")


def _check_labkit(study: Study, kernel: Kernel, folder: Path, out: CheckReport) -> None:
    spec = load_spec(study.entry)
    _check_plan_decision(study.plan, spec.expected_first_decision)
    paths = {name: folder / name for name in inputs.read_lock(study.dir)}
    raw = spec.parse(paths.copy())
    # 研究代码可能原地填补、平移或删除列。体检与各次截断都必须从 parse 原表开始。
    panel = spec.build_panel({name: table.copy() for name, table in raw.items()})
    out.market_clock = _market_clock(panel)
    out.doctor = _doctor(study, raw, panel)
    hindsight = [n for n, f in panel.features.items() if f.hindsight]
    if hindsight:
        out.problems.append(f"特征 {hindsight} 标了 hindsight（事后才知道），新研究不能用；换成当时可知的数据")
    del panel
    if spec.extra is not None:
        out.not_done.append("前视重放未覆盖 extra 的事后指标和 rerun 的目标生成过程。若用于模拟交易，须另核对每个决策日可知的信息。")
    source_problems = [f"{path.name}：{problem}" for path in import_closure(study.entry, study.lab.root).files
                       for problem in kernel.check_strategy_source(path)]
    if source_problems:
        out.problems.extend(source_problems)
        return
    report = kernel.check_study(study.entry, raw, parse_paths=paths)
    out.decision_dates = getattr(report, "decision_dates", None)
    out.reminders += getattr(report, "notes", ())
    if report.status == "lookahead":
        out.problems.append(f"前视：改动某天之后的数据，之前的结果跟着变；第一个不一致的日期 {report.first_bad_date}（{report.what} {report.name}）。"
                            "检查可知时间、标准化和滚动窗口有没有用到未来")
    elif report.status != "pass":
        out.problems.append(f"结果不确定：同样的数据跑两遍不同，第一个不一致的日期 {report.first_bad_date}。随机数改用 view.rng()")


# ---------------------------------------------------------------- 登记
def _review(study: Study) -> registry.ConflictReview:
    m = study.meta
    return registry.ConflictReview(m.get("not_variant_of", ()), m.get("exception", ()), m.get("reason", ""))


def register(study: Study) -> str:
    """取正式编号并写进登记簿，同步 study.json 与预注册里的编号。"""
    m = study.meta
    with study_lock(study):
        frozen = (study.dir / "FREEZE.json").exists()
        day = date.today().isoformat()
        entry = registry.Entry(study.dir.name, study.plan.name, day, m["title"], m["market"],
                               m["method"], m["data_note"], m["confirm"], m["explore"],
                               seen_data=m.get("seen_data", True))
        id = registry.register(study.lab, entry, frozen=frozen, review=_review(study))
        if id != m["id"] or not m["registered"]:
            text = study.plan.read_text(encoding="utf-8")
            write_atomic(study.plan, re.sub(r"(登记编号：)L-\d+", rf"\g<1>{id}", text, count=1))
            write_json(study.dir / "study.json", {**m, "id": id, "registered": True})
    return id


def foreign_ledger_lines(study: Study) -> int:
    """登记簿里别的会话还没提交的改动行数：一起提交前要让用户知道。"""
    diff = git(study.lab.root, "diff", "HEAD", "-U0", "--", registry.LEDGER)
    return sum(1 for x in diff.splitlines() if re.match(r"[+-](?![+-]{2} )", x) and f"]({study.dir.name}/" not in x)


# ---------------------------------------------------------------- 冻结
def _uncommitted(study: Study, names: Sequence[str]) -> list[str]:
    root = study.lab.root
    changed = tracked_names(study, "status", "--porcelain", "-uall", "-z", "--", *names)
    out = []
    for name in names:
        if (root / name).is_symlink():
            out.append(f"{Path(name).name} 是链接，git 只存了它指向哪里，没有存正文；换成真文件")
        elif git(root, "cat-file", "-e", f"HEAD:{name}", check=False) is None:
            out.append(f"{Path(name).name} 没有提交")
        elif any(x[3:] == name for x in changed):
            out.append(f"{Path(name).name} 提交后又改过")
    return out


def read_freeze(study: Study) -> dict:
    path = study.dir / "FREEZE.json"
    if not path.exists():
        raise NotFrozen("还没冻结；先跑 freeze，再提交 FREEZE.json")
    return _read_json(path)


def _match_ledger(study: Study) -> None:
    """市场、方法、候选数要与登记那一行相同：登记成探索的，不能冻结前改成确认。"""
    row, m = registry.own_row(study.lab, study.dir.name), study.meta
    if row is None:
        raise NotFrozen("登记簿里没有这项研究的行；先跑 register")
    mine = {"编号": m["id"], "市场": m["market"], "方法": m["method"], "确认": str(m["confirm"]), "探索": str(m["explore"])}
    differ = [f"{k} 登记的是 {row.get(k, '（没写）')}，study.json 是 {v}" for k, v in mine.items() if row.get(k) != v]
    if m["confirm"] and (row.get("已用数据") != "否") != m.get("seen_data", True):
        differ.append("登记簿的已用数据标记与 study.json 的 seen_data 不同")
    if differ:
        raise Refused("study.json 与登记簿对不上：" + "；".join(differ) + "。把 study.json 改回登记时的样子；要改成别的性质或方法，就另立一项研究")


def _inspect(study: Study, kernel: Kernel, revisions: list[dict], first_commit: str | None = None) -> dict:
    """要求与登记相符、已提交、检查通过，返回待写入的冻结记录。"""
    _match_ledger(study)
    protected, recorded, _ = protected_files(study)
    public = [f"{study.rel}/inputs/{n}" for n, e in inputs.read_lock(study.dir).items() if e["stored"] == "inputs"]
    dirty = _uncommitted(study, [*protected, *public])
    if dirty:
        raise NotFrozen("；".join(dirty) + f"。先提交：git add {study.rel} && git commit，再冻结")
    if first_commit is None:
        if registry.own_row(study.lab, study.dir.name, committed=True) != registry.own_row(study.lab, study.dir.name):
            raise Refused("本项登记簿记录尚未提交，请先提交研究目录和对应登记行")
        if _historical_confirmation(study):
            registry.check_rollover(study.lab, study.dir.name, allow_over_quota="quota" in _review(study).exception)
    report = _check(study, kernel)
    if report.problems:
        raise Refused("检查没过，不能冻结：\n" + report.text())
    assert report.definition is not None
    checks, tol = report.definition
    definition = {"checks": [asdict(check) for check in checks], "replicate_tol": tol,
                  "p_value_metrics": list(_p_value_metrics(study, checks))}
    if report.market_clock is not None:
        definition["market_clock"] = report.market_clock
    if report.decision_dates is not None:
        definition["decision_dates"] = report.decision_dates
    if study.meta["kind"] == "confirm":
        nav = not study.custom or _custom_settings(study)["output"] == "nav"
        definition["replication"] = replication.contract(checks, nav=nav)
    head = git(study.lab.root, "rev-parse", "HEAD").strip()
    return {"schema": 2, "id": study.id, "frozen_at": _now(), "commit": head, "first_commit": first_commit or head,
            "protected": protected, "recorded": recorded, "revisions": revisions, "versions": _versions(),
            "definition": definition,
            "check": {"not_done": report.not_done, "doctor": report.doctor, "reminders": report.reminders}}


def prereg_commit(study: Study) -> str:
    """最初那次冻结时的提交，也就是预注册所在的提交；修订不改变它。"""
    record = read_freeze(study)
    return record.get("first_commit", record["commit"])


def _results_in(study: Study) -> list[str]:
    """目录里看着像结果的文件。"""
    found = {p.relative_to(study.dir).as_posix() for g in RESULT_GLOBS for p in study.dir.glob(g)}
    for path in study.dir.rglob("*"):
        at = path.relative_to(study.dir)
        if at.parts[0] != "inputs" and re.search(r"\.(json|csv)(\.gz)?$", at.name.lower()) and \
                RESULT_WORDS & set(re.split(r"[^a-z]+", at.name.lower())):
            found.add(at.as_posix())
    return sorted(found)


def freeze(study: Study, kernel: Kernel) -> dict:
    with study_lock(study):
        if (study.dir / "FREEZE.json").exists():
            raise FrozenViolation("已经冻结过；要改动请用 amend 并写明理由")
        if not study.meta["registered"]:
            raise NotFrozen("还没有正式编号；先跑 register")
        results = _results_in(study)
        if results:
            raise NotFrozen(f"目录里已有结果 {results}，看过结果再冻结等于没冻结；移走它们，并在 {study.plan.name} 第 6 节写明算过什么。"
                            "其实是输入数据的，用 lock 锁定，它会放到 inputs/")
        record = _inspect(study, kernel, [])
        write_json(study.dir / "FREEZE.json", record)
        return record


def _require_frozen(study: Study) -> dict:
    record = read_freeze(study)
    name = f"{study.rel}/FREEZE.json"
    if _uncommitted(study, [name]):
        raise NotFrozen(f"FREEZE.json 还没提交，或提交后又改过；先提交：git add {name} && git commit")
    changed, record["unfrozen"] = changed_files(study, record["protected"])
    if changed:
        raise NotFrozen("冻结之后这些文件变了：\n  " + "\n  ".join(changed) + "\n改回去；确实要改就提交改动，再跑 amend --reason")
    return record


def amend(study: Study, kernel: Kernel, *, reason: str) -> Path:
    """冻结后改了代码：写 CLARIFY-n.md 并重新冻结。旧结果留在 runs/，判定书会列出这次改动。"""
    if len(reason.strip()) < 4:
        raise Refused("修订要写理由：--reason \"哪里错了、怎么改的\"")
    with study_lock(study):
        record = read_freeze(study)
        changed, new = changed_files(study, record["protected"])
        changed += [f"{Path(x).name}（新增）" for x in new]
        if not changed:
            raise LabError("受保护的文件没有变化，不用修订；先改代码并提交，再跑 amend")
        used = [int(m.group(1)) for p in study.dir.glob("CLARIFY-*.md") if (m := re.fullmatch(r"CLARIFY-(\d+)\.md", p.name))]
        n = 1 + max([*used, *(r["n"] for r in record["revisions"])], default=0)
        done, cut = _seen_runs(study)
        revision = {"n": n, "at": _now(), "reason": reason.strip(), "changed": changed, "results_seen": bool(done), "runs_before": done}
        sealed = _inspect(study, kernel, [*record["revisions"], revision], prereg_commit(study))
        path = study.dir / f"CLARIFY-{n}.md"
        seen = f"已经有结果（第 {'、'.join(map(str, done))} 次运行），这次改动可能受结果影响" if done else "还没有算过结果"
        seen += f"；第 {'、'.join(map(str, cut))} 次运行中途被终止，没有留下结果" if cut else ""
        # 先写说明再写冻结记录：反过来的话，中断后说明再也补不上
        write_atomic(path, f"# 第 {n} 次修订（{study.id}）\n\n- 时间：{revision['at']}\n- 理由：{revision['reason']}\n"
                           f"- 当时：{seen}\n- 变动的文件：\n" + "".join(f"  - {c}\n" for c in changed))
        write_json(study.dir / "FREEZE.json", sealed)
        return path


# ---------------------------------------------------------------- 运行
def _runs(study: Study) -> list[dict]:
    """运行流水。每次运行先记一行 started，结束再记一行 ok 或 failed。"""
    path, out = study.dir / "runs.jsonl", []
    for i, line in enumerate(path.read_text(encoding="utf-8").splitlines() if path.exists() else [], 1):
        try:
            out += [json.loads(line)] if line.strip() else []
        except json.JSONDecodeError as e:
            raise LabError(f"runs.jsonl 第 {i} 行读不出来，多半是上次写到一半被中断；打开它删掉这一行再跑（用 git diff 可以看出是哪次留下的）") from e
    return out


def _log(study: Study, entry: Mapping[str, Any]) -> None:
    with open(study.dir / "runs.jsonl", "a", encoding="utf-8") as f:
        f.write(json.dumps(entry, sort_keys=True) + "\n")


def _written(study: Study) -> set[int]:
    """runs/ 下已经写出结果的次数，不管流水里记没记上。"""
    return {int(p.parent.name) for p in study.dir.glob("runs/*/results.json") if p.parent.name.isdigit()}


def _seen_runs(study: Study) -> tuple[list[int], list[int]]:
    """（有结果的运行，开始了却没有下文的运行）。"""
    by_status: dict[str, set[int]] = {}
    for r in _runs(study):
        by_status.setdefault(r["status"], set()).add(r["n"])
    done = by_status.get("ok", set()) | _written(study)
    return sorted(done), sorted(by_status.get("started", set()) - done - by_status.get("failed", set()))


def _series_dir(study: Study, n: int) -> Path:
    return study.dir / ("local/runs" if study.private else "runs") / str(n)


@dataclass
class Outcome:
    metrics: dict[str, float | None]
    missing: dict[str, str]
    tables: dict[str, pd.DataFrame]            # 文件名 → 表；含逐日数据，去向由许可决定
    seed: int = 0
    flags: tuple[str, ...] = ()
    notes: tuple[str, ...] = ()


@dataclass(frozen=True)
class _Context:
    panel: Any
    config: Any
    main: Result
    bench: Result
    metrics: Mapping[str, float | None]
    spec: StudySpec
    kernel: Kernel

    def rerun(self, targets, *, start=None, end=None, cost_scale=1.0) -> Result:
        cfg = self.config if cost_scale == 1.0 else dataclasses.replace(self.config, costs=self.config.costs.scaled(cost_scale))
        return self.kernel.run_targets(targets, self.panel, cfg, start=start or self.spec.start, end=end or self.spec.end)


def _run_labkit(study: Study, kernel: Kernel, folder: Path, frozen: dict) -> Outcome:
    from .lookahead import check_first_decision, decision_dates

    spec = load_spec(study.entry)
    panel = spec.build_panel(spec.parse({name: folder / name for name in inputs.read_lock(study.dir)}))
    cfg = spec.config(panel)
    main = kernel.run(spec.strategy(), panel, cfg, start=spec.start, end=spec.end)
    decisions = dict(zip(main.decisions["decided_on"], main.decisions["target"]))
    check_first_decision(decisions, spec.expected_first_decision)
    # 旧冻结没有基线日期，仍按其已有声明检查。新冻结同时防止调用和目标相互替代。
    definition = frozen.get("definition", {})
    if "decision_dates" in definition:
        expected = definition["decision_dates"]
        actual = decision_dates(decisions)
        if not isinstance(expected, dict) or expected.keys() != actual.keys():
            raise Refused("冻结记录缺少完整的首次决策日期")
        for name, label in (("first_call", "首次调用"), ("first_target", "首次目标")):
            if expected[name] != actual[name]:
                raise Refused(f"{label}日期与冻结重放不符，预期 {expected[name] or '无'}，实际 {actual[name] or '无'}")
    bench = kernel.run_targets(spec.benchmark(panel), panel, cfg, start=spec.start, end=spec.end)
    rep = kernel.robust_report(spec, panel, main, bench, cfg, run=kernel.run, run_targets=kernel.run_targets, seed=cfg.seed)
    metrics, missing = dict(rep.metrics), dict(rep.missing)
    if spec.extra:
        got = spec.extra(_Context(panel, cfg, main, bench, dict(metrics), spec, kernel))
        if not isinstance(got, Mapping):
            raise LabError(f"extra 要返回 {{指标名: 数值}}，收到 {type(got).__name__}")
        bad = [k for k in got if not str(k).startswith("e.")]
        if bad:
            raise LabError(f"extra 返回的名字要以 e. 开头：{bad}")
        metrics |= got
    tables = {"nav.csv": pd.DataFrame({"nav": main.nav, "bench_nav": bench.nav}).rename_axis("date").reset_index(),
              "trades-ledger.csv": main.ledger, "decisions.csv": main.decisions}
    if rep.series:
        tables["variants.csv"] = pd.DataFrame(rep.series).rename_axis("date").reset_index()
    return Outcome(metrics, missing, tables, cfg.seed, tuple(main.flags), tuple(rep.notes))


def _script(study: Study, script: Path, *args: Path, cwd: Path) -> None:
    """用同一个解释器跑研究自带的脚本。"""
    path = str(Path(__file__).resolve().parents[1])
    done = subprocess.run([sys.executable, str(script), *map(str, args)], cwd=cwd, capture_output=True, text=True,
                          env={**os.environ, **inputs.market_env(), "PYTHONPATH": path,
                               "PYTHONHASHSEED": "0", "PYTHONDONTWRITEBYTECODE": "1"})
    if done.returncode:
        tail = "\n".join(done.stderr.strip().splitlines()[-6:]).replace(str(study.dir), study.dir.name).replace(str(Path.home()), "~")
        raise LabError(f"{script.name} 没跑完（退出码 {done.returncode}）：\n{tail or '没有报错输出，可能被中断'}")


def _read_output(path: Path, columns: tuple[str, ...], dates: tuple[str, ...]) -> pd.DataFrame:
    if not path.exists():
        raise LabError(f"run.py 没写出 {path.name}；它要含列 {'、'.join(columns)}")
    table = pd.read_csv(path)
    missing = [c for c in columns if c not in table]
    if missing or table.empty:
        raise LabError(f"{path.name} 是空的或缺列 {missing}；要含 {'、'.join(columns)}")
    for c in dates:
        table[c] = to_days(table[c], f"{path.name} 的 {c} 列")
    if table[list(columns)].isna().any().any():
        raise LabError(f"{path.name} 有空值；补上，或去掉这些行并在预注册写明")
    return table


def _run_custom(study: Study, folder: Path, p_value_metrics: Sequence[str] = ()) -> Outcome:
    settings = _custom_settings(study)
    kind = settings["output"]
    metrics, missing, tables, notes = {}, {}, {}, []
    with tempfile.TemporaryDirectory(prefix="labkit-out-") as tmp:
        out = Path(tmp)
        _script(study, study.entry, folder, out, cwd=out)
        p_output = out / "p-values.json"
        p_values = _read_json(p_output) if p_output.is_file() else {}
        if not isinstance(p_values, dict) or set(p_values) - set(p_value_metrics):
            raise LabError("p-values.json 只允许输出预注册声明的原始 p 值指标")
        for variant in (None, "cost2x", "late"):
            name = f"{kind}-{variant}.csv" if variant else f"{kind}.csv"
            suffix = f"@{variant}" if variant else ""
            if variant and not (out / name).exists():
                keys = [k for k in metrics if "@" not in k]
                metrics |= {k + suffix: None for k in keys}
                missing |= {k + suffix: f"run.py 没有输出 {name}" for k in keys}
                continue
            if kind == "trades":
                table = _read_output(out / name, ("entry_date", "exit_date", "asset", "net_ret"), ("entry_date", "exit_date"))
            else:
                table = _read_output(out / name, ("date", "nav", "bench_nav"), ("date",))
            validate_variant_window(kind, variant or "main", tables.get(f"{kind}.csv", table), table)
            if kind == "trades":
                got, lacking = _trade_metrics(table, segments=variant is None)
                if variant == "late":
                    notes.append("晚一期逐笔表没有信号编号，须人工核对延后成交与原信号是否一一对应。")
            else:
                got, lacking = _nav_metrics(table, settings["basis"], segments=variant is None)
            metrics |= {k + suffix: v for k, v in got.items()}
            missing |= {k + suffix: v for k, v in lacking.items()}
            tables[name] = table
        if any(value is not None and not _valid_p(value) for value in p_values.values()):
            raise LabError("p-values.json 的原始 p 值必须是 0 到 1 的有限数或 null")
        if metrics.keys() & p_values.keys():
            raise LabError("p-values.json 中的指标名与已有运行指标重复")
        metrics.update(p_values)
    if kind == "trades":
        notes.append("逐笔输出没有净值，最坏回撤（含 2008 年段）算不了")
    return Outcome(metrics, missing, tables, notes=tuple(notes))


def _nav_metrics(table: pd.DataFrame, basis: Basis, *, segments: bool) -> tuple[dict, dict]:
    from . import metrics as M
    from . import robust

    table = table.set_index("date")
    if basis.excess_over == "cash" and "cash" not in table:
        raise LabError("basis.excess_over 写了 cash，nav.csv 就要有 cash 列（当日现金收益）；没有就改成 zero")
    cash = table["cash"] if basis.excess_over == "cash" else None
    s, b = table["nav"], table["bench_nav"]
    try:
        rep = robust.RobustReport(dict(M.compare(s, b, basis, cash)))
        if segments:                                     # 与 labkit 引擎的研究用同一套切段
            mid = len(s) // 2
            rep.add("half1", s.iloc[:mid + 1], b.iloc[:mid + 1], basis, cash)
            rep.add("half2", s.iloc[mid:], b.iloc[mid:], basis, cash)
            for name, start, end in [(f"from{y}", pd.Timestamp(y, 1, 1), None) for y in (2015, 2020, 2023)] + [("gfc", *robust.GFC)]:
                found = robust.segment(s, s.index, start, end)
                if isinstance(found, str):
                    rep.lack([f"{k}@{name}" for k in robust.COMPARE_KEYS], found)
                else:
                    rep.add(name, s[found[0]:found[1]], b[found[0]:found[1]], basis, cash)
            robust.drop_best_year(rep, s, b, basis, cash)
    except ValueError as e:
        raise LabError(f"净值有问题：{e}") from e
    return rep.metrics, rep.missing


def _trade_metrics(table: pd.DataFrame, *, segments: bool) -> tuple[dict, dict]:
    """描述统计按笔计。t 值和自助检验先按进场日平均，避免把同一天的交易当成独立样本。"""
    from . import inference
    from .robust import GFC

    if (table["exit_date"] < table["entry_date"]).any():
        raise LabError("trades 里有出场早于进场的行；核对日期")
    table = table.sort_values(["entry_date", "asset", "exit_date"], kind="stable")
    r = table["net_ret"].astype(float)
    out = {"e.n": len(r), "e.mean": float(r.mean()), "e.median": float(r.median()), "e.win_rate": float((r > 0).mean()),
           "e.worst": float(r.min())}
    missing: dict[str, str] = {}
    daily = r.groupby(table["entry_date"].to_numpy()).mean()
    out["e.days"] = len(daily)
    days = daily.index.to_numpy()
    overlap = int((np.searchsorted(days, table["exit_date"].to_numpy(), "right") - np.searchsorted(days, table["entry_date"].to_numpy(), "right")).max())
    if len(daily) >= 10:
        lag = min(overlap, len(daily) // 3)              # 持有期重叠多少个进场日，就按多少阶自相关修正
        boot = inference.block_bootstrap(daily.to_numpy(), np.mean, lag + 1, BOOTSTRAP_DRAWS, np.random.default_rng(0))
        out["e.t"] = inference.newey_west_t(daily.to_numpy(), lag)
        out["e.p"] = inference.bootstrap_pvalue(boot, float(daily.mean()), null=0.0, side="greater")
    else:
        out |= {"e.t": None, "e.p": None}
        missing |= {k: f"只有 {len(daily)} 个进场日，不够做检验" for k in ("e.t", "e.p")}
    if segments:
        when, mid = table["entry_date"], table["entry_date"].iloc[len(table) // 2]
        year = r.groupby(when.dt.year).sum()
        cuts = {"half1": when < mid, "half2": when >= mid, "drop_best_year": when.dt.year != year.idxmax(),
                "gfc": (when >= GFC[0]) & (when <= GFC[1]), **{f"from{y}": when >= pd.Timestamp(y, 1, 1) for y in (2015, 2020, 2023)}}
        for name, keep in cuts.items():
            out[f"e.n@{name}"] = int(keep.sum())
            out[f"e.mean@{name}"] = float(r[keep].mean()) if keep.any() else None
            if not keep.any():
                missing[f"e.mean@{name}"] = "这一段没有交易"
        out["drop_best_year.year"] = int(year.idxmax())
    return out, missing


def _clean(metrics: Mapping[str, Any], missing: dict[str, str]) -> dict[str, float | None]:
    out = {}
    for name, value in metrics.items():
        if value is not None and not isinstance(value, (int, float, np.number, np.bool_)):
            raise LabError(f"指标 {name} 是 {type(value).__name__}，不是一个数；一个名字只放一个数，要存一串就拆开取汇总")
        if value is not None and not math.isfinite(value):
            value, missing[name] = None, missing.get(name, "算出来不是有限的数")
        out[name] = None if value is None else int(value) if isinstance(value, int) or type(value).__name__.startswith("int") else float(value)
    return out


def _versions() -> dict[str, str]:
    from importlib.metadata import version

    return {"python": sys.version.split()[0], **{p: version(p) for p in ("numpy", "pandas", "scipy", "statsmodels", "pyarrow")}}


def run(study: Study, kernel: Kernel) -> dict:
    """跑主计算与稳健性变体，返回这次运行的记录。"""
    with study_lock(study):
        frozen = _require_frozen(study)
        history = _runs(study)
        n = 1 + max([*(r["n"] for r in history), *_written(study)], default=0)
        started, clock = _now(), datetime.now()
        log = {"n": n, "at": started, "commit": git(study.lab.root, "rev-parse", "HEAD").strip(),
               "freeze": sha256_file(study.dir / "FREEZE.json"), "status": "failed"}
        _log(study, {**log, "status": "started"})        # 先记再算：结果写好、记账之前被杀也看得出来
        try:
            with inputs.linked_inputs(study.dir) as folder:
                if study.custom:
                    names = _p_value_metrics(study, _definition(study, frozen)[0], frozen)
                    got = _run_custom(study, folder, names)
                else:
                    got = _run_labkit(study, kernel, folder, frozen)
            private_metrics = {}
            metrics = _clean(got.metrics, got.missing)
            if study.private:
                private_metrics = {k: v for k, v in metrics.items() if HIDDEN_WHEN_PRIVATE in k}
                metrics = {k: v for k, v in metrics.items() if k not in private_metrics}
                many = crowded(metrics)
                if many:
                    raise Refused(f"指标 {many}，看着是逐期数值；输入许可不允许转发，结果没有写出。"
                                  "extra 只返回多年汇总数；若本来就是汇总数，名字别用连续编号。改完提交再跑 amend")
            target, series = study.dir / "runs" / str(n), _series_dir(study, n)
            write_json(target / "results.json", {"metrics": metrics})
            series.mkdir(parents=True, exist_ok=True)
            for name, table in got.tables.items():
                table.to_csv(series / name, index=False)
            if private_metrics:
                write_json(series / "private-metrics.json", {"metrics": private_metrics})
            _, recorded, _ = protected_files(study)
            # 复算和判定必须对应当次实际写出的表，尤其是含首次目标日期的决策表。
            artifacts = [*got.tables]
            if private_metrics:
                artifacts.append("private-metrics.json")
            success = {**log, "status": "ok", "results_sha256": sha256_file(target / "results.json"),
                       "replication_log": True, "series_sha256": {name: sha256_file(series / name) for name in artifacts}}
            write_json(target / "run-meta.json", {
                **success, "started_at": started, "seconds": round((datetime.now() - clock).total_seconds(), 1), "versions": _versions(),
                "seed": got.seed, "flags": list(got.flags), "notes": list(got.notes), "missing": got.missing,
                "private_metrics": sorted(private_metrics), "inputs": {k: e["sha256"] for k, e in inputs.read_lock(study.dir).items()},
                "protected": frozen["protected"], "recorded": recorded,
                "unfrozen": frozen["unfrozen"],
                "kernel_changed": sorted(k for k in recorded if recorded[k] != frozen["recorded"].get(k))})
            log = success
        finally:
            _log(study, log)
        _require_clean(study)
        same = [r for r in history if r["status"] == "ok" and r["freeze"] == log["freeze"]]
        last = same[-1] if same else None
        old = study.dir / f"runs/{last['n']}/run-meta.json" if last else None
        before = _read_json(old)["recorded"] if old and old.exists() else frozen["recorded"]
        return {**log, "previous": last and last["n"], "identical": bool(last) and last["results_sha256"] == log["results_sha256"],
                "kernel_changed": sorted(k for k in recorded if recorded[k] != before.get(k)), "unfrozen": frozen["unfrozen"]}


def _require_clean(study: Study) -> None:
    problems = hygiene(study)
    if problems:
        raise Refused("结果已写好，但有不该入库的内容，先处理再提交：\n  " + "\n  ".join(problems))


def _series_manifest(record: dict, run_meta: dict, meta: dict, private: bool) -> dict[str, str] | None:
    """本项判定与同批 Holm 共用。旧版无清单返回空字典，清单损坏返回 None。"""
    if not isinstance(run_meta, dict):
        return None
    if "series_sha256" not in record and "series_sha256" not in run_meta:
        return {}
    series = record.get("series_sha256")
    if not isinstance(series, dict) or series != run_meta.get("series_sha256"):
        return None
    if meta["engine"] == "custom":
        kind = meta["custom"]["output"]
        if kind not in ("nav", "trades"):
            return None
        required = {f"{kind}.csv"}
        optional = {f"{kind}-cost2x.csv", f"{kind}-late.csv"}
    else:
        required = {"nav.csv", "decisions.csv", "trades-ledger.csv"}
        optional = {"variants.csv"}
    if private:
        optional.add("private-metrics.json")
    if not required <= series.keys() <= required | optional:
        return None
    if any(not isinstance(sha, str) or not re.fullmatch(r"[a-f0-9]{64}", sha) for sha in series.values()):
        return None
    return series


def _latest_run(study: Study, *, check_series: bool = True) -> tuple[int, dict]:
    """当前冻结版本下最近一次成功的运行。"""
    freeze_sha = sha256_file(study.dir / "FREEZE.json")
    ok = [r for r in _runs(study) if r["status"] == "ok" and r["freeze"] == freeze_sha]
    if not ok:
        raise Refused("当前冻结版本还没有成功的运行；先跑 run")
    n = ok[-1]["n"]
    path = study.dir / f"runs/{n}/results.json"
    if not path.exists() or sha256_file(path) != ok[-1]["results_sha256"]:
        raise FrozenViolation(f"runs/{n}/results.json 被改过或不见了；用 git 找回，或重新 run 一次")
    if not check_series:  # 换机时用原始快照重算公开汇总，不依赖本机私有产物。
        return n, ok[-1]
    meta_path = path.with_name("run-meta.json")
    run_meta = _read_json(meta_path) if meta_path.is_file() else {}
    series = _series_manifest(ok[-1], run_meta, study.meta, study.private)
    if series is None:
        raise FrozenViolation(f"第 {n} 次运行的时序清单不完整或与运行记录不一致，请恢复原件或重新 run")
    for filename, digest in series.items():
        source = _series_dir(study, n) / filename
        if not source.is_file() or sha256_file(source) != digest:
            raise FrozenViolation(f"第 {n} 次运行的 {filename} 被改过或缺失，请恢复本机原件或重新 run")
    return n, ok[-1]


def recompute(study: Study, kernel: Kernel) -> tuple[int, list[str]]:
    """换电脑时用：重算最近一次成功的运行，只比不写。返回（比了几个数，对不上的指标名）。"""
    with study_lock(study):
        n, _ = _latest_run(study, check_series=False)
        old = _read_json(study.dir / f"runs/{n}/results.json")["metrics"]
        with inputs.linked_inputs(study.dir) as folder:
            if study.custom:
                frozen = read_freeze(study)
                names = _p_value_metrics(study, _definition(study, frozen)[0], frozen)
                got = _run_custom(study, folder, names)
            else:
                got = _run_labkit(study, kernel, folder, read_freeze(study))
        mine = _clean(got.metrics, got.missing)

    def same(a, b):
        return a is b is None or None not in (a, b) and math.isclose(a, b, rel_tol=RECOMPUTE_TOL, abs_tol=1e-12)

    return len(old), sorted(k for k, v in old.items() if not same(mine.get(k), v))


def _all_metrics(study: Study, n: int) -> tuple[dict[str, float | None], set[str]]:
    """（全部指标，其中只存本机的名字）。"""
    metrics = _read_json(study.dir / f"runs/{n}/results.json")["metrics"]
    meta = _read_json(study.dir / f"runs/{n}/run-meta.json")
    hidden = set(meta["private_metrics"])
    if hidden:
        path = _series_dir(study, n) / "private-metrics.json"
        if not path.exists():
            raise LabError(f"本机没有 {path.relative_to(study.dir)}（受许可限制不入库）；在这台机器上重新 run 一次")
        metrics |= _read_json(path)["metrics"]
    return metrics, hidden


# ---------------------------------------------------------------- 复算
def _stash(study: Study) -> Path:
    """藏结果的目录放在各 worktree 共用的 git 目录里，名字带上本目录路径的哈希：别的 worktree 的结果不能搬到这里来。"""
    here = hashlib.sha256(str(study.dir).encode()).hexdigest()[:12]
    return registry.lock_path(study.lab, f"study-{study.dir.name}-{here}").with_suffix(".hidden")


def _unhide(study: Study) -> bool:
    stash = _stash(study)
    if not stash.exists():
        return False
    for item in sorted(stash.iterdir()):
        target = study.dir / item.name
        if target.exists():
            raise LabError(f"复算期间研究目录里多出了 {item.name}，原来的结果还在 {stash.name}（git 公共目录下）；先移走多出的那份再重跑")
        shutil.move(item, target)
    stash.rmdir()
    return True


@contextmanager
def _hidden_results(study: Study) -> Iterator[None]:
    """把主结果移到研究目录之外。进程被强杀时由下一条命令的 study_lock 搬回。"""
    stash = _stash(study)
    stash.mkdir()
    try:
        for name in RESULT_FILES:
            if (study.dir / name).exists():
                shutil.move(study.dir / name, stash / name)
        yield
    finally:
        _unhide(study)


def _independent(study: Study, script: Path) -> None:
    """第二份计算不得碰主实现、内核和主结果，否则同一个错会出现两次。

    行情库不许直读（锁箱靠 load_prices 挡），所以引用了行情库的研究可以只借这一个函数取数。
    """
    market = inputs.uses_factor_data(study.dir)
    closure = import_closure(script, study.lab.root, ignore=PRICE_READER if market else None)
    main = set(import_closure(study.entry, study.lab.root).files)
    problems = list(closure.problems)
    problems += [f"导入了主实现的 {p.name}" for p in closure.files if p in main]
    problems += [f"导入了 {m}" + ("；读行情只许写 from labkit.inputs import load_prices" if market else "") for m in KERNEL if m in closure.external]
    allowed = set(sys.stdlib_module_names) - {"subprocess", "runpy"} | {"numpy", "pandas", "scipy", *KERNEL}
    problems += [f"用了 {m}，只许标准库（不含 subprocess、runpy）、numpy、pandas、scipy" for m in sorted(closure.external - allowed)]
    forbidden = (study.entry.name, study.entry.stem if not study.custom else study.entry.name, "results.json", "runs.jsonl", "verdict.json")
    for path in closure.files:
        problems += [f"{path.name} 里提到了 {w}" for w in dict.fromkeys(forbidden) if any(w in s for s in closure.strings[path])]
        if any(re.search(r"\.git(?!\w)", s) for s in closure.strings[path]):
            problems.append(f"{path.name} 里提到了 .git，主结果可能从那里读到")
        problems += [f"{path.name} 用了 {x}，不许运行别的程序" for x in sorted(closure.shell[path])]
    if problems:
        raise Refused("replicate.py 不够独立：\n  " + "\n  ".join(problems) + "\n照预注册重新写一遍，不要借用主实现")


def replicate(study: Study) -> dict:
    """跑第二份计算并逐项比较，结果写进 runs/<n>/replicate.json。"""
    script = study.dir / "replicate.py"
    with study_lock(study):
        frozen = _require_frozen(study)
        n, record = _latest_run(study)
        if not script.is_file():
            raise LabError("缺 replicate.py；照模板写第二份独立计算")
        _independent(study, script)
        main, hidden = _all_metrics(study, n)
        nav_path = _series_dir(study, n) / "nav.csv"
        main_nav = pd.read_csv(nav_path, parse_dates=["date"]).set_index("date") if nav_path.exists() else None
        attempt = 1 + sum(r["n"] == n and r["status"] == "replicating" for r in _runs(study))
        log = {"n": n, "freeze": record["freeze"], "at": _now(), "attempt": attempt}
        _log(study, {**log, "status": "replicating"})
        used = hashes(_replica_files(study), study.lab.root)
        with inputs.linked_inputs(study.dir) as folder, tempfile.TemporaryDirectory(prefix="labkit-replica-") as tmp:
            checks, tol = _definition(study, frozen)
            out = Path(tmp) / "replica.json"
            with _hidden_results(study):
                _script(study, script, folder, out, cwd=Path(tmp))
            second = _read_replica(out)
            second_nav = _read_output(Path(tmp) / "nav.csv", ("date", "nav"), ("date",)).set_index("date") \
                if (Path(tmp) / "nav.csv").exists() else None

        unknown = sorted(set(second) - set(main))
        lacking = [k for k in required_metrics(study) if k not in second]
        if unknown or lacking:
            raise LabError("replicate.py 的输出对不上名字：" + (f"主结果里没有 {unknown}；" if unknown else "")
                           + (f"还缺 {'、'.join(lacking)}" if lacking else ""))
        compared, bad = {}, []
        for name, value in second.items():
            a = main[name]
            same_gap = a is None and value is None
            diff = 0.0 if same_gap else None if a is None or value is None or not math.isfinite(value) else abs(a - value)
            shown = (None, None) if name in hidden else (a, value if value is None or math.isfinite(value) else None)
            compared[name] = {"main": shown[0], "second": shown[1], "diff": diff}
            if diff is None or diff > tol:
                bad.append((math.inf if diff is None else diff, f"{name} 差 {'算不出' if diff is None else format(diff, '.6g')}"
                            + ("" if name in hidden else f"（主 {a}，复算 {value}）")))
        nav, nav_bad = compare_nav(main_nav, second_nav, tol, study.dir / f"local/runs/{n}/replicate-diff.csv")
        extra, gate_bad = replication.compare_gates(main, second, checks, tol, quarterly=_historical_confirmation(study))
        bad.extend(nav_bad)
        bad.extend(gate_bad)
        numbers = [c["diff"] for c in compared.values() if c["diff"] is not None] + ([nav["max_diff"]] if nav else [])
        numbers.extend(d for d in extra["derived_diff"].values() if d is not None)
        result = {"ok": not bad, "at": _now(), "attempt": attempt, "tol": tol, "max_diff": max(numbers, default=None),
                  "compared": compared, "nav": nav, "derived_diff": extra["derived_diff"],
                  "replicate_files": used, "results_sha256": record["results_sha256"]}
        result["coverage"] = replication.coverage(frozen, checks, result)
        path = study.dir / f"runs/{n}/replicate.json"
        write_json(path, result)
        if bad:
            bad.sort(key=lambda x: x[0], reverse=True)
            raise ReplicationMismatch(f"两份计算对不上（允许差 {tol:g}），不能判定：\n  " + "\n  ".join(t for _, t in bad)
                                      + "\n先查清哪一份错：主实现有错走 amend；复算有错，把差异和预注册原文交回写它的人改")
        _log(study, {**log, "status": "replicated", "at": result["at"], "replicate_sha256": sha256_file(path)})
        return {"n": n, **result}


def _replica_files(study: Study) -> set[Path]:
    """复算用到的文件：replicate.py、它导入的，以及代码里提到名字的研究目录内文件。"""
    closure = import_closure(study.dir / "replicate.py", study.lab.root)
    said = [s for texts in closure.strings.values() for s in texts]
    others = [p for p in study.dir.rglob("*") if p.is_file() and p.name not in FLOW_FILES
              and p.relative_to(study.dir).parts[0] not in {*FLOW_DIRS, "inputs"}]
    return {*closure.files, *(p for p in others if any(p.name in s for s in said))}


def _replica_changed(study: Study, replica: Mapping[str, Any]) -> list[str]:
    """复算之后又改过的文件。"""
    script = study.dir / "replicate.py"
    if not script.is_file():
        return [script.name]
    now = hashes(_replica_files(study), study.lab.root)
    then = replica.get("replicate_files") or {f"{study.rel}/replicate.py": replica.get("replicate_sha256")}  # 旧记录只有脚本自己
    return [Path(n).name for n in sorted(now.keys() | then.keys()) if now.get(n) != then.get(n)]


def _read_replica(path: Path) -> dict[str, float | None]:
    if not path.exists():
        raise LabError("replicate.py 没有写出结果；它要把一个 {指标名: 数值} 写到第二个参数给的路径")
    data = _read_json(path, "replicate.py 的输出")
    if not isinstance(data, dict) or any(isinstance(v, bool) or not isinstance(v, (int, float, type(None))) for v in data.values()):
        raise LabError("replicate.py 的输出要是平铺的 {指标名: 数值}")
    return data


# ---------------------------------------------------------------- 判定
def _fmt(name: str, value: float | None) -> str:
    if value is None:
        return "缺"
    if name.startswith(HOLM_PREFIX):
        return f"{value:.4g}"
    parts = name.split("@")[0].split(".")                  # 研究自带的指标可以在后面再写一段，例如 e.cagr_pp.from2001
    if any(p.endswith("_pp") for p in parts):
        return f"{round(value, 2) + 0.0:+.2f} 个百分点"     # + 0.0 去掉负零
    if any(p.endswith(("cagr", "maxdd")) or p in ("vol", "mean", "median", "win_rate", "worst") for p in parts):
        return f"{round(100 * value, 2) + 0.0:.2f}%"
    return f"{value:.4g}"


def _not_done(study: Study, frozen: dict, meta: dict, replica: dict, results: Sequence[CheckResult]) -> list[str]:
    out = list(frozen["check"]["not_done"])
    reasons: dict[str, list[str]] = {}
    for name, why in meta["missing"].items():
        reasons.setdefault(why, []).append(name)
    out += [f"{'、'.join(names[:4])}{' 等 ' + str(len(names)) + ' 项' if len(names) > 4 else ''}：{why}" for why, names in reasons.items()]
    gate_names = {x for r in results for x in (r.check.lhs, r.check.rhs) if isinstance(x, str)}
    covered = set(replica["compared"]) | set(replica.get("derived_diff", {}))
    covered |= {HOLM_PREFIX + name for name in replica["compared"]}
    alone = sorted(gate_names - covered)
    if alone:
        out.append(f"第二份计算没有覆盖这些门槛用到的数：{'、'.join(alone)}")
    if not study.custom or _custom_settings(study)["output"] == "nav":
        if replica["nav"] is None:
            out.append("第二份计算没有给逐日净值，只比了汇总数")
        elif "bench_nav" not in replica["nav"].get("columns", []):
            out.append("逐日只比了策略净值，未核对基准净值")
    return out + [f"程序查不出：{x}" for x in BLIND_SPOTS]


def _replica_evidence(path: Path) -> dict | None:
    try:
        raw = path.read_bytes()
        replica = json.loads(raw)
    except FileNotFoundError:
        return None
    except ValueError as e:
        raise Refused("复算记录读不出来；请重新运行 replicate") from e
    if not isinstance(replica, dict):
        raise Refused("复算记录读不出来；请重新运行 replicate")
    return {**replica, "evidence_sha256": hashlib.sha256(raw).hexdigest()}


def _checked_replica(study: Study, n: int, record: dict, frozen: dict) -> dict:
    replica = _replica_evidence(study.dir / f"runs/{n}/replicate.json")
    if not replica or replica.get("results_sha256") != record["results_sha256"]:
        raise Refused("最近一次运行还没有复算；先跑 replicate")
    changed = _replica_changed(study, replica)
    if changed:
        raise Refused(f"复算之后 {'、'.join(changed)} 又改过；重新跑 replicate")
    if replica.get("ok") is not True:
        raise Refused("第二份计算与主结果对不上，复算没过就不能判定；先查清差异，再跑 replicate")
    _, tol = _definition(study, frozen)
    if not valid_tolerance(replica.get("tol")) or replica["tol"] != tol:
        raise Refused("复算容差与冻结记录不一致，请重新复算")
    replication.audit_record(record, replica["evidence_sha256"], _runs(study))
    if not set(required_metrics(study)) <= set(replica.get("compared", {})):
        raise Refused("复算记录不含必要汇总指标，请重新复算")
    return replica


def _valid_p(value: Any) -> bool:
    return type(value) in (float, int) and 0 <= value <= 1


def _public_replica_p(raw: bytes, record: dict, replica: dict, names: tuple[str, ...], tol: float) -> dict[str, tuple[float, float]]:
    """只取与本次主结果一致、且满足冻结容差的独立复算值。"""
    if hashlib.sha256(raw).hexdigest() != record["results_sha256"]:
        raise FrozenViolation("计算结果与运行记录的哈希不一致")
    if not valid_tolerance(tol) or not valid_tolerance(replica.get("tol")) or replica["tol"] != tol:
        raise Refused("复算容差与冻结记录不一致，请重新复算")
    metrics = json.loads(raw)["metrics"]
    found = {}
    for name in names:
        primary, comparison = metrics.get(name), replica["compared"].get(name, {})
        second = comparison.get("second")
        if (_valid_p(primary) and _valid_p(second) and comparison.get("main") == primary
                and abs(primary - second) <= tol):
            found[name] = (float(primary), float(second))
    return found


def _committed_replica_matches(lab: Lab, revision: str, folder: str, meta: dict, replica: dict) -> bool:
    """从同一提交重建复算文件集合，复算后新加入的可选输入也能被发现。只解析文件，不执行脚本。"""
    files = replica.get("replicate_files") or {}
    if f"{folder}/replicate.py" not in files:
        return False
    tree = git(lab.root, "ls-tree", "-r", "-z", "--name-only", revision, "--", folder, *sorted(files))
    with tempfile.TemporaryDirectory(prefix="labkit-peer-") as tmp:
        root = Path(tmp).resolve()
        for name in filter(None, tree.split("\0")):
            rel = Path(name)
            if rel.is_relative_to(folder) and rel.relative_to(folder).parts[0] in {*FLOW_DIRS, "inputs"}:
                continue
            path = root / rel
            path.parent.mkdir(parents=True, exist_ok=True)
            if name in files or path.suffix == ".py":
                raw = registry.committed_bytes(lab, revision, name)
                if raw is None:
                    return False
                path.write_bytes(raw)
            else:
                path.touch()  # 未登记的文件只需要名字，若被脚本引用会触发新增依赖检查。
        return not _replica_changed(Study(Lab(root), root / folder, meta), replica)


def _committed_holm_source(lab: Lab, member: registry.Confirmation, revision: str) -> tuple[tuple[str, ...], dict[str, tuple[float, float]], dict]:
    """从同一个 Git 版本读取同批研究。主结果未提交或复算尚未完成时，该项仍然占位。"""
    folder = f"docs/research/{member.folder}"

    def read(name: str) -> bytes:
        data = registry.committed_bytes(lab, revision, name)
        if data is None:
            raise FileNotFoundError(name)
        return data

    def matches(files: dict[str, str]) -> bool:
        for name, digest in files.items():
            data = registry.committed_bytes(lab, revision, name)
            if data is None or hashlib.sha256(data).hexdigest() != digest:
                return False
        return True

    meta = json.loads(read(f"{folder}/study.json"))
    if (meta["id"] != member.id or meta["market"] != member.market or meta["confirm"] != member.count
            or meta["kind"] != "confirm" or not meta.get("seen_data", True)):
        return (), {}, {}
    freeze_raw = read(f"{folder}/FREEZE.json")
    frozen = json.loads(freeze_raw)
    if frozen.get("schema", 1) < 2 or not matches(frozen["protected"]):
        return (), {}, {}
    digest = hashlib.sha256(freeze_raw).hexdigest()
    definition = frozen["definition"]
    names = tuple(definition["p_value_metrics"])
    lines = read(f"{folder}/runs.jsonl").splitlines()
    runs = [json.loads(line) for line in lines if line.strip()]
    record = next((r for r in reversed(runs) if r["status"] == "ok" and r["freeze"] == digest), None)
    if not record or len(names) != member.count:
        return names, {}, {}
    run = f"{folder}/runs/{record['n']}"
    evidence = read(f"{run}/replicate.json")
    replica = json.loads(evidence)
    replication.audit_record(record, hashlib.sha256(evidence).hexdigest(), runs)
    if (replica.get("ok") is not True or replica.get("results_sha256") != record["results_sha256"]
            or not _committed_replica_matches(lab, revision, folder, meta, replica)):
        return names, {}, {}
    run_meta_raw = registry.committed_bytes(lab, revision, f"{run}/run-meta.json")
    run_meta = json.loads(run_meta_raw) if run_meta_raw is not None else {}
    locked = json.loads(read(f"{folder}/{inputs.LOCK_NAME}"))["inputs"]
    private = any(entry["redistributable"] is not True for entry in locked.values())
    series = _series_manifest(record, run_meta, meta, private)
    if series is None:
        return names, {}, {}
    # 私有序列按输入许可只留本机，公开序列须与同次提交的运行清单相符。
    if not private and not matches({f"{run}/{name}": sha for name, sha in series.items()}):
        return names, {}, {}
    values = _public_replica_p(read(f"{run}/results.json"), record, replica, names, definition["replicate_tol"])
    return names, values, {"run": record["n"], "freeze": digest, "results_sha256": record["results_sha256"],
                           "replicate_sha256": hashlib.sha256(evidence).hexdigest()}


def _peer_holm_source(lab: Lab, member: registry.Confirmation, revision: str) -> tuple[tuple[str, ...], dict[str, tuple[float, float]], dict]:
    if member.legacy:
        return (), {}, {}
    # 已持有本研究的锁，不阻塞等待其他研究，以免两份 judge 互相等待。
    with registry.file_lock(registry.lock_path(lab, f"study-{member.folder}"),
                            busy=f"{member.id} 正在处理，等它结束后再运行 judge"):
        try:
            return _committed_holm_source(lab, member, revision)
        except (FileNotFoundError, FrozenViolation, Refused):
            return (), {}, {}
        except (ValueError, KeyError, TypeError, AttributeError) as exc:
            raise Refused(f"{member.id} 已提交的复算记录格式异常，请核对并重新提交") from exc


def _quarterly_holm(study: Study, frozen: dict, checks: Sequence[Check], n: int, record: dict, replica: dict) -> dict | None:
    if not _historical_confirmation(study):
        return None
    names = _p_value_metrics(study, checks, frozen)
    if not names:
        return None
    from .inference import holm

    revision = git(study.lab.root, "rev-parse", "HEAD").strip()
    members = registry.confirmation_family(study.lab, study.dir.name, revision=revision)
    own = next((row for row in members if row.folder == study.dir.name), None)
    if own is None or own.id != study.id or own.count != study.meta["confirm"] or own.market != study.meta["market"]:
        raise Refused("当前研究的确认登记与冻结记录不一致，请核对登记簿")
    candidates = []
    for member in members:
        if member == own:
            declared = names
            raw = (study.dir / f"runs/{n}/results.json").read_bytes()
            values = _public_replica_p(raw, record, replica, names, _definition(study, frozen)[1])
            source = {"run": n, "freeze": record["freeze"], "results_sha256": record["results_sha256"],
                      "replicate_sha256": replica["evidence_sha256"]}
        else:
            declared, values, source = _peer_holm_source(study.lab, member, revision)
        for index in range(member.count):
            name = declared[index] if index < len(declared) else None
            primary, second = values.get(name, (None, None))
            candidates.append({"id": member.id, "candidate": index + 1, "metric": name,
                               "raw_p": primary, "replica_raw_p": second, **source})
    # 复算值即使只差最后一位也可能改变排序或越过门槛，独立排序并校正整批两次。
    for source_name, output in (("raw_p", "adjusted_p"), ("replica_raw_p", "replica_adjusted_p")):
        upper = holm([row[source_name] if row[source_name] is not None else 1.0 for row in candidates])
        for row, value in zip(candidates, upper):
            row[output] = float(value) if row[source_name] is not None else None
    return {"market": own.market, "quarter": own.quarter, "closes_on": own.closes_on.isoformat(),
            "open": date.today() < own.closes_on, "candidates": candidates}


def pending_holm_check(result: CheckResult) -> bool:
    return result.check.lhs.startswith(HOLM_PREFIX) and result.note.startswith("季度校正暂定")


def provisional_holm(verdict: Verdict) -> bool:
    return any(pending_holm_check(result) for result in verdict.results)


def judge(study: Study, kernel: Kernel) -> Verdict:
    """按冻结的门槛出等级，写 verdict.json 与 RESULTS.md。没有手填结论的入口。"""
    with study_lock(study):
        frozen = _require_frozen(study)
        n, record = _latest_run(study)
        replica = _checked_replica(study, n, record, frozen)
        checks, _ = _definition(study, frozen)
        metrics, hidden = _all_metrics(study, n)
        coverage = replication.coverage(frozen, checks, replica)
        batch = _quarterly_holm(study, frozen, checks, n, record, replica)
        if batch is not None:
            checks = tuple(dataclasses.replace(check, lhs=HOLM_PREFIX + check.lhs) if _r3(check) else check for check in checks)
            metrics.update({HOLM_PREFIX + row["metric"]: None if batch["open"] else row["adjusted_p"]
                            for row in batch["candidates"] if row["id"] == study.id and row["metric"]})
        verdict = kernel.judge(metrics, checks, exploratory=study.meta["kind"] == "explore", seen_data=study.meta.get("seen_data", True))
        if batch is not None and not batch["open"]:
            from . import gates
            second = {HOLM_PREFIX + row["metric"]: row["replica_adjusted_p"]
                      for row in batch["candidates"] if row["id"] == study.id and row["metric"]}
            for r in verdict.results:
                if r.check.lhs in second and gates.evaluate(r.check, second).passed != r.passed:
                    raise ReplicationMismatch(f"季度 Holm 校正后 {r.check.id} 两份计算的门槛判定不一致，请核对复算")
        replication.enforce_coverage(coverage, verdict.grade)
        if batch is not None and batch["open"]:
            results = tuple(
                dataclasses.replace(r, note=f"季度校正暂定，{batch['closes_on']} 后重新判定")
                if r.check.lhs.startswith(HOLM_PREFIX) else r for r in verdict.results)
            notes = tuple(f"{r.check.id} {'待定' if pending_holm_check(r) else '未过'}：{r.check.label}"
                          + (f"（{r.note}）" if r.note else "") for r in results if not r.passed)
            verdict = dataclasses.replace(verdict, results=results, notes=notes)
        meta = _read_json(study.dir / f"runs/{n}/run-meta.json")
        not_done = _not_done(study, frozen, meta, replica, verdict.results)
        rows = []
        for r in verdict.results:
            secret = r.check.lhs in hidden or r.check.rhs in hidden
            rows.append({**asdict(r.check), "value": None if secret else r.value, "threshold": None if secret else r.threshold,
                         "passed": r.passed, "note": "数值受许可限制，只存本机" if secret else r.note})
        result = {
            "schema": 1, "id": study.id, "grade": verdict.grade, "exploratory": verdict.exploratory, "at": _now(), "run": n,
            "results_sha256": record["results_sha256"], "replicate_max_diff": replica["max_diff"], "results": rows,
            "replication": coverage, "replicate_sha256": replica["evidence_sha256"],
            "notes": list(verdict.notes), "revisions": frozen["revisions"], "not_done": not_done}
        if batch is not None:
            result["quarterly_holm"] = batch
            result["provisional"] = provisional_holm(verdict)
        write_json(study.dir / "verdict.json", result)
        _write_results(study, verdict, rows, metrics, hidden, meta, replica, frozen, not_done, n, batch)
        _require_clean(study)
        return verdict


GRADE_MEANING = {
    "历史通过": "这段以前没看过的历史数据上全部过线。还不是样本外确认，下一步是前推记录。",
    "历史未证伪": "在已经看过的历史数据上全部过线，只能说没被推翻，不算证明有效。",
    "部分成立": "主门槛过了，但有稳健性条件没过，按没通过处理。",
    "不通过": "主门槛没过。冷却期内不换参数再试。",
    "样本不足": "次数太少，判断不了，不解释收益。",
    "线索": "探索项最高只到这里，不能据此采用；要用就另立一项确认研究。",
}
BEGIN, END = "<!-- labkit:begin 这一段由 judge 生成，重跑会覆盖 -->", "<!-- labkit:end -->"


def _write_results(study, verdict, rows, metrics, hidden, meta, replica, frozen, not_done, n, batch) -> None:
    def cell(name):
        return "只存本机" if name in hidden else _fmt(name, metrics.get(name))

    trades = "e.n" in metrics and "s.cagr" not in metrics
    label = "暂定等级" if provisional_holm(verdict) else "等级"
    lines = [BEGIN, f"# {study.meta['title']}（{study.id}）", "", f"**{label}：{verdict.grade}。** {GRADE_MEANING[verdict.grade]}", "",
             f"第 {n} 次运行；预注册见 {study.plan.name}。", "", "## 门槛", "", "| 条件 | 数值 | 要求 | 结果 | 不过的话算 |", "|---|---|---|---|---|"]
    for r in rows:
        need = f"{r['op']} " + (cell(r["rhs"]) + f"（{r['rhs']}）" if isinstance(r["rhs"], str) else _fmt(r["lhs"], r["rhs"]))
        status = "待定" if r["note"].startswith("季度校正暂定") else "过" if r["passed"] else "未过"
        lines.append(f"| {r['label']} | {cell(r['lhs'])} | {need} | {status}{'；' + r['note'] if r['note'] else ''} | {r['on_fail']} |")
    if batch is not None:
        candidates = batch["candidates"]
        missing = sum(row["raw_p"] is None for row in candidates)
        lines += ["", "## 季度 Holm 校正", "",
                  f"{registry.MARKETS[batch['market']]} {batch['quarter']} 的 {len(candidates)} 个确认候选中，"
                  f"{missing} 个缺少可核对的原始 p 值，计算时按 1 占位。"]
        if batch["open"]:
            lines.append(f"本季度仍开放。下表为暂定值，自 {batch['closes_on']} 起可重新判定 R3。")
        lines += ["", "| 本研究候选指标 | 原始 p | Holm 校正 p | 复算原始 p | 复算 Holm 校正 p |", "|---|---:|---:|---:|---:|"]
        for row in candidates:
            if row["id"] == study.id:
                values = [_fmt("p", row[key]) for key in ("raw_p", "adjusted_p", "replica_raw_p", "replica_adjusted_p")]
                lines.append("| " + " | ".join([row["metric"] or "未声明", *values]) + " |")
    heads = {"e.n": "笔数", "e.mean": "平均每笔"} if trades else {
        "s.cagr": "策略年化", "b.cagr": "基准年化", "x.cagr_pp": "年化差", "s.maxdd": "策略最大回撤", "x.dd_worse_pp": "回撤加深"}
    lines += ["", "## 稳健性", "", "| 情形 | " + " | ".join(heads.values()) + " |", "|---" * (len(heads) + 1) + "|"]
    for key, label in {"": "全期", **VARIANTS}.items():
        suffix = f"@{key}" if key else ""
        why = next((meta["missing"][k + suffix] for k in heads if k + suffix in meta["missing"]), None)
        year = metrics.get("drop_best_year.year")
        label += f"（{year}）" if key == "drop_best_year" and year else ""
        lines.append(f"| {label} | " + (" | ".join(cell(k + suffix) for k in heads) if not why else f"缺：{why}" + " |" * (len(heads) - 1)) + " |")
    lines += ["", "## 最坏回撤", ""]
    if trades:
        lines.append("- 全期与 2008 年段：逐笔输出没有净值，算不了回撤；最差一笔 " + cell("e.worst") + "。")
    else:
        gfc = meta["missing"].get("s.maxdd@gfc")
        lines += [f"- 全期：策略 {cell('s.maxdd')}，基准 {cell('b.maxdd')}。",
                  "- 2008 年危机（2007-10 至 2009-03）：" + (f"没有这一段，{gfc}。不能当作没有风险。" if gfc or metrics.get("s.maxdd@gfc") is None
                                                       else f"策略 {cell('s.maxdd@gfc')}，基准 {cell('b.maxdd@gfc')}。")]
    nav = replica["nav"]
    scope = "策略与基准" if nav and "bench_nav" in nav.get("columns", ()) else "策略"
    lines += ["", "## 第二份计算（复算）", "",
              f"比了 {len(replica['compared'])} 个数" + (f"和 {nav['days']} 天{scope}逐日净值" if nav else "")
              + f"，最大差 {replica['max_diff']:.3g}，允许 {replica['tol']:g}。", "", "## 修订记录", ""]
    lines += [f"- 第 {r['n']} 次（{r['at'][:10]}）：{r['reason']}。{'当时已经有结果' if r['results_seen'] else '当时还没有结果'}；变动：{'、'.join(r['changed'])}"
              for r in frozen["revisions"]] or ["冻结后没有改过。"]
    if meta.get("unfrozen"):
        lines.append(f"- 运行时目录里有冻结记录之外的文件：{'、'.join(Path(x).name for x in meta['unfrozen'])}")
    if meta["kernel_changed"]:
        lines.append(f"- 冻结之后内核或依赖更新过：{'、'.join(meta['kernel_changed'])}")
    waived = [f"- 体检 [{t}] {i['id']}：{i['note']}" for t, items in frozen["check"]["doctor"].items() for i in items if i["level"] == "warn"]
    waived += [f"- {x}" for x in frozen["check"].get("reminders", ())]
    lines += ["", "## 体检提醒", "", *(waived or ["没有。"]), "", "## 没做的检查", "", *(f"- {x}" for x in not_done)]
    lines += [f"- 说明：{x}" for x in (*meta["notes"], *(f"运行标记 {f}" for f in meta["flags"]))]
    block = "\n".join([*lines, "", END])
    path = study.dir / "RESULTS.md"
    if path.exists():
        text = path.read_text(encoding="utf-8")
        found = re.search(r"<!-- labkit:begin.*?<!-- labkit:end -->", text, flags=re.S)
        text = text[:found.start()] + block + text[found.end():] if found else block + "\n\n" + text
    else:
        text = block + "\n\n## 说明（人写）\n\n- 一句话结论：\n- 为什么会这样：\n- 用之前还要知道什么：\n"
    write_atomic(path, text)


def ledger_conclusion(study: Study, verdict: Verdict) -> str:
    """建议填进登记簿结论一格的文字；用解析器认得的说法。"""
    if provisional_holm(verdict):
        return f"待算（季度 Holm 暂定），见 [报告]({study.dir.name}/RESULTS.md)"
    head = "只作线索" if verdict.grade == "线索" else verdict.grade
    failed = [r.check.label for r in verdict.results if not r.passed]
    return f"{head}：" + (f"未过 {'、'.join(failed[:3])}" + (f"等 {len(failed)} 项" if len(failed) > 3 else "") if failed else "门槛全部过线") \
        + f"，见 [报告]({study.dir.name}/RESULTS.md)"


def next_step(study: Study) -> str:
    """检查通过之后该做什么，由目录里的文件推出。"""
    name = study.dir.name
    if not (study.dir / "FREEZE.json").exists():
        return f"{'freeze' if study.meta['registered'] else 'register'} {name}"
    record = read_freeze(study)
    if changed_files(study, record["protected"])[0]:
        return f"冻结之后改过文件：改回去，或提交改动再跑 amend {name} --reason …"
    if _uncommitted(study, [f"{study.rel}/FREEZE.json"]):
        return f"先提交 {study.rel}/FREEZE.json，再跑 run {name}"
    try:
        n, run_record = _latest_run(study)
    except Refused:
        return f"run {name}"
    except FrozenViolation as e:
        return str(e)
    try:
        replica = _checked_replica(study, n, run_record, record)
    except Refused:
        return f"replicate {name}"
    verdict = study.dir / "verdict.json"
    saved = _read_json(verdict) if verdict.exists() else {}
    if (saved.get("results_sha256") != run_record["results_sha256"] or saved.get("run") != n
            or saved.get("replicate_sha256", replica["evidence_sha256"]) != replica["evidence_sha256"]):
        return f"judge {name}"
    if _historical_confirmation(study):
        checks, _ = _definition(study, record)
        batch = _quarterly_holm(study, record, checks, n, run_record, replica)
        if batch != saved.get("quarterly_holm"):
            return f"季度确认批次已更新，重新运行 judge {name}"
        if batch is not None and batch["open"]:
            return f"季度校正暂定，{batch['closes_on']} 后重新运行 judge {name}"
    return f"已经判定，看 {study.rel}/RESULTS.md；有新数据时跑 forward {name} --data-dir …"


# ---------------------------------------------------------------- 前推
def forward(study: Study, kernel: Kernel, *, data_dir: Path, start: str | None) -> tuple[Any, Any]:
    """用新数据把冻结的策略往前推，再整段核对。data_dir 放与输入锁同名的最新文件。"""
    from .forward import prepare_panel, session_inputs

    if study.custom:
        raise LabError("自带脚本的研究没有统一的决策入口，前推不支持；要前推就把规则写成 study_def.py 另立一项")
    if inputs.uses_factor_data(study.dir):
        raise LabError("第一版前推不支持 factor-data 行情：锁箱之后的数据没有读取通道；换成自己下载并锁定的数据")
    with study_lock(study):
        frozen = _require_frozen(study)
        identity = sha256_file(study.dir / "FREEZE.json")
        paths = {n: Path(data_dir) / n for n in inputs.read_lock(study.dir)}
        absent = [n for n, path in paths.items() if not path.is_file()]
        if absent:
            raise LabError(f"新数据目录里缺 {'、'.join(absent)}；文件名要与输入锁一致")
        spec = load_spec(study.entry)
        folder = study.dir / ("local/forward" if study.private else "forward")
        try:
            clock = frozen.get("definition", {}).get("market_clock")
            if clock is None:  # 旧冻结文件没有单独存时区与收盘时间，从原始输入锁恢复。
                with inputs.linked_inputs(study.dir) as folder_in:
                    clock = _market_clock(spec.build_panel(spec.parse({n: folder_in / n for n in paths})))
            raw = spec.parse(paths)
            panel, now = prepare_panel(spec, raw, pd.Timestamp.now(tz="UTC"), clock)
            cfg = spec.config(panel)
            at = session_inputs(spec, raw, panel, cfg)
            begin = str(pd.Timestamp(start or now).date())

            def audit():
                return kernel.replay_check(folder, spec.strategy(), panel, cfg, freeze_sha256=identity, at=at)

            saved = folder / "state.json"
            previous = None
            if saved.exists():
                first = _read_json(saved)["frozen"]["start"]
                if start and begin != first:
                    raise FrozenViolation(f"这项前推从 {first} 开始，建档后不能改成 {begin}；去掉 --start 就会接着往下写")
                begin = first
                # 先核对旧记录，避免新决策已落盘才发现规则变化。旧数据改价仍按修订报告。
                previous = audit()
                if previous.rule_changes:
                    raise FrozenViolation(f"{previous.rule_changes[0]['date']} 的决策与原记录不符，规则变化，未续写")
                if any(r["what"] == "calendar" for r in previous.revisions):
                    raise FrozenViolation("历史决策日发生变化，请核对交易日历和行情起点，未续写")
            report = kernel.advance(folder, spec.strategy(), panel, cfg, start=begin, now=now, freeze_sha256=identity, at=at)
            if previous is not None and not (report.new_days or report.new_decisions):
                return report, previous
            return report, audit()
        except (ValueError, KeyError, TypeError) as exc:
            raise LabError(f"无法处理前推数据，{_error_place(study, exc)}") from exc
