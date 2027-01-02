"""labkit 的公共类型与接口（契约）。

唯一 owner：manager。其他模块只导入，不在别处重复定义。
设计依据：openspec/changes/archive/2026-12-29-add-research-kernel/design.md 第 2、3、5 节。

时间约定：所有时间戳都是「行情所在市场的当地时间、不带时区」，时区写在 PanelMeta.tz。
「交易日 t」指当天零点的 Timestamp；「决策时点」指 t 日收盘时刻（t + PanelMeta.close_time）。
"""

from __future__ import annotations

import math
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import date
from typing import Any, Literal, Protocol, runtime_checkable

import numpy as np
import pandas as pd

from .errors import SameBarError

WEIGHT_TOL = 1e-9          # 权重之和允许的浮点误差
CASH = "CASH"              # 台账里表示现金的名字，资产代码不得使用


# ---------------------------------------------------------------- 策略侧
@dataclass(frozen=True)
class Schedule:
    """什么时候问策略。月末 / 周末由交易日历判断，需要知道下一个交易日。"""

    every: Literal["day", "week_end", "month_end"]
    months: tuple[int, ...] = ()          # 空 = 每个月；(6,) = 只在 6 月

    def __post_init__(self) -> None:
        if self.every not in ("day", "week_end", "month_end"):
            raise ValueError(f"未知日程 {self.every!r}")
        if any(m < 1 or m > 12 for m in self.months):
            raise ValueError(f"月份超出 1–12：{self.months}")


@dataclass(frozen=True)
class Decision:
    """策略的一次输出。target=None 表示不调仓；{} 表示全部现金。"""

    target: Mapping[str, float] | None
    state: Mapping[str, Any] = field(default_factory=dict)   # 只放 JSON 能表示的值
    note: str = ""


@runtime_checkable
class View(Protocol):
    """截至决策时点的只读数据。请求之后的数据抛 LookaheadError。"""

    now: pd.Timestamp                      # t 日收盘时刻
    date: pd.Timestamp                     # 交易日 t
    assets: pd.Index

    def history(self, name: str, bars: int) -> pd.DataFrame: ...   # name = "close" 或 Panel.extra 的键
    def last(self, name: str) -> pd.Series: ...
    def feature(self, name: str) -> pd.DataFrame: ...              # 只含 available_at 严格早于 now 的行
    def held(self) -> Mapping[str, float]: ...                     # 当前实际权重（不含现金）
    def rng(self) -> np.random.Generator: ...                      # 由种子与决策日生成，重放可重现


@runtime_checkable
class Strategy(Protocol):
    name: str
    version: int
    fields: tuple[str, ...]                # 用到的价格类字段
    features: tuple[str, ...]              # 用到的特征表
    lookback: int                          # 最多回看多少个交易日；历史不足时引擎不调用 decide
    schedule: Schedule

    def decide(self, view: View, state: Mapping[str, Any]) -> Decision | None: ...   # None = 不动


# ---------------------------------------------------------------- 数据侧
@dataclass(frozen=True)
class Feature:
    """带可知时间的长表，必含 available_at 列。hindsight=True 只许复算旧研究时使用。

    零点时间戳当作「只有日期」，到下一交易日才可见；确知收盘前公布的要写出时刻。
    """

    table: pd.DataFrame
    hindsight: bool = False

    def __post_init__(self) -> None:
        if "available_at" not in self.table.columns:
            raise ValueError("特征表缺 available_at 列")
        if self.table["available_at"].isna().any():
            raise ValueError("available_at 有空值")
        bad = [c for c in self.table.columns if str(c).startswith("fwd_")]
        if bad:
            raise ValueError(f"特征表含向前取值的列：{bad}")


@dataclass(frozen=True)
class PanelMeta:
    basis: Literal["price", "total"]       # close 是价格口径还是总收益口径
    ccy: str
    tz: str
    close_time: pd.Timedelta = pd.Timedelta(16, unit="h")
    sources: tuple[str, ...] = ()          # 输入锁里的名字
    lockbox_cut: str | None = None         # 被锁箱截断时写截断日
    notes: str = ""


TERMINATION_COLUMNS = ("asset", "last_bar", "ratio", "available_at")


def _no_terminations() -> pd.DataFrame:
    return pd.DataFrame({c: [] for c in TERMINATION_COLUMNS})


