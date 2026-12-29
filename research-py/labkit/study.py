"""研究流程的状态机：立项 → 检查 → 登记 → 冻结 → 运行 → 复算 → 判定 → 前推。

防疏忽，不防故意。git 一律只读：该提交时只打印命令。
目录里的文件即状态：FREEZE.json 在不在 HEAD、受保护哈希变没变、runs.jsonl 有没有成功的一次。
"""

from __future__ import annotations

import ast
import dataclasses
import functools
import gzip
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

import pandas as pd

from . import doctor, inputs, registry
from .errors import EXIT_REFUSED, FrozenViolation, LabError, NotFrozen, ReplicationMismatch
from .inputs import sha256_file, write_atomic, write_json
from .registry import Lab, git
from .types import Basis, Check, CheckResult, Result, StudySpec, Verdict

TEMPLATES = Path(__file__).parent / "templates"
PLACEHOLDER = re.compile(r"【待填[^】]*】")
KERNEL = ("labkit", "factorlab")
RESULT_FILES = ("runs", "runs.jsonl", "local", "verdict.json", "RESULTS.md")          # 复算期间要藏起来的
RESULT_GLOBS = ("runs", "runs.jsonl", "results*.json", "verdict.json", "RESULTS.md", "nav*.csv", "trades*.csv", "local/*")
CORE_METRICS = {"nav": ("s.cagr", "s.maxdd", "b.cagr", "b.maxdd"), "trades": ("e.n", "e.mean")}
HIDDEN_WHEN_PRIVATE = "@drop_best_year"        # 与全期一减就是最好那年的收益，接近原数据的年度文件
VARIANTS = {"cost2x": "成本翻倍", "late": "晚一期", "drop_best_year": "去掉最好一年", "half1": "前半段", "half2": "后半段",
            "from2015": "2015 年起", "from2020": "2020 年起", "from2023": "2023 年起", "gfc": "2008 年危机（2007-10 至 2009-03）"}
BLIND_SPOTS = ("输入的可知时间是否如实申报（要人工对照输入锁里的出处）", "样本是否漏掉已消失的标的（体检只看申报的等级）",
               "数据商事后有没有改过历史数值", "定规则之前是否已经看过这段数据")
MARKET_CLOCK = {"CN": ("Asia/Shanghai", 15), "HK": ("Asia/Hong_Kong", 16), "US": ("America/New_York", 16)}
BOOTSTRAP_DRAWS = 2000


class Refused(LabError):
    """流程护栏拒绝。"""
    exit_code = EXIT_REFUSED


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


def open_study(lab: Lab, ref: str | Path) -> Study:
    """ref：目录、目录名或登记编号。"""
    folder = next((p for p in (Path(ref), lab.research / str(ref)) if (p / "study.json").is_file()), None)
    if folder is None:
        same = [p.parent for p in lab.research.glob("*/study.json") if json.loads(p.read_text(encoding="utf-8")).get("id") == str(ref)]
        if len(same) != 1:
            raise LabError(f"找不到研究 {Path(ref).name!r}；给出 docs/research 下的目录名，或先用 new 立项")
        folder = same[0]
    folder = folder.resolve()
    try:
        meta = json.loads((folder / "study.json").read_text(encoding="utf-8"))
        missing = {"id", "slug", "title", "market", "method", "kind", "engine", "confirm", "explore", "plan", "data", "registered"} - set(meta)
    except json.JSONDecodeError as e:
        raise LabError(f"study.json 第 {e.lineno} 行不是合法 JSON；多半是少了逗号或引号") from e
    if missing:
        raise LabError(f"study.json 缺字段 {sorted(missing)}；照 new 生成的样子补上")
    if not folder.is_relative_to(lab.root.resolve()):
        raise LabError("研究目录不在这个仓库里；在研究所在的仓库运行")
    return Study(Lab(lab.root.resolve()), folder, meta)


@contextmanager
def study_lock(study: Study) -> Iterator[None]:
    """同一研究同时只跑一条命令；拿到锁后先把上次复算被强行中断时藏起来的结果搬回来。"""
    with registry.file_lock(registry.lock_path(study.lab, f"study-{study.dir.name}"),
                            busy=f"另一条命令正在处理 {study.dir.name}；等它结束再跑"):
        _unhide(study)
        yield


# ---------------------------------------------------------------- 立项
def new(lab: Lab, slug: str, *, title: str, market: str, kind: str, engine: str, method: str, data: str,
        confirm: int | None = None, explore: int | None = None, not_variant_of: Sequence[str] = (),
        exception: Sequence[str] = (), reason: str = "", factor_data: bool = False,
        today: date | None = None) -> tuple[Study, registry.Screening]:
    """查重后生成目录骨架，编号是暂定的；不写登记簿。"""
    today = today or date.today()
    if not re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", slug):
        raise LabError(f"目录名 {slug!r} 只能用小写英文、数字和横线，例如 yearend-consumption")
    if kind not in ("confirm", "explore") or engine not in ("labkit", "custom"):
        raise LabError("kind 只能是 confirm / explore，engine 只能是 labkit / custom")
    confirm = (1 if kind == "confirm" else 0) if confirm is None else confirm
    explore = (0 if kind == "confirm" else 1) if explore is None else explore
    if kind == "explore" and (confirm or explore < 1) or kind == "confirm" and not 1 <= confirm <= registry.MAX_CONFIRM or explore < 0:
        raise LabError(f"候选数不对：探索研究须 0 个确认、至少 1 个探索；确认研究须 1 到 {registry.MAX_CONFIRM} 个确认")
    folder = lab.research / f"{slug}-{today.isoformat()}"
    plan = "PREREG.md" if factor_data else "PLAN.md"          # factorlab 的护栏只认文件名含 PREREG 的预注册
    registry.Entry(folder.name, plan, today.isoformat(), title, market, method, data, confirm, explore).check()
    if folder.exists():
        raise LabError(f"{folder.name} 已存在；换个目录名，或直接在里面继续")

    rows, _ = registry.load(lab)
    screening = registry.screen(rows, title=title, market=market, method=method, confirm=confirm, today=today)
    _refuse_conflicts(screening, not_variant_of, exception, reason)

    id = f"L-{registry.next_number(lab, lab.ledger.read_text(encoding='utf-8')):03d}"
    meta = {"schema": 1, "id": id, "registered": False, "slug": slug, "date": today.isoformat(), "title": title, "market": market,
            "method": method, "kind": kind, "engine": engine, "confirm": confirm, "explore": explore, "plan": plan,
            "data_note": data, "seen_data": True, "not_variant_of": list(not_variant_of), "exception": list(exception),
            "reason": reason, "data": {"survivorship": "", "strategy_basis": "", "benchmark_basis": "", "limit": None}}
    if engine == "custom":
        meta["custom"] = {"output": "trades", "gate": "none", "basis": None, "replicate_tol": 1e-9, "checks": []}
    entry = "run.py" if engine == "custom" else "study_def.py"
    core = CORE_METRICS["trades" if engine == "custom" else "nav"]
    words = {**{k: str(v) for k, v in meta.items()}, "entry": "study.json 的 custom" if engine == "custom" else entry,
             "required": "、".join(core)}
    folder.mkdir(parents=True)
    for template, target in (("PLAN.md", plan), (entry, entry), ("replicate.py", "replicate.py")):
        text = (TEMPLATES / template).read_text(encoding="utf-8")
        write_atomic(folder / target, re.sub(r"\{\{(\w+)\}\}", lambda m: words[m.group(1)], text))
    write_json(folder / "study.json", meta)
    return open_study(lab, folder), screening


