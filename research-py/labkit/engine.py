"""逐日步进引擎。`run`、`run_targets`、`step` 与前推都走同一个 `Engine.advance`，语义只有一份。

每个交易日 t 的固定顺序（全部以 t 日收盘为界）：
估值 → 终止 → 拉回（hold="constant"）→ 成交到期订单 → 决策 → 记账。
所有求和用 math.fsum：结果与资产的列顺序、面板里多出来的无关资产无关，续跑才能逐位相同。
"""

from __future__ import annotations

import json
import math
import weakref
from collections.abc import Mapping, Sequence
from dataclasses import asdict, dataclass, field, replace
from typing import Any, NamedTuple

import numpy as np
import pandas as pd

from .errors import CalendarUnknown, LeverageError, MissingPrice
from .schedule import day, fill_date, is_decision_day, position
from .types import (CASH, DECISION_COLUMNS, LEDGER_COLUMNS, WEIGHT_TOL, DayRow, Decision, EngineState, Panel, PendingOrder,
                    Result, RunConfig, Strategy)
from .view import PanelView, Read, ViewSource, digest, view_hash, visible_from


# ---------------------------------------------------------------- 状态
def _json_copy(value: Any, where: str) -> Any:
    """存盘再读会变样的值（整数键、元组）立刻变成读回来的样子，续跑才与一次跑完相同。"""
    try:
        return json.loads(json.dumps(value, ensure_ascii=False, allow_nan=False))
    except (TypeError, ValueError) as e:
        raise ValueError(f"{where}：策略状态只能放 JSON 能表示的值（{e}）") from None


def init_state(strategy_state: Mapping[str, Any] | None = None) -> EngineState:
    return EngineState(date=None, cash=1.0, positions={}, priced_on={}, targets={}, pending=(),
                       strategy_state=_json_copy(dict(strategy_state or {}), "初始状态"), funded=False)


def state_to_json(state: EngineState) -> str:
    return json.dumps(asdict(state), ensure_ascii=False, allow_nan=False)


def state_from_json(text: str) -> EngineState:
    raw = json.loads(text)
    pending = tuple(PendingOrder(**{**o, "only": tuple(o["only"])}) for o in raw.pop("pending"))
    return EngineState(**raw, pending=pending)


# ---------------------------------------------------------------- 面板的数组形式
class _Market:
    """一份面板加现金序列的数组形式，对齐到交易日历。"""

    def __init__(self, panel: Panel, cfg: RunConfig) -> None:
        cal = self.calendar = panel.calendar
        self.codes = [str(c) for c in panel.close.columns]
        self.names = np.array(self.codes, dtype=object)
        self.col = {c: j for j, c in enumerate(self.codes)}
        if len(self.col) != len(self.codes):
            raise ValueError("close 有重复的资产代码")
        self.price = panel.close.reindex(cal).to_numpy(float)
        self.last_row = position(panel.close.index[-1], cal) if len(panel.close) else -1
        self.cash = cfg.cash.reindex(cal).to_numpy(float)
        self.source = ViewSource(panel)
        self.hindsight = any(f.hindsight for f in panel.features.values())
        # 终止从「最后交易日之后，且终止信息已可知」的第一天起生效；提前用就是前视
        self.dead_from = np.full(len(self.codes), len(cal))
        self.ratio = np.full(len(self.codes), np.nan)
        table = panel.terminations
        if table["asset"].duplicated().any():
            raise ValueError(f"terminations 里 {table['asset'][table['asset'].duplicated()].iloc[0]} 出现多次")
        if len(table):
            for asset, *dates in zip(table["asset"], table["last_bar"], table["available_at"]):
                if pd.isna(dates).any():
                    raise ValueError(f"terminations 里 {asset} 的 last_bar 或 available_at 为空，这条终止永远不会生效；请补上日期")
            known = visible_from(table["available_at"], cal, panel.meta.close_time)
            after = cal.searchsorted(pd.DatetimeIndex(table["last_bar"]), side="right")
            for asset, start, ratio in zip(table["asset"], np.maximum(known, after), table["ratio"]):
                if not (math.isfinite(ratio) and ratio >= 0):
                    raise ValueError(f"terminations 里 {asset} 的 ratio 须是非负数，收到 {ratio}")
                if str(asset) in self.col:
                    self.dead_from[self.col[str(asset)]] = start
                    self.ratio[self.col[str(asset)]] = ratio


