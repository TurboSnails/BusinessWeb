"""载入 L-051 主实现（run_main.py，冻结口径的同一份代码），并把分层日期换成美股版（PREREG.md「样本分层」）。

L-051 的函数在调用时读模块全局常量，因此只需改这些常量；事件定义、对照、日历时间推断、组合路径、
安慰剂、成本公式都不改一行。
"""
from __future__ import annotations

import importlib.util
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent
SRC = HERE.parent / "dead-cat-bounce-2026-11-28" / "run_main.py"

_spec = importlib.util.spec_from_file_location("l051_run_main", SRC)
L = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(L)

EXPLORE_START = pd.Timestamp("1996-01-01")
EXPLORE_END = pd.Timestamp("2009-12-31")
VALID_START = pd.Timestamp("2010-01-01")
VALID_END = pd.Timestamp("2023-10-31")
SEED = 20261130


def patch_layers(boot_n: int = 10000):
    L.START = str(EXPLORE_START.date())
    L.END = str(VALID_END.date())
    L.EXPLORE_END = EXPLORE_END
    L.VALID_START = VALID_START
    L.VALID_END = VALID_END
    L.LAYER_RANGE = {"explore": (EXPLORE_START, EXPLORE_END), "validate": (VALID_START, VALID_END)}
    L.SEED = SEED
    L.CAPITAL = 1e8   # 美元；美股每手 1 股、无最低佣金，组合规模不影响费率
    L.BOOT_N = boot_n
    # block_bootstrap_p 的默认参数在定义时绑定（种子 20261128）；换成本研种子与次数
    L.block_bootstrap_p.__defaults__ = (L.BOOT_BLOCK, boot_n, SEED)
    L._label_cache.clear()


def relayer(events, dates):
    """L-051 把 s ≤ EXPLORE_END 的都标 explore；美股面板从 1995 起（预热），s < 1996-01-01 改标 pre_sample。"""
    for e in events:
        if dates[e["s"]] < EXPLORE_START:
            e["layer"] = "pre_sample"
    return events
