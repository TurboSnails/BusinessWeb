"""打印 PARITY.md 用到的全部数字：python -m labkit_parity.report（约一分钟）。测试只跑主结果，前视重放在这里跑。"""

from __future__ import annotations

from pathlib import Path

from labkit import metrics
from labkit.engine import run
from labkit.lookahead import check_strategy_source, check_study
from labkit.types import Result

from . import cbond_double_low as cb
from . import e1

STUDIES = Path(__file__).parent / "studies"


def _line(label: str, result: Result) -> None:
    basis = e1.SPEC.basis
    dd = metrics.max_drawdown(result.nav)
    print(f"{label:<24}年化 {100 * metrics.annual_return(result.nav, basis):8.4f}%  回撤 {100 * dd.depth:9.4f}%"
          f"（{dd.peak.date()} → {dd.trough.date()}）  期末净值 {result.nav.iloc[-1]:.4f}  标记 {','.join(result.flags)}")


def main() -> None:
    e1_raw = e1.parse(e1.INPUTS)
    panel = e1.build_panel(e1_raw)
    for label, kw in {"E1 不扣费": {"bps": 0.0}, "E1 扣费": {}, "E1 扣费、晚一个月": {"month_offset": 2}}.items():
        _line(label, run(e1.MacroPosture(), panel, e1.config(panel, **kw), start=e1.START, end=e1.END))

    raw = cb.parse(cb.INPUTS)
    picks = {}
    for variant, name in {"hindsight": "事后版", "known": "当时可知版"}.items():
        panel = cb.build_panel(raw, variant=variant)
        for label, kw in {"": {}, "、晚一个月": {"fill": cb.LATE}}.items():
            result = run(cb.DoubleLow(variant), panel, cb.config(panel, **kw), start=cb.START, end=cb.END)
            _line(f"双低 {name}{label}", result)
            if not kw:
                picks[variant] = [set(t) for t in result.decisions["target"]]
    differ = [len(a - b) for a, b in zip(picks["hindsight"], picks["known"])]
    print(f"双低两版名单：{len(differ)} 个月里 {sum(d > 0 for d in differ)} 个月不同，共 {sum(differ)} 只次")

    misreported = {**raw, "last_bars": cb.last_entry_table(raw)}
    for folder, tables in {"e1": e1_raw, "double_low_known": raw, "double_low_disguised": raw,
                           "double_low_misreported": misreported}.items():
        print(f"前视检查 {folder}：{check_study(STUDIES / folder / 'study_def.py', tables)}")
    for module in (e1, cb):
        print(f"静态检查 {Path(module.__file__).name}：{check_strategy_source(Path(module.__file__))}")


if __name__ == "__main__":
    main()