def _refuse_conflicts(s: registry.Screening, not_variant_of: Sequence[str], exception: Sequence[str], reason: str) -> None:
    def show(rows):
        return "\n".join(f"  {r['id']}  {r['date']}  {r['market']}  {r['verdict']}  {r['title'][:50]}" for r in rows)

    handled = {*not_variant_of, *exception}
    blocking = [r for r in s.blocking if r["id"] not in exception]
    possible = [r for r in s.possible if r["id"] not in handled]
    if blocking:
        ids = ",".join(r["id"] for r in blocking)
        raise Refused(f"同一市场、同一方法在 {registry.COOLDOWN_DAYS} 天内刚判过不通过：\n{show(blocking)}\n"
                      f"换个想法，或等冷却期过；确实要破例就加 --exception {ids} --reason \"破例理由\"")
    if possible:
        ids = ",".join(r["id"] for r in possible)
        raise Refused(f"下面这些近期不通过的旧研究题目很像，可能冲突：\n{show(possible)}\n"
                      f"读过之后确认不是同一个想法，就加 --not-variant-of {ids} --reason \"区别在哪\"")
    if s.quota_full and "quota" not in exception:
        raise Refused(f"这个市场本季度的确认名额已用 {s.used} 个，上限 {s.quota} 个；只能登记为探索：改成 --kind explore，"
                      "或加 --exception quota --reason \"破例理由\"")
    if handled and not reason.strip():
        raise Refused("用了 --not-variant-of 或 --exception 就要用 --reason 写明理由，会存进 study.json")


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
    if not isinstance(tol, (int, float)) or tol < 0:
        raise LabError("custom.replicate_tol 要写一个不小于 0 的数：第二份计算允许差多少")
    try:
        checks = tuple(Check(**x) for x in c.get("checks", []))
    except TypeError as e:
        raise LabError("custom.checks 每条要有 id、label、lhs、op、rhs，可选 on_fail") from e
    return {"output": c["output"], "gate": gate, "basis": basis, "tol": float(tol), "checks": checks}


def _gate_checks(study: Study, gate: str, extra: Sequence[Check]) -> tuple[Check, ...]:
    from . import gates

    options = study.meta.get("gate_options") or {}
    if gate in ("offense", "defense") and "single_market" not in options:
        raise LabError(f"门槛 {gate} 要在 study.json 加 gate_options，至少写 single_market（单一市场 true，对现行策略 false）；"
                       "defense 还要写 drop_crisis（去掉最大危机后的回撤差指标名）")
    if gate == "objective":
        main = gates.objective_checks()
    elif gate == "offense":
        main = gates.offense_checks(single_market=options["single_market"], placebo=options.get("placebo", "p.shift"))
    elif gate == "defense":
        if not options.get("drop_crisis"):
            raise LabError("defense 门槛要在 gate_options 写 drop_crisis：去掉最大危机后的回撤差指标名，由 extra 算出")
        main = gates.defense_checks(single_market=options["single_market"], placebo=options.get("placebo", "p.shift"),
                                    d3=options.get("d3", "cagr"), drop_crisis=options["drop_crisis"])
    else:
        main = ()
    checks = (*main, *extra)
    if not checks:
        raise LabError("没有任何门槛；选一个 gate，或至少写一条 checks，否则判不出等级")
    ids = [c.id for c in checks]
    if len(ids) != len(set(ids)):
        raise LabError(f"门槛编号重复：{sorted({i for i in ids if ids.count(i) > 1})}；改名")
    return checks


def _definition(study: Study) -> tuple[tuple[Check, ...], float]:
    """（全部门槛，复算阈值）。"""
    if study.custom:
        c = _custom_settings(study)
        return _gate_checks(study, c["gate"], c["checks"]), c["tol"]
    spec = load_spec(study.entry)
    return _gate_checks(study, spec.gate, spec.checks), spec.replicate_tol


def required_metrics(study: Study) -> tuple[str, ...]:
    """第二份计算至少要给出的指标。"""
    return CORE_METRICS[_custom_settings(study)["output"] if study.custom else "nav"]


# ---------------------------------------------------------------- 导入闭包与受保护哈希
@dataclass
class Closure:
    files: list[Path] = field(default_factory=list)      # 仓库内、内核以外
    kernel: list[Path] = field(default_factory=list)     # labkit / factorlab
    external: set[str] = field(default_factory=set)      # 其余顶层模块名（含标准库）
    strings: dict[Path, set[str]] = field(default_factory=dict)      # 代码里的字符串字面量，不含文档字符串
    problems: list[str] = field(default_factory=list)


def _resolve(base: Path, parts: Sequence[str]) -> list[Path] | None:
    """模块名 → 沿途要执行的文件；找不到返回 None。"""
    files, here = [], base
    for part in parts:
        if (here / f"{part}.py").is_file():
            return [*files, here / f"{part}.py"]
        here = here / part
        if not here.is_dir():
            return None
        if (here / "__init__.py").is_file():
            files.append(here / "__init__.py")
    return files if files or any(here.glob("*.py")) else None