_last_market: tuple[weakref.ref, weakref.ref, _Market] | None = None


def _market(panel: Panel, cfg: RunConfig) -> _Market:
    """逐日调用 step 时不必每天重建数组；只记最近一次。"""
    global _last_market
    if _last_market is None or _last_market[0]() is not panel or _last_market[1]() is not cfg:
        _last_market = (weakref.ref(panel), weakref.ref(cfg), _Market(panel, cfg))
    return _last_market[2]


class Book:
    """运行中的账：EngineState 的数组形式。"""

    def __init__(self, state: EngineState, m: _Market) -> None:
        n = len(m.codes)
        self.pos = None if state.date is None else position(day(state.date), m.calendar)
        self.cash = float(state.cash)
        self.value, self.target = np.zeros(n), np.zeros(n)
        self.priced = np.full(n, -1)
        for name, amounts, out in (("持仓", state.positions, self.value), ("目标", state.targets, self.target)):
            for asset, x in amounts.items():
                if asset not in m.col:
                    raise MissingPrice(f"{name}里的 {asset} 不在面板里；续跑用的面板必须包含全部持仓资产")
                out[m.col[asset]] = x
        for asset, d in state.priced_on.items():
            self.priced[m.col[asset]] = position(day(d), m.calendar)
        self.pending = list(state.pending)
        self.strategy_state = state.strategy_state
        self.funded = state.funded

    def nav(self) -> float:
        return math.fsum([*self.value[self.value != 0].tolist(), self.cash])

    def held(self) -> np.ndarray:
        return np.flatnonzero(self.value)

    def to_state(self, m: _Market) -> EngineState:
        idx = self.held().tolist()
        return EngineState(
            date=None if self.pos is None else str(m.calendar[self.pos].date()), cash=self.cash,
            positions={m.codes[j]: float(self.value[j]) for j in idx},
            priced_on={m.codes[j]: str(m.calendar[self.priced[j]].date()) for j in idx},
            targets={m.codes[j]: float(self.target[j]) for j in np.flatnonzero(self.target)},
            pending=tuple(self.pending), strategy_state=self.strategy_state, funded=self.funded)


# ---------------------------------------------------------------- 谁来决策
class _Answer(NamedTuple):
    target: Mapping[str, float] | None
    state: Mapping[str, Any]
    note: str
    reads: tuple[Read, ...]


class _FromStrategy:
    """按日程问策略。"""

    def __init__(self, strategy: Strategy, m: _Market, seed: int) -> None:
        self.strategy, self.m, self.seed = strategy, m, seed
        names = strategy.fields or ("close",)
        self.ready = max(m.source.first_row(f) for f in names) + max(strategy.lookback, 1) - 1

    def is_due(self, pos: int) -> bool:
        return is_decision_day(self.strategy.schedule, self.m.calendar[pos], self.m.calendar)

    def ask(self, book: Book, pos: int) -> _Answer | None:
        if pos < self.ready:
            return None
        s, nav = self.strategy, book.nav()
        view = PanelView(self.m.source, pos, {self.m.codes[j]: float(book.value[j] / nav) for j in book.held()},
                         fields=s.fields, features=s.features, lookback=s.lookback, seed=self.seed)
        where = str(view.date.date())
        state = _json_copy(book.strategy_state, where)
        try:
            got = s.decide(view, _json_copy(state, where))      # 给副本：就地改传入的状态不算数
        finally:
            if view.violation is not None:                      # 策略自己接住了也不算数
                raise view.violation
        if got is None:
            got = Decision(None, state)
        return _Answer(got.target, _json_copy(got.state, where), got.note, (("state", digest(state)), *view.reads))


