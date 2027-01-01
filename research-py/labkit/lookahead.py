"""前视检查：截断重放、毒化重放与策略文件静态检查。

截断与毒化都作用在原始表上，再由研究的 build_panel 重建面板，所以「先用全样本算好再传入」也抓得到。
比较切点以前的值：决策、策略声明的字段与特征，以及不管声明没声明都会进净值的 close、现金收益、基准目标、终止表。
报告只有日期和名字，没有收益、净值或信号次数。

拦不住的：谎报可知时间；parse 里的跨行计算（截断发生在 parse 之后，只能提醒）；只在极少数决策日发生的偷看
（切点是抽样的）；幸存者偏差；数据源事后修订。见 design.md 第 3 节。
"""

from __future__ import annotations

import ast
import os
import pickle
import subprocess
import sys
import tempfile
from collections.abc import Iterator, Mapping, Sequence
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal

import numpy as np
import pandas as pd

from .errors import LabError
from .inputs import market_env, replay_market_env
from .types import KnownAt

ROOT = Path(__file__).resolve().parents[1]
REL_TOL = 1e-9                                 # 重建面板时末位舍入可能不同，真前视的差远大于它
CALENDAR = "calendar"


class ReplayCrashed(LabError):
    """重放时研究代码自己出错。不是前视，也不是通过。"""


@dataclass(frozen=True)
class LookaheadReport:
    status: Literal["pass", "lookahead", "nondeterministic"]
    first_bad_date: str | None = None
    what: Literal["decision", "field", "feature", "input"] | None = None
    name: str | None = None                    # 哪个字段或特征；决策为 "decide"；input 为 cash / benchmark / terminations
    cut: str | None = None                     # 在哪个切点发现的
    cuts: tuple[str, ...] = ()                 # 试过的切点：决策日，必要时加两个停牌日
    notes: tuple[str, ...] = ()                # 提醒：不影响 status，要人看一眼


# ---------------------------------------------------------------- 改原始表
def pick_cuts(days: Sequence[pd.Timestamp], n: int) -> list[pd.Timestamp]:
    """首、尾两个决策日，加中间均匀 n 个。偷看一天的策略只有切点紧挨决策日才会露馅。"""
    at = np.unique(np.linspace(0, len(days) - 1, n + 2).round().astype(int))
    return [days[i] for i in at]


def _halt_days(table: pd.DataFrame, column: str, calendar: pd.DatetimeIndex, first: pd.Timestamp | None = None,
               last: pd.Timestamp | None = None) -> pd.DatetimeIndex:
    """每段停牌或断数的第一天：之前、之后都有数，当天没有。回填这类前视只有切在这样的日子才露馅。

    只看日频序列：月频序列没有数的日子不是停牌。first、last 之间优先用别的资产当天有数的日子，都没有时才用整张表缺的日子。
    """
    table = table[table[column].notna()].sort_values(column)
    floats = [c for c in table.columns if pd.api.types.is_float_dtype(table[c].dtype)]
    row = calendar.searchsorted(table[column].dt.normalize())
    if not table[column].duplicated().any():
        series = [row[table[c].notna()] for c in floats]
    else:                                      # 长表：整行没有也算缺。同一天里不重复、取值最少的列是资产代码
        ids = [c for c in table.columns if c != column and c not in floats and not table.duplicated([column, c]).any()]
        if not ids or not floats:
            return calendar[:0]
        code = min(ids, key=lambda c: table[c].nunique())
        valid = table[floats].notna().all(axis=1).to_numpy()
        series = [at.to_numpy() for _, at in pd.Series(row[valid]).groupby(table[code].to_numpy()[valid])]
    after = [at[:-1][np.diff(at) > 1] + 1 for at in series if len(at) > 2 and np.median(np.diff(at)) == 1]
    if not after:
        return calendar[:0]
    found = np.unique(np.concatenate(after))
    found = found[(calendar[found] >= (first or calendar[0])) & (calendar[found] <= (last or calendar[-1]))]
    inside = np.isin(found, row)
    return calendar[found[inside] if inside.any() else found]


def _known_at(given: KnownAt | str) -> KnownAt:
    return KnownAt(given, "close") if isinstance(given, str) else given


