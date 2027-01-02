"""导入闭包与受保护哈希：冻结时要锁住哪些文件。"""

from __future__ import annotations

import ast
import functools
import importlib.util
import re
import sys
from collections.abc import Iterable, Iterator, Mapping, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import TYPE_CHECKING

from . import inputs
from .errors import LabError
from .inputs import sha256_file

if TYPE_CHECKING:
    from .study import Study

KERNEL = ("labkit", "factorlab")
PRICE_READER = ("labkit.inputs", ("load_prices",))      # from labkit.inputs import load_prices
FLOW_FILES = {"FREEZE.json", "runs.jsonl", "verdict.json", "RESULTS.md", "replicate.py", ".DS_Store"}     # 流程写的，或冻结后可以改的
FLOW_DIRS = {"runs", "local", "forward", "__pycache__"}
_SHELL = re.compile(r"(popen|system|exec[lv]\w*|spawn\w*|posix_spawn\w*)")


@dataclass
class Closure:
    files: list[Path] = field(default_factory=list)      # 仓库内、内核以外
    kernel: list[Path] = field(default_factory=list)     # labkit / factorlab
    external: set[str] = field(default_factory=set)      # 其余顶层模块名（含标准库）
    strings: dict[Path, set[str]] = field(default_factory=dict)      # 代码里的字符串字面量，不含文档字符串
    shell: dict[Path, set[str]] = field(default_factory=dict)        # 用到的 os.popen 一类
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


def _resolve_import(path: Path, home: Path, root: Path, level: int, parts: Sequence[str], names: Sequence[str] = ()) -> list[Path] | None:
    if level:
        bases = [path.parents[level - 1]] if level <= len(path.parents) else []
    elif parts[0] in KERNEL:
        bases = [Path(__file__).resolve().parents[1]]
    elif parts[0] in sys.stdlib_module_names:
        bases = [home]                  # 标准库只会被入口同目录的同名文件盖住
    else:
        bases = [home, path.parent, root / "research-py", root]
    for base in bases:
        found = _resolve(base, parts) if parts else [p for p in [base / "__init__.py"] if p.is_file()]
        if found is not None:
            return found + [p for name in names for p in (_resolve(base, [*parts, name]) or ())]
    return None


def local_import_ref(path: Path, home: Path, root: Path, level: int, parts: Sequence[str]) -> tuple[Path, str] | None:
    """静态解析本地模块里的名字，例如 pkg.helpers.clean → (helpers.py, clean)。"""
    if not level and (len(parts) < 2 or parts[0] in KERNEL):
        return None
    *module, symbol = parts
    files = _resolve_import(path, home, root, level, module)
    if not files:
        return None
    target = files[-1]
    name = target.parent.name if target.name == "__init__.py" else target.stem
    if module and name != module[-1]:
        return None
    target = target.resolve()
    return (target, symbol) if target.is_relative_to(root) else None


@functools.lru_cache(maxsize=512)
def _parsed(path: Path, mtime_ns: int) -> tuple[list, set[str], set[str]]:
    """（导入清单，代码里的字符串，用到的 os.popen 一类）。内核文件每条命令要走好几遍，所以按修改时间缓存。"""
    try:
        tree = ast.parse(path.read_text(encoding="utf-8"), filename=path.name)
    except SyntaxError as e:
        raise LabError(f"{path.name} 第 {e.lineno} 行有语法错误：{e.msg}；改好再跑") from e
    docs = {id(n.value) for n in ast.walk(tree) if isinstance(n, ast.Expr)}
    return list(_imports(tree)), {n.value for n in ast.walk(tree)
                                  if isinstance(n, ast.Constant) and isinstance(n.value, str) and id(n) not in docs}, _shell(tree)


def _shell(tree: ast.AST) -> set[str]:
    names = {a.asname or a.name for n in ast.walk(tree) if isinstance(n, ast.Import) for a in n.names if a.name in ("os", "posix")}
    used = {n.attr for n in ast.walk(tree) if isinstance(n, ast.Attribute) and isinstance(n.value, ast.Name) and n.value.id in names}
    used |= {a.name for n in ast.walk(tree) if isinstance(n, ast.ImportFrom) and n.module in ("os", "posix") for a in n.names}
    return {f"os.{x}" for x in used if _SHELL.fullmatch(x)}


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