class _FromTargets:
    """目标权重事先给定：跳过视图与 decide，其余完全相同。"""

    def __init__(self, targets: Mapping[Any, Mapping[str, float] | None], m: _Market) -> None:
        self.targets = {position(day(t), m.calendar): w for t, w in targets.items()}

    def is_due(self, pos: int) -> bool:
        return pos in self.targets

    def ask(self, book: Book, pos: int) -> _Answer:
        return _Answer(self.targets[pos], book.strategy_state, "", ())


# ---------------------------------------------------------------- 步进
@dataclass
class _Day:
    """当天的台账、成本与标记。"""

    flags: dict[str, None]
    fills: list[dict[str, Any]]
    cost: float = 0.0

    def flag(self, *names: str) -> None:
        self.flags.update(dict.fromkeys(names))


class Engine:
    def __init__(self, panel: Panel, cfg: RunConfig, *, strategy: Strategy | None = None,
                 targets: Mapping[Any, Mapping[str, float] | None] | None = None) -> None:
        if cfg.hold not in ("drift", "constant"):
            raise ValueError(f"hold 只能是 drift 或 constant，收到 {cfg.hold!r}")
        self.m, self.cfg = _market(panel, cfg), cfg
        self.source = _FromTargets(targets, self.m) if strategy is None else _FromStrategy(strategy, self.m, cfg.seed)
        self.leverage = bool((cfg.allow_leverage_reason or "").strip())
        self._fill_pos: dict[str, int | None] = {}

    def flags(self) -> list[str]:
        """由配置和面板决定、与某一天无关的标记。"""
        named = {"same_bar": self.cfg.fill.lag_bars == 0, "free_rebalance": self.cfg.hold == "constant",
                 "hindsight": self.m.hindsight, "leverage": self.leverage}
        return [k for k, on in named.items() if on]

    def fill_pos(self, decided_on: str) -> int | None:
        if decided_on not in self._fill_pos:
            when = fill_date(self.cfg.fill, decided_on, self.m.calendar)
            self._fill_pos[decided_on] = None if when is None else position(when, self.m.calendar)
        return self._fill_pos[decided_on]

    def warmup(self, start: int) -> range:
        """start 之前要照常决策的日子：成交日不晚于 start 的最近一个决策日 d0，直到 start 前一日。"""
        for pos in range(start - 1, -1, -1):
            if self.source.is_due(pos):
                due = self.fill_pos(str(self.m.calendar[pos].date()))
                if due is not None and due <= start:
                    return range(pos, start)
        return range(start, start)

    # ---- 一天
    def decide(self, book: Book, pos: int) -> dict[str, Any] | None:
        """问策略并挂单。返回决策记录：DECISION_COLUMNS，外加前推核对用的 reads 与 state_hash。"""
        answer = self.source.ask(book, pos)
        if answer is None:
            return None
        date = self.m.calendar[pos]
        target = None if answer.target is None else self._check(answer.target, date)
        book.strategy_state = answer.state
        if target is not None:
            book.pending.append(PendingOrder(decided_on=str(date.date()), target=target, note=answer.note))
        return {"decided_on": date, "target": target, "note": answer.note, "view_hash": view_hash(answer.reads),
                "recorded_at": None, "late": False, "reads": answer.reads, "state_hash": digest(answer.state)}

    def _check(self, target: Mapping[str, float], date: pd.Timestamp) -> dict[str, float]:
        out = {str(a): float(w) for a, w in target.items() if w != 0}
        if CASH in out:
            raise ValueError(f"{date.date()} 的目标里有 {CASH}；现金是剩余部分，不用写")
        total = math.fsum(out.values())
        if not math.isfinite(total):
            raise LeverageError(f"{date.date()} 的目标权重含空值或无穷大")
        if not self.leverage and (total > 1 + WEIGHT_TOL or min(out.values(), default=0.0) < 0):
            raise LeverageError(f"{date.date()} 的目标权重合计 {total:.6f}，最小 {min(out.values()):.6f}；"
                                "须非负且合计不超过 1，要放开请写明 allow_leverage_reason")
        return out

    def advance(self, book: Book, pos: int) -> DayRow:
        m = self.m
        date = m.calendar[pos]
        if pos > m.last_row:
            raise MissingPrice(f"行情只到 {m.calendar[m.last_row].date()}，算不了 {date.date()}")
        due = self.source.is_due(pos)                         # 可能抛 CalendarUnknown：先判断再动账，状态停在前一天
        today = _Day({}, [])
        before = book.nav()
        if book.pos is not None:
            self._mark(book, pos, today)
        self._terminate(book, pos, today)
        if not (nav := book.nav()) > WEIGHT_TOL * before:         # 归零后剩下的 1e-16 是浮点零头，不是钱
            raise LeverageError(f"{date.date()} 净值从 {before:.6f} 降到 {nav:.6f}，无法继续")
        if self.cfg.hold == "constant":
            self._pull_back(book, pos, today)
        self._fill_due(book, pos, today)
        decision = self.decide(book, pos) if due else None
        if self.cfg.fill.lag_bars == 0 and decision is not None and decision["target"] is not None:
            self._fill_due(book, pos, today)
        book.pos = pos
        nav = book.nav()
        if not nav > 0:
            raise LeverageError(f"{date.date()} 净值降到 {nav:.6f}，无法继续")
        idx = book.held()
        return DayRow(date=date, nav=nav, ret=nav / before - 1, cost=today.cost, cash_weight=book.cash / nav,
                      weights=dict(zip(m.names[idx].tolist(), (book.value[idx] / nav).tolist())),
                      flags=tuple(today.flags), fills=tuple(today.fills), decision=decision)

    def _mark(self, book: Book, pos: int, today: _Day) -> None:
        m, idx = self.m, book.held()
        price, base = m.price[pos, idx], m.price[book.priced[idx], idx]
        ok = np.isfinite(price)
        for bad, at in ((ok & ~(price > 0), pos), (~(base > 0), None)):      # base 为 NaN 也算坏
            if bad.any():
                j = idx[bad][0]
                d = m.calendar[book.priced[j] if at is None else at].date()
                raise MissingPrice(f"{m.codes[j]} 在 {d} 的价格缺失或不是正数，无法计算当日收益")
        book.value[idx[ok]] *= price[ok] / base[ok]
        book.priced[idx[ok]] = pos
        today.flag(*(f"missing_price:{m.codes[j]}" for j in idx[~ok] if m.dead_from[j] > pos))
        rate = m.cash[pos]
        if not math.isfinite(rate):
            raise ValueError(f"cash 缺 {m.calendar[pos].date()} 的现金收益；零利率也要显式给")
        book.cash *= 1 + rate

    def _terminate(self, book: Book, pos: int, today: _Day) -> None:
        for j in np.flatnonzero((book.value != 0) & (self.m.dead_from <= pos)):
            book.cash += float(book.value[j] * self.m.ratio[j])
            book.value[j] = book.target[j] = 0.0
            today.flag(f"terminated:{self.m.codes[j]}")

    def _pull_back(self, book: Book, pos: int, today: _Day) -> None:
        idx = book.held()
        if not len(idx):
            return
        if (book.priced[idx] != pos).any():
            today.flag("rebalance_skipped")
            return
        nav = book.nav()
        book.value[idx] = book.target[idx] * nav
        book.cash = nav - math.fsum(book.value[idx].tolist())

    def _fill_due(self, book: Book, pos: int, today: _Day) -> None:
        due = [k for k, o in enumerate(book.pending) if (p := self.fill_pos(o.decided_on)) is not None and p <= pos]
        if not due:
            return
        # 最近一次决策说了算：更早的单子（含没补完的顺延单）作废，顺延天数随新单重新计。
        # 所以决策比 max_defer 更频繁时，长期停牌的旧仓不会触发报错，只留 missing_price 与 deferred 标记
        order, later = book.pending[due[-1]], book.pending[due[-1] + 1:]
        rest = self._execute(book, order, pos, today)
        book.pending = [*([rest] if rest else []), *later]

    def _execute(self, book: Book, order: PendingOrder, pos: int, today: _Day) -> PendingOrder | None:
        """按目标成交，返回没成交完的顺延单。"""
        m, date = self.m, self.m.calendar[pos]
        want = np.zeros(len(m.codes))
        for asset, w in order.target.items():
            if asset not in m.col:
                raise MissingPrice(f"{order.decided_on} 的目标 {asset} 不在面板里")
            want[m.col[asset]] = w
        scope = (book.value != 0) | (want != 0)
        if order.only:
            scope &= np.isin(np.arange(len(want)), [m.col[a] for a in order.only])
        gone = scope & (want != 0) & (m.dead_from <= pos)     # 成交前已终止：权重留作现金
        scope &= ~gone
        today.flag(*(f"target_terminated:{m.codes[j]}" for j in np.flatnonzero(gone)))
        if not scope.any():
            book.funded = True
            return None

        price = m.price[pos]
        tradable = scope & np.isfinite(price)
        if (price[tradable] <= 0).any():
            raise MissingPrice(f"{m.codes[np.flatnonzero(tradable & (price <= 0))[0]]} 在 {date.date()} 的价格不是正数")
        stuck = scope & ~tradable
        nav = book.nav()
        old = book.value / nav
        # 不动的部分：不在本单范围内的持仓，和卖不掉的旧仓。它先占额度，其余目标超出时按比例缩小
        fixed = (book.value != 0) & ~tradable
        room = 1 - math.fsum(old[fixed].tolist())
        if room < WEIGHT_TOL:                                 # 满仓停牌时剩约 1e-16，买进去会成为卖不掉的尘埃仓
            room = 0.0
        demand = math.fsum(want[scope & ~fixed].tolist())
        scale = 1.0
        if not self.leverage and demand > room + (WEIGHT_TOL if room else 0.0):
            scale = room / demand
            today.flag("scaled_buys")
        new = np.where(tradable, want * scale, old)
        moved = np.flatnonzero(new != old).tolist()
        delta = (new - old).tolist()
        free = not book.funded and not self.cfg.charge_initial
        costs = [0.0 if free else float(self.cfg.costs.trade(date, m.codes[j], delta[j])) for j in moved]
        if any(not c >= 0 for c in costs):
            raise ValueError(f"{date.date()} 的成本模型给出负数或空值")
        cost = math.fsum(costs)
        # 成本由能动的部分承担（停牌的仓位动不了）；没有不动的部分时，就是净值乘（1 − 成本）再按目标分
        if cost > WEIGHT_TOL and cost >= room:
            raise ValueError(f"{date.date()} 的成本 {cost:.6f} 超过可动用的资金 {room:.6g}（其余是停牌或不在本单里的持仓）")
        shrink = 1 - cost / room if cost and room else 1.0        # room 为 0 时只可能在卖尘埃仓，没有要分配的钱
        book.value[tradable] = new[tradable] * nav * shrink
        book.cash = nav * (1 - cost) - math.fsum(book.value[book.value != 0].tolist())
        book.priced[tradable] = pos
        after = np.where(tradable, new * (shrink / (1 - cost)), old / (1 - cost))
        # 不在本单范围内的资产保留原目标：constant 要拉回到原来定的权重，不是停牌期间漂移出来的权重。
        # 在范围内却停牌的，原目标已被本单取代，记实际权重；否则复牌当天会先免费拉回，再按错的权重收费
        book.target = np.where(book.value != 0, np.where(scope, after, book.target), 0.0)
        book.funded = True

        today.cost += cost
        decided = pd.Timestamp(order.decided_on)
        before_w, after_w, px = old.tolist(), after.tolist(), price.tolist()
        today.fills += [dict(zip(LEDGER_COLUMNS, (decided, date, m.codes[j], before_w[j], after_w[j], px[j], c, order.note)))
                        for j, c in zip(moved, costs)]
        if not stuck.any():
            return None
        names = tuple(m.codes[j] for j in np.flatnonzero(stuck))
        if order.deferred >= self.cfg.fill.max_defer:
            raise MissingPrice(f"{', '.join(names)} 到 {date.date()} 仍没有价格，{order.decided_on} 的单子已顺延 "
                               f"{order.deferred} 个交易日；若已停止交易请写进 terminations，否则加大 max_defer")
        today.flag(*(f"deferred:{a}" for a in names))
        return replace(order, only=names, deferred=order.deferred + 1)