@dataclass(frozen=True)
class Panel:
    """一项研究的全部日频数据。由 build_panel(raw) 生成，不得在别处改动。"""

    calendar: pd.DatetimeIndex             # 已知交易日，可以比行情长
    close: pd.DataFrame                    # 交易日 × 资产；估值与成交都用它
    meta: PanelMeta
    extra: Mapping[str, pd.DataFrame] = field(default_factory=dict)
    features: Mapping[str, Feature] = field(default_factory=dict)
    terminations: pd.DataFrame = field(default_factory=_no_terminations)

    def __post_init__(self) -> None:
        for label, idx in [("calendar", self.calendar), ("close", self.close.index), *((k, v.index) for k, v in self.extra.items())]:
            if not isinstance(idx, pd.DatetimeIndex) or idx.tz is not None:
                raise ValueError(f"{label} 的日期须为不带时区的 DatetimeIndex")
            if not (idx.is_monotonic_increasing and idx.is_unique):
                raise ValueError(f"{label} 的日期须递增且不重复")
        if not self.close.index.isin(self.calendar).all():
            raise ValueError("close 含日历以外的日期")
        if CASH in self.close.columns:
            raise ValueError(f"资产代码不得叫 {CASH}")
        missing = set(TERMINATION_COLUMNS) - set(self.terminations.columns)
        if missing:
            raise ValueError(f"terminations 缺列 {sorted(missing)}")


@dataclass(frozen=True)
class KnownAt:
    """原始表里哪一列说明「何时可知」，以及只有日期时怎么算。

    close 表示行情在收盘即知。next_session 用于公告，只有日期时下一交易日才可见，带时刻时须严格早于收盘。
    """

    column: str
    rule: Literal["close", "next_session"]


BuildPanel = Callable[[Mapping[str, pd.DataFrame]], Panel]
"""每项研究提供：原始表 → 面板。前视重放会截断 / 打乱原始表后重新调用它。"""


# ---------------------------------------------------------------- 引擎侧
@dataclass(frozen=True)
class FillRule:
    """决策后何时成交，均为收盘价。lag_bars 与 month_day 二选一。

    month_day=3, month_offset=1 即「下个月第 3 个交易日」。lag_bars=0 须写明 same_bar_reason。
    """

    lag_bars: int | None = 1
    month_day: int | None = None
    month_offset: int = 1
    max_defer: int = 5                     # 缺价时最多顺延几个交易日
    same_bar_reason: str | None = None

    def __post_init__(self) -> None:
        if (self.lag_bars is None) == (self.month_day is None):
            raise ValueError("lag_bars 与 month_day 必须且只能给一个")
        if self.lag_bars is not None and self.lag_bars < 0:
            raise ValueError("lag_bars 不能为负")
        if self.lag_bars == 0 and not (self.same_bar_reason or "").strip():
            raise SameBarError("同一根收盘决策并成交，须写明 same_bar_reason")
        if self.month_day is not None and (self.month_day < 1 or self.month_offset < 1):
            raise ValueError("month_day 与 month_offset 须 ≥ 1")


@runtime_checkable
class CostModel(Protocol):
    def trade(self, date: pd.Timestamp, asset: str, delta_w: float) -> float: ...   # 占净值比例，≥ 0
    def scaled(self, k: float) -> "CostModel": ...


@dataclass(frozen=True)
class RunConfig:
    """hold 与 charge_initial 故意不设默认值：旧脚本口径不一，必须逐项写明。"""

    fill: FillRule
    costs: CostModel
    cash: pd.Series                        # 交易日 → 当日现金收益；零利率也要显式给
    hold: Literal["drift", "constant"]     # constant = 每天收盘拉回目标且不收费
    charge_initial: bool
    seed: int = 0
    allow_leverage_reason: str | None = None


@dataclass(frozen=True)
class PendingOrder:
    decided_on: str                        # YYYY-MM-DD
    target: Mapping[str, float]
    note: str = ""
    deferred: int = 0
    only: tuple[str, ...] = ()             # 部分顺延时只剩这几只待成交；空 = 整单


@dataclass(frozen=True)
class EngineState:
    """可存成 JSON。只存金额，不存份额：历史复权价整体回改时净值不会跳变。"""

    date: str | None                       # 已处理到的交易日
    cash: float
    positions: Mapping[str, float]         # 资产 → 金额
    priced_on: Mapping[str, str]           # 资产 → 上一次有效价格的日期
    targets: Mapping[str, float]           # 成交后的实际权重，hold="constant" 时拉回用；资产终止时去掉
    pending: tuple[PendingOrder, ...]
    strategy_state: Mapping[str, Any]
    funded: bool                           # 是否已首次建仓


@dataclass(frozen=True)
class DayRow:
    date: pd.Timestamp
    nav: float
    ret: float
    cost: float
    cash_weight: float
    weights: Mapping[str, float]
    flags: tuple[str, ...] = ()
    fills: tuple[Mapping[str, Any], ...] = ()      # 字段同 LEDGER_COLUMNS
    decision: Mapping[str, Any] | None = None      # 字段同 DECISION_COLUMNS


LEDGER_COLUMNS = ("decided_on", "filled_on", "asset", "weight_before", "weight_after", "price", "cost", "note")
DECISION_COLUMNS = ("decided_on", "target", "note", "view_hash", "recorded_at", "late")


