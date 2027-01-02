"""稳健性变体与循环平移安慰剂。引擎的 run / run_targets 由调用方传入。"""

from __future__ import annotations

import dataclasses
from collections.abc import Mapping
from dataclasses import dataclass, field

import numpy as np
import pandas as pd

from . import metrics as M
from .errors import LabError
from .inference import circular_shift_pvalue
from .schedule import fill_date
from .types import Panel, Result, RunConfig, StudySpec

MAX_SHIFTS = 1000          # 日度策略位移上万个时按种子抽这么多
COMPARE_KEYS = (*(f"{p}.{k}" for p in "sb" for k in ("cagr", "maxdd", "vol", "sharpe")),
                "x.cagr_pp", "x.dd_worse_pp", "x.sharpe")
SHIFT_KEYS = ("p.shift", "p.shift.n", "p.shift.total")
GFC = (pd.Timestamp("2007-10-01"), pd.Timestamp("2009-03-31"))


@dataclass
class RobustReport:
    metrics: dict[str, float | None] = field(default_factory=dict)
    missing: dict[str, str] = field(default_factory=dict)      # 指标名 → 缺的原因
    series: dict[str, pd.Series] = field(default_factory=dict)  # 只供 local/
    notes: list[str] = field(default_factory=list)

    def lack(self, names, reason: str) -> None:
        for n in names:
            self.metrics[n] = None
            self.missing[n] = reason

    def add(self, variant: str, s: pd.Series, b: pd.Series, basis, cash) -> None:
        names = [f"{k}@{variant}" for k in COMPARE_KEYS]
        if len(s) < 3:
            self.lack(names, f"该段只有 {len(s)} 个净值点，算不了")
            return
        for k, v in M.compare(s, b, basis, cash).items():
            if v is None:
                self.lack([f"{k}@{variant}"], "收益无波动，夏普无定义")
            else:
                self.metrics[f"{k}@{variant}"] = v


def segment(nav: pd.Series, calendar: pd.DatetimeIndex, start: pd.Timestamp, end: pd.Timestamp | None):
    """取 start 起（到 end 止）的一段，带上前一个收盘作起点。返回 (起, 止) 日期或缺的原因。"""
    span = f"净值从 {nav.index[0].date()} 到 {nav.index[-1].date()}"
    late_start = nav.index[0] > start and not (
        calendar[0] <= start and nav.index[0] == calendar[calendar.searchsorted(start)])
    if late_start or nav.index[-1] < start:
        return f"{span}，不覆盖 {start.date()} 起的区间"
    if end is not None and nav.index[-1] < end and not (
            calendar[-1] >= end and nav.index[-1] == calendar[calendar <= end][-1]):
        return f"{span}，不覆盖到 {end.date()}"
    before = nav.index[nav.index < start]
    return (before[-1] if len(before) else nav.index[0]), (end or nav.index[-1])


def drop_best_year(rep: RobustReport, s: pd.Series, b: pd.Series, basis, cash) -> None:
    """去掉对基准增量最大的日历年：删掉该年的逐期收益，其余首尾相乘；之后的日期前移该年占的时长，
    按日历年化时这段时间也一并扣掉。"""
    names = [f"{k}@drop_best_year" for k in COMPARE_KEYS] + ["drop_best_year.year"]
    years = np.asarray(s.index.year[1:])
    if len(np.unique(years)) < 2:
        rep.lack(names, "净值只覆盖一个日历年，没有可去掉后剩下的部分")
        return
    ends = {y: (np.flatnonzero(years == y)[0], np.flatnonzero(years == y)[-1] + 1) for y in np.unique(years)}
    inc = {y: s.iloc[z] / s.iloc[a] - b.iloc[z] / b.iloc[a] for y, (a, z) in ends.items()}
    best = max(inc, key=inc.get)
    a, z = ends[best]
    keep = years != best
    dates = s.index[1:][keep]
    dates = dates.where(dates <= s.index[a], dates - (s.index[z] - s.index[a]))
    index = s.index[:1].append(dates)
    stitched = [pd.Series(np.r_[1.0, np.cumprod((v.to_numpy(float)[1:] / v.to_numpy(float)[:-1])[keep])], index=index)
                for v in (s, b)]
    if cash is not None:
        cash = pd.Series(M.period_cash(cash, s.index)[keep], index=dates)
    rep.add("drop_best_year", *stitched, basis, cash)
    rep.metrics["drop_best_year.year"] = int(best)


