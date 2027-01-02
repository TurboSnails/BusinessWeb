"""前视检查：截断重放、毒化重放与策略文件静态检查。

截断与毒化都作用在原始表上，再由研究的 build_panel 重建面板，所以「先用全样本算好再传入」也抓得到。
比较截至切点的日程、决策、状态、策略与基准的成交和估值、策略声明的字段与特征，以及现金收益、基准目标和终止表。
报告只有日期和名字，没有收益、净值或信号次数。

拦不住的：谎报可知时间、未被静态检查识别的 parse 跨行计算（截断发生在 parse 之后）、未覆盖的日期、
幸存者偏差、数据源事后修订。见 design.md 第 3 节。
"""

from __future__ import annotations

import ast
import math
import os
import pickle
import subprocess
import sys
import tempfile
from collections.abc import Iterator, Mapping, Sequence
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from itertools import pairwise
from pathlib import Path
from typing import Any, Literal

import numpy as np
import pandas as pd

from .closure import local_import_ref
from .errors import LabError, Refused
from .inputs import market_env, replay_market_env
from .types import KnownAt

ROOT = Path(__file__).resolve().parents[1]
REL_TOL = 1e-9                                 # 重建面板时末位舍入可能不同，真前视的差远大于它
CALENDAR = "calendar"
AUTO_FULL_DAYS = 128
AUTO_FULL_BYTES = 512 * 1024**2              # 原始表字节数 × 切点数，每种重放各算一遍


class ReplayCrashed(LabError):
    """重放时研究代码自己出错。不是前视，也不是通过。"""


@dataclass(frozen=True)
class LookaheadReport:
    status: Literal["pass", "lookahead", "nondeterministic"]
    first_bad_date: str | None = None
    what: Literal["decision", "field", "feature", "input"] | None = None
    name: str | None = None                    # 字段、特征、决策步骤或受影响的输入项
    cut: str | None = None                     # 在哪个切点发现的
    cuts: tuple[str, ...] = ()                 # 实际检查的日程、成交与停牌切点
    notes: tuple[str, ...] = ()                # 提醒：不影响 status，要人看一眼
    decision_dates: dict[str, str | None] | None = None  # 仅通过检查的完整基线提供，不含目标内容


# ---------------------------------------------------------------- 改原始表
def pick_cuts(days: Sequence[pd.Timestamp], n: int) -> list[pd.Timestamp]:
    """首、尾两个决策日，加中间均匀 n 个。偷看一天的策略只有切点紧挨决策日才会露馅。"""
    if type(n) is not int or n < 0:
        raise ValueError("cuts 须为非负整数")
    return _spread(days, n + 2)


def _spread(days: Sequence[pd.Timestamp], limit: int) -> list[pd.Timestamp]:
    if len(days) <= limit:
        return list(days)
    at = np.linspace(0, len(days) - 1, limit).round().astype(int)
    return [days[i] for i in at]


def _within_budget(count: int, raw_bytes: int) -> bool:
    return count <= AUTO_FULL_DAYS and count * raw_bytes <= AUTO_FULL_BYTES


def _first_target(decisions: Mapping) -> pd.Timestamp | None:
    """只调用但没有给目标时仍要等。空仓目标 {} 已是一次决策。"""
    return min((pd.Timestamp(d) for d, target in decisions.items() if target is not None), default=None)


def decision_dates(decisions: Mapping) -> dict[str, str | None]:
    """首次调用允许返回 None。缺少任何目标和首次目标是全现金须能区分。"""
    first = min(map(pd.Timestamp, decisions), default=None)
    target = _first_target(decisions)
    return {"first_call": first.date().isoformat() if first is not None else None,
            "first_target": target.date().isoformat() if target is not None else None}


def _first_target_cuts(days: list[pd.Timestamp], decisions: Mapping) -> set[pd.Timestamp]:
    """有了下一期数据，策略也可能把原本更早的首次目标改成等待。两次调用都要重放。"""
    for i, d in enumerate(days):
        if decisions[d] is not None:
            return set(days[max(0, i - 1):i + 1])
    return set()


