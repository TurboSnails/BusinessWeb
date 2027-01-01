"""门槛与等级。offense / defense 的数字照 docs/research/OFFENSE-OR-DEFENSE-2026-11-30.md。"""

from __future__ import annotations

import math
from collections.abc import Mapping, Sequence

from .types import Check, CheckResult, Verdict

PARTIAL = "部分成立"
FAILURE_ORDER = ("样本不足", "不通过", PARTIAL)
OPS = {">": float.__gt__, ">=": float.__ge__, "<": float.__lt__, "<=": float.__le__}
ROBUST_LABELS = {"@late": "晚一期", "@cost2x": "成本翻倍", "@drop_best_year": "去掉最好一年",
                 "@half1": "前半段", "@half2": "后半段", "@from2015": "2015 年起"}


def _objective(suffix: str, on_fail: str) -> list[Check]:
    name = ROBUST_LABELS.get(suffix, "主窗口")
    return [Check(f"G1{suffix}", f"{name}：年化差大于回撤加深", f"x.cagr_pp{suffix}", ">",
                  f"x.dd_worse_pp{suffix}", on_fail),
            Check(f"G2{suffix}", f"{name}：年化差不低于 -1 个百分点", f"x.cagr_pp{suffix}", ">=", -1.0, on_fail)]


def objective_checks() -> tuple[Check, ...]:
    """2026-12-06 目标。成本翻倍、晚一期、去掉最好一年不过记部分成立。"""
    out = _objective("", "不通过")
    for v in ("@cost2x", "@late", "@drop_best_year"):
        out += _objective(v, PARTIAL)
    return tuple(out)


def offense_checks(*, single_market: bool, placebo: str) -> tuple[Check, ...]:
    """进攻型 O1–O3 与 R1–R6。placebo 是 R3 的原始 p 值指标名。"""
    need = 2.0 if single_market else 1.0

    def main(prefix: str, suffix: str, on_fail: str) -> list[Check]:
        return [Check(f"{prefix}O1", f"年化差 ≥ {need} 个百分点", f"x.cagr_pp{suffix}", ">=", need, on_fail),
                Check(f"{prefix}O2", "回撤加深不超过 3 个百分点", f"x.dd_worse_pp{suffix}", "<=", 3.0, on_fail)]

    def direction(prefix: str, suffix: str) -> list[Check]:
        name = ROBUST_LABELS[suffix]
        return [Check(f"{prefix}.cagr", f"{name}：年化差 > 0", f"x.cagr_pp{suffix}", ">", 0.0, PARTIAL),
                Check(f"{prefix}.dd", f"{name}：回撤加深不超过 6 个百分点", f"x.dd_worse_pp{suffix}", "<=", 6.0, PARTIAL)]

    return (*main("", "", "不通过"),
            Check("O3", "夏普不低于基准", "x.sharpe", ">=", 0.0),
            *direction("R1a", "@half1"), *direction("R1b", "@half2"),
            *main("R2.", "@late", PARTIAL),
            Check("R3", "安慰剂 p ≤ 0.10", placebo, "<=", 0.10, PARTIAL),
            Check("R4", "去掉最好一年后年化差 > 0", "x.cagr_pp@drop_best_year", ">", 0.0, PARTIAL),
            *main("R5.", "@cost2x", PARTIAL),
            *direction("R6", "@from2015"))


def defense_checks(*, single_market: bool, placebo: str, d3: str | Check, drop_crisis: str) -> tuple[Check, ...]:
    """防守型 D1–D3 与 R1–R6。

    d3="cagr" 胜过同平均仓位恒定持有的年化；选「同年化下回撤更浅」时比较对象要研究自己算，直接传一条 Check。
    drop_crisis 是 R4 的指标名：去掉防守贡献最大的危机后的回撤差（百分点，负数 = 更浅），危机怎么划由研究写定。
    """
    need, tol = (10.0, 1.0) if single_market else (3.0, 0.5)
    if d3 == "cagr":
        d3 = Check("D3", "年化胜过同平均仓位恒定持有", "s.cagr", ">", "k.cagr")
    elif not isinstance(d3, Check):
        raise ValueError(f"d3 只能是 'cagr' 或一条 Check：{d3!r}")

    def main(prefix: str, suffix: str, on_fail: str) -> list[Check]:
        return [Check(f"{prefix}D1", f"回撤浅 ≥ {need} 个百分点", f"x.dd_worse_pp{suffix}", "<=", -need, on_fail),
                Check(f"{prefix}D2", f"年化差不低于 -{tol} 个百分点", f"x.cagr_pp{suffix}", ">=", -tol, on_fail)]

    def direction(prefix: str, suffix: str) -> list[Check]:
        name = ROBUST_LABELS[suffix]
        return [Check(f"{prefix}.dd", f"{name}：回撤更浅", f"x.dd_worse_pp{suffix}", "<", 0.0, PARTIAL),
                Check(f"{prefix}.cagr", f"{name}：年化差不低于 -{2 * tol} 个百分点", f"x.cagr_pp{suffix}", ">=",
                      -2 * tol, PARTIAL)]

    return (*main("", "", "不通过"), d3,
            *direction("R1a", "@half1"), *direction("R1b", "@half2"),
            *main("R2.", "@late", PARTIAL),
            Check("R3", "安慰剂 p ≤ 0.10", placebo, "<=", 0.10, PARTIAL),
            Check("R4", "去掉防守贡献最大的危机后回撤仍更浅", drop_crisis, "<", 0.0, PARTIAL),
            *main("R5.", "@cost2x", PARTIAL),
            *direction("R6", "@from2015"))


def _evaluate(check: Check, metrics: Mapping) -> CheckResult:
    def get(name):
        v = metrics.get(name)
        return None if v is None or math.isnan(v) else float(v)

    value = get(check.lhs)
    threshold = get(check.rhs) if isinstance(check.rhs, str) else float(check.rhs)
    missing = [n for n, v in ((check.lhs, value), (check.rhs, threshold)) if v is None]
    if missing:
        return CheckResult(check, value, threshold, False, f"缺指标 {'、'.join(missing)}，按不过处理")
    return CheckResult(check, value, threshold, OPS[check.op](value, threshold))


def validate_failure_grades(checks: Sequence[Check]) -> None:
    for check in checks:
        if check.on_fail not in FAILURE_ORDER:
            raise ValueError(f"门槛 {check.id} 的 on_fail 只能是 {'、'.join(FAILURE_ORDER)}，收到 {check.on_fail!r}")


def judge(metrics: Mapping, checks: Sequence[Check], *, exploratory: bool, seen_data: bool) -> Verdict:
    """样本不足优先于不通过，不通过优先于部分成立；探索项最高「线索」。"""
    if not checks:
        raise ValueError("没有任何门槛，不能出等级")
    validate_failure_grades(checks)
    ids = [c.id for c in checks]
    dup = sorted({i for i in ids if ids.count(i) > 1})
    if dup:
        raise ValueError(f"门槛 id 重复：{dup}")
    results = tuple(_evaluate(c, metrics) for c in checks)
    failed = [r for r in results if not r.passed]
    notes = tuple(f"{r.check.id} 未过：{r.check.label}" + (f"（{r.note}）" if r.note else "") for r in failed)
    grade = next((g for g in FAILURE_ORDER if any(r.check.on_fail == g for r in failed)), None)
    if grade is None:
        grade = "历史未证伪" if seen_data else "历史通过"
        if exploratory:
            grade = "线索"
            notes += ("探索项全部过线也只记为线索，不能据此采用",)
    return Verdict(grade, results, exploratory, notes)