# ---------------------------------------------------------------- 对外入口
def _last_pos(end, cal: pd.DatetimeIndex) -> int:
    """end 当天或之前最近一个交易日的位置。"""
    if day(end) > cal[-1]:
        raise CalendarUnknown(f"交易日历止于 {cal[-1].date()}，够不到 end={day(end).date()}；请把日历补长或改 end")
    return int(cal.searchsorted(day(end), side="right")) - 1


def step(state: EngineState, t, panel: Panel, strategy: Strategy, cfg: RunConfig) -> tuple[EngineState, DayRow]:
    """处理一个交易日。状态不改原对象；日期必须紧接在 state.date 之后。"""
    engine = Engine(panel, cfg, strategy=strategy)
    book, pos = Book(state, engine.m), position(day(t), panel.calendar)
    if book.pos is not None and pos != book.pos + 1:
        due = panel.calendar[book.pos + 1].date() if book.pos + 1 < len(panel.calendar) else "日历以外"
        raise ValueError(f"状态停在 {state.date}，下一个交易日是 {due}，不能直接处理 {day(t).date()}")
    row = engine.advance(book, pos)
    return book.to_state(engine.m), row


def run(strategy: Strategy, panel: Panel, cfg: RunConfig, *, start, end, state: EngineState | None = None) -> Result:
    """从 start（首个可以成交的日期）跑到 end。

    给了 state 就从它的下一个交易日继续，净值不重新归一，start 只用来核对没有跳过日子。
    `nav` 首行固定为 1，是首次成交前的净值；charge_initial=True 时建仓成本体现在次日。
    """
    return _run(Engine(panel, cfg, strategy=strategy), panel, start, end, state,
                {"strategy": strategy.name, "version": strategy.version})