def import_closure(entry: Path, root: Path, *, ignore: tuple[str, tuple[str, ...]] | None = None) -> Closure:
    """从 entry 出发，递归列出会执行到的仓库内文件。解析不出来的导入记为问题，不静默漏掉。ignore 是（模块，名字）完全相同才略过的一种导入。"""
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
        if not in_kernel and not path.is_relative_to(root):
            out.problems.append(f"{path.name} 实际在仓库外面，冻结后没人看得住它；把文件放进仓库（不要用链接），再提交")
        found_imports, out.strings[path], out.shell[path] = _parsed(path, path.stat().st_mtime_ns)
        for line, level, module, names in found_imports:
            if not level and (module, names) == ignore:
                continue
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
            top_is_std = not level and parts and parts[0] in sys.stdlib_module_names
            found = _resolve_import(path, home, root, level, parts, names)
            if not level:
                if found is None or parts[0] in KERNEL:
                    out.external.add(parts[0])
                if found is None and not top_is_std and importlib.util.find_spec(parts[0]) is None:
                    out.problems.append(f"{where} 导入的 {module} 找不到，没法算进冻结哈希；把文件放进研究目录，或装好这个库")
            todo += [p.resolve() for p in found or []]
    out.files.sort(), out.kernel.sort()
    return out


def hashes(files: Iterable[Path], root: Path) -> dict[str, str]:
    """相对仓库根的路径 → 哈希。"""
    outside = sorted(p.name for p in files if not p.is_relative_to(root))
    if outside:
        raise LabError(f"{'、'.join(outside)} 实际在仓库外面；把文件放进仓库（不要用链接），再提交")
    return {p.relative_to(root).as_posix(): sha256_file(p) for p in sorted(files)}


def _replica_only(study: Study, main: set[Path]) -> set[Path]:
    """只给第二份计算用的文件：冻结后可以改，由 replicate 自己核对。"""
    script = study.dir / "replicate.py"
    try:
        return set(import_closure(script, study.lab.root).files) - main if script.is_file() else set()
    except LabError:                                     # replicate.py 还没写好，不耽误冻结
        return set()


def _study_files(study: Study, main: set[Path]) -> set[Path]:
    """研究目录里代码可能读到的全部文件。参数写在 json 里也算，不只看 import。"""
    skip, locked = _replica_only(study, main), inputs.read_lock(study.dir)
    out = set()
    for path in study.dir.rglob("*"):
        at = path.relative_to(study.dir)
        if at.parts[0] in FLOW_DIRS or "__pycache__" in at.parts or at.name == ".DS_Store" or str(at) in FLOW_FILES or path.resolve() in skip:
            continue
        if re.fullmatch(r"CLARIFY-\d+\.md", str(at)) or at.parts[0] == "inputs" and "/".join(at.parts[1:]) in locked:
            continue                                     # 锁定过的输入由输入锁核对哈希
        if path.is_symlink() and path.is_dir():
            raise LabError(f"{at} 是指向别处的目录链接，冻结管不到里面的文件；换成真目录，或把数据用 lock 锁定")
        if path.is_file() and not (path.is_symlink() and path.resolve() in main):
            out.add(path)
    return out


def protected_files(study: Study) -> tuple[dict[str, str], dict[str, str], list[str]]:
    """（受保护：变了就拒绝运行，只记录，问题）。键是相对仓库根的路径。"""
    closure = import_closure(study.entry, study.lab.root)
    main = set(closure.files)
    protected = hashes({study.plan, study.dir / "study.json", study.dir / inputs.LOCK_NAME, *main, *_study_files(study, main)}, study.lab.root)
    package_root = Path(__file__).resolve().parents[1]
    recorded = {f"research-py/{n}": sha for n, sha in hashes({*Path(__file__).resolve().parent.glob("*.py"), *closure.kernel}, package_root).items()}
    recorded["research-py/uv.lock"] = sha256_file(package_root / "uv.lock")
    return protected, recorded, closure.problems


def changed_files(study: Study, frozen: Mapping[str, str]) -> tuple[list[str], list[str]]:
    """（变了的受保护文件或读不清的导入，冻结记录之外的新文件）。

    按记录里的那份清单核对：清单是冻结当时定的，后来规则变宽不能让旧研究失效。
    """
    root = study.lab.root
    changed = [f"{Path(n).name}（{'删除' if not (root / n).is_file() else '内容变了'}）"
               for n, sha in frozen.items() if not (root / n).is_file() or sha256_file(root / n) != sha]
    try:
        if not study.entry.is_file():
            return changed, []
        now, _, problems = protected_files(study)
        code = hashes(import_closure(study.entry, root).files, root)
    except LabError:
        if changed:                                      # 改坏了的文件已经在清单里，不用再说一遍读不懂
            return changed, []
        raise
    new = [n for n in now if n not in frozen]
    changed += problems + [f"{Path(n).name}（新增，代码会导入它）" for n in new if n in code]
    return changed, [n for n in new if n not in code]
