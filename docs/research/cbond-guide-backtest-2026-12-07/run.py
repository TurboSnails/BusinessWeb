"""小资金整手回测；口径见同目录 SPEC.md。

用法（项目根目录）：research-py/.venv/bin/python3 -I \
    docs/research/cbond-guide-backtest-2026-12-07/run.py
"""
import hashlib
import json
import math
import pathlib
import sys
import time

sys.dont_write_bytecode = True
import numpy as np
import pandas as pd

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[2]
L093_DIR = ROOT / "docs/research/cbond-double-low-2026-11-30"
sys.path.insert(0, str(L093_DIR))
import run as l093  # noqa: E402

D = l093.D
CAL = D.cal
PTS = l093.PTS_M
START = l093.START
END = l093.END
I_END = l093.I_END
CASH_DAILY = 0.015 / 252.0
CAPITALS = (30000, 50000, 100000, 300000)
METHODS = ("A", "B")
FEES = ("w1min1", "w2min5", "pct15")
EXPECTED_CAGR = 12.397153884537104
EXPECTED_MDD = -22.52531524930459


def fee_of(notional, fee):
    if notional <= 0:
        return 0.0
    if fee == "w1min1":
        return max(notional * 0.0001, 1.0)
    if fee == "w2min5":
        return max(notional * 0.0002, 5.0)
    if fee == "pct15":
        return notional * 0.0015
    raise ValueError(fee)


def independent_selections():
    out = []
    for t, _ in PTS:
        eligible = D.eligible(t)
        ordered = sorted((int(b) for b in eligible),
                         key=lambda b: (float(D.close[t, b] + D.prem[t, b]), D.codes[b]))
        out.append(np.array(ordered[:20], dtype=int))
    return out


def transitions(sels):
    rows = []
    previous = set()
    for p, selected in enumerate(sels):
        current = set(map(int, selected))
        rows.append({
            "rankDate": str(CAL[PTS[p][0]].date()),
            "execDate": str(CAL[PTS[p][1]].date()),
            "picks": [D.codes[b] for b in selected],
            "exits": sorted(D.codes[b] for b in previous - current),
            "entries": sorted(D.codes[b] for b in current - previous),
            "continued": sorted(D.codes[b] for b in current & previous),
        })
        previous = current
    return rows


def fractional_replay(sels):
    """逐期重放 L-093 的等权、漂移权重和成本公式。"""
    nav = np.full(len(CAL), np.nan)
    i0 = PTS[0][1]
    value = 1.0
    previous_weights = None
    period_turnover = []
    for p, (_, e) in enumerate(PTS):
        nxt = PTS[p + 1][1] if p + 1 < len(PTS) else I_END
        selected = sels[p]
        new_weights = {int(b): 1.0 / len(selected) for b in selected}
        if previous_weights is None:
            traded = sum(new_weights.values())
        else:
            keys = set(new_weights) | set(previous_weights)
            traded = sum(abs(new_weights.get(b, 0.0) - previous_weights.get(b, 0.0)) for b in keys)
        period_turnover.append(float(traded))
        value *= 1 - l093.KAPPA * traded
        columns = np.array(selected, dtype=int)
        growth = D.W[e:nxt + 1, columns] / D.W[e, columns]
        nav[e:nxt + 1] = value * growth.mean(axis=1)
        end_growth = growth[-1]
        total = end_growth.sum()
        alive = D.last[columns] >= nxt
        alive |= D.alive_end[columns]
        previous_weights = {
            int(b): float(end_growth[q] / total)
            for q, b in enumerate(columns) if alive[q]
        }
        value = nav[nxt]
    series = pd.Series(nav, index=CAL).loc[START:END].ffill()
    return series / series.iloc[0], period_turnover