@functools.lru_cache(maxsize=512)
def _parsed(path: Path, mtime_ns: int) -> tuple[list, set[str]]:
    """（导入清单，代码里的字符串）。内核文件每条命令要走好几遍，所以按修改时间缓存。"""
    tree = ast.parse(path.read_text(encoding="utf-8"), filename=path.name)
    docs = {id(n.value) for n in ast.walk(tree) if isinstance(n, ast.Expr)}
    return list(_imports(tree)), {n.value for n in ast.walk(tree)
                                  if isinstance(n, ast.Constant) and isinstance(n.value, str) and id(n) not in docs}


def _imports(tree: ast.AST) -> Iterator[tuple[int, int, str, tuple[str, ...]]]:
    """（行号，相对层级，模块名，from 导入的名字）。模块名为空串且层级 0 表示动态导入、读不出名字。"""
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for a in node.names:
                yield node.lineno, 0, a.name, ()
        elif isinstance(node, ast.ImportFrom):
            yield node.lineno, node.level, node.module or "", tuple(a.name for a in node.names)
        elif isinstance(node, ast.Call):
            name = node.func.attr if isinstance(node.func, ast.Attribute) else getattr(node.func, "id", "")
            if name in ("import_module", "__import__"):
                arg = node.args[0] if node.args else None
                literal = arg.value if isinstance(arg, ast.Constant) and isinstance(arg.value, str) else ""
                yield node.lineno, len(literal) - len(literal.lstrip(".")), literal.lstrip("."), ()
            elif name in ("exec", "run_path", "run_module", "spec_from_file_location"):
                found = [c.value for c in ast.walk(node) if isinstance(c, ast.Constant) and isinstance(c.value, str) and c.value.endswith(".py")]
                yield node.lineno, 0, f"file:{found[0]}" if found else "", ()


def import_closure(entry: Path, root: Path) -> Closure:
    """从 entry 出发，递归列出会执行到的仓库内文件。解析不出来的导入记为问题，不静默漏掉。"""
    out, todo, seen = Closure(), [entry.resolve()], set()
    root, home = root.resolve(), entry.resolve().parent
    package_root = Path(__file__).resolve().parents[1]
    while todo:
        path = todo.pop()
        if path in seen:
            continue
        seen.add(path)
        in_kernel = any(path.is_relative_to(package_root / k) for k in KERNEL)
        (out.kernel if in_kernel else out.files).append(path)
        found_imports, out.strings[path] = _parsed(path, path.stat().st_mtime_ns)
        for line, level, module, names in found_imports:
            where = f"{path.name}:{line}"
            if module.startswith("file:"):
                target = next((p for p in (path.parent / module[5:], root / module[5:]) if p.is_file()), None)
                if target:
                    todo.append(target.resolve())
                elif not in_kernel:
                    out.problems.append(f"{where} 按路径加载的 {module[5:]} 找不到，没法算进冻结哈希；写成相对本文件或仓库根的路径")
                continue
            if not module and not level:
                if not in_kernel:
                    out.problems.append(f"{where} 动态导入的名字不是写死的，没法算进冻结哈希；改成普通 import")
                continue
            parts = module.split(".") if module else []
            if level:
                bases = [path.parents[level - 1]]
            elif parts[0] in KERNEL:
                bases = [package_root]
            else:
                bases = [home, path.parent, root / "research-py", root]
            top_is_std = not level and parts and parts[0] in sys.stdlib_module_names
            found = None
            for base in bases[:1] if top_is_std else bases:          # 标准库只会被入口同目录的同名文件盖住
                found = _resolve(base, parts) if parts else [p for p in [base / "__init__.py"] if p.is_file()]
                if found is None:
                    continue
                for name in names:
                    found += _resolve(base, [*parts, name]) or []
                break
            if not level:
                if found is None or parts[0] in KERNEL:
                    out.external.add(parts[0])
                if found is None and not top_is_std and importlib.util.find_spec(parts[0]) is None:
                    out.problems.append(f"{where} 导入的 {module} 找不到，没法算进冻结哈希；把文件放进研究目录，或装好这个库")
            todo += [p.resolve() for p in found or []]
    out.files.sort(), out.kernel.sort()
    return out


def _protected(study: Study) -> tuple[dict[str, str], dict[str, str], list[str]]:
    """（受保护：变了就拒绝运行，只记录，问题）。键是相对仓库根的路径。"""
    closure = import_closure(study.entry, study.lab.root)
    files = {study.plan, study.dir / "study.json", study.dir / inputs.LOCK_NAME, *closure.files}
    protected = {p.relative_to(study.lab.root).as_posix(): sha256_file(p) for p in sorted(files)}
    package_root = Path(__file__).resolve().parents[1]
    used = {*Path(__file__).parent.glob("*.py"), *closure.kernel}
    recorded = {f"research-py/{p.relative_to(package_root).as_posix()}": sha256_file(p) for p in sorted(used)}
    recorded["research-py/uv.lock"] = sha256_file(package_root / "uv.lock")
    return protected, recorded, closure.problems


# ---------------------------------------------------------------- 许可与个人信息
_SERIES_SUFFIX = {".csv", ".tsv", ".parquet", ".feather", ".pkl", ".npy", ".npz", ".xlsx", ".xls", ".gz", ".zip", ".html", ".svg",
                  ".png", ".jpg", ".pdf"}
_SERIES_KEYS = re.compile(r"(^|_)(nav|ret|return|pnl|price|close)s?($|_)|净值|收益", re.I)
MAX_PUBLIC_POINTS = 12                         # 许可受限时，入库 JSON 里一串数字最多这么长：再长就是序列
_PERSONAL = (
    ("本机主目录路径", re.compile(r"(?<![\w.:/-])/(?:Users|home)/[\w.-]+|file:///(?:Users|home)/|[A-Z]:\\+Users\\")),
    ("邮箱", re.compile(r"\b[\w.+-]+@(?!example\.)[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b")),
    ("密钥", re.compile(r"\bAKIA[0-9A-Z]{16}\b|\bgh[pousr]_[A-Za-z0-9]{30,}|\bgithub_pat_\w{30,}|\bsk-[\w-]{20,}|\bxox[abprs]-[\w-]{10,}"
                      r"|-----BEGIN [A-Z ]*PRIVATE KEY-----"
                      r"|(?i:api[_-]?key|secret|token|password|passwd)[\"']?\s*[:=]\s*[\"']?[A-Za-z0-9_\-]{16,}")),
)


