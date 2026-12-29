"""引擎与独立参考记账（labkit_ledger.py）在随机面板上逐日对拍：净值、成本、权重都要一致。

每个种子随机出停牌、终止、顺延、成交规则、成本、持有方式和决策（含「不动」与清仓）。
要多跑：LABKIT_LEDGER_SEEDS=1400 pytest tests/test_labkit_ledger.py
"""

from __future__ import annotations

import os

import numpy as np
import pandas as pd
import pytest

from labkit.costs import DatedCost, FlatCost, SideCost
from labkit.engine import run, run_targets
from labkit.errors import LeverageError, MissingPrice
from labkit.types import TERMINATION_COLUMNS, Decision, FillRule, Panel, PanelMeta, RunConfig, Schedule
from labkit_ledger import Ledger, Unpriced, is_due

SEEDS = int(os.environ.get("LABKIT_LEDGER_SEEDS", 120))
CHUNKS = 6
FILLS = (FillRule(1, max_defer=9), FillRule(2, max_defer=9), FillRule(5, max_defer=9), FillRule(0, same_bar_reason="x", max_defer=9),
         FillRule(None, 3, 1, max_defer=9), FillRule(None, 2, 2, max_defer=9), FillRule(None, 1, 1, max_defer=9))


class Scripted:
    """按写好的表给目标；没写的日子是「不动」。"""

    name, version, fields, features, lookback = "scripted", 1, ("close",), (), 1

    def __init__(self, schedule, targets):
        self.schedule, self.targets = schedule, targets

    def decide(self, view, state):
        target = self.targets.get(view.date)
        return None if target is None else Decision(target, {"k": state.get("k", 0) + 1})


def scenario(seed: int):
    r = np.random.default_rng(seed)
    n, m = int(r.integers(60, 170)), int(r.integers(1, 7))
    cal = pd.bdate_range("2019-01-02", periods=n + 45)
    cal = cal[r.random(len(cal)) > 0.04]
    days, names = cal[:n], [f"A{i}" for i in range(m)]
    close = pd.DataFrame(20 * np.exp(np.cumsum(r.normal(0, 0.03, (n, m)), 0)), index=days, columns=names)
    close = close.mask(r.random(close.shape) < r.choice([0, 0.02, 0.1]))
    ends = {}
    for j, a in enumerate(names):
        if r.random() < 0.25:                                                   # 停牌几天
            i = int(r.integers(5, n - 3))
            close.iloc[i:i + int(r.integers(2, 7)), j] = np.nan
        if r.random() < 0.25:                                                   # 终止，公告早晚不一
            i = int(r.integers(5, n - 3))
            close.iloc[i + 1:, j] = np.nan
            known = days[i] + pd.Timedelta(int(r.integers(0, 4)), "D") + pd.Timedelta(int(r.choice([0, 10, 15, 16, 18])), "h")
            ends[a] = (days[i], float(r.choice([0, 0.5, 1, 1.03])), known)
    schedule = Schedule(["day", "week_end", "month_end"][int(r.integers(3))], () if r.random() < 0.8 else (2, 3, 5))
    cost = [FlatCost(float(r.choice([0, 10, 100]))), SideCost(20, 70, {"A0": (5, 150)}),
            DatedCost((("2019-01-01", 0.001, 0.002), ("2019-04-01", 0.002, 0.005)))][int(r.integers(3))]
    cfg = RunConfig(FILLS[int(r.integers(len(FILLS)))], cost, pd.Series(r.normal(1e-4, 1e-5, len(cal)), index=cal),
                    ["drift", "constant"][int(r.integers(2))], bool(r.integers(2)))
    targets: dict = {}
    for d in days[:-1]:
        if is_due(schedule, d, cal):
            kind = r.random()
            if kind < 0.25:
                targets[d] = None if kind < 0.15 else {}
                continue
            k = int(r.integers(1, m + 1))
            weights = r.dirichlet(np.ones(k)) * float(r.choice([1, 1, 0.6]))
            targets[d] = {str(a): float(w) for a, w in zip(r.choice(names, k, replace=False), weights)}
    table = pd.DataFrame([(a, *v) for a, v in ends.items()], columns=list(TERMINATION_COLUMNS))
    panel = Panel(cal, close, PanelMeta("total", "USD", "UTC"), **({"terminations": table} if ends else {}))
    return panel, cfg, schedule, targets, ends, days[int(r.integers(0, 30))], days[-1]


def compare(seed: int) -> list[str]:
    panel, cfg, schedule, targets, ends, start, end = scenario(seed)
    given = {d: t for d, t in targets.items() if t is not None}
    out = []
    for name, wanted, engine in (("run", targets, lambda: run(Scripted(schedule, targets), panel, cfg, start=start, end=end)),
                                 ("run_targets", given, lambda: run_targets(given, panel, cfg, start=start, end=end))):
        book = Ledger(panel.close, list(panel.calendar), ends, cfg.cash.to_dict(), cfg.costs.trade, cfg.fill, cfg.hold, cfg.charge_initial)
        try:
            expected = book.run(wanted, start, end)
        except Unpriced as e:
            expected = str(e)
        try:
            got = engine().daily
        except (MissingPrice, LeverageError) as e:
            got = str(e)
        if isinstance(expected, str) or isinstance(got, str):
            if isinstance(expected, str) != isinstance(got, str):
                out.append(f"种子 {seed} {name}：参考 {expected if isinstance(expected, str) else '跑完'}，引擎 {got if isinstance(got, str) else '跑完'}")
            continue
        for day, nav, cost, weights in expected:
            row = got.loc[day]
            gap = max([abs(row["nav"] / nav - 1), abs(row["cost"] - cost),
                       *(abs(weights.get(a, 0) - row["weights"].get(a, 0)) for a in {*weights, *row["weights"]})])
            if gap > 1e-10:
                out.append(f"种子 {seed} {name}（{cfg.hold}）{day.date()} 差 {gap:.3g}：参考 {nav:.10f} / {cost:.3g}，引擎 {row['nav']:.10f} / {row['cost']:.3g}")
                break
    return out


@pytest.mark.parametrize("chunk", range(CHUNKS))
def test_engine_agrees_with_the_independent_ledger(chunk):
    wrong = [x for seed in range(chunk, SEEDS, CHUNKS) for x in compare(seed)]
    assert not wrong, f"{len(wrong)} 处不一致\n" + "\n".join(wrong[:5])