def _future(table: pd.DataFrame, given: KnownAt | str, cut: pd.Timestamp, close_time: pd.Timedelta) -> np.ndarray:
    """切点收盘时还不知道的行。next_session 的零点值只是日期，切点当天的也还不知道，与视图的零点规则一致。"""
    known = _known_at(given)
    at = table[known.column]
    later = at > cut + close_time
    if known.rule == "next_session":
        later |= at == cut
    return later.to_numpy()


def truncate(raw: Mapping[str, pd.DataFrame], raw_time: Mapping[str, KnownAt | str], cut: pd.Timestamp,
             close_time: pd.Timedelta) -> dict[str, pd.DataFrame]:
    """只留切点收盘前已知的行。日历保留，否则最后一天判不出月末，会误报。"""
    return {n: t if n == CALENDAR else t.loc[~_future(t, raw_time[n], cut, close_time)] for n, t in raw.items()}


def _value_columns(table: pd.DataFrame, time_column: str) -> list[str]:
    """可以打乱的列。日期和标识列（资产代码、编号）不动，否则透视会撞上重复主键而崩溃。"""
    kinds = {c: table[c].dtype for c in table.columns if c != time_column}
    floats = [c for c, d in kinds.items() if pd.api.types.is_float_dtype(d)]
    others = [c for c, d in kinds.items() if c not in floats and not pd.api.types.is_datetime64_any_dtype(d)]
    one_row_per_time = not table[time_column].duplicated().any()

    def is_value(c: str) -> bool:
        many = table[c].nunique() > len(table) / 2
        number = pd.api.types.is_integer_dtype(kinds[c])
        if one_row_per_time:
            return not many or (number and not floats)
        return table.duplicated([time_column, c]).any() or (many and number)
    return floats + [c for c in others if is_value(c)]


def poison(raw: Mapping[str, pd.DataFrame], raw_time: Mapping[str, KnownAt | str], cut: pd.Timestamp,
           close_time: pd.Timedelta, *, seed: int, factor: float) -> dict[str, pd.DataFrame]:
    """把切点以后的值在时间上打乱，小数列再乘 factor。类型、行数、缺失位置和标识列都不变。"""
    rng = np.random.default_rng(seed)
    out = dict(raw)
    for name, table in raw.items():
        if name == CALENDAR:
            continue
        rows = np.flatnonzero(_future(table, raw_time[name], cut, close_time))
        shuffled = rng.permutation(rows)                       # 各列同一次序，最高价仍高于最低价
        changed = table.copy()
        for c in _value_columns(table, _known_at(raw_time[name]).column):
            column = table[c].copy()
            filled = rows[column.iloc[rows].notna().to_numpy()]
            source = shuffled if len(filled) == len(rows) else rng.permutation(filled)
            values = column.iloc[source].array
            column.iloc[filled] = values * factor if pd.api.types.is_float_dtype(column.dtype) else values
            changed[c] = column
        out[name] = changed
    return out


# ---------------------------------------------------------------- 比较
def _differs(a: pd.Series, b: pd.Series) -> np.ndarray:
    if pd.api.types.is_numeric_dtype(a.dtype) and pd.api.types.is_numeric_dtype(b.dtype):
        x, y = a.to_numpy(float, na_value=np.nan), b.to_numpy(float, na_value=np.nan)
        size = np.abs(x[np.isfinite(x)]).max(initial=0.0)
        return ~np.isclose(x, y, rtol=REL_TOL, atol=1e-12 * size, equal_nan=True)
    same = (a.astype(object) == b.astype(object)).to_numpy(bool) | (a.isna() & b.isna()).to_numpy()
    return ~same


def _field_diff(a: pd.DataFrame, b: pd.DataFrame, cut: pd.Timestamp) -> pd.Timestamp | None:
    a, b = a.loc[:cut], b.loc[:cut]
    days = a.index.union(b.index)
    a, b = a.reindex(days), b.reindex(days)
    bad = np.zeros(len(days), dtype=bool)
    for c in a.columns.union(b.columns, sort=False):
        blank = pd.Series(np.nan, index=days)
        bad |= _differs(a[c] if c in a else blank, b[c] if c in b else blank)
    return days[bad.argmax()] if bad.any() else None