def _statistic(gate: str, values: Mapping) -> float:
    if gate == "offense":
        return values["s.cagr"]
    if gate == "defense":
        return values["s.maxdd"]                    # 越大回撤越浅
    return values["x.cagr_pp"] - values["x.dd_worse_pp"]


def _rotate(targets: list, k: int) -> list:
    """整列循环后移 k 位，「不动」（None）跟着走；开头若是「不动」，沿用循环里前一个目标。"""
    out = [targets[(i - k) % len(targets)] for i in range(len(targets))]
    if out[0] is None:
        out[0] = next(t for t in reversed(out) if t is not None)
    return out


def _shift_placebo(rep: RobustReport, spec: StudySpec, panel, main, bench, cfg, cash, run_targets, seed) -> None:
    """把决策列在时间上循环平移，看原来的位置是否特别好。从第一个有目标的决策起算。

    只适合资产固定的择时、配置类策略。选股类策略平移后，目标可能落在资产上市之前（缺价报错，整项记为缺失）
    或终止之后（那部分留作现金，对照偏弱），应改用同池随机。
    """
    dates = [pd.Timestamp(d) for d in main.decisions["decided_on"]]
    column = [t if isinstance(t, Mapping) else None for t in main.decisions["target"]]
    given = sum(t is not None for t in column)
    if given < 2:
        rep.lack(SHIFT_KEYS, f"带目标的决策只有 {given} 次，无法平移")
        return
    first = next(i for i, t in enumerate(column) if t is not None)
    dates, column = dates[first:], column[first:]
    n = len(column)
    shifts = np.arange(1, n)
    if len(shifts) > MAX_SHIFTS:
        shifts = np.sort(np.random.default_rng(seed).choice(shifts, MAX_SHIFTS, replace=False))
        rep.notes.append(f"安慰剂：非零位移共 {n - 1} 个，按种子 {seed} 抽样 {MAX_SHIFTS} 个")
    stats = []
    for k in shifts:
        targets = {d: t for d, t in zip(dates, _rotate(column, k)) if t is not None}
        try:
            nav = run_targets(targets, panel, cfg, start=spec.start, end=spec.end).nav
        except LabError as e:
            rep.lack(SHIFT_KEYS, f"位移 {k} 跑不出来：{e}。选股类策略平移后，目标可能落在资产上市之前或终止之后；这类策略请改用同池随机")
            return
        stats.append(_statistic(spec.gate, M.compare(nav, bench.nav, spec.basis, cash)))
    actual = _statistic(spec.gate, M.compare(main.nav, bench.nav, spec.basis, cash))
    rep.metrics["p.shift"] = circular_shift_pvalue(actual, stats, "greater")
    rep.metrics["p.shift.n"] = len(shifts)
    rep.metrics["p.shift.total"] = n - 1


def _late_issue(spec: StudySpec, panel: Panel, main: Result, cfg: RunConfig) -> str | None:
    """按主策略给出目标的日期核对计划成交日，停牌造成的实际顺延仍由引擎处理。"""
    seen = False
    start, end = main.nav.index[0], main.nav.index[-1]
    for date, target in zip(main.decisions["decided_on"], main.decisions["target"]):
        if not isinstance(target, Mapping):
            continue
        delayed = fill_date(spec.late_fill, date, panel.calendar)
        if delayed is None or delayed > end:
            continue
        normal = fill_date(cfg.fill, date, panel.calendar)
        if normal is None or delayed <= normal:
            return f"{date} 的晚一期规则未推迟计划成交日，请核对 late_fill 与交易日历"
        seen |= delayed >= start
    return None if seen else "窗口内没有可核对的晚一期计划成交日"


