"""独立复算的覆盖范围和判定一致性。只记录指标名，不公开受限数值。"""
from __future__ import annotations

import math
from collections.abc import Mapping, Sequence

from . import gates
from .errors import Refused
from .types import Check

DIFFERENCES = {"x.cagr_pp": "cagr", "x.dd_worse_pp": "maxdd", "x.sharpe": "sharpe"}


def operands(checks: Sequence[Check]) -> list[str]:
    return sorted({name for c in checks for name in (c.lhs, c.rhs) if isinstance(name, str)})


def contract(checks: Sequence[Check], *, nav: bool) -> dict:
    return {"metrics": operands(checks), "nav_columns": ["nav", "bench_nav"] if nav else []}


def _derived(name: str, second: Mapping) -> float | None:
    """从两边的分量按原单位恢复门槛指标。两个分量各差 ε，百分点差可相差 200ε。"""
    diff, sep, variant = name.partition("@")
    part = DIFFERENCES.get(diff)
    if part is None:
        return None
    s, b = (second.get(f"{side}.{part}{sep}{variant}") for side in ("s", "b"))
    if s is None or b is None or not math.isfinite(s) or not math.isfinite(b):
        return None
    if part == "maxdd":
        return 100 * (abs(s) - abs(b))
    return (100 if part == "cagr" else 1) * (s - b)


def compare_gates(main: Mapping, second: Mapping, checks: Sequence[Check], tol: float, *,
                  quarterly: bool) -> tuple[dict, list[tuple[float, str]]]:
    """即使绝对差在容差内，阈值两侧仍是不同的判定。季度 R3 等整个批次齐备后再比。"""
    inferred, derived, bad = {}, {}, []
    for name in operands(checks):
        value = _derived(name, second)
        if value is None or main.get(name) is None:
            continue
        diff = abs(value - main[name])
        derived[name] = diff if math.isfinite(diff) else None
        if not math.isfinite(diff) or diff > tol:
            bad.append((diff, f"{name} 由两边分量算出的差异超过容差"))
        if name in second and second[name] is not None and abs(value - second[name]) > tol:
            bad.append((abs(value - second[name]), f"{name} 与复算自身分量不一致"))
        inferred[name] = value

    # 同时提供差值和分量时，两种口径都要过同一条门槛。
    reported = {**inferred, **second}
    rebuilt = {**second, **inferred}
    for check in checks:
        if quarterly and (check.id == "R3" or check.id.startswith("R3.")):
            continue
        if any(k not in reported for k in operands([check])):
            continue
        passed = gates.evaluate(check, main).passed
        if any(gates.evaluate(check, values).passed != passed for values in (reported, rebuilt)):
            bad.append((math.inf, f"{check.id} 两份计算的门槛判定不一致"))
    return {"derived_diff": derived}, bad


def coverage(frozen: dict, checks: Sequence[Check], replica: dict) -> dict:
    rule = frozen.get("definition", {}).get("replication")
    nav = replica.get("nav")
    columns = nav.get("columns", ["nav"]) if nav else []
    covered = set(replica["compared"]) | set(replica.get("derived_diff", {}))
    names = rule["metrics"] if rule else operands(checks)
    return {"required_for_pass": rule is not None, "missing_metrics": sorted(set(names) - covered),
            "nav_columns": columns, "missing_columns": [k for k in (rule or {}).get("nav_columns", []) if k not in columns]}


def enforce_coverage(summary: dict, grade: str) -> None:
    if not summary["required_for_pass"] or grade not in ("历史通过", "历史未证伪"):
        return
    missing = [*summary["missing_metrics"], *summary["missing_columns"]]
    if missing:
        raise Refused("复算缺少 " + "、".join(missing) + "。补齐冻结要求并重新运行 replicate 后才能给出通过类判定")


def audit_record(record: Mapping, evidence_sha: str, entries: Sequence[Mapping]) -> None:
    """复算启动即使旧证据失效，只有本次成功写完、且摘要相符的记录可以用于判定。"""
    latest = next((event for event in reversed(entries)
                   if event["n"] == record["n"] and event["status"] in ("replicating", "replicated")), None)
    if latest is None and not record.get("replication_log"):
        return  # 早期运行尚未登记复算摘要
    if (not latest or latest["status"] != "replicated" or latest.get("freeze") != record["freeze"]
            or latest.get("replicate_sha256") != evidence_sha):
        raise Refused("复算记录与运行流水不一致或复算中断，请重新运行 replicate")