def _decision_cuts(decisions: Mapping, mode: str, raw_bytes: int) -> list[pd.Timestamp]:
    """小样本逐日查。长样本保留原切点，另查首次目标、稀疏的目标变化及其余区间。"""
    days = sorted(decisions)
    if mode == "full" or _within_budget(len(days), raw_bytes):
        return days
    limit = 16 if raw_bytes > 32 * 1024**2 else 32
    if len(days) <= limit:
        return days
    points = set(pick_cuts(days, 8)) | _first_target_cuts(days, decisions)
    changes = [d for prev, d in pairwise(days) if d not in points
               and not _same_target(decisions[prev], decisions[d])]
    # 变化密集时也留出一半的新增切点，覆盖目标不变、字段或策略状态却用了未来的情形。
    points.update(_spread(changes, (limit - len(points)) // 2))
    remaining = [d for d in days if d not in points]
    points.update(_spread(remaining, limit - len(points)))
    return sorted(points)


def _additional_cuts(run: dict, size: int, cuts: int | None) -> set[pd.Timestamp]:
    """隐去的日程也可能受未来行情影响。成交费率等则可能只在成交当天暴露前视。"""
    skipped = run["skipped"]
    if cuts is not None:
        return set(_spread(skipped, 2))
    fills = sorted(run["fills"].keys() - run["decisions"].keys())
    total = len(run["decisions"]) + len(skipped) + len(fills)
    if run["lookahead_mode"] == "full" or _within_budget(total, size):
        return set(skipped).union(fills)
    return set(_spread(skipped, 2)).union(_spread(fills, 4))


def _valuation_cuts(run: dict, size: int) -> set[pd.Timestamp]:
    """没有交易的持有日也会估值。仅从引擎实际走过的日期选，日历多出的未来不算。"""
    days = run["portfolio"].keys()
    total = len(days | run["decisions"].keys() | set(run["skipped"]))
    if run["lookahead_mode"] == "full" or _within_budget(total, size):
        return set(days)
    holding = sorted(days - run["decisions"].keys() - run["fills"].keys())
    return set(_spread(holding, 4))


def _benchmark_cuts(run: dict, size: int, covered: set[pd.Timestamp]) -> set[pd.Timestamp]:
    """两本账共用交易日历。单独补基准的预备决策、调仓和成交，避免被主策略的密集日程挤掉。"""
    days = set(run["benchmark_days"])
    fills = run["benchmark_fills"].keys()
    if run["lookahead_mode"] == "full" or _within_budget(len(days | fills | covered), size):
        return (days | fills) - covered
    return set(_spread(sorted(days - covered), 4)).union(_spread(sorted(fills - covered), 4))


def check_first_decision(decisions: Mapping, expected: str | None, scheduled: pd.Timestamp | None = None) -> None:
    """有预注册日期时核对首次目标；未声明时防止日程被历史不足静默推迟。"""
    if expected is not None:
        actual = _first_target(decisions)
        if actual != pd.Timestamp(expected):
            got = str(actual.date()) if actual is not None else "没有给出目标"
            raise Refused(f"首次决策日与预注册不符，预期 {expected}，实际 {got}。"
                          "核对 lookback、数据起点和日程。空仓目标 {} 算一次决定，None 表示不调仓")
    elif scheduled is not None and decisions and min(decisions) > scheduled:
        raise Refused(f"首次决策日被推迟，日程应从 {scheduled.date()} 开始，实际首次调用在 {min(decisions).date()}。"
                      "核对 lookback 和各字段的起始日。若预注册要求稍后开始，请填写 expected_first_decision")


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
        later |= (at == cut) | (at == cut + close_time)
    return later.to_numpy()


def truncate(raw: Mapping[str, pd.DataFrame], raw_time: Mapping[str, KnownAt | str], cut: pd.Timestamp,
             close_time: pd.Timedelta) -> dict[str, pd.DataFrame]:
    """只留切点收盘前已知的行。日历保留，否则最后一天判不出月末，会误报。"""
    return {n: t.copy() if n == CALENDAR else t.loc[~_future(t, raw_time[n], cut, close_time)] for n, t in raw.items()}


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
    # 只对浮点重建误差放宽。整数转成 double 会丢低位，整列最大值也不能决定其他行的容差。
    if pd.api.types.is_float_dtype(a.dtype) and pd.api.types.is_float_dtype(b.dtype):
        x, y = a.to_numpy(float, na_value=np.nan), b.to_numpy(float, na_value=np.nan)
        return ~np.isclose(x, y, rtol=REL_TOL, atol=1e-12, equal_nan=True)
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


def _same_state(a: Any, b: Any) -> bool:
    """策略接收 JSON 副本，可能按插入顺序遍历字典。只容忍浮点末位误差。"""
    if type(a) is not type(b):
        return False
    if isinstance(a, float):
        return math.isclose(a, b, rel_tol=REL_TOL, abs_tol=1e-12)
    if isinstance(a, dict):
        return list(a) == list(b) and all(_same_state(a[k], b[k]) for k in a)
    if isinstance(a, list):
        return len(a) == len(b) and all(_same_state(x, y) for x, y in zip(a, b))
    return a == b


def _first_difference(base: dict, other: dict, cut: pd.Timestamp) -> tuple[pd.Timestamp, str, str] | None:
    """切点以前第一处不同。同一天里数据排在决策前面：它们是原因。"""
    # 可知时间规则和读取清单在建面板时就已生效。只比较共有字段会放过新增项，单向索引又会漏处理删除项。
    calendars = [r["calendar"][:r["calendar"].searchsorted(cut, side="right")] for r in (base, other)]
    start = min((days[0] for days in calendars if len(days)), default=cut)
    for name in ("fields", "features"):
        if base[name].keys() != other[name].keys():
            return start, "input", name
    # end 是实际重放截止点，允许截短。登记区间、首次目标日期和检查模式必须固定。
    for name in ("close_time", "study_window", "expected", "lookahead_mode"):
        if base[name] != other[name]:
            return start, "input", name
    # 成交安排在发单时就应已知。等到成交日才比账本，决定延迟的未来收盘价已可见。
    if base["fill"] != other["fill"]:
        issued = (d for run in (base, other) for d in [*run["benchmark_days"], _first_target(run["decisions"])]
                  if d is not None and d <= cut)
        return min(issued, default=cut), "input", "fill"
    rules = [{k: _known_at(v) for k, v in r["raw_time"].items()} for r in (base, other)]
    if rules[0] != rules[1]:
        return start, "input", "raw_time"

    found = []
    a_days, b_days = calendars
    if not a_days.equals(b_days):
        changed = a_days.symmetric_difference(b_days)
        if len(changed):
            found.append((changed.min(), "input", "calendar"))
    found += [(d, "field", n) for n in base["fields"]
             if (d := _field_diff(base["fields"][n], other["fields"][n], cut)) is not None]
    pos = min(len(a_days), len(b_days)) - 1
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
    # 目标相同也可能偷看未来。缺少整次调用由上面的 decide 报告，备注和读取明细不进入报告。
    common = sorted(d for d in base["decisions"] if d <= cut and d in other["decisions"])
    for key, name in (("states", "state"), ("decision_notes", "note"), ("reads", "reads")):
        for d in common:
            if not _same_state(base[key][d], other[key][d]):
                found.append((d, "decision", name))
                break
    skipped = set(base["skipped"]).symmetric_difference(other["skipped"])
    if skipped and min(skipped) <= cut:
        found.append((min(skipped), "decision", "schedule"))
    for key in ("fills", "portfolio", "benchmark_fills", "benchmark_portfolio"):
        for d in sorted(base[key].keys() | other[key].keys()):
            if d > cut:
                break
            if not _same_state(base[key].get(d), other[key].get(d)):
                found.append((d, "input", key))
                break
    # 优先指出实际发生差异的日期和内容。若截至切点输出恰好一致，首次调用所用的
    # 回看窗口和调仓日程仍不能依赖未来数据。还没实际调用时继续按跳过的日程核对。
    if not found and common:
        for name in ("lookback", "schedule"):
            if base[name] != other[name]:
                return common[0], "input", name
    return min(found, key=lambda x: x[0], default=None)


# ---------------------------------------------------------------- 重放
def _replay(study: Path, raw: Mapping[str, pd.DataFrame], until: pd.Timestamp | None, hash_seed: int,
            snapshot_env: Mapping[str, str], *, parse_paths: Mapping[str, Path] | None = None) -> dict[str, Any]:
    with tempfile.TemporaryDirectory(prefix="labkit-replay-") as folder:
        job, out = Path(folder) / "job.pkl", Path(folder) / "out.pkl"
        with job.open("wb") as f:              # 直接写文件：全市场的表有上 GB，不在内存里多留一份
            job_data = {"study": str(study), "raw": dict(raw), "until": until, "out": str(out)}
            if parse_paths is not None:
                if until is not None or raw:
                    raise ValueError("截断和毒化重放不能接收完整输入路径")
                job_data["parse_paths"] = {name: path.absolute() for name, path in parse_paths.items()}
            pickle.dump(job_data, f)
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


def _raw_size(raw: Mapping[str, pd.DataFrame]) -> int:
    return sum(int(table.memory_usage(deep=True).sum()) for table in raw.values())


def _fit_in_memory(raw: Mapping[str, pd.DataFrame] | int, memory: int | None = None) -> int:
    """一半内存放得下几个重放。实测一个重放前后要占原始表的五倍左右；全市场原始表近 1 GB，24 GB 的电脑同时跑两个。"""
    memory = memory or os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES")
    size = raw if isinstance(raw, int) else _raw_size(raw)
    return max(1, int(memory / 2 // max(5 * size, 1)))


def check_calendar_table(raw: Mapping[str, pd.DataFrame]) -> None:
    dates = raw.get(CALENDAR)
    if dates is not None and not (dates.shape[1] == 1 and pd.api.types.is_datetime64_dtype(dates.iloc[:, 0])
                                  and not dates.iloc[:, 0].isna().any()):
        raise ValueError(f"原始表 {CALENDAR} 只许有一列日期，现有 {list(dates.columns)}；它不截断也不打乱，别的内容请另放一张表")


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
        if table[known.column].isna().any():
            raise ValueError(f"原始表 {name} 的可知时间列 {known.column} 有空值，无法核对前视")
        days = table[known.column].dt.normalize()
        off = days[~days.isin(calendar)]
        if isinstance(given, str) and len(off):
            notes.append(f"原始表 {name} 的 {given} 有 {off.nunique()} 个日期不在交易日历里（如 {off.iloc[0].date()}），像是公告日期。"
                         f"只写列名等于「当天收盘即知」；若只有公告日期，请改写成 KnownAt(\"{given}\", \"next_session\")")
    return notes


def check_study(study_def: Path, raw: Mapping[str, pd.DataFrame], *, cuts: int | None = None,
                parse_paths: Mapping[str, Path] | None = None) -> LookaheadReport:
    """重放一项研究。先用相同数据跑两遍（哈希种子不同），再在各切点截断、毒化各跑一遍。

    从研究目录体检时另用锁定输入按正式运行顺序执行一次 parse，防止解析副作用改变策略。
    默认按研究声明和数据规模选择切点。显式给 cuts 时在首尾及中间 cuts 个以外，仍必查首次目标及前一次调用。
    首次调用前被历史不足跳过的日程至少查首尾。默认另查策略与基准的成交日、持有日和每张日频表首、尾两个停牌日。
    研究代码自己出错时抛 ReplayCrashed；切点里只要有一处查出前视，就报前视。
    """
    study = Path(study_def).resolve()
    check_calendar_table(raw)
    issues, reminders = check_parse_source(study)
    if issues:
        raise Refused("；".join(issues))
    notes = tuple(reminders)
    snapshot_env = market_env()
    # 每个子进程都要重新导入 pandas，并行四个足够，再多只会抢内存
    size = _raw_size(raw)
    workers = min(4, os.cpu_count() or 1, _fit_in_memory(size))
    with ThreadPoolExecutor(max_workers=workers) as pool:
        first, second = pool.map(lambda seed: _replay(study, raw, None, seed, snapshot_env), (1, 2))
        for run in (first, second):
            if "lookahead" in run:
                return LookaheadReport("lookahead", str(run["lookahead"].date()), "decision", "decide", notes=notes)
            if "crash" in run:
                raise ReplayCrashed(f"研究代码在完整数据上就出错：{run['crash']}。先修好再检查，这不是前视")
        raw_time, close_time = first["raw_time"], first["close_time"]
        notes += tuple(_check_tables(raw, raw_time, first["calendar"]))
        diff = _first_difference(first, second, max(first["end"], second["end"]))
        if diff:
            return LookaheadReport("nondeterministic", str(diff[0].date()), diff[1], diff[2], notes=notes)
        del second, run                        # 全市场研究一份结果就近 1 GB
        if parse_paths is not None:
            # 只给完整基线传入路径。切点隔离不变，不允许重放用完整文件复原被移除的未来行。
            parsed = _replay(study, {}, None, 1, snapshot_env, parse_paths=parse_paths)
            if "crash" in parsed:
                raise ReplayCrashed(f"按正式顺序执行 parse 后重放出错：{parsed['crash']}")
            if "lookahead" in parsed:
                return LookaheadReport("lookahead", str(parsed["lookahead"].date()), "decision", "decide", notes=notes)
            diff = _first_difference(first, parsed, max(first["end"], parsed["end"]))
            if diff:
                raise Refused(f"按正式顺序执行 parse 与直接重放原始表不一致，首次差异 {diff[0].date()}（{diff[1]} {diff[2]}）。"
                              "请检查解析过程是否改变了全局状态，计算逻辑应放在 build_panel 中")
            del parsed
            notes += ("用锁定输入从 parse 开始的完整重放已与原始表基线核对一致",)
        # 只验证完整基线。截断后首个目标消失应报前视，不能误判为预注册错误。
        check_first_decision(first["decisions"], first["expected"], next(iter(first["skipped"]), None))
        if not first["decisions"]:
            raise ReplayCrashed("整段数据里策略一次都没被问到，无从检查；请核对 lookback、schedule 与起止日期")
        days = sorted(first["decisions"])
        original = pick_cuts(days, 8 if cuts is None else cuts)
        if cuts is None:
            points = _decision_cuts(first["decisions"], first["lookahead_mode"], size)
            if first["expected"] is not None:
                notes += (f"首次决策日与预注册一致（{first['expected']}）",)
            if len(points) == len(first["decisions"]):
                notes += ("前视检查已逐个决策日做截断和毒化重放",)
            else:
                notes += ('前视检查采用抽样重放，可能漏掉极少数决策日的前视。可在 StudySpec 设置 lookahead_mode="full" 逐日检查',)
        else:
            # 保留原抽样点和对应的毒化种子。首次给目标可能在第一次调用之后。
            points = sorted(set(original) | _first_target_cuts(days, first["decisions"]))
        old_probes = set(original)
        required = set(points) | _additional_cuts(first, size, cuts)
        probes = required.copy()
        if cuts is None:
            coverage = (set(first["skipped"]) | first["fills"].keys()) - first["decisions"].keys()
            if coverage:
                notes += (("另查首次调用前的日程与成交日，超出预算的部分采用抽样" if coverage - required
                           else "另查首次调用前的全部日程与全部成交日"),)
        for n, t in raw.items():               # 逐表补：一张表的停牌不能顶替另一张表的
            if n != CALENDAR and (k := _known_at(raw_time[n])).rule == "close":
                halts = _halt_days(t, k.column, first["calendar"], points[0], points[-1])
                if len(halts):
                    if not set(halts).intersection(original):
                        old_probes.update((halts[0], halts[-1]))
                    if cuts is None:
                        probes.update((halts[0], halts[-1]))
        # 扩大覆盖不能改变原有切点的毒化种子和倍数，否则原本会触发的阈值可能不再触发。
        order = sorted(old_probes) + sorted(probes - old_probes)
        if cuts is None:
            valuations = _valuation_cuts(first, size)
            order += sorted(valuations - probes - old_probes)
            required.update(valuations)
            notes += (("逐个估值日核对账户变化" if first["portfolio"].keys() <= required
                       else '持有日估值采用抽查，可能漏掉单日前视。设置 lookahead_mode="full" 可逐日核对'),)
            # 保持已有重放切点及其毒化种子。基准可能在主策略完全没有持仓时单独成交。
            bench_events = set(first["benchmark_days"]) | first["benchmark_fills"].keys()
            if bench_events:
                extra = _benchmark_cuts(first, size, set(order))
                order += sorted(extra)
                required.update(bench_events.intersection(order))
                notes += (("逐个核对基准决策日和成交日" if bench_events <= required
                           else '基准决策日和成交日采用抽查，设置 lookahead_mode="full" 可逐日核对'),)
        points = sorted(order)

        def one(job: tuple[int, pd.Timestamp, str]) -> dict[str, Any]:
            """重放完当场比，只留结论：二十来份结果攒到最后再比，全市场研究要占二十多 GB。"""
            i, cut, mode = job
            changed = (truncate(raw, raw_time, cut, close_time) if mode == "截断" else
                       poison(raw, raw_time, cut, close_time, seed=i, factor=2.0 if i % 2 else 0.5))
            got = _replay(study, changed, cut, 1, snapshot_env)
            return got if "crash" in got or "lookahead" in got else {"diff": _first_difference(first, got, cut)}
        jobs = [(i, cut, mode) for i, cut in enumerate(order) for mode in ("截断", "毒化")]
        results = list(pool.map(one, jobs))

    labels = tuple(str(c.date()) for c in points)
    bad, crashed = [], []
    for (_, cut, mode), got in zip(jobs, results):
        if "crash" in got and cut not in required and cut not in first["decisions"]:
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
    return LookaheadReport("pass", cuts=labels, notes=notes, decision_dates=decision_dates(first["decisions"]))


# ---------------------------------------------------------------- 静态检查
DATA_MODULES = ("factorlab", "labkit.inputs", "akshare", "baostock", "yfinance", "requests", "urllib", "http", "socket",
                "sqlite3", "random", "secrets", "pyarrow", "fastparquet", "polars", "duckdb", "h5py", "sqlalchemy",
                "pickle", "joblib", "shelve", "subprocess")
READERS = ("numpy.load", "numpy.loadtxt", "numpy.genfromtxt", "numpy.fromfile", "numpy.memmap", "open", "io.open",
           "pandas.HDFStore", "pandas.ExcelFile")
READ_METHODS = ("read_text", "read_bytes", "open")
CLOCKS = ("now", "utcnow", "today")
CROSS_ROW = ("rolling", "expanding", "ewm", "shift", "diff", "pct_change", "rank", "mean", "median", "std", "var", "quantile",
             "ffill", "bfill", "backfill", "fillna", "interpolate", "reindex", "merge_asof",
             "cumsum", "cumprod", "cummax", "cummin")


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


def _parse_arguments(tree: ast.Module) -> list[ast.expr]:
    constructors = {"StudySpec"} | {local for n in tree.body for local, full in _imports(n) if full == "labkit.types.StudySpec"}
    given: list[ast.expr] = []
    for call in (n for n in ast.walk(tree) if isinstance(n, ast.Call)):
        func = call.func
        if ((isinstance(func, ast.Name) and func.id in constructors)
                or (isinstance(func, ast.Attribute) and func.attr == "StudySpec")):
            # parse 也是 StudySpec 的第一个位置参数。
            given.extend(call.args[:1] or [k.value for k in call.keywords if k.arg == "parse"])
    return given


def _parse_only(tree: ast.Module) -> tuple[set[str], set[int]]:
    """只被 StudySpec(parse=…) 用到的顶层函数名，以及 parse 参数节点的 id。"""
    defs = {n.name: n for n in tree.body if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef))}
    given = _parse_arguments(tree)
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
    return from_parse - reach(rest, skip), skip


def _walk(node: ast.AST, skip: set[int]) -> Iterator[ast.AST]:
    if id(node) in skip:
        return
    yield node
    for child in ast.iter_child_nodes(node):
        yield from _walk(child, skip)


def _later_rows(call: ast.Call, method: str) -> bool:
    """仅拦截参数可静态确定、沿行引用后续记录的写法。按列操作不涉及跨日。"""
    def argument(name: str, position: int | None = None) -> ast.expr | None:
        if position is not None and position < len(call.args):
            return call.args[position]
        return next((k.value for k in call.keywords if k.arg == name), None)

    axis = argument("axis", {"shift": 2, "diff": 1, "rolling": 5}.get(method))
    if axis is not None and not (isinstance(axis, ast.Constant) and axis.value in (0, "index", None)):
        return False
    if method in ("bfill", "backfill"):
        return True
    if method == "merge_asof":
        direction = argument("direction", 13)
        return isinstance(direction, ast.Constant) and direction.value in ("forward", "nearest")
    if method == "reindex":
        if argument("columns") is not None and argument("index", 0) is None:
            return False
        fill = argument("method")
        return isinstance(fill, ast.Constant) and fill.value in ("bfill", "backfill", "nearest")
    if method == "interpolate":
        # limit_direction 决定填哪边的空缺，默认的线性插值仍要读缺口右端的值。
        interpolation = argument("method", 0)
        return interpolation is None or (isinstance(interpolation, ast.Constant) and interpolation.value not in ("pad", "ffill"))
    if method in ("fillna", "pct_change"):
        fill = argument("method") if method == "fillna" else argument("fill_method", 1)
        if isinstance(fill, ast.Constant) and fill.value in ("bfill", "backfill"):
            return True
    if method == "rolling":
        center = argument("center", 2)
        return isinstance(center, ast.Constant) and center.value is True
    if method not in {"shift", "diff", "pct_change"}:
        return False
    periods = argument("periods", 0)
    values = periods.elts if isinstance(periods, (ast.List, ast.Tuple)) else [periods]
    return any(isinstance(v, ast.UnaryOp) and isinstance(v.op, ast.USub)
               and isinstance(v.operand, ast.Constant) and isinstance(v.operand.value, (int, float))
               and v.operand.value > 0 for v in values)


def _parse_checks(calls: list[tuple[ast.Call, str]], filename: str = "") -> tuple[list[str], list[str]]:
    """解析在截断前执行。后续行运算须挪到重放范围内，其余跨行方法保留人工提醒。"""
    used: dict[int, dict[str, None]] = {}
    blocked: set[tuple[int, str]] = set()
    for call, method in calls:
        if _later_rows(call, method):
            blocked.add((call.lineno, method))
        else:
            used.setdefault(call.lineno, {})[method] = None
    where = f"{filename} " if filename else ""
    issues = [f"{where}第 {line} 行：parse 里的 {method} 可能引用后续行，截断重放无法核实。请移到 build_panel 再检查"
              for line, method in sorted(blocked)]
    notes = [f"{where}第 {line} 行：parse 里用了 {'、'.join(names)}。parse 在截断之前就看到全部数据，跨行计算混进未来也查不出来；"
             "请挪到 build_panel" for line, names in sorted(used.items())]
    return issues, notes


_FUNCTIONS = (ast.FunctionDef, ast.AsyncFunctionDef)
_DEFINITIONS = (*_FUNCTIONS, ast.ClassDef)


def _scope_walk(nodes: Sequence[ast.AST]) -> Iterator[ast.AST]:
    for node in nodes:
        yield node
        if not isinstance(node, _DEFINITIONS):
            yield from _scope_walk(list(ast.iter_child_nodes(node)))


@dataclass(frozen=True)
class _ImportedName:
    level: int
    parts: tuple[str, ...]


class _ParseScope:
    def __init__(self, path: Path, nodes: Sequence[ast.AST], parent: _ParseScope | None = None, args: ast.arguments | None = None):
        self.path, self.parent = path, parent
        self.names: dict[str, ast.FunctionDef | ast.AsyncFunctionDef | ast.ClassDef | _ImportedName | None] = {}
        if args is not None:
            self.names.update((a.arg, None) for a in ast.walk(args) if isinstance(a, ast.arg))
        for node in _scope_walk(nodes):
            if isinstance(node, _DEFINITIONS):
                self.names[node.name] = node
            elif isinstance(node, ast.Import):
                for alias in node.names:
                    parts = tuple(alias.name.split("."))
                    self.names[alias.asname or parts[0]] = _ImportedName(0, parts if alias.asname else parts[:1])
            elif isinstance(node, ast.ImportFrom):
                prefix = tuple(node.module.split(".")) if node.module else ()
                for alias in node.names:
                    self.names[alias.asname or alias.name] = _ImportedName(node.level, (*prefix, alias.name))
            elif isinstance(node, ast.Name) and isinstance(node.ctx, ast.Store):
                self.names[node.id] = None

    def defining_scope(self, name: str) -> _ParseScope:
        scope = self
        while name not in scope.names and scope.parent is not None:
            scope = scope.parent
        return scope

    def cross_row_method(self, func: ast.expr) -> str | None:
        if isinstance(func, ast.Attribute) and func.attr in CROSS_ROW:
            return func.attr
        if isinstance(func, ast.Name):
            bound = self.defining_scope(func.id).names.get(func.id)
            if isinstance(bound, _ImportedName) and bound.level == 0 and bound.parts == ("pandas", "merge_asof"):
                return "merge_asof"
        return None


def _reference(node: ast.AST) -> tuple[str, ...]:
    attrs = []
    while isinstance(node, ast.Attribute):
        attrs.append(node.attr)
        node = node.value
    return (node.id, *reversed(attrs)) if isinstance(node, ast.Name) else ()


def check_parse_source(path: Path, root: Path | None = None) -> tuple[list[str], list[str]]:
    """静态追踪 parse 可达的本地函数。跨文件只读源码，循环按作用域与引用去重。"""
    path = Path(path).resolve()
    root = root.resolve() if root is not None else next((p for p in path.parents if (p / ".git").exists()), path.parent)
    tree = ast.parse(path.read_text(encoding="utf-8"))
    modules = {path: _ParseScope(path, tree.body)}
    calls: dict[Path, list[tuple[ast.Call, str]]] = {}
    visited: set[tuple[_ParseScope, tuple[str, ...]]] = set()
    bodies: set[ast.AST] = set()
    classes: dict[ast.ClassDef, _ParseScope] = {}

    def follow(scope: _ParseScope, parts: tuple[str, ...]) -> None:
        if not parts:
            return
        name, *attrs = parts
        scope = scope.defining_scope(name)
        if (scope, parts) in visited:
            return
        visited.add((scope, parts))
        bound = scope.names.get(name)
        if isinstance(bound, _ImportedName):
            # helper.Parser.clean 中 Parser 是文件里的类，clean 是类属性。先找最长可定位的模块。
            names = (*bound.parts, *attrs)
            for stop in range(len(names), len(bound.parts) - 1, -1):
                target = local_import_ref(scope.path, path.parent, root, bound.level, names[:stop])
                if target is not None:
                    break
            else:
                return
            source, symbol = target
            if source not in modules:
                module = ast.parse(source.read_text(encoding="utf-8"))
                modules[source] = _ParseScope(source, module.body)
            follow(modules[source], (symbol, *names[stop:]))
        elif isinstance(bound, _FUNCTIONS) and not attrs and bound not in bodies:
            bodies.add(bound)
            scan(_ParseScope(scope.path, bound.body, scope, bound.args), bound.body)
        elif isinstance(bound, ast.ClassDef):
            # 同一个类可能调用多种方法，不能第一次访问后把整个类都记成已查。
            if bound not in classes:
                classes[bound] = _ParseScope(scope.path, bound.body, scope)
            namespace = classes[bound]
            if attrs:
                if attrs[0] in namespace.names:
                    follow(namespace, tuple(attrs))
            else:
                for method in bound.body:
                    if isinstance(method, _FUNCTIONS):
                        follow(namespace, (method.name,))

    def scan(scope: _ParseScope, nodes: Sequence[ast.AST]) -> None:
        # 只解析完整属性链。单独再查 Parser 会把未调用的 Parser.other 也算进来。
        prefixes: set[ast.AST] = set()
        for node in _scope_walk(nodes):
            if isinstance(node, ast.Call) and (method := scope.cross_row_method(node.func)):
                calls.setdefault(scope.path, []).append((node, method))
            if isinstance(node, ast.Attribute):
                prefixes.add(node.value)
            if node not in prefixes and isinstance(node, (ast.Name, ast.Attribute)) and isinstance(node.ctx, ast.Load):
                follow(scope, _reference(node))

    scan(modules[path], _parse_arguments(tree))
    issues, notes = [], []
    for source, nodes in calls.items():
        problems, reminders = _parse_checks(nodes, str(source.relative_to(root)) if source != path else "")
        issues.extend(problems)
        notes.extend(reminders)
    return issues, notes


def parse_notes(path: Path) -> list[str]:
    """只返回 parse 可达的非阻断提醒。"""
    return check_parse_source(path)[1]


def check_strategy_source(path: Path) -> list[str]:
    """策略文件不得导入数据层、读文件、用全局随机数或读系统时钟。返回问题列表，空 = 没有发现。

    study_def.py 里的 parse 本来就要读文件：只豁免它和只被它用到的函数。
    """
    tree = ast.parse(Path(path).read_text(encoding="utf-8"))
    exempt, skip = _parse_only(tree)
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
    return check_parse_source(path)[0] + [f"第 {line} 行：{text}" for line, text in sorted(found)]