def _target_engine(targets: Mapping[pd.Timestamp, Mapping[str, float]], panel: Panel, cfg: RunConfig) -> Engine:
    kept = {t: w for t, w in targets.items() if w is not None}
    return Engine(panel, cfg, targets=kept)


def run_targets(targets: Mapping[pd.Timestamp, Mapping[str, float]], panel: Panel, cfg: RunConfig, *, start, end) -> Result:
    """直接给「决策日 → 目标权重」，按同一套成交规则记账；权重为 None 的日子等于没有决策。"""
    return _run(_target_engine(targets, panel, cfg), panel, start, end, None, {})


@dataclass
class ReplayTrace:
    """只供重放内部核对。逐日保留账本摘要，省去逐资产持仓矩阵和订单备注。"""
    skipped: list[pd.Timestamp] = field(default_factory=list)
    fills: dict[pd.Timestamp, list] = field(default_factory=dict)
    portfolio: dict[pd.Timestamp, list] = field(default_factory=dict)


def decisions_until(strategy: Strategy, panel: Panel, cfg: RunConfig, *, start, until,
                    trace: ReplayTrace | None = None) -> list[dict[str, Any]]:
    """到 until 为止的全部决策，含 start 之前的预备决策。前视重放用。"""
    return _trace_until(Engine(panel, cfg, strategy=strategy), start, until, trace)


