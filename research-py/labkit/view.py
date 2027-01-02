"""策略看到的数据：截至决策日收盘的只读副本，外加「读过什么」的记录。

view_hash 由读取记录算出。策略是确定的，所以第 k 次读什么只取决于前面读到的内容；前推核对时从第一条
不同的记录就能分清是数据变了（同样的请求、不同的内容）还是规则变了（请求本身不同）。
"""

from __future__ import annotations

import hashlib
import json
from collections.abc import Mapping, Sequence
from typing import Any

import numpy as np
import pandas as pd

from .errors import LookaheadError
from .schedule import day, position
from .types import Panel, View

Read = tuple[str, str]                         # （请求，读到内容的哈希）


def visible_from(stamps: pd.Series, calendar: pd.DatetimeIndex, close_time: pd.Timedelta) -> np.ndarray:
    """每个可知时间第一次可见于日历第几个交易日的收盘；还没到则等于日历长度。

    零点时间戳当作「只有日期」，下一交易日才可见；其余须严格早于收盘时刻。
    """
    if not len(stamps):
        return np.zeros(0, dtype=np.int64)
    if not pd.api.types.is_datetime64_dtype(stamps.dtype):
        raise ValueError(f"available_at 须是不带时区的时间类型，收到 {stamps.dtype}")
    at = stamps.to_numpy()
    by_date = calendar.searchsorted(at, side="right")
    by_time = (calendar + close_time).searchsorted(at, side="right")
    return np.where(stamps == stamps.dt.normalize(), by_date, by_time)


def digest(value: Any) -> str:
    """DataFrame 或 JSON 值的内容哈希。"""
    h = hashlib.sha256()
    if isinstance(value, pd.DataFrame):
        h.update(repr([str(c) for c in value.columns]).encode())
        values = value.to_numpy()
        if values.dtype == np.float64:                                              # 常见情形，比逐列哈希快几十倍
            h.update(value.index.to_numpy("datetime64[ns]").tobytes())
            h.update(values.tobytes())
        else:
            h.update(pd.util.hash_pandas_object(value, index=True).to_numpy().tobytes())
    else:
        h.update(json.dumps(value, ensure_ascii=False, sort_keys=True).encode())
    return h.hexdigest()[:16]


def view_hash(view_reads: Sequence[Read]) -> str:
    return hashlib.sha256(json.dumps([list(r) for r in view_reads]).encode()).hexdigest()


class ViewSource:
    """面板的预处理，一次运行只做一遍；各决策日的视图共用。"""

    def __init__(self, panel: Panel) -> None:
        self.calendar, self.close_time = panel.calendar, panel.meta.close_time
        self.tables = {"close": panel.close, **panel.extra}
        self.features = panel.features
        self._listed: dict[str, np.ndarray] = {}
        self._grid: dict[str, tuple[int, np.ndarray]] = {}     # 行连续且类型单一的表：（首行位置，数组）
        self._feature: dict[str, tuple[pd.DataFrame, np.ndarray, np.ndarray]] = {}

    def table(self, name: str) -> pd.DataFrame:
        if name not in self.tables:
            raise ValueError(f"面板里没有价格类字段 {name!r}，现有 {sorted(self.tables)}")
        table = self.tables[name]
        if name.startswith("fwd_") or any(str(c).startswith("fwd_") for c in table.columns):
            raise LookaheadError(f"{name} 含向前取值的列（fwd_ 前缀），策略不得读取")
        return table

    def listed(self, name: str) -> np.ndarray:
        """每列第一次有值在日历里的位置。没上市的资产不出现在视图里，免得名单本身泄露未来。"""
        if name not in self._listed:
            table = self.table(name)
            rows = self.calendar.get_indexer(table.index)
            if (rows < 0).any():
                raise ValueError(f"{name} 含日历以外的日期 {table.index[rows < 0][0].date()}；低频数据请做成特征")
            valid = table.notna().to_numpy()
            first = np.full(table.shape[1], len(self.calendar))
            if len(rows):
                first = np.where(valid.any(axis=0), rows[valid.argmax(axis=0)], first)
            self._listed[name] = first
            kinds = set(table.dtypes)
            if len(rows) and rows[-1] - rows[0] == len(rows) - 1 and len(kinds) == 1 and isinstance(kinds.pop(), np.dtype):
                self._grid[name] = (int(rows[0]), table.to_numpy())
        return self._listed[name]

    def window(self, name: str, pos: int, bars: int, listed_by: int) -> pd.DataFrame:
        """截至 pos 的 bars 行的独立副本，缺的行为 NaN。数组只读，顺着 .base 也摸不到未来。"""
        table, seen = self.table(name), self.listed(name) <= listed_by
        first, grid = self._grid.get(name, (0, None))
        top = pos - bars + 1
        if grid is None or top < first or pos >= first + len(grid):
            days = self.calendar[top:pos + 1]
            return table.loc[days[0]:days[-1], seen].reindex(days).copy()
        values = grid[top - first:pos + 1 - first]
        columns = table.columns
        if seen.all():
            values = values.copy()
        else:                                  # 布尔索引本来就产生副本
            values, columns = values[:, seen], columns[seen]
        values.flags.writeable = False
        return pd.DataFrame(values, index=self.calendar[top:pos + 1], columns=columns, copy=False)

    def first_row(self, name: str) -> int:
        index = self.table(name).index
        return position(index[0], self.calendar) if len(index) else len(self.calendar)

    def feature(self, name: str) -> tuple[pd.DataFrame, np.ndarray, np.ndarray]:
        """（表，每行何时可见，每行哈希）。行哈希只算一次，大表也不会每个决策日重算。"""
        if name not in self._feature:
            if name not in self.features:
                raise ValueError(f"面板里没有特征 {name!r}，现有 {sorted(self.features)}")
            table = self.features[name].table.reset_index(drop=True)
            rows = pd.util.hash_pandas_object(table, index=False).to_numpy()
            self._feature[name] = (table, visible_from(table["available_at"], self.calendar, self.close_time), rows)
        return self._feature[name]