def _index_blobs(root: Path, names: Sequence[str]) -> dict[str, bytes]:
    """暂存区里这些文件的内容；一次进程读完。"""
    done = subprocess.run(["git", "cat-file", "--batch"], cwd=root, capture_output=True, check=True,
                          input="".join(f":{n}\n" for n in names).encode())
    out, at = {}, 0
    for name in names:
        end = done.stdout.index(b"\n", at)
        head, at = done.stdout[at:end].split(), end + 1
        if head[-1] == b"missing":
            continue
        size = int(head[2])
        out[name] = done.stdout[at:at + size]
        at += size + 1
    return out


def _names(study: Study, *args: str) -> set[str]:
    return {x for x in git(study.lab.root, *args).split("\0") if x}


def _json_fields(value: Any, path: str = "") -> Iterator[tuple[str, Any]]:
    yield path, value
    items = value.items() if isinstance(value, dict) else enumerate(value) if isinstance(value, list) else ()
    for k, v in items:
        yield from _json_fields(v, f"{path}[{k}]" if isinstance(value, list) else f"{path}.{k}".lstrip("."))


def _looks_like_series(value: Any) -> bool:
    def number(x):
        return isinstance(x, (int, float)) and not isinstance(x, bool)

    if isinstance(value, list) and len(value) > MAX_PUBLIC_POINTS:
        return sum(map(number, value)) > MAX_PUBLIC_POINTS or any(
            isinstance(x, dict) and any(_SERIES_KEYS.search(str(k)) and number(v) for k, v in x.items()) for x in value)
    return isinstance(value, dict) and sum(number(v) and bool(re.match(r"\d{4}", str(k))) for k, v in value.items()) > MAX_PUBLIC_POINTS


def hygiene(study: Study) -> list[str]:
    """将要入库或已经入库的文件里，有没有受限数据、个人路径、邮箱、密钥。

    工作区、暂存区、已跟踪三处都看：只查暂存区的话，提交之后就再也发现不了。
    """
    root, home = study.lab.root, str(Path.home())
    lock = inputs.read_lock(study.dir)
    private = study.private
    staged = _names(study, "diff", "--cached", "--name-only", "--diff-filter=d", "-z")
    tracked = _names(study, "ls-files", "-z", "--", study.rel)
    untracked = _names(study, "ls-files", "-o", "--exclude-standard", "-z", "--", study.rel)
    ok_inputs = {f"{study.rel}/inputs/{n}" for n, e in lock.items() if e["stored"] == "inputs" and e["redistributable"] is True}
    secret_shas = {e["sha256"]: n for n, e in lock.items() if e["redistributable"] is not True}
    out = []
    blobs = _index_blobs(root, sorted(staged | tracked))
    for name in sorted(staged | tracked | untracked):
        mine = name.startswith(f"{study.rel}/")
        short = name.removeprefix(f"{study.rel}/")
        versions = [blobs[name]] if name in blobs else []
        if mine and (root / name).is_file():
            versions.append((root / name).read_bytes())
        contents = set(versions)
        for data in contents:
            hit = secret_shas.get(hashlib.sha256(data).hexdigest())
            if hit:
                out.append(f"{short} 就是不可转发的输入 {hit}；取消暂存并移出仓库")
        if not mine:
            continue
        if short.startswith("local/"):
            out.append(f"{short} 在 local/ 里却进了 git；用 git rm --cached 取消跟踪")
            continue
        if private and name not in ok_inputs and Path(short).suffix.lower() in _SERIES_SUFFIX:
            out.append(f"{short} 可能含受限数据的序列或图；输入许可不允许转发，移到 local/ 并取消跟踪")
        for data in contents:
            out += _scan_text(short, data, home, private)
    return list(dict.fromkeys(out))


def _scan_text(short: str, data: bytes, home: str, private: bool) -> list[str]:
    if short.endswith(".gz"):
        try:
            data = gzip.decompress(data)
        except (OSError, EOFError):
            pass
    text = data.decode("utf-8", errors="ignore")
    try:
        fields = list(_json_fields(json.loads(text))) if short.endswith(".json") else None
    except ValueError:
        fields = None
    out = []

    def places(match):
        if fields is not None:
            return [f"字段 {p or '最外层'}" for p, v in fields if isinstance(v, str) and match(v)] or (["某个字段名"] if match(text) else [])
        return [f"第 {i} 行" for i, line in enumerate(text.splitlines(), 1) if match(line)]

    for label, pattern in _PERSONAL:
        spots = places(lambda s: bool(pattern.search(s)) or (label == "本机主目录路径" and home in s))
        if spots:
            out.append(f"{short} {spots[0]}有{label}；改成相对路径或删掉")
    if private and fields is not None:
        out += [f"{short} 字段 {p or '最外层'}是一串逐期数值；输入许可不允许转发，只留汇总数" for p, v in fields if _looks_like_series(v)][:1]
    return out