def targets_until(targets: Mapping[pd.Timestamp, Mapping[str, float]], panel: Panel, cfg: RunConfig, *,
                  start, until, trace: ReplayTrace) -> list[pd.Timestamp]:
    """用正式基准的逐日成交规则收集摘要，只返回实际进入日程的决策日。"""
    decisions = _trace_until(_target_engine(targets, panel, cfg), start, until, trace)
    return [d["decided_on"] for d in decisions]


def _trace_until(engine: Engine, start, until, trace: ReplayTrace | None) -> list[dict[str, Any]]:
    book = Book(init_state(), engine.m)
    cal = engine.m.calendar
    first, last = position(day(start), cal), _last_pos(until, cal)
    out = []
    held = False
    for p in range(engine.warmup(first).start, last + 1):
        if p < first:
            if not engine.source.is_due(p):
                continue
            decision = engine.decide(book, p)
        else:
            row = engine.advance(book, p)
            decision = row.decision
            if trace is not None:
                # 每日恢复目标权重不记入成交表。只有从前一日带入持仓时才应用该规则。
                trace.portfolio[row.date] = [row.nav, row.cash_weight, row.cost, engine.cfg.hold if held else None]
                held = bool(row.weights)
            if trace is not None and row.fills:
                # 资产列重排不算前视。保留委托日期、实际成交前后权重、价格和单笔费用。
                trace.fills[row.date] = sorted([
                    [f["asset"], f["decided_on"], f["weight_before"], f["weight_after"], f["price"], f["cost"]]
                    for f in row.fills
                ])
        if decision is not None:
            # 每次 ask 都用 JSON 副本。仅重放保留状态供逐项比较，前推仍用原有哈希。
            out.append({**decision, "state": book.strategy_state} if trace is not None else decision)
        elif trace is not None and not out and engine.source.is_due(p):
            trace.skipped.append(cal[p])
    return out