class PanelView(View):
    def __init__(self, source: ViewSource, pos: int, held: Mapping[str, float], *, fields: Sequence[str],
                 features: Sequence[str], lookback: int, seed: int) -> None:
        self._source, self._pos, self._held = source, pos, dict(held)
        self._fields, self._features, self._lookback = tuple(fields), tuple(features), lookback
        self.date = source.calendar[pos]
        self.now = self.date + source.close_time
        self.assets = source.table("close").columns[source.listed("close") <= pos]
        self._seed = seed
        self._rng: np.random.Generator | None = None
        self.reads: list[Read] = []
        self.violation: LookaheadError | None = None

    def _late(self, message: str) -> LookaheadError:
        err = LookaheadError(f"{self.date.date()} 的决策{message}")
        err.date = self.date                   # 前视检查据此报告日期
        self.violation = err                   # 引擎在 decide 之后再抛一次，策略吞不掉
        return err

    def _rows(self, name: str, bars: int, pos: int) -> pd.DataFrame:
        if name not in self._fields:
            raise ValueError(f"策略没有声明字段 {name!r}；请写进 fields，前视检查才查得到它")
        try:
            part = self._source.window(name, pos, bars, self._pos)
        except LookaheadError as e:
            raise self._late(f"读取 {name}：{e}") from None
        self.reads.append((f"history:{name}:{bars}:{self._pos - pos}", digest(part)))
        return part

    def history(self, name: str, bars: int, *, end=None) -> pd.DataFrame:
        """截至 end（默认今天）的最近 bars 个交易日；停牌或缺行为 NaN。"""
        end_day = self.date if end is None else day(end)
        if end_day > self.date:
            raise self._late(f"请求了 {name} 在决策日之后的数据（bars={bars}，end={end}）")
        pos = self._pos if end_day == self.date else position(end_day, self._source.calendar)
        if bars < 1:
            raise self._late(f"请求了无效的 {name} 窗口（bars={bars}，end={end}）")
        if self._pos - pos + bars > self._lookback:
            raise ValueError(f"{name} 要回看 {self._pos - pos + bars} 个交易日，超过策略声明的 lookback={self._lookback}")
        return self._rows(name, bars, pos)

    def last(self, name: str) -> pd.Series:
        return self._rows(name, 1, self._pos).iloc[0]

    def feature(self, name: str) -> pd.DataFrame:
        if name not in self._features:
            raise ValueError(f"策略没有声明特征 {name!r}；请写进 features，前视检查才查得到它")
        table, visible, row_hash = self._source.feature(name)
        mask = visible <= self._pos
        self.reads.append((f"feature:{name}", hashlib.sha256(row_hash[mask].tobytes()).hexdigest()[:16]))
        return table.loc[mask].reset_index(drop=True)

    def held(self) -> Mapping[str, float]:
        self.reads.append(("held", digest(self._held)))
        return dict(self._held)

    def rng(self) -> np.random.Generator:
        if self._rng is None:                  # 用到才建：每日决策的策略多半不用随机数
            self._rng = np.random.default_rng([self._seed, int(self.date.strftime("%Y%m%d"))])
        return self._rng