def replication_gate():
    reference_selections = l093.selections_for(l093.rule_c1)
    own_selections = independent_selections()
    membership_ok = all(
        np.array_equal(a, b) for a, b in zip(reference_selections, own_selections)
    )
    reference_transitions = transitions(reference_selections)
    own_transitions = transitions(own_selections)
    transition_diffs = [
        p for p, (a, b) in enumerate(zip(reference_transitions, own_transitions))
        if any(a[k] != b[k] for k in ("picks", "exits", "entries", "continued"))
    ]
    reference_nav, reference_turnover = l093.backtest(reference_selections)
    own_nav, period_turnover = fractional_replay(own_selections)
    reference_stats = l093.stats(reference_nav)
    own_stats = l093.stats(own_nav)
    years = (END - START).days / 365.25
    own_turnover = sum(period_turnover) / 2 / years
    gate = {
        "passed": False,
        "tolerance": 1e-6,
        "rebalances": len(PTS),
        "expected": {"annual": EXPECTED_CAGR, "maxDrawdown": EXPECTED_MDD},
        "l093": reference_stats,
        "replayed": own_stats,
        "annualAbsDiff": abs(own_stats["cagr"] - EXPECTED_CAGR),
        "mddAbsDiff": abs(own_stats["mdd"] - EXPECTED_MDD),
        "navAnnualAbsDiffVsL093": abs(own_stats["cagr"] - reference_stats["cagr"]),
        "navMddAbsDiffVsL093": abs(own_stats["mdd"] - reference_stats["mdd"]),
        "membershipExact": membership_ok,
        "transitionDiffPeriods": transition_diffs,
        "turnoverAnnualL093": 100 * reference_turnover,
        "turnoverAnnualReplayed": 100 * own_turnover,
        "turnoverAnnualAbsDiff": abs(100 * reference_turnover - 100 * own_turnover),
        "periodTurnover": period_turnover,
        "transitions": own_transitions,
    }
    gate["passed"] = bool(
        len(PTS) == 107
        and membership_ok
        and not transition_diffs
        and gate["annualAbsDiff"] < 1e-6
        and gate["mddAbsDiff"] < 1e-6
        and gate["navAnnualAbsDiffVsL093"] < 1e-6
        and gate["navMddAbsDiffVsL093"] < 1e-6
        and gate["turnoverAnnualAbsDiff"] < 1e-9
    )
    if not gate["passed"]:
        raise AssertionError("L-093 replication gate failed: " + json.dumps(
            {k: v for k, v in gate.items() if k not in ("transitions", "periodTurnover")},
            ensure_ascii=False, default=float))
    return gate, own_selections, reference_nav