def _run(engine: Engine, panel: Panel, start, end, state: EngineState | None, meta: dict[str, Any]) -> Result:
    cal = panel.calendar
    first, last = position(day(start), cal), _last_pos(end, cal)
    fresh = state is None or state.date is None
    book = Book(state or init_state(), engine.m)
    decisions = []
    if fresh:
        decisions = [engine.decide(book, p) for p in engine.warmup(first) if engine.source.is_due(p)]
    elif first > book.pos + 1:
        raise ValueError(f"状态停在 {state.date}，start={cal[first].date()} 会跳过中间的交易日")
    else:
        first = book.pos + 1
    if last < first:
        raise ValueError(f"没有要处理的交易日：从 {day(start).date()} 到 {day(end).date()}")
    rows = [engine.advance(book, p) for p in range(first, last + 1)]
    decisions += [r.decision for r in rows]
    nav = [r.nav for r in rows]
    if fresh:
        nav[0] = 1.0
    days = pd.DatetimeIndex([r.date for r in rows], name="date")
    fields = ("nav", "ret", "cost", "cash_weight", "weights", "flags")
    missing: dict[str, int] = {}
    kinds = dict.fromkeys(engine.flags())
    for flag in (f for r in rows for f in r.flags):
        kind, _, asset = flag.partition(":")
        kinds[kind] = None
        if kind == "missing_price":
            missing[asset] = missing.get(asset, 0) + 1
    return Result(
        nav=pd.Series(nav, index=days, name="nav"),
        daily=pd.DataFrame({f: [getattr(r, f) for r in rows] for f in fields}, index=days),
        ledger=_table([f for r in rows for f in r.fills], LEDGER_COLUMNS),
        decisions=_table([d for d in decisions if d is not None], DECISION_COLUMNS),
        state=book.to_state(engine.m), flags=tuple(kinds),
        meta={**meta, "start": str(days[0].date()), "end": str(days[-1].date()), "basis": panel.meta.basis,
              "ccy": panel.meta.ccy, "sources": panel.meta.sources, "lockbox_cut": panel.meta.lockbox_cut,
              "missing_price": missing})


def _table(rows: Sequence[Mapping[str, Any]], columns: Sequence[str]) -> pd.DataFrame:
    return pd.DataFrame({c: [r[c] for r in rows] for c in columns}, columns=list(columns))