# ---------------------------------------------------------------- 检查
@dataclass
class CheckReport:
    problems: list[str] = field(default_factory=list)
    not_done: list[str] = field(default_factory=list)
    doctor: dict[str, list[dict]] = field(default_factory=dict)      # 表名 → 体检项

    def text(self) -> str:
        """只有通过与否、第一个不一致的日期和要改的地方；不含任何收益、净值或信号次数。"""
        lines = [f"✗ {p}" for p in self.problems] or ["通过：没有发现必须先改的问题"]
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
    spec = doctor.CheckSpec(
        survivorship=data.get("survivorship") or (max(grades) if grades else ""), strategy_basis=data.get("strategy_basis", ""),
        benchmark_basis=data.get("benchmark_basis", ""), limit=data.get("limit"), tz=tz,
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
        _definition(study)
        with inputs.linked_inputs(study.dir) as folder:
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


def _check_labkit(study: Study, kernel: Kernel, folder: Path, out: CheckReport) -> None:
    spec = load_spec(study.entry)
    raw = spec.parse({name: folder / name for name in inputs.read_lock(study.dir)})
    panel = spec.build_panel(raw)
    out.doctor = _doctor(study, raw, panel)
    hindsight = [n for n, f in panel.features.items() if f.hindsight]
    if hindsight:
        out.problems.append(f"特征 {hindsight} 标了 hindsight（事后才知道），新研究不能用；换成当时可知的数据")
    for path in import_closure(study.entry, study.lab.root).files:
        out.problems += [f"{path.name}：{p}" for p in kernel.check_strategy_source(path)]
    report = kernel.check_study(study.entry, raw)
    if report.status == "lookahead":
        out.problems.append(f"前视：改动某天之后的数据，之前的结果跟着变；第一个不一致的日期 {report.first_bad_date}（{report.what} {report.name}）。"
                            "检查可知时间、标准化和滚动窗口有没有用到未来")
    elif report.status != "pass":
        out.problems.append(f"结果不确定：同样的数据跑两遍不同，第一个不一致的日期 {report.first_bad_date}。随机数改用 view.rng()")


# ---------------------------------------------------------------- 登记
def register(study: Study) -> str:
    """取正式编号并写进登记簿，同步 study.json 与预注册里的编号。"""
    m = study.meta
    with study_lock(study):
        frozen = (study.dir / "FREEZE.json").exists()
        if m["confirm"] and not m["registered"]:                # 立项之后别人可能用掉了名额
            rows, _ = registry.load(study.lab)
            s = registry.screen(rows, title=m["title"], market=m["market"], method=m["method"], confirm=m["confirm"], today=date.today())
            if s.quota_full and "quota" not in m["exception"]:
                raise Refused(f"立项之后确认名额被用完了（已用 {s.used}，上限 {s.quota}）；把 study.json 改成探索，或写明破例")
        id = registry.register(study.lab, registry.Entry(study.dir.name, study.plan.name, m["date"], m["title"], m["market"],
                                                         m["method"], m["data_note"], m["confirm"], m["explore"]), frozen=frozen)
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
    changed = _names(study, "status", "--porcelain", "-uall", "-z", "--", *names)
    out = []
    for name in names:
        if git(root, "cat-file", "-e", f"HEAD:{name}", check=False) is None:
            out.append(f"{Path(name).name} 没有提交")
        elif any(x[3:] == name for x in changed):
            out.append(f"{Path(name).name} 提交后又改过")
    return out


def read_freeze(study: Study) -> dict:
    path = study.dir / "FREEZE.json"
    if not path.exists():
        raise NotFrozen("还没冻结；先跑 freeze，再提交 FREEZE.json")
    return json.loads(path.read_text(encoding="utf-8"))


def _changed(study: Study, frozen: Mapping[str, str]) -> list[str]:
    now, _, problems = _protected(study)
    return problems + [f"{Path(n).name}（{'新增' if n not in frozen else '删除' if n not in now else '内容变了'}）"
                       for n in sorted(set(now) | set(frozen)) if now.get(n) != frozen.get(n)]


def _seal(study: Study, kernel: Kernel, revisions: list[dict]) -> dict:
    """公共部分：要求已提交、检查通过，再写 FREEZE.json。"""
    protected, recorded, _ = _protected(study)
    dirty = _uncommitted(study, list(protected))
    if dirty:
        raise NotFrozen("；".join(dirty) + f"。先提交：git add {study.rel} && git commit，再冻结")
    report = check(study, kernel)
    if report.problems:
        raise Refused("检查没过，不能冻结：\n" + report.text())
    record = {"schema": 1, "id": study.id, "frozen_at": _now(), "commit": git(study.lab.root, "rev-parse", "HEAD").strip(),
              "protected": protected, "recorded": recorded, "revisions": revisions,
              "check": {"not_done": report.not_done, "doctor": report.doctor}}
    write_json(study.dir / "FREEZE.json", record)
    return record


def freeze(study: Study, kernel: Kernel) -> dict:
    with study_lock(study):
        if (study.dir / "FREEZE.json").exists():
            raise FrozenViolation("已经冻结过；要改动请用 amend 并写明理由")
        if not study.meta["registered"]:
            raise NotFrozen("还没有正式编号；先跑 register")
        results = sorted({p.relative_to(study.dir).as_posix() for g in RESULT_GLOBS for p in study.dir.glob(g)})
        if results:
            raise NotFrozen(f"目录里已有结果 {results}，看过结果再冻结等于没冻结；移走它们，并在 {study.plan.name} 第 6 节写明算过什么")
        return _seal(study, kernel, [])


def _require_frozen(study: Study) -> dict:
    record = read_freeze(study)
    name = f"{study.rel}/FREEZE.json"
    if _uncommitted(study, [name]):
        raise NotFrozen(f"FREEZE.json 还没提交，或提交后又改过；先提交：git add {name} && git commit")
    changed = _changed(study, record["protected"])
    if changed:
        raise NotFrozen("冻结之后这些文件变了：\n  " + "\n  ".join(changed) + "\n改回去；确实要改就提交改动，再跑 amend --reason")
    return record


def amend(study: Study, kernel: Kernel, *, reason: str) -> Path:
    """冻结后改了代码：写 CLARIFY-n.md 并重新冻结。旧结果留在 runs/，判定书会列出这次改动。"""
    if len(reason.strip()) < 4:
        raise Refused("修订要写理由：--reason \"哪里错了、怎么改的\"")
    with study_lock(study):
        record = read_freeze(study)
        changed = _changed(study, record["protected"])
        if not changed:
            raise LabError("受保护的文件没有变化，不用修订；先改代码并提交，再跑 amend")
        n = 1 + max((int(m.group(1)) for p in study.dir.glob("CLARIFY-*.md") if (m := re.fullmatch(r"CLARIFY-(\d+)\.md", p.name))), default=0)
        done = [r["n"] for r in _runs(study) if r["status"] == "ok"]
        revision = {"n": n, "at": _now(), "reason": reason.strip(), "changed": changed, "results_seen": bool(done), "runs_before": done}
        _seal(study, kernel, [*record["revisions"], revision])
        path = study.dir / f"CLARIFY-{n}.md"
        seen = f"已经有结果（第 {'、'.join(map(str, done))} 次运行），这次改动可能受结果影响" if done else "还没有算过结果"
        write_atomic(path, f"# 第 {n} 次修订（{study.id}）\n\n- 时间：{revision['at']}\n- 理由：{revision['reason']}\n"
                           f"- 当时：{seen}\n- 变动的文件：\n" + "".join(f"  - {c}\n" for c in changed))
        return path


# ---------------------------------------------------------------- 运行
def _runs(study: Study) -> list[dict]:
    path = study.dir / "runs.jsonl"
    return [json.loads(x) for x in path.read_text(encoding="utf-8").splitlines() if x] if path.exists() else []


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


def _run_labkit(study: Study, kernel: Kernel, folder: Path) -> Outcome:
    spec = load_spec(study.entry)
    panel = spec.build_panel(spec.parse({name: folder / name for name in inputs.read_lock(study.dir)}))
    cfg = spec.config(panel)
    main = kernel.run(spec.strategy(), panel, cfg, start=spec.start, end=spec.end)
    bench = kernel.run_targets(spec.benchmark(panel), panel, cfg, start=spec.start, end=spec.end)
    rep = kernel.robust_report(spec, panel, main, bench, cfg, run=kernel.run, run_targets=kernel.run_targets, seed=cfg.seed)
    metrics, missing = dict(rep.metrics), dict(rep.missing)
    if spec.extra:
        got = spec.extra(_Context(panel, cfg, main, bench, dict(metrics), spec, kernel))
        bad = [k for k in got if not k.startswith("e.")]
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
                          env={**os.environ, "PYTHONPATH": path, "PYTHONHASHSEED": "0", "PYTHONDONTWRITEBYTECODE": "1"})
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
        table[c] = pd.to_datetime(table[c])
    if table[list(columns)].isna().any().any():
        raise LabError(f"{path.name} 有空值；补上，或去掉这些行并在预注册写明")
    return table


