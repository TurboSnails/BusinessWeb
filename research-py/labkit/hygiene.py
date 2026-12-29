"""许可与个人信息扫描：不该进 git 的内容，提交前后都要查得出。"""

from __future__ import annotations

import ast
import gzip
import hashlib
import io
import json
import re
import subprocess
import tokenize
from collections.abc import Iterable, Iterator, Sequence
from pathlib import Path
from typing import TYPE_CHECKING, Any

from . import inputs
from .registry import git

if TYPE_CHECKING:
    from .study import Study

MAX_PUBLIC_POINTS = 12                         # 许可受限时，入库文件里同一类数字最多这么多个：再多就是序列
PRIVATE_SUFFIX = {".py", ".md", ".json", ".jsonl"}               # 许可受限的研究只有这几种文件能入库，其余一律进 local/
# 流程自己写的字段，本来就是一行一条：门槛、体检项、修订、运行流水
_FLOW_FIELDS = {"verdict.json": {"results", "revisions"}, "FREEZE.json": {"check", "revisions"}, "study.json": {"custom"},
                inputs.LOCK_NAME: {"inputs"}, "runs.jsonl": {"n"}}
_DECIMAL = re.compile(r"[-+−]?\d*\.\d+%?|[-+−]?\d+%")
_DATE = re.compile(r"(?<!\d)(?:19|20)\d{2}(?:[-/.年](?:1[0-2]|0?[1-9])(?!\d)(?:[-/.月](?:3[01]|[12]\d|0?[1-9])(?!\d)日?)?月?"
                   r"|(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])?(?!\d))")