def _feature_diff(a: tuple, b: tuple, pos: int) -> pd.Timestamp | None:
    (ta, tb) = (t.loc[seen <= pos].reset_index(drop=True) for t, seen in (a, b))
    n = min(len(ta), len(tb))
    bad = np.zeros(max(len(ta), len(tb)), dtype=bool)
    bad[n:] = True
    for c in ta.columns.union(tb.columns, sort=False):
        bad[:n] |= _differs(ta[c].iloc[:n], tb[c].iloc[:n]) if c in ta and c in tb else True
    if not bad.any():
        return None
    return min(t["available_at"].iloc[np.flatnonzero(bad[:len(t)])].min() for t in (ta, tb) if bad[:len(t)].any())


def _termination_diff(a: tuple, b: tuple, pos: int) -> pd.Timestamp | None:
    """按资产对齐：中间多一条、少一条时，后面的行不能跟着算不同。"""
    (ta, tb) = (t.loc[seen <= pos].set_index("asset") for t, seen in (a, b))
    assets = ta.index.union(tb.index)
    ta, tb = ta.reindex(assets), tb.reindex(assets)
    bad = np.logical_or.reduce([_differs(ta[c], tb[c]) for c in ("last_bar", "ratio", "available_at")])
    return min(t["available_at"][bad].min() for t in (ta, tb) if t["available_at"][bad].notna().any()) if bad.any() else None


def _same_target(a: Mapping[str, float] | None, b: Mapping[str, float] | None) -> bool:
    if a is None or b is None:
        return a is b
    return all(abs(a.get(k, 0.0) - b.get(k, 0.0)) <= REL_TOL for k in {*a, *b})


def _first_difference(base: dict, other: dict, cut: pd.Timestamp) -> tuple[pd.Timestamp, str, str] | None:
    """切点以前第一处不同。同一天里数据排在决策前面：它们是原因。"""
    found = [(d, "field", n) for n in base["fields"]
             if (d := _field_diff(base["fields"][n], other["fields"][n], cut)) is not None]
    pos = int(base["calendar"].searchsorted(cut))
    found += [(d.normalize(), "feature", n) for n in base["features"]
              if (d := _feature_diff(base["features"][n], other["features"][n], pos)) is not None]
    if (d := _field_diff(base["cash"], other["cash"], cut)) is not None:
        found.append((d, "input", "cash"))
    if (d := _termination_diff(base["terminations"], other["terminations"], pos)) is not None:
        found.append((d.normalize(), "input", "terminations"))
    for key, what, name in (("benchmark", "input", "benchmark"), ("decisions", "decision", "decide")):
        a, b = ({d: w for d, w in r[key].items() if d <= cut} for r in (base, other))
        found += [(d, what, name) for d in sorted({*a, *b})
                  if d not in a or d not in b or not _same_target(a[d], b[d])][:1]
    return min(found, key=lambda x: x[0], default=None)