def _run_custom(study: Study, folder: Path) -> Outcome:
    settings = _custom_settings(study)
    kind = settings["output"]
    metrics, missing, tables, notes = {}, {}, {}, []
    with tempfile.TemporaryDirectory(prefix="labkit-out-") as tmp:
        out = Path(tmp)
        _script(study, study.entry, folder, out, cwd=out)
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
                got, lacking = _trade_metrics(table, segments=variant is None)
            else:
                table = _read_output(out / name, ("date", "nav", "bench_nav"), ("date",))
                got, lacking = _nav_metrics(table, settings["basis"], segments=variant is None)
            metrics |= {k + suffix: v for k, v in got.items()}
            missing |= {k + suffix: v for k, v in lacking.items()}
            tables[name] = table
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
    """逐笔净收益的统一口径：先按进场日平均，再检验，免得同一天的几十笔被当成独立样本。"""
    import numpy as np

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
        n = 1 + max((r["n"] for r in history), default=0)
        started, clock = _now(), datetime.now()
        log = {"n": n, "at": started, "commit": git(study.lab.root, "rev-parse", "HEAD").strip(),
               "freeze": sha256_file(study.dir / "FREEZE.json"), "status": "failed"}
        try:
            with inputs.linked_inputs(study.dir) as folder:
                got = _run_custom(study, folder) if study.custom else _run_labkit(study, kernel, folder)
            private_metrics = {}
            metrics = _clean(got.metrics, got.missing)
            if study.private:
                private_metrics = {k: v for k, v in metrics.items() if HIDDEN_WHEN_PRIVATE in k}
                metrics = {k: v for k, v in metrics.items() if k not in private_metrics}
            target, series = study.dir / "runs" / str(n), _series_dir(study, n)
            write_json(target / "results.json", {"metrics": metrics})
            series.mkdir(parents=True, exist_ok=True)
            for name, table in got.tables.items():
                table.to_csv(series / name, index=False)
            if private_metrics:
                write_json(series / "private-metrics.json", {"metrics": private_metrics})
            _, recorded, _ = _protected(study)
            log |= {"status": "ok", "results_sha256": sha256_file(target / "results.json")}
            write_json(target / "run-meta.json", {
                **log, "started_at": started, "seconds": round((datetime.now() - clock).total_seconds(), 1), "versions": _versions(),
                "seed": got.seed, "flags": list(got.flags), "notes": list(got.notes), "missing": got.missing,
                "private_metrics": sorted(private_metrics), "inputs": {k: e["sha256"] for k, e in inputs.read_lock(study.dir).items()},
                "protected": frozen["protected"], "recorded": recorded,
                "kernel_changed": sorted(k for k in recorded if recorded[k] != frozen["recorded"].get(k))})
        finally:
            with open(study.dir / "runs.jsonl", "a", encoding="utf-8") as f:
                f.write(json.dumps(log, sort_keys=True) + "\n")
        _require_clean(study)
        same = [r for r in history if r["status"] == "ok" and r["freeze"] == log["freeze"]]
        return {**log, "previous": same[-1]["n"] if same else None,
                "identical": bool(same) and same[-1]["results_sha256"] == log["results_sha256"]}


def _require_clean(study: Study) -> None:
    problems = hygiene(study)
    if problems:
        raise Refused("结果已写好，但有不该入库的内容，先处理再提交：\n  " + "\n  ".join(problems))


def _latest_run(study: Study) -> tuple[int, dict]:
    """当前冻结版本下最近一次成功的运行。"""
    freeze_sha = sha256_file(study.dir / "FREEZE.json")
    ok = [r for r in _runs(study) if r["status"] == "ok" and r["freeze"] == freeze_sha]
    if not ok:
        raise Refused("当前冻结版本还没有成功的运行；先跑 run")
    n = ok[-1]["n"]
    path = study.dir / f"runs/{n}/results.json"
    if not path.exists() or sha256_file(path) != ok[-1]["results_sha256"]:
        raise FrozenViolation(f"runs/{n}/results.json 被改过或不见了；用 git 找回，或重新 run 一次")
    return n, ok[-1]


def _all_metrics(study: Study, n: int) -> tuple[dict[str, float | None], set[str]]:
    """（全部指标，其中只存本机的名字）。"""
    metrics = json.loads((study.dir / f"runs/{n}/results.json").read_text(encoding="utf-8"))["metrics"]
    meta = json.loads((study.dir / f"runs/{n}/run-meta.json").read_text(encoding="utf-8"))
    hidden = set(meta["private_metrics"])
    if hidden:
        path = _series_dir(study, n) / "private-metrics.json"
        if not path.exists():
            raise LabError(f"本机没有 {path.relative_to(study.dir)}（受许可限制不入库）；在这台机器上重新 run 一次")
        metrics |= json.loads(path.read_text(encoding="utf-8"))["metrics"]
    return metrics, hidden


