"""独立参考记账：照 design.md 第 2 节另写一份，逐资产用字典循环，不参考 engine.py 的写法。

由没写过引擎的审查人写成。引擎改了行为而这里对不上时，先弄清设计要求哪一种，不要顺手把这里改成一致。
"""

from __future__ import annotations

import math
from typing import Any

import pandas as pd

TOL = 1e-9
CLOSE = pd.Timedelta(hours=16)


class Unpriced(Exception):
    """没有价格、顺延太久或净值归零：引擎应当报错。"""


def _visible(known: pd.Timestamp, today: pd.Timestamp) -> bool:
    """只有日期的下一交易日才可见；带时刻的按当天收盘判断。"""
    return known < today if known == known.normalize() else known < today + CLOSE


def is_due(schedule, today, calendar) -> bool:
    if schedule.months and today.month not in schedule.months:
        return False
    if schedule.every == "day":
        return True
    following = next(d for d in calendar if d > today)
    if schedule.every == "month_end":
        return following.month != today.month
    return following.isocalendar()[:2] != today.isocalendar()[:2]


def fill_day(rule, decided, calendar):
    if rule.lag_bars is not None:
        ahead = [d for d in calendar if d >= decided]
        return ahead[rule.lag_bars] if rule.lag_bars < len(ahead) else None
    months = decided.month - 1 + rule.month_offset
    target = (decided.year + months // 12, months % 12 + 1)
    days = [d for d in calendar if (d.year, d.month) == target]
    return days[rule.month_day - 1] if len(days) >= rule.month_day else None


class Ledger:
    def __init__(self, close, calendar, terminations, cash_returns, cost, fill, hold, charge_initial):
        self.price = {a: close[a].to_dict() for a in close}
        self.calendar, self.terminations, self.cash_returns = calendar, terminations, cash_returns
        self.cost, self.fill, self.hold, self.charge_initial = cost, fill, hold, charge_initial
        self.value: dict[str, float] = {}
        self.priced: dict[str, pd.Timestamp] = {}
        self.target: dict[str, float] = {}
        self.cash, self.funded, self.orders = 1.0, False, []

    def _has_price(self, asset, today) -> bool:
        return not math.isnan(self.price[asset].get(today, math.nan))

    def _ended(self, asset, today) -> bool:
        if asset not in self.terminations:
            return False
        last_bar, _, known = self.terminations[asset]
        return today > last_bar and _visible(known, today)

    def _nav(self) -> float:
        return self.cash + sum(self.value.values())

    def _mark(self, today) -> None:
        for a in self.value:
            if self._has_price(a, today):
                self.value[a] *= self.price[a][today] / self.price[a][self.priced[a]]
                self.priced[a] = today
        self.cash *= 1 + self.cash_returns[today]

    def _terminate(self, today) -> None:
        for a in [a for a in self.value if self._ended(a, today)]:
            self.cash += self.value.pop(a) * self.terminations[a][1]
            self.target.pop(a, None)

    def _pull_back(self, today) -> None:
        if self.value and all(self._has_price(a, today) for a in self.value):
            nav = self._nav()
            self.value = {a: self.target[a] * nav for a in self.value}
            self.cash = nav - sum(self.value.values())

    def _trade(self, today) -> float:
        ready = [o for o in self.orders if o["fill"] is not None and o["fill"] <= today]
        if not ready:
            return 0.0
        order, wanted = ready[-1], ready[-1]["target"]
        self.orders = [o for o in self.orders if o["decided"] > order["decided"]]
        nav = self._nav()
        weight = {a: v / nav for a, v in self.value.items()}
        scope = {a for a in (order["only"] or {*weight, *wanted})
                 if (a in weight or wanted.get(a, 0) != 0) and not (wanted.get(a, 0) != 0 and self._ended(a, today))}
        charged, self.funded = self.funded or self.charge_initial, True
        if not scope:
            return 0.0
        halted = {a for a in scope if not self._has_price(a, today)}
        moving = scope - halted
        room = 1 - sum(w for a, w in weight.items() if a not in moving)
        if room < TOL:
            room = 0.0
        new = {a: wanted.get(a, 0.0) for a in moving}
        demand = sum(new.values()) + sum(wanted.get(a, 0.0) for a in halted if a not in weight)      # 停牌买不进的额度留着顺延
        if demand > room + (TOL if room else 0):
            new = {a: w * room / demand for a, w in new.items()}
        paid = 0.0
        if charged:
            paid = sum(self.cost(today, a, d) for a in moving if abs(d := new[a] - weight.get(a, 0.0)) > 1e-13)
        for a in moving:
            if new[a]:
                self.value[a], self.priced[a] = new[a] * (1 - paid / room) * nav, today
            else:
                self.value.pop(a, None)
        self.cash = nav * (1 - paid) - sum(self.value.values())
        after = self._nav()
        # 本单范围内的记成交后的实际权重（停牌没动的也算）；范围外的保留原目标
        self.target = {a: v / after if a in scope else self.target.get(a, 0.0) for a, v in self.value.items()}
        if halted:
            if order["tries"] >= self.fill.max_defer:
                raise Unpriced(f"{today.date()} 顺延太久")
            self.orders.insert(0, {**order, "only": halted, "tries": order["tries"] + 1})
        return paid

    def _order(self, decided, target) -> None:
        self.orders.append({"decided": decided, "fill": fill_day(self.fill, decided, self.calendar), "target": target, "only": None, "tries": 0})

    def run(self, targets: dict[pd.Timestamp, dict[str, float] | None], start, end) -> list[tuple[Any, float, float, dict[str, float]]]:
        """targets：决策日 → 目标权重，None 为不动。返回每天的（日期，净值，成本，权重）。"""
        early = [d for d in sorted(targets) if d < start and (f := fill_day(self.fill, d, self.calendar)) is not None and f <= start]
        for d in sorted(targets):
            if early and early[-1] <= d < start and targets[d] is not None:
                self._order(d, targets[d])
        rows, before = [], 1.0
        for i, today in enumerate(d for d in self.calendar if start <= d <= end):
            if i:
                self._mark(today)
            self._terminate(today)
            if not self._nav() > TOL * before:
                raise Unpriced(f"{today.date()} 净值归零")
            if self.hold == "constant":
                self._pull_back(today)
            paid = self._trade(today)
            if targets.get(today) is not None:
                self._order(today, targets[today])
                if self.fill.lag_bars == 0:
                    paid += self._trade(today)
            before = self._nav()
            if before <= 0:
                raise Unpriced(f"{today.date()} 净值归零")
            rows.append((today, before, paid, {a: v / before for a, v in self.value.items()}))
        return rows