class WholeAccount:
    def __init__(self, selections, capital, method, fee, integer=True):
        self.selections = selections
        self.capital = float(capital)
        self.method = method
        self.fee = fee
        self.integer = integer
        self.cash = float(capital)
        self.positions = {}
        self.current = PTS[0][0]
        self.nav = np.full(len(CAL), np.nan)
        self.cash_history = np.full(len(CAL), np.nan)
        self.total_fees = 0.0
        self.order_count = 0
        self.reduction_count = 0
        self.reduction_lots = 0
        self.accounting_error = 0.0
        self.min_quantity_multiple_error = 0.0
        self.negative_cash_min = 0.0

    def equity(self, i):
        return self.cash + sum(
            quantity * D.close[i, b] for b, quantity in self.positions.items()
        )

    def record(self, i):
        self.nav[i] = self.equity(i)
        self.cash_history[i] = self.cash
        self.negative_cash_min = min(self.negative_cash_min, self.cash)
        for b, quantity in self.positions.items():
            if self.integer:
                self.min_quantity_multiple_error = max(
                    self.min_quantity_multiple_error, abs(quantity / 10 - round(quantity / 10)) * 10
                )
            if quantity < -1e-8:
                raise AssertionError("negative position")

    def advance(self, target):
        for i in range(self.current + 1, target + 1):
            before = self.equity(i - 1)
            interest = self.cash * CASH_DAILY
            self.cash += interest
            position_delta = 0.0
            coupon_cash = 0.0
            for b in list(self.positions):
                quantity = self.positions[b]
                old_value = quantity * D.close[i - 1, b]
                if i <= D.last[b]:
                    new_value = quantity * D.close[i, b]
                    if not np.isfinite(new_value):
                        raise AssertionError(f"missing close {D.codes[b]} {CAL[i]}")
                    position_delta += new_value - old_value
                    coupon = quantity * D.cpn[i, b]
                    if coupon:
                        self.cash += coupon
                        coupon_cash += coupon
                elif i == D.last[b] + 1:
                    terminal = quantity * D.close[D.last[b], b] * D.term_adj[b]
                    terminal_with_interest = terminal * (1 + CASH_DAILY)
                    self.cash += terminal_with_interest
                    position_delta += terminal_with_interest - old_value
                    del self.positions[b]
                else:
                    raise AssertionError(f"position survived terminal conversion: {D.codes[b]}")
            self.current = i
            self.record(i)
            expected = before + interest + position_delta + coupon_cash
            self.accounting_error = max(self.accounting_error, abs(self.nav[i] - expected))

    def target_quantity(self, b, i, budget, current_quantity):
        price = float(D.close[i, b])
        if not np.isfinite(price) or price <= 0:
            raise AssertionError(f"missing planning price {D.codes[b]} {CAL[i]}")
        if self.integer:
            quantity = math.floor(budget / (price * 10) + 1e-12) * 10.0
            while quantity > 0:
                incremental = max(quantity - current_quantity, 0.0) * price
                if quantity * price + fee_of(incremental, self.fee) <= budget + 1e-8:
                    break
                quantity -= 10.0
            return max(quantity, 0.0)
        quantity = budget / price
        for _ in range(12):
            incremental = max(quantity - current_quantity, 0.0) * price
            adjusted = (budget - fee_of(incremental, self.fee)) / price
            adjusted = max(0.0, min(budget / price, adjusted))
            if abs(adjusted - quantity) < 1e-12:
                break
            quantity = adjusted
        return quantity

    def make_plan(self, t):
        selected = list(map(int, self.selections[self.period]))
        selected_set = set(selected)
        if self.method == "A":
            budget = self.equity(t) / len(selected)
            targets = {
                b: self.target_quantity(b, t, budget, self.positions.get(b, 0.0))
                for b in selected
            }
            return {"targets": targets, "buy_order": selected}
        entries = [b for b in selected if b not in self.previous_selected]
        exits = [b for b in self.positions if b not in selected_set]
        sale_net = 0.0
        for b in exits:
            notional = self.positions[b] * D.close[t, b]
            sale_net += notional - fee_of(notional, self.fee)
        budget = (self.cash + sale_net) / len(entries) if entries else 0.0
        targets = {b: self.target_quantity(b, t, budget, 0.0) for b in entries}
        return {"targets": targets, "buy_order": entries, "exits_only": exits}

    def sell(self, b, quantity, e):
        price = float(D.close[e, b])
        if not np.isfinite(price):
            raise AssertionError(f"missing execution close for sale {D.codes[b]} {CAL[e]}")
        notional = quantity * price
        fee = fee_of(notional, self.fee)
        self.cash += notional - fee
        remaining = self.positions[b] - quantity
        if remaining <= 1e-7:
            del self.positions[b]
        else:
            self.positions[b] = remaining
        self.total_fees += fee
        self.order_count += 1

    def affordable_fractional(self, requested, price):
        if fee_of(requested * price, self.fee) + requested * price <= self.cash + 1e-8:
            return requested
        low, high = 0.0, requested
        for _ in range(70):
            middle = (low + high) / 2
            cost = middle * price + fee_of(middle * price, self.fee)
            if cost <= self.cash:
                low = middle
            else:
                high = middle
        return low

    def buy(self, b, requested, e):
        if requested <= 1e-10:
            return
        price = float(D.close[e, b])
        if not np.isfinite(price):
            raise AssertionError(f"missing execution close for purchase {D.codes[b]} {CAL[e]}")
        quantity = requested
        if self.integer:
            while quantity > 0 and quantity * price + fee_of(quantity * price, self.fee) > self.cash + 1e-8:
                quantity -= 10.0
                self.reduction_lots += 1
            quantity = max(quantity, 0.0)
        else:
            quantity = self.affordable_fractional(quantity, price)
        if quantity < requested - 1e-8:
            self.reduction_count += 1
        if quantity <= 1e-10:
            return
        notional = quantity * price
        fee = fee_of(notional, self.fee)
        if notional + fee > self.cash + 1e-6:
            raise AssertionError("cash breach")
        self.cash -= notional + fee
        self.positions[b] = self.positions.get(b, 0.0) + quantity
        self.total_fees += fee
        self.order_count += 1

    def execute(self, plan, e):
        before = self.equity(e)
        fee_before = self.total_fees
        targets = plan["targets"]
        if self.method == "A":
            for b in sorted(list(self.positions), key=lambda x: D.codes[x]):
                target = targets.get(b, 0.0)
                if self.positions.get(b, 0.0) > target + 1e-8:
                    self.sell(b, self.positions[b] - target, e)
        else:
            for b in sorted(plan["exits_only"], key=lambda x: D.codes[x]):
                if b in self.positions:
                    self.sell(b, self.positions[b], e)
        for b in plan["buy_order"]:
            requested = targets.get(b, 0.0) - self.positions.get(b, 0.0)
            if requested > 1e-8:
                self.buy(b, requested, e)
        self.record(e)
        period_fees = self.total_fees - fee_before
        expected = before - period_fees
        self.accounting_error = max(self.accounting_error, abs(self.nav[e] - expected))

    def run(self):
        self.previous_selected = set()
        self.record(self.current)
        for self.period, (t, e) in enumerate(PTS):
            if self.current < t:
                self.advance(t)
            plan = self.make_plan(t)
            self.advance(e)
            self.execute(plan, e)
            self.previous_selected = set(map(int, self.selections[self.period]))
        if self.current < I_END:
            self.advance(I_END)
        nav = pd.Series(self.nav, index=CAL).loc[START:END]
        cash = pd.Series(self.cash_history, index=CAL).loc[START:END]
        if nav.isna().any() or cash.isna().any():
            raise AssertionError("missing daily account value")
        if self.negative_cash_min < -1e-6:
            raise AssertionError(f"negative cash {self.negative_cash_min}")
        if self.integer and self.min_quantity_multiple_error > 1e-6:
            raise AssertionError("non-whole-lot quantity")
        return {
            "nav": nav,
            "stats": l093.stats(nav),
            "avgCashShare": float((cash / nav).mean() * 100),
            "years": l093.year_rets(nav),
            "finalNav": float(nav.iloc[-1]),
            "totalFees": float(self.total_fees),
            "orderCount": self.order_count,
            "reductionCount": self.reduction_count,
            "reductionLots": self.reduction_lots,
            "accountingError": float(self.accounting_error),
            "minCash": float(self.negative_cash_min),
            "quantityMultipleError": float(self.min_quantity_multiple_error),
        }


