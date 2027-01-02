"""{{title}}：数据、策略、基准与门槛。只有 SPEC 会被读取；冻结后改动要走 amend。"""

import pandas as pd

from labkit.costs import FlatCost, zero_cash
from labkit.types import Basis, Decision, FillRule, KnownAt, Panel, PanelMeta, RunConfig, Schedule, StudySpec


def parse(paths):
    """输入锁里的名字 → 原始表。只转格式，不做跨行计算。"""
    prices = pd.read_csv(paths["prices.csv"], parse_dates=["date"])          # 【待填：换成自己的输入】
    calendar = pd.DataFrame({"date": pd.read_csv(paths["calendar.csv"], parse_dates=["date"])["date"]})
    return {"prices": prices, "calendar": calendar}


def build_panel(raw):
    close = raw["prices"].pivot(index="date", columns="code", values="close").sort_index()
    return Panel(
        calendar=pd.DatetimeIndex(raw["calendar"]["date"]),
        close=close,
        meta=PanelMeta(basis="total", ccy="USD", tz="America/New_York"),     # 【待填：价格口径、币种、时区、收盘时间】
    )


class Rule:
    name = "{{slug}}"
    version = 1
    fields = ("close",)                    # 用到的价格字段
    features = ()                          # 用到的特征表
    lookback = 200                         # 最多回看多少个交易日；攒够这么多根内核才开始问，写长了首次决定会推迟
    schedule = Schedule("month_end")

    def decide(self, view, state):
        # 新上市的资产当天可能不在由价格算出的字段里，取值前先判断，例如 if "SPY" in 那一行.index
        close = view.history("close", 200)["SPY"]                            # 【待填：自己的规则】
        return Decision(target={"SPY": 1.0} if close.iloc[-1] > close.mean() else {})


def config(panel):
    return RunConfig(
        fill=FillRule(lag_bars=1),         # 次日收盘成交
        costs=FlatCost(10),                # 单边 10 个基点
        cash=zero_cash(panel.calendar),    # 空仓收益；有短期利率就换掉
        hold="drift",                      # constant = 每天免费拉回目标
        charge_initial=False,
    )


def benchmark(panel):
    return {panel.close.index[0]: {"SPY": 1.0}}                              # 【待填：基准的决策日 → 目标权重】


SPEC = StudySpec(
    parse=parse,
    raw_time={"prices": KnownAt("date", "close")},     # 每张原始表何时可知；只有公告日期的表写 "next_session"；calendar 不用写
    build_panel=build_panel,
    strategy=Rule,
    config=config,
    benchmark=benchmark,
    late_fill=FillRule(lag_bars=2),        # 「晚一期」
    start="2000-01-03",                    # 【待填：首个可以成交的日期】
    expected_first_decision="1999-12-31",  # 【待填：按 PLAN 首次给出目标的日期，可早于 start。空仓 {} 也算，None 不算】
    lookahead_mode="auto",                 # 小样本逐日重放，大样本抽查。要查每个决策日和估值日就填 "full"
    end="2026-11-30",
    basis=Basis(years="calendar", periods_per_year=252, excess_over="cash"),
    gate="objective",                      # objective / offense / defense / none
    replicate_tol=1e-9,                    # 第二实现允许的最大差
)