_YEAR_ROW = re.compile(r"[\s|\-*>\"'\[({]*(?:19|20)\d{2}年?[\"']?\s*[|,:：;\t\])}]|\s*(?:19|20)\d{2}\s+[-+−]?\d*\.?\d")
_PERSONAL = (
    ("本机主目录路径", re.compile(r"(?<![\w./-])/(?:Users|home)/[\w.-]+|file:///(?:Users|home)/|\b[A-Za-z]:[\\/]+Users[\\/]+")),
    ("邮箱", re.compile(r"\b[\w.+-]+@(?!example\.)[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b")),
    ("密钥", re.compile(r"\bAKIA[0-9A-Z]{16}\b|\bAIza[\w-]{30,}|\bgh[pousr]_[A-Za-z0-9]{30,}|\bgithub_pat_\w{30,}|\bsk-(?:ant|proj)-[\w-]{20,}|\bsk-(?:[a-z0-9]+-){0,3}\w{20,}"
                      r"|\bxox[abprs]-[\w-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY-----"
                      r"|(?:set_token|pro_api)\(\s*[\"'][0-9a-f]{32,}|\bBearer\s+[\w.~+/=-]{20,}"
                      r"|[?&](?i:api_?key|key|token|access_token)=[\w-]{16,}"
                      # 赋值：右边带引号，或不带引号但含数字且不是函数调用
                      r"|(?i:api[_-]?key|secret|token|password|passwd)[\"']?\s*[:=]\s*"
                      r"(?:[\"'][\w-]{16,}|(?=[\w-]*\d)[\w-]{16,}(?![\w\-(.\[]))")),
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


def tracked_names(study: Study, *args: str) -> set[str]:
    return {x for x in git(study.lab.root, *args).split("\0") if x}


# ---------------------------------------------------------------- 认序列
def family(name: str) -> str:
    """去掉数字后的名字：e.ret_2006 与 e.ret_2007 是同一类。"""
    return re.sub(r"\d+", "#", name)


_WHEN = re.compile(r"(?:18|19|20)\d{2}(?:(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])?)?")


def _points(group: list[str]) -> int:
    """同一类名字里有多少期。数字多半像年月日、或编号大体连续才算期；1、3、5、10、20 这样的参数档位不算。

    不要求全部符合：序列里缺一期、混进一个别的编号，其余的仍是序列。
    """
    names = set(group)
    if any(re.search(r"\[\d+\]", n) for n in names):                       # 列表里的一项一项
        return len(names)
    columns = list(zip(*(re.findall(r"\d+", n) for n in names)))
    if any(len(set(c)) > 1 and sum(bool(_WHEN.fullmatch(v)) for v in c) >= 0.8 * len(c) for c in columns):
        return len(names)
    dense = [c for c in columns if len(nums := {int(v) for v in c}) > 2 and len(nums) >= 0.6 * (max(nums) - min(nums) + 1)]
    return len(set(zip(*dense)))


def crowded(names: Iterable[str]) -> str | None:
    """同一类名字的期数超过上限时，说出是哪一类。逐年、逐月的数值常这样一个个塞进汇总。"""
    groups: dict[str, list[str]] = {}
    for name in names:
        groups.setdefault(family(name), []).append(name)
    group = max(groups.values(), key=_points, default=[])
    return f"{group[0]} 这类共 {n} 个" if (n := _points(group) if group else 0) > MAX_PUBLIC_POINTS else None


def _is_grid(value: Any) -> bool:
    """等间隔的一串整数是参数档位或年份清单，不是数值。"""
    return (isinstance(value, (list, tuple)) and len(value) > 2 and all(type(v) is int for v in value)
            and len({b - a for a, b in zip(value, value[1:])}) == 1)


def _json_fields(value: Any, path: str = "") -> Iterator[tuple[str, Any]]:
    yield path, value
    items = value.items() if isinstance(value, dict) else enumerate(value) if isinstance(value, (list, tuple, set)) and not _is_grid(value) else ()
    for k, v in items:
        yield from _json_fields(v, f"{path}.{k}".lstrip(".") if isinstance(value, dict) else f"{path}[{k}]")


def _is_number(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) or isinstance(value, str) and bool(_DECIMAL.fullmatch(value.strip()))


def _series_in(value: Any, own: set[str] = frozenset()) -> str | None:
    """数「数字叶子」：位置只差下标或数字的算同一类，超过上限就是序列，不管套了几层。"""
    leaves = [(p, v) for p, v in _json_fields(value) if re.split(r"[.\[]", re.sub(r"^\[\d+\]\.?", "", p))[0] not in own]
    found = crowded(p or "最外层" for p, v in leaves if _is_number(v))
    if found:
        return f"字段 {found}"
    return next((f"字段 {p or '最外层'} 的文字里有{t}" for p, v in leaves if isinstance(v, str) and "\n" in v and (t := _table_in(v))), None)


def _table_in(text: str) -> str | None:
    """文字里一行一期的数表：带日期又带小数，或以年份开头的一行。"""
    points, first = 0, 0
    for i, line in enumerate(text.splitlines(), 1):
        dates = len(_DATE.findall(line))
        numbers = len(_DECIMAL.findall(_DATE.sub(" ", line)))
        year_row = bool(_YEAR_ROW.match(line)) and numbers
        if year_row or dates and numbers:
            # 一行写一整年（十二个月）或一行里连写多期，按期数算
            points += numbers if numbers >= MAX_PUBLIC_POINTS else max(1, min(dates, numbers))
            first = first or i
    return f"第 {first} 行起逐期的数值，共 {points} 处" if points > MAX_PUBLIC_POINTS else None


def _series_of(short: str, text: str) -> str | None:
    suffix, own = Path(short).suffix.lower(), _FLOW_FIELDS.get(Path(short).name, set())
    try:
        if suffix == ".json":
            return _series_in(json.loads(text), own)
        if suffix == ".jsonl":
            return _series_in([json.loads(x) for x in text.splitlines() if x.strip()], own)
        if suffix == ".py":
            for node in ast.walk(ast.parse(text)):
                if isinstance(node, (ast.List, ast.Tuple, ast.Dict, ast.Set)):
                    try:
                        found = _series_in(ast.literal_eval(node))
                    except (ValueError, TypeError):
                        continue
                    if found:
                        return f"第 {node.lineno} 行{found}"
    except (ValueError, SyntaxError):
        pass
    return _table_in(text)


# ---------------------------------------------------------------- 扫描
def hygiene(study: Study) -> list[str]:
    """将要入库或已经入库的文件里，有没有受限数据、个人路径、邮箱、密钥。

    工作区、暂存区、已跟踪三处都看：只查暂存区的话，提交之后就再也发现不了。
    """
    root, home = study.lab.root, str(Path.home())
    lock = inputs.read_lock(study.dir)
    private = study.private
    staged = tracked_names(study, "diff", "--cached", "--name-only", "--diff-filter=d", "-z")
    tracked = tracked_names(study, "ls-files", "-z", "--", study.rel)
    untracked = tracked_names(study, "ls-files", "-o", "--exclude-standard", "-z", "--", study.rel)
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
        guarded = private and name not in ok_inputs
        if guarded and Path(short).suffix.lower() not in PRIVATE_SUFFIX:
            out.append(f"{short} 可能含受限数据：输入许可不允许转发，这项研究只能入库 {'、'.join(sorted(PRIVATE_SUFFIX))}；移到 local/ 并取消跟踪")
            guarded = False
        for data in contents:
            out += _scan_text(short, data, home, guarded)
    return list(dict.fromkeys(out))


def _spoken(text: str) -> list[tuple[int, str]]:
    """Python 文件里的字符串与注释（行号，文字）。a@b.T 是矩阵乘法，不是邮箱。读不懂就整份都算。"""
    try:
        return [(t.start[0] + i, line) for t in tokenize.generate_tokens(io.StringIO(text).readline)
                if t.type in (tokenize.STRING, tokenize.COMMENT, tokenize.FSTRING_MIDDLE) for i, line in enumerate(t.string.splitlines())]
    except (tokenize.TokenError, SyntaxError):
        return list(enumerate(text.splitlines(), 1))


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

    def places(label, match):
        if fields is not None:
            return [f"字段 {p or '最外层'}" for p, v in fields if isinstance(v, str) and match(v)] or (["某个字段名"] if match(text) else [])
        lines = _spoken(text) if label == "邮箱" and short.endswith(".py") else enumerate(text.splitlines(), 1)
        return [f"第 {i} 行" for i, line in lines if match(line)]

    for label, pattern in _PERSONAL:
        spots = places(label, lambda s: bool(pattern.search(s)) or (label == "本机主目录路径" and home in s))
        if spots:
            out.append(f"{short} {spots[0]}有{label}；改成相对路径或删掉")
    if private and (found := _series_of(short, text)):
        out.append(f"{short} {found}，看着是逐期序列；输入许可不允许转发，只留汇总数，明细移到 local/。"
                   "不是逐期数值就换个写法：代码、编号加引号，修改记录里不写小数")
    return out