@dataclass(frozen=True)
class Result:
    """一次运行的全部输出。nav 从 start 当日收盘 = 1 起算，首行就是 1。"""

    nav: pd.Series
    daily: pd.DataFrame                    # DayRow 展开
    ledger: pd.DataFrame                   # LEDGER_COLUMNS
    decisions: pd.DataFrame                # DECISION_COLUMNS
    state: EngineState
    flags: tuple[str, ...]                 # same_bar / free_rebalance / hindsight / leverage …
    meta: Mapping[str, Any] = field(default_factory=dict)


# ---------------------------------------------------------------- 指标侧
@dataclass(frozen=True)
class Basis:
    """年化与夏普的口径。旧脚本各写各的，所以全部必填。"""

    years: Literal["calendar", "periods"]  # calendar = 首尾日期差 / 365.25；periods = 收益个数 / periods_per_year
    periods_per_year: int                  # 波动率、夏普的年化系数
    excess_over: Literal["cash", "zero"]   # 夏普减现金收益还是不减


# ---------------------------------------------------------------- 门槛侧
Grade = Literal["历史通过", "历史未证伪", "部分成立", "不通过", "样本不足", "线索"]
OnFail = Literal["不通过", "部分成立", "样本不足"]


@dataclass(frozen=True)
class Check:
    """一条门槛：metrics[lhs] <op> rhs。rhs 可以是数字，也可以是另一个指标名。"""

    id: str
    label: str
    lhs: str
    op: Literal[">", ">=", "<", "<="]
    rhs: float | str
    on_fail: OnFail = "不通过"


@dataclass(frozen=True)
class CheckResult:
    check: Check
    value: float | None                    # None = 缺这个指标，按不过处理
    threshold: float | None
    passed: bool
    note: str = ""


@dataclass(frozen=True)
class Verdict:
    grade: Grade
    results: Sequence[CheckResult]
    exploratory: bool
    notes: tuple[str, ...] = ()


# ---------------------------------------------------------------- 研究目录的入口
class StudyContext(Protocol):
    """交给 StudySpec.extra 的只读上下文，供事后汇总与附加检验用。

    rerun 复用成交与记账规则。调用方传入的目标如何生成，不在主策略的前视重放范围内。
    """

    panel: Panel
    config: RunConfig
    main: Result
    bench: Result
    metrics: Mapping[str, float | None]

    def rerun(self, targets: Mapping[pd.Timestamp, Mapping[str, float]], *, start: str | None = None,
              end: str | None = None, cost_scale: float = 1.0) -> Result: ...      # 即 run_targets，决策日 → 目标权重


def valid_tolerance(value: Any) -> bool:
    return type(value) in (float, int) and value >= 0 and math.isfinite(value)


@dataclass(frozen=True)
class StudySpec:
    """每项研究的 study_def.py 里定义一个 SPEC。engine = "labkit" 的研究必填。"""

    parse: Callable[[Mapping[str, Any]], Mapping[str, pd.DataFrame]]   # 输入锁里的名字 → 路径；只转格式
    raw_time: Mapping[str, KnownAt | str]  # 原始表名 → 可知时间；只写列名等于 rule="close"；"calendar" 表不用写
    build_panel: BuildPanel
    strategy: Callable[[], Strategy]       # 工厂：每次重放都用新实例
    config: Callable[[Panel], RunConfig]
    benchmark: Callable[[Panel], Mapping[pd.Timestamp, Mapping[str, float]]]   # 决策日 → 目标权重
    late_fill: FillRule                    # 「晚一期」怎么算，由研究写定
    start: str
    end: str
    basis: Basis
    gate: Literal["objective", "offense", "defense", "none"]
    replicate_tol: float                   # 第二实现与主结果允许的最大绝对差；标量与日净值共用
    checks: tuple[Check, ...] = ()         # 附加条件，按顺序判断
    extra: Callable[[StudyContext], Mapping[str, float]] | None = None         # 返回值并入指标，名字以 e. 开头
    expected_first_decision: str | None = None   # 首次给出目标（含全现金），可能早于 start
    lookahead_mode: Literal["auto", "full"] = "auto"

    def __post_init__(self) -> None:
        if not valid_tolerance(self.replicate_tol):
            raise ValueError("replicate_tol 必须是有限的非负数")
        if self.lookahead_mode not in ("auto", "full"):
            raise ValueError("lookahead_mode 只能是 auto 或 full")
        if self.expected_first_decision is not None:
            try:
                if date.fromisoformat(self.expected_first_decision).isoformat() != self.expected_first_decision:
                    raise ValueError
            except (ValueError, TypeError):
                raise ValueError("expected_first_decision 要写成 YYYY-MM-DD 的真实日期") from None
            # 预备期可在 start 之前给出目标，end 之后的目标不可能进入完整基线。
            if pd.Timestamp(self.expected_first_decision) > pd.Timestamp(self.end):
                raise ValueError(f"首次决策日 {self.expected_first_decision} 不能晚于研究结束日 {self.end}")