# ---------------------------------------------------------------- 复算
def _stash(study: Study) -> Path:
    return registry.lock_path(study.lab, f"study-{study.dir.name}").with_suffix(".hidden")


def _unhide(study: Study) -> None:
    stash = _stash(study)
    if not stash.exists():
        return
    for item in sorted(stash.iterdir()):
        target = study.dir / item.name
        if target.exists():
            raise LabError(f"复算期间研究目录里多出了 {item.name}，原来的结果还在 {stash.name}（git 公共目录下）；先移走多出的那份再重跑")
        shutil.move(item, target)
    stash.rmdir()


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
    """第二份计算不得碰主实现、内核和主结果，否则同一个错会出现两次。"""
    closure = import_closure(script, study.lab.root)
    main = set(import_closure(study.entry, study.lab.root).files)
    problems = list(closure.problems)
    problems += [f"导入了主实现的 {p.name}" for p in closure.files if p in main]
    problems += [f"导入了 {m}" for m in KERNEL if m in closure.external]
    allowed = set(sys.stdlib_module_names) - {"subprocess", "runpy"} | {"numpy", "pandas", "scipy", *KERNEL}
    problems += [f"用了 {m}，只许标准库（不含 subprocess、runpy）、numpy、pandas、scipy" for m in sorted(closure.external - allowed)]
    forbidden = (study.entry.name, study.entry.stem if not study.custom else study.entry.name, "results.json", "runs.jsonl", "verdict.json")
    for path in closure.files:
        problems += [f"{path.name} 里提到了 {w}" for w in dict.fromkeys(forbidden) if any(w in s for s in closure.strings[path])]
    if problems:
        raise Refused("replicate.py 不够独立：\n  " + "\n  ".join(problems) + "\n照预注册重新写一遍，不要借用主实现")


def replicate(study: Study) -> dict:
    """跑第二份计算并逐项比较，结果写进 runs/<n>/replicate.json。"""
    script = study.dir / "replicate.py"
    with study_lock(study):
        _require_frozen(study)
        n, record = _latest_run(study)
        if not script.is_file():
            raise LabError("缺 replicate.py；照模板写第二份独立计算")
        _independent(study, script)
        _, tol = _definition(study)
        main, hidden = _all_metrics(study, n)
        nav_path = _series_dir(study, n) / "nav.csv"
        main_nav = pd.read_csv(nav_path, parse_dates=["date"]).set_index("date")["nav"] if nav_path.exists() else None
        script_sha = sha256_file(script)
        with inputs.linked_inputs(study.dir) as folder, tempfile.TemporaryDirectory(prefix="labkit-replica-") as tmp:
            out = Path(tmp) / "replica.json"
            with _hidden_results(study):
                _script(study, script, folder, out, cwd=Path(tmp))
            second = _read_replica(out)
            second_nav = _read_output(Path(tmp) / "nav.csv", ("date", "nav"), ("date",)).set_index("date")["nav"] \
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
        nav = None
        if second_nav is not None:
            if main_nav is None:
                raise LabError("replicate.py 写了 nav.csv，但主结果没有逐日净值可比；删掉它")
            if not second_nav.index.equals(main_nav.index):
                bad.append((math.inf, f"逐日净值的日期对不上：主 {len(main_nav)} 天，复算 {len(second_nav)} 天"))
            else:
                gap = (second_nav - main_nav).abs()
                nav = {"days": len(gap), "max_diff": float(gap.max())}
                write_atomic(study.dir / f"local/runs/{n}/replicate-diff.csv", gap.rename("diff").to_csv())
                if not gap.max() <= tol:
                    bad.append((float(gap.max()), f"逐日净值最大差 {gap.max():.6g}，在 {gap.idxmax().date()}"))
        numbers = [c["diff"] for c in compared.values() if c["diff"] is not None] + ([nav["max_diff"]] if nav else [])
        result = {"ok": not bad, "at": _now(), "tol": tol, "max_diff": max(numbers, default=None), "compared": compared, "nav": nav,
                  "replicate_sha256": script_sha, "results_sha256": record["results_sha256"]}
        write_json(study.dir / f"runs/{n}/replicate.json", result)
        if bad:
            bad.sort(key=lambda x: x[0], reverse=True)
            raise ReplicationMismatch(f"两份计算对不上（允许差 {tol:g}），不能判定：\n  " + "\n  ".join(t for _, t in bad)
                                      + "\n先查清哪一份错；主实现有错走 amend，复算有错直接改 replicate.py")
        return {"n": n, **result}


def _read_replica(path: Path) -> dict[str, float | None]:
    if not path.exists():
        raise LabError("replicate.py 没有写出结果；它要把一个 {指标名: 数值} 写到第二个参数给的路径")
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict) or any(isinstance(v, bool) or not isinstance(v, (int, float, type(None))) for v in data.values()):
        raise LabError("replicate.py 的输出要是平铺的 {指标名: 数值}")
    return data


# ---------------------------------------------------------------- 判定
def _fmt(name: str, value: float | None) -> str:
    if value is None:
        return "缺"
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
    covered = set(replica["compared"])
    for diff, part in (("x.cagr_pp", "cagr"), ("x.dd_worse_pp", "maxdd"), ("x.sharpe", "sharpe")):      # 两边都比过，差值就不用再比
        covered |= {diff + n.removeprefix(f"s.{part}") for n in covered
                    if re.match(rf"s\.{part}(@|$)", n) and "b" + n[1:] in covered}
    alone = sorted(gate_names - covered)
    if alone:
        out.append(f"第二份计算没有覆盖这些门槛用到的数：{'、'.join(alone)}")
    if replica["nav"] is None and not (study.custom and _custom_settings(study)["output"] == "trades"):
        out.append("第二份计算没有给逐日净值，只比了汇总数")
    return out + [f"程序查不出：{x}" for x in BLIND_SPOTS]