def worst_year(years):
    year = min(years, key=years.get)
    return {"year": int(year), "ret": float(years[year])}


def main():
    started = time.perf_counter()
    gate, selections, baseline_nav = replication_gate()
    baseline_stats = l093.stats(baseline_nav)
    index_nav = l093.H_NAV
    index_stats = l093.stats(index_nav)
    scenarios = []
    for capital in CAPITALS:
        for method in METHODS:
            for fee in FEES:
                whole = WholeAccount(selections, capital, method, fee, integer=True).run()
                fractional = WholeAccount(selections, capital, method, fee, integer=False).run()
                stats = whole["stats"]
                row = {
                    "capital": capital,
                    "method": method,
                    "fee": fee,
                    "annual": stats["cagr"],
                    "maxDrawdown": stats["mdd"],
                    "excessVsIndex": stats["cagr"] - index_stats["cagr"],
                    "gapVsBaseline": stats["cagr"] - baseline_stats["cagr"],
                    "avgCashShare": whole["avgCashShare"],
                    "worstYear": worst_year(whole["years"]),
                    "matchedFractionalAnnual": fractional["stats"]["cagr"],
                    "matchedFractionalMaxDrawdown": fractional["stats"]["mdd"],
                    "gapVsMatchedFractional": stats["cagr"] - fractional["stats"]["cagr"],
                    "matchedFractionalAvgCashShare": fractional["avgCashShare"],
                    "finalNav": whole["finalNav"],
                    "matchedFractionalFinalNav": fractional["finalNav"],
                    "totalFees": whole["totalFees"],
                    "matchedFractionalTotalFees": fractional["totalFees"],
                    "orderCount": whole["orderCount"],
                    "reductionCount": whole["reductionCount"],
                    "reductionLots": whole["reductionLots"],
                    "accountingError": whole["accountingError"],
                    "matchedFractionalAccountingError": fractional["accountingError"],
                    "minCash": whole["minCash"],
                    "quantityMultipleError": whole["quantityMultipleError"],
                    "years": whole["years"],
                    "matchedFractionalYears": fractional["years"],
                    "ddPeak": stats["ddPeak"],
                    "ddTrough": stats["ddTrough"],
                }
                scenarios.append(row)
                print(json.dumps({
                    "capital": capital, "method": method, "fee": fee,
                    "annual": round(row["annual"], 6),
                    "mdd": round(row["maxDrawdown"], 6),
                    "cashPct": round(row["avgCashShare"], 4),
                    "matchedAnnual": round(row["matchedFractionalAnnual"], 6),
                }, ensure_ascii=False), flush=True)
    max_accounting_error = max(
        max(s["accountingError"], s["matchedFractionalAccountingError"]) for s in scenarios
    )
    if max_accounting_error > 1e-6:
        raise AssertionError(f"accounting error {max_accounting_error}")
    elapsed = time.perf_counter() - started
    snapshot_hash = hashlib.sha256((L093_DIR / "inputs.json.gz").read_bytes()).hexdigest()
    result = {
        "study": "cbond-guide-backtest-2026-12-07",
        "asOf": "2026-12-07",
        "window": {"from": str(START.date()), "to": str(END.date()), "rebalances": len(PTS)},
        "command": "research-py/.venv/bin/python3 -I docs/research/cbond-guide-backtest-2026-12-07/run.py",
        "runtimeSeconds": elapsed,
        "inputSha256": snapshot_hash,
        "cashAnnualRatePct": 1.5,
        "baseline": {"annual": baseline_stats["cagr"], "maxDrawdown": baseline_stats["mdd"],
                     "turnoverAnnualPct": gate["turnoverAnnualReplayed"]},
        "index": {"annual": index_stats["cagr"], "maxDrawdown": index_stats["mdd"]},
        "replication": gate,
        "scenarios": scenarios,
        "validation": {
            "all24Scenarios": len(scenarios) == 24,
            "maxAccountingError": max_accounting_error,
            "maxWholeLotMultipleError": max(s["quantityMultipleError"] for s in scenarios),
            "minimumCash": min(s["minCash"] for s in scenarios),
        },
    }
    (HERE / "results.json").write_text(json.dumps(result, ensure_ascii=False, indent=1) + "\n")
    public = {
        "schemaVersion": 1,
        "asOf": "2026-12-07",
        "period": {"from": str(START.date()), "to": str(END.date())},
        "baseline": {"annual": baseline_stats["cagr"], "maxDrawdown": baseline_stats["mdd"]},
        "index": {"annual": index_stats["cagr"], "maxDrawdown": index_stats["mdd"]},
        "scenarios": [{
            key: row[key] for key in (
                "capital", "method", "fee", "annual", "maxDrawdown", "excessVsIndex",
                "gapVsBaseline", "avgCashShare", "worstYear"
            )
        } for row in scenarios],
        "notes": [
            "annual、maxDrawdown、worstYear.ret 和 avgCashShare 的单位为 %；excessVsIndex 与 gapVsBaseline 的单位为百分点。",
            "A 是每月拉回等权的整手近似；B 只换不调，属于偏离 L-093 原规则的对照。",
            "gapVsBaseline 减原 L-093 分数仓 C1（单边 0.15%）；同费用、同 T 日锁量的分数仓对照见研究目录 results.json。",
            "张数按排序日收盘锁定，下一交易日收盘成交；现金按 1.5% 年化；票息与退出终值沿用 L-093。",
            "w1min1 与 w2min5 只含佣金，不含买卖价差、冲击和成交失败；历史结果不代表未来收益。",
            "2018 年从 01-02 起，2026 年截至 11-27；最差一年中的这两个年份不是完整自然年。",
        ],
    }
    public_path = ROOT / "public/data/cbond-guide/backtest.json"
    public_path.parent.mkdir(parents=True, exist_ok=True)
    public_path.write_text(json.dumps(public, ensure_ascii=False, indent=2) + "\n")
    print(json.dumps({
        "replicationPassed": gate["passed"],
        "baselineAnnual": baseline_stats["cagr"],
        "baselineMdd": baseline_stats["mdd"],
        "scenarios": len(scenarios),
        "maxAccountingError": max_accounting_error,
        "runtimeSeconds": elapsed,
    }, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