# ---------------------------------------------------------------- 重放
def _replay(study: Path, raw: Mapping[str, pd.DataFrame], until: pd.Timestamp | None, hash_seed: int,
            snapshot_env: Mapping[str, str]) -> dict[str, Any]:
    with tempfile.TemporaryDirectory(prefix="labkit-replay-") as folder:
        job, out = Path(folder) / "job.pkl", Path(folder) / "out.pkl"
        with job.open("wb") as f:              # 直接写文件：全市场的表有上 GB，不在内存里多留一份
            pickle.dump({"study": str(study), "raw": dict(raw), "until": until, "out": str(out)}, f)
        path = os.pathsep.join(p for p in (str(ROOT), os.environ.get("PYTHONPATH")) if p)
        env = {**os.environ, **replay_market_env(snapshot_env, Path(folder)), "PYTHONPATH": path,
               "PYTHONHASHSEED": str(hash_seed), "PYTHONDONTWRITEBYTECODE": "1"}
        # 研究代码打印的内容可能含收益，一律丢弃
        done = subprocess.run([sys.executable, "-m", "labkit._replay", str(job)], cwd=folder, env=env,
                              stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        if not out.exists():
            return {"crash": f"重放进程异常退出，返回码 {done.returncode}"}
        with out.open("rb") as f:
            return pickle.load(f)


def _fit_in_memory(raw: Mapping[str, pd.DataFrame], memory: int | None = None) -> int:
    """一半内存放得下几个重放。实测一个重放前后要占原始表的五倍左右；全市场原始表近 1 GB，24 GB 的电脑同时跑两个。"""
    memory = memory or os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES")
    size = sum(int(table.memory_usage().sum()) for table in raw.values())
    return max(1, int(memory / 2 // max(5 * size, 1)))


def _check_tables(raw: Mapping[str, pd.DataFrame], raw_time: Mapping[str, KnownAt | str],
                  calendar: pd.DatetimeIndex) -> list[str]:
    """核对 raw_time 写得对不对，返回提醒。"""
    notes = []
    for name, table in raw.items():
        if name == CALENDAR:
            continue
        given = raw_time.get(name)
        known = None if given is None else _known_at(given)
        if known is None or not pd.api.types.is_datetime64_dtype(table.get(known.column)):
            raise ValueError(f"原始表 {name} 没有在 raw_time 里写明可知日期列，或该列不是不带时区的时间类型")
        if known.rule not in ("close", "next_session"):
            raise ValueError(f"原始表 {name} 的 KnownAt 规则只能是 close 或 next_session，收到 {known.rule!r}")
        days = table[known.column].dropna().dt.normalize()
        off = days[~days.isin(calendar)]
        if isinstance(given, str) and len(off):
            notes.append(f"原始表 {name} 的 {given} 有 {off.nunique()} 个日期不在交易日历里（如 {off.iloc[0].date()}），像是公告日期。"
                         f"只写列名等于「当天收盘即知」；若只有公告日期，请改写成 KnownAt(\"{given}\", \"next_session\")")
    return notes


def check_study(study_def: Path, raw: Mapping[str, pd.DataFrame], *, cuts: int = 8) -> LookaheadReport:
    """重放一项研究。先用相同数据跑两遍（哈希种子不同），再在各切点截断、毒化各跑一遍。

    切点是首、尾两个决策日加中间 cuts 个；日频表有停牌而切点都没碰上时，每张表再加首、尾两个停牌日。
    研究代码自己出错时抛 ReplayCrashed；切点里只要有一处查出前视，就报前视。
    """
    study = Path(study_def).resolve()
    dates = raw.get(CALENDAR)
    if dates is not None and not (dates.shape[1] == 1 and pd.api.types.is_datetime64_any_dtype(dates.iloc[:, 0])):
        raise ValueError(f"原始表 {CALENDAR} 只许有一列日期，现有 {list(dates.columns)}；它不截断也不打乱，别的内容请另放一张表")
    notes = tuple(parse_notes(study))
    snapshot_env = market_env()
    # 每个子进程都要重新导入 pandas，并行四个足够，再多只会抢内存
    workers = min(4, os.cpu_count() or 1, _fit_in_memory(raw))
    with ThreadPoolExecutor(max_workers=workers) as pool:
        first, second = pool.map(lambda seed: _replay(study, raw, None, seed, snapshot_env), (1, 2))
        for run in (first, second):
            if "lookahead" in run:
                return LookaheadReport("lookahead", str(run["lookahead"].date()), "decision", "decide", notes=notes)
            if "crash" in run:
                raise ReplayCrashed(f"研究代码在完整数据上就出错：{run['crash']}。先修好再检查，这不是前视")
        raw_time, close_time = first["raw_time"], first["close_time"]
        notes += tuple(_check_tables(raw, raw_time, first["calendar"]))
        diff = _first_difference(first, second, max(first["decisions"], default=first["calendar"][-1]))
        if diff:
            return LookaheadReport("nondeterministic", str(diff[0].date()), diff[1], diff[2], notes=notes)
        if not first["decisions"]:
            raise ReplayCrashed("整段数据里策略一次都没被问到，无从检查；请核对 lookback、schedule 与起止日期")
        points = pick_cuts(sorted(first["decisions"]), cuts)
        extra: set[pd.Timestamp] = set()
        for n, t in raw.items():               # 逐表补：一张表的停牌不能顶替另一张表的
            if n != CALENDAR and (k := _known_at(raw_time[n])).rule == "close":
                halts = _halt_days(t, k.column, first["calendar"], points[0], points[-1])
                if len(halts) and not set(halts) & set(points):
                    extra |= {halts[0], halts[-1]}
        points = sorted({*points, *extra})

        del second, run                        # 全市场研究一份结果就近 1 GB

        def one(job: tuple[int, pd.Timestamp, str]) -> dict[str, Any]:
            """重放完当场比，只留结论：二十来份结果攒到最后再比，全市场研究要占二十多 GB。"""
            i, cut, mode = job
            changed = (truncate(raw, raw_time, cut, close_time) if mode == "截断" else
                       poison(raw, raw_time, cut, close_time, seed=i, factor=2.0 if i % 2 else 0.5))
            got = _replay(study, changed, cut, 1, snapshot_env)
            return got if "crash" in got or "lookahead" in got else {"diff": _first_difference(first, got, cut)}
        jobs = [(i, cut, mode) for i, cut in enumerate(points) for mode in ("截断", "毒化")]
        results = list(pool.map(one, jobs))

    labels = tuple(str(c.date()) for c in points)
    bad, crashed = [], []
    for (_, cut, mode), got in zip(jobs, results):
        if "crash" in got and cut in extra:    # 不是决策日，研究代码本来不必处理数据只到这天的情形
            notes += (f"补加的停牌日切点 {cut.date()} {mode}后跑不出来（{got['crash']}），已跳过",)
        elif "crash" in got:
            crashed.append(f"{cut.date()} {mode}后重放出错：{got['crash']}")
        elif "lookahead" in got:
            bad.append((got["lookahead"], "decision", "decide", cut))
        elif got["diff"]:
            bad.append((*got["diff"], cut))
    if bad:
        date, what, name, cut = min(bad, key=lambda x: (x[0], x[1] == "decision"))
        return LookaheadReport("lookahead", str(date.date()), what, name, str(cut.date()), labels, notes)
    if crashed:
        raise ReplayCrashed(f"{crashed[0]}。这不是前视，但也没有通过：研究代码要能处理数据只到切点的情形")
    return LookaheadReport("pass", cuts=labels, notes=notes)


# ---------------------------------------------------------------- 静态检查
DATA_MODULES = ("factorlab", "labkit.inputs", "akshare", "baostock", "yfinance", "requests", "urllib", "http", "socket",
                "sqlite3", "random", "secrets", "pyarrow", "fastparquet", "polars", "duckdb", "h5py", "sqlalchemy",
                "pickle", "joblib", "shelve", "subprocess")
READERS = ("numpy.load", "numpy.loadtxt", "numpy.genfromtxt", "numpy.fromfile", "numpy.memmap", "open", "io.open",
           "pandas.HDFStore", "pandas.ExcelFile")
READ_METHODS = ("read_text", "read_bytes", "open")
CLOCKS = ("now", "utcnow", "today")
CROSS_ROW = ("rolling", "expanding", "ewm", "shift", "diff", "pct_change", "rank", "mean", "median", "std", "var", "quantile",
             "ffill", "bfill", "interpolate", "cumsum", "cumprod", "cummax", "cummin")


def _within(name: str, modules: Sequence[str]) -> bool:
    return any(name == m or name.startswith(m + ".") for m in modules)


def _imports(node: ast.AST) -> Iterator[tuple[str, str]]:
    """（本地名字，完整模块路径）。"""
    if isinstance(node, ast.Import):
        for a in node.names:
            yield (a.asname or a.name.split(".")[0], a.name if a.asname else a.name.split(".")[0])
    elif isinstance(node, ast.ImportFrom) and not node.level:
        for a in node.names:
            yield a.asname or a.name, f"{node.module}.{a.name}"


def _parse_only(tree: ast.Module) -> tuple[set[str], set[int], list[ast.AST]]:
    """只被 StudySpec(parse=…) 用到的顶层函数名、parse 参数节点的 id，以及 parse 会执行到的全部节点。"""
    defs = {n.name: n for n in tree.body if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef))}
    given = [k.value for n in ast.walk(tree) if isinstance(n, ast.Call) and ast.unparse(n.func).endswith("StudySpec")
             for k in n.keywords if k.arg == "parse"]
    skip = {id(v) for v in given}

    def reach(nodes: Sequence[ast.AST], skip: set[int]) -> set[str]:
        seen: set[str] = set()
        todo = list(nodes)
        while todo:
            for name in (x.id for x in _walk(todo.pop(), skip) if isinstance(x, ast.Name)):
                if name in defs and name not in seen:
                    seen.add(name)
                    todo.append(defs[name])
        return seen
    from_parse = reach(given, set())
    rest = [n for n in tree.body if getattr(n, "name", None) not in from_parse]
    return from_parse - reach(rest, skip), skip, [*given, *(defs[n] for n in from_parse)]


def _walk(node: ast.AST, skip: set[int]) -> Iterator[ast.AST]:
    if id(node) in skip:
        return
    yield node
    for child in ast.iter_child_nodes(node):
        yield from _walk(child, skip)


def parse_notes(path: Path) -> list[str]:
    """parse 里的跨行方法。parse 先于截断执行，用全样本算出的值查不出来；这里只提醒，不判断对错。

    只看 study_def.py 自己的代码，看不到从别的文件导入的函数。
    """
    _, _, nodes = _parse_only(ast.parse(Path(path).read_text(encoding="utf-8")))
    used: dict[int, dict[str, None]] = {}
    for call in (x for n in nodes for x in ast.walk(n) if isinstance(x, ast.Call) and isinstance(x.func, ast.Attribute)):
        if call.func.attr in CROSS_ROW:
            used.setdefault(call.lineno, {})[call.func.attr] = None
    return [f"第 {line} 行：parse 里用了 {'、'.join(names)}。parse 在截断之前就看到全部数据，跨行计算混进未来也查不出来；"
            "请挪到 build_panel" for line, names in sorted(used.items())]


def check_strategy_source(path: Path) -> list[str]:
    """策略文件不得导入数据层、读文件、用全局随机数或读系统时钟。返回问题列表，空 = 没有发现。

    study_def.py 里的 parse 本来就要读文件：只豁免它和只被它用到的函数。
    """
    tree = ast.parse(Path(path).read_text(encoding="utf-8"))
    exempt, skip, _ = _parse_only(tree)
    alias = {local: full for node in ast.walk(tree) for local, full in _imports(node)}
    checked = [x for n in tree.body if getattr(n, "name", None) not in exempt for x in _walk(n, skip)]
    used = {x.id for x in checked if isinstance(x, ast.Name)}
    anywhere = {x.id for x in ast.walk(tree) if isinstance(x, ast.Name)}
    found: list[tuple[int, str]] = []
    for node in checked:
        for local, full in _imports(node):
            only_parse = local in anywhere and local not in used
            if _within(full, DATA_MODULES) and not only_parse:
                found.append((node.lineno, f"导入了 {full}；策略只能从 view 取数据和随机数"))
            elif full.startswith("numpy.random.") and full.split(".")[-1] not in ("default_rng", "Generator"):
                found.append((node.lineno, f"导入了全局随机数 {full}；请用 view.rng()"))
        if not isinstance(node, ast.Call):
            continue
        shown = ast.unparse(node.func)
        head, _, tail = shown.partition(".")
        full = alias.get(head, head) + (f".{tail}" if tail else "")
        method = shown.rsplit(".", 1)[-1] if "." in shown else ""
        if full.startswith("numpy.random.") and not (full.endswith((".default_rng", ".Generator")) and node.args):
            found.append((node.lineno, f"用了全局或没有种子的随机数 {shown}；请用 view.rng()"))
        elif full in READERS or full.startswith("pandas.read_") or method in READ_METHODS:
            found.append((node.lineno, f"读文件 {shown}；数据请由 parse 读入、经 build_panel 传入"))
        elif method in CLOCKS or full in ("time.time", "time.time_ns"):
            found.append((node.lineno, f"读系统时钟 {shown}；请用 view.now"))
    return [f"第 {line} 行：{text}" for line, text in sorted(found)]