def judge(study: Study, kernel: Kernel) -> Verdict:
    """按冻结的门槛出等级，写 verdict.json 与 RESULTS.md。没有手填结论的入口。"""
    with study_lock(study):
        frozen = _require_frozen(study)
        n, record = _latest_run(study)
        path = study.dir / f"runs/{n}/replicate.json"
        replica = json.loads(path.read_text(encoding="utf-8")) if path.exists() else None
        if not replica or replica["results_sha256"] != record["results_sha256"] or \
                replica["replicate_sha256"] != sha256_file(study.dir / "replicate.py"):
            raise Refused("最近一次运行还没有复算，或复算之后 replicate.py 又改过；先跑 replicate")
        if not replica["ok"]:
            raise Refused("第二份计算与主结果对不上，复算没过就不能判定；先查清差异，再跑 replicate")
        checks, _ = _definition(study)
        metrics, hidden = _all_metrics(study, n)
        verdict = kernel.judge(metrics, checks, exploratory=study.meta["kind"] == "explore", seen_data=study.meta.get("seen_data", True))
        meta = json.loads((study.dir / f"runs/{n}/run-meta.json").read_text(encoding="utf-8"))
        not_done = _not_done(study, frozen, meta, replica, verdict.results)
        rows = []
        for r in verdict.results:
            secret = r.check.lhs in hidden or r.check.rhs in hidden
            rows.append({**asdict(r.check), "value": None if secret else r.value, "threshold": None if secret else r.threshold,
                         "passed": r.passed, "note": "数值受许可限制，只存本机" if secret else r.note})
        write_json(study.dir / "verdict.json", {
            "schema": 1, "id": study.id, "grade": verdict.grade, "exploratory": verdict.exploratory, "at": _now(), "run": n,
            "results_sha256": record["results_sha256"], "replicate_max_diff": replica["max_diff"], "results": rows,
            "notes": list(verdict.notes), "revisions": frozen["revisions"], "not_done": not_done})
        _write_results(study, verdict, rows, metrics, hidden, meta, replica, frozen, not_done, n)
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


def _write_results(study, verdict, rows, metrics, hidden, meta, replica, frozen, not_done, n) -> None:
    def cell(name):
        return "只存本机" if name in hidden else _fmt(name, metrics.get(name))

    trades = "e.n" in metrics and "s.cagr" not in metrics
    lines = [BEGIN, f"# {study.meta['title']}（{study.id}）", "", f"**等级：{verdict.grade}。** {GRADE_MEANING[verdict.grade]}", "",
             f"第 {n} 次运行；预注册见 {study.plan.name}。", "", "## 门槛", "", "| 条件 | 数值 | 要求 | 结果 | 不过的话算 |", "|---|---|---|---|---|"]
    for r in rows:
        need = f"{r['op']} " + (cell(r["rhs"]) + f"（{r['rhs']}）" if isinstance(r["rhs"], str) else _fmt(r["lhs"], r["rhs"]))
        lines.append(f"| {r['label']} | {cell(r['lhs'])} | {need} | {'过' if r['passed'] else '未过'}{'；' + r['note'] if r['note'] else ''} | {r['on_fail']} |")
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
    lines += ["", "## 第二份计算（复算）", "",
              f"比了 {len(replica['compared'])} 个数" + (f"和 {replica['nav']['days']} 天逐日净值" if replica["nav"] else "")
              + f"，最大差 {replica['max_diff']:.3g}，允许 {replica['tol']:g}。", "", "## 修订记录", ""]
    lines += [f"- 第 {r['n']} 次（{r['at'][:10]}）：{r['reason']}。{'当时已经有结果' if r['results_seen'] else '当时还没有结果'}；变动：{'、'.join(r['changed'])}"
              for r in frozen["revisions"]] or ["冻结后没有改过。"]
    if meta["kernel_changed"]:
        lines.append(f"- 冻结之后内核或依赖更新过：{'、'.join(meta['kernel_changed'])}")
    waived = [f"- 体检 [{t}] {i['id']}：{i['note']}" for t, items in frozen["check"]["doctor"].items() for i in items if i["level"] == "warn"]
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
    head = "只作线索" if verdict.grade == "线索" else verdict.grade
    failed = [r.check.label for r in verdict.results if not r.passed]
    return f"{head}：" + (f"未过 {'、'.join(failed[:3])}" + (f"等 {len(failed)} 项" if len(failed) > 3 else "") if failed else "门槛全部过线") \
        + f"，见 [报告]({study.dir.name}/RESULTS.md)"


# ---------------------------------------------------------------- 前推
def forward(study: Study, kernel: Kernel, *, data_dir: Path, start: str | None) -> tuple[Any, Any]:
    """用新数据把冻结的策略往前推，再整段核对。data_dir 放与输入锁同名的最新文件。"""
    if study.custom:
        raise LabError("自带脚本的研究没有统一的决策入口，前推不支持；要前推就把规则写成 study_def.py 另立一项")
    if inputs.uses_factor_data(study.dir):
        raise LabError("第一版前推不支持 factor-data 行情：锁箱之后的数据没有读取通道；换成自己下载并锁定的数据")
    names = list(inputs.read_lock(study.dir))
    absent = [n for n in names if not (Path(data_dir) / n).is_file()]
    if absent:
        raise LabError(f"新数据目录里缺 {'、'.join(absent)}；文件名要与输入锁一致")
    with study_lock(study):
        _require_frozen(study)
        spec = load_spec(study.entry)
        panel = spec.build_panel(spec.parse({n: Path(data_dir) / n for n in names}))
        cfg, folder = spec.config(panel), study.dir / ("local/forward" if study.private else "forward")
        now = pd.Timestamp.now(tz=panel.meta.tz).tz_localize(None)
        begin = str(pd.Timestamp(start or now).date())
        saved = folder / "state.json"
        if saved.exists():                               # 建档时的起始日已冻结在前推目录里，续写沿用它
            first = json.loads(saved.read_text(encoding="utf-8"))["frozen"]["start"]
            if start and begin != first:
                raise FrozenViolation(f"这项前推从 {first} 开始，建档后不能改成 {begin}；去掉 --start 就会接着往下写")
            begin = first
        report = kernel.advance(folder, spec.strategy(), panel, cfg, start=begin, now=now)
        return report, kernel.replay_check(folder, spec.strategy(), panel, cfg)
