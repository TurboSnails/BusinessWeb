"""前视重放的子进程：加载 study_def.py，用给定的原始表重建面板，跑到指定日期，把读数写回文件。

每次重放一个新进程，模块级缓存、lru_cache 带不走别的切点的数据。原始表由父进程先截断或打乱好，
这里根本拿不到完整数据。只由 lookahead.py 调用：python -m labkit._replay <任务文件>。
"""

from __future__ import annotations

import importlib.util
import pickle
import sys
import traceback
from pathlib import Path
from typing import Any

import pandas as pd

from .engine import ReplayTrace, decisions_until, targets_until
from .errors import LookaheadError
from .types import StudySpec
from .view import visible_from


def load_spec(path: Path) -> StudySpec:
    sys.path.insert(0, str(path.parent))
    module_spec = importlib.util.spec_from_file_location("study_def", path)
    module = importlib.util.module_from_spec(module_spec)
    sys.modules["study_def"] = module
    module_spec.loader.exec_module(module)
    return module.SPEC


def replay(path: Path, raw: dict[str, pd.DataFrame], until: pd.Timestamp | None, *,
           parse_paths: dict[str, Path] | None = None) -> dict[str, Any]:
    spec = load_spec(path)
    try:
        if parse_paths is not None:
            if until is not None or raw:
                raise ValueError("只有独立的完整基线可以重新解析锁定输入")
            raw = spec.parse(parse_paths)
        panel = spec.build_panel(raw)
        # 与 study._run_labkit 同序。策略工厂可能读取配置初始化的设置。
        cfg, last = spec.config(panel), pd.Timestamp(spec.end) if until is None else until
        strategy = spec.strategy()
        # 在 decide 运行前保存初始声明。日程中的月份按集合生效，空集合表示全年。
        lookback = strategy.lookback
        schedule = strategy.schedule
        timing = (schedule.every, frozenset(schedule.months or range(1, 13)))
        trace = ReplayTrace()
        decisions = decisions_until(strategy, panel, cfg, start=spec.start, until=last, trace=trace)
        # 截断在预备决策日是合法检查。完整基线则必须至少进入一个正式交易日。
        if until is None and not trace.portfolio:
            raise ValueError(f"没有要处理的交易日：从 {spec.start} 到 {spec.end}，预备决策不能代替正式区间")
        # 与正式运行同序、同一份配置。基准即使目标固定，也可能仅在成交或持有日偷看了未来。
        benchmark = spec.benchmark(panel)
        bench = ReplayTrace()
        bench_days = targets_until(benchmark, panel, cfg, start=spec.start, until=last, trace=bench)

        def seen(table: pd.DataFrame):
            return table, visible_from(table["available_at"], panel.calendar, panel.meta.close_time)
        tables = {"close": panel.close, **panel.extra}
        features = {n: panel.features[n].table.reset_index(drop=True) for n in strategy.features}
        return {
            "raw_time": dict(spec.raw_time), "close_time": panel.meta.close_time, "calendar": panel.calendar,
            "end": last, "study_window": (spec.start, spec.end),
            "expected": spec.expected_first_decision, "lookahead_mode": spec.lookahead_mode, "fill": cfg.fill,
            "lookback": lookback, "schedule": timing,
            "skipped": trace.skipped, "fills": trace.fills, "portfolio": trace.portfolio,
            "decisions": {d["decided_on"]: d["target"] for d in decisions},
            "states": {d["decided_on"]: d["state"] for d in decisions},
            "decision_notes": {d["decided_on"]: d["note"] for d in decisions},
            # 数值另按容差比较。只保留实际访问的字段、窗口和顺序，避免浮点末位改变哈希造成误报。
            "reads": {d["decided_on"]: tuple(name for name, _ in d["reads"]) for d in decisions},
            # close 用来估值和成交，现金、基准、终止表也直接进净值：策略没声明也要比
            "fields": {n: tables[n].loc[:last] for n in dict.fromkeys(("close", *strategy.fields))},
            "features": {n: seen(t) for n, t in features.items()},
            "cash": cfg.cash.loc[:last].to_frame("cash"),
            "benchmark": {pd.Timestamp(d): w for d, w in benchmark.items() if pd.Timestamp(d) <= last},
            "benchmark_days": bench_days, "benchmark_fills": bench.fills, "benchmark_portfolio": bench.portfolio,
            "terminations": seen(panel.terminations.reset_index(drop=True))}
    except LookaheadError as e:
        return {"lookahead": getattr(e, "date", pd.Timestamp(spec.start))}


def describe(error: BaseException, study: Path) -> str:
    """只写错误类型和位置。研究代码的报错文字可能带收益或价格，不往外传；labkit 自己抛的可以。"""
    frames = traceback.extract_tb(error.__traceback__)
    mine = [f for f in frames if Path(f.filename).parent == study.parent]
    where = f"（{Path(mine[-1].filename).name}:{mine[-1].lineno}）" if mine else ""
    from_labkit = bool(frames) and Path(frames[-1].filename).parent == Path(__file__).parent
    return f"{type(error).__name__}{where}" + (f"：{error}" if from_labkit else "")


def main(job_file: str) -> None:
    with Path(job_file).open("rb") as f:
        job = pickle.load(f)
    study = Path(job["study"])
    try:
        out = replay(study, job.pop("raw"), job["until"], parse_paths=job.get("parse_paths"))
    except (Exception, SystemExit) as e:                       # 研究代码的任何错误都要单独报，不能当成前视
        out = {"crash": describe(e, study)}
    with Path(job["out"]).open("wb") as f:
        pickle.dump(out, f)


if __name__ == "__main__":
    main(sys.argv[1])