def robust_report(spec: StudySpec, panel: Panel, main: Result, bench: Result, cfg: RunConfig, *,
                  run, run_targets, seed: int) -> RobustReport:
    """主结果之外的全部稳健性指标。只有引擎与数据报的 LabError 记为缺失，其他异常照常抛出。

    策略自己的 KeyError 也会照常抛出。常见原因：新上市资产当天在 close 里已有、在由它算出的字段里还没有，
    两张表的列不同，不能拿一张表的代码直接去另一张表取值；先取两边都有的列，或用 reindex。
    """
    rep = RobustReport()
    cash = cfg.cash if spec.basis.excess_over == "cash" else None
    window = {"start": spec.start, "end": spec.end}
    bench_targets = spec.benchmark(panel)
    for k, v in M.compare(main.nav, bench.nav, spec.basis, cash).items():
        if v is None:
            rep.lack([k], "收益无波动，夏普无定义")
        else:
            rep.metrics[k] = v

    # 同平均仓位恒定持有：基准目标按策略的平均仓位缩小，每天拉回
    exposure = float((1 - main.daily["cash_weight"]).mean())
    scaled = {d: {a: w * exposure for a, w in t.items()} for d, t in bench_targets.items()}
    k_names = [f"k.{k}" for k in ("cagr", "maxdd", "vol", "sharpe")]
    try:
        rep.series["k"] = run_targets(scaled, panel, dataclasses.replace(cfg, hold="constant"), **window).nav
    except LabError as e:
        rep.lack(k_names, f"恒定持有跑不出来：{e}")
    else:
        for name, v in zip(k_names, M.summary(rep.series["k"], spec.basis, cash).values()):
            if v is None:
                rep.lack([name], "收益无波动，夏普无定义")
            else:
                rep.metrics[name] = v

    # 晚一期只晚策略信号，基准沿用主结果；晚一期必须重跑策略，不能拿主结果的决策重放
    for variant, c in (("cost2x", dataclasses.replace(cfg, costs=cfg.costs.scaled(2))),
                       ("late", dataclasses.replace(cfg, fill=spec.late_fill))):
        if variant == "late" and (issue := _late_issue(spec, panel, main, cfg)):
            rep.lack([f"{k}@late" for k in COMPARE_KEYS], issue)
            continue
        try:
            s = run(spec.strategy(), panel, c, **window).nav
            b = run_targets(bench_targets, panel, c, **window).nav if variant == "cost2x" else bench.nav
        except LabError as e:
            rep.lack([f"{k}@{variant}" for k in COMPARE_KEYS], f"重跑失败：{e}")
            continue
        rep.series[f"s@{variant}"], rep.series[f"b@{variant}"] = s, b
        rep.add(variant, s, b, spec.basis, cash)

    mid = len(main.nav) // 2
    rep.add("half1", main.nav.iloc[:mid + 1], bench.nav.iloc[:mid + 1], spec.basis, cash)
    rep.add("half2", main.nav.iloc[mid:], bench.nav.iloc[mid:], spec.basis, cash)

    segments = [(f"from{y}", pd.Timestamp(y, 1, 1), None) for y in (2015, 2020, 2023)] + [("gfc", *GFC)]
    for variant, start, end in segments:
        found = segment(main.nav, panel.calendar, start, end)
        if isinstance(found, str):
            rep.lack([f"{k}@{variant}" for k in COMPARE_KEYS], found)
        else:
            a, z = found
            rep.add(variant, main.nav[a:z], bench.nav[a:z], spec.basis, cash)

    drop_best_year(rep, main.nav, bench.nav, spec.basis, cash)
    _shift_placebo(rep, spec, panel, main, bench, cfg, cash, run_targets, seed)
    return rep
