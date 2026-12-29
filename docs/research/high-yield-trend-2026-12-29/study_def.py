"""美国高收益债 10 个月均线：数据、策略、基准与门槛。规则全文见 PLAN.md；冻结后改动要走 amend。"""

import json

import numpy as np
import pandas as pd

from labkit import metrics
from labkit.costs import FlatCost, annual_rate_to_daily
from labkit.types import Basis, Check, Decision, FillRule, Panel, PanelMeta, RunConfig, Schedule, StudySpec

START, END = "1980-11-03", "2026-11-30"
MONTHS = 10
FUND, ETF, ETF2, FUND2 = "VWEHX", "HYG", "JNK", "PRHYX"
FILES = {"vwehx.json": FUND, "hyg.json": ETF, "jnk.json": ETF2, "prhyx.json": FUND2}
BASIS = Basis(years="calendar", periods_per_year=252, excess_over="cash")
FUND_SPLITS = {"to2000": (START, "2000-12-31"), "from2001": ("2001-01-01", END)}
SLUMPS = {"1990": ("1989-07-01", "1991-03-31"), "2000_02": ("2000-01-01", "2002-12-31"), "2007_09": ("2007-06-01", "2009-12-31"),
          "2015_16": ("2015-01-01", "2016-12-31"), "2020": ("2020-01-01", "2020-12-31"), "2022": ("2022-01-01", "2022-12-31")}


def _chart(path):
    with open(path, encoding="utf-8") as f:
        r = json.load(f)["chart"]["result"][0]
    days = pd.to_datetime(r["timestamp"], unit="s", utc=True).tz_convert(r["meta"]["exchangeTimezoneName"]).tz_localize(None).normalize()
    return r["indicators"], days


def parse(paths):
    prices = []
    for name, code in FILES.items():
        ind, days = _chart(paths[name])
        prices.append(pd.DataFrame({"date": days, "code": code, "close": ind["adjclose"][0]["adjclose"]}))
    ind, days = _chart(paths["irx.json"])
    rate = pd.DataFrame({"date": days, "rate": ind["quote"][0]["close"]}).dropna()
    prices = pd.concat(prices, ignore_index=True)
    return {"prices": prices, "bills": rate, "calendar": prices.loc[prices["code"] == FUND, ["date"]].reset_index(drop=True)}


def build_panel(raw):
    calendar = pd.DatetimeIndex(raw["calendar"]["date"])
    rate = raw["bills"].set_index("date")["rate"].sort_index() / 100
    return Panel(
        calendar=calendar,
        close=raw["prices"].pivot(index="date", columns="code", values="close").sort_index(),
        meta=PanelMeta(basis="total", ccy="USD", tz="America/New_York", sources=(*FILES, "irx.json")),
        extra={"cash": annual_rate_to_daily(rate, calendar, 360).to_frame("cash")},
    )


def above_average(month_closes, n=MONTHS):
    """最近 n 个月末（含当月）收盘；最后一个严格高于 n 个的平均才持有。不足 n 个返回 None。"""
    last = np.asarray(month_closes, float)[-n:]
    return None if len(last) < n else bool(last[-1] > last.mean())


class HighYieldTrend:
    name = "high-yield-trend"
    version = 1
    fields = ("close",)
    features = ()
    lookback = 200                          # 10 个月末最多跨 193 根；再长会推迟首次决定
    schedule = Schedule("month_end")

    def decide(self, view, state):
        s = view.history("close", self.lookback)[FUND].dropna()
        hold = above_average(s.groupby(s.index.to_period("M")).last())
        return Decision(target=None if hold is None else {FUND: 1.0} if hold else {})


def config(panel):
    return RunConfig(fill=FillRule(lag_bars=1), costs=FlatCost(10), cash=panel.extra["cash"]["cash"], hold="drift", charge_initial=False)


def benchmark(panel):
    return {pd.Timestamp("1980-10-31"): {FUND: 1.0}}


# ---------------------------------------------------------------- 附加检验
def _plan(panel, code, n=MONTHS):
    """标的自己的信号：月末日 → 目标。从第 n 个月末起。"""
    s = panel.close[code].dropna()[:END]
    ends = s.groupby(s.index.to_period("M")).tail(1)
    return {ends.index[i]: {code: 1.0} if above_average(ends.iloc[: i + 1], n) else {} for i in range(n - 1, len(ends))}


def _next(panel, day):
    return panel.calendar[panel.calendar.searchsorted(day) + 1]


def _gap(s, b, cash, start=None, end=None):
    """一段时间里的（年化差，回撤加深），百分点；带上段首前一个收盘作起点。"""
    first = 0 if start is None else max(s.index.searchsorted(pd.Timestamp(start)) - 1, 0)
    m = metrics.compare(s.iloc[first:][:end], b.iloc[first:][:end], BASIS, cash)
    return m["x.cagr_pp"], m["x.dd_worse_pp"]


def _episodes(plan):
    """连续离场的月末归为一次。"""
    out, open_ = [], False
    for d in sorted(plan):
        if not plan[d]:
            out[-1].append(d) if open_ else out.append([d])
        open_ = not plan[d]
    return out


def _one(ctx, code, n=MONTHS):
    """某个标的按自己的信号跑，和一直持有它自己比。"""
    plan = _plan(ctx.panel, code, n)
    first = min(plan)
    start = str(_next(ctx.panel, first).date())
    run = lambda p: ctx.rerun(p, start=start).nav
    return plan, run, ctx.rerun(plan, start=start), run({first: {code: 1.0}})


def _without_best(plan, run, b, cash, code):
    """把贡献最大的一次离场改成持有，再算（年化差，回撤加深）；返回该次离场的首个月末。"""
    got = {e[0]: _gap(run({**plan, **{d: {code: 1.0} for d in e}}), b, cash) for e in _episodes(plan)}
    worst = min(got, key=lambda d: got[d][0] - got[d][1])
    return (*got[worst], worst)


def extra(ctx):
    cash, out = ctx.config.cash, {}

    def put(name, pair):
        out[f"e.cagr_pp.{name}"], out[f"e.dd_worse_pp.{name}"] = pair

    # 长历史基金
    plan, run, main, b = _one(ctx, FUND)
    if not np.allclose(main.nav, ctx.main.nav, rtol=0, atol=1e-12):
        raise ValueError("附加检验里的主规则与策略类算出来不同")
    out["e.exits"] = len(_episodes(plan))
    out["e.hold_share"] = float((1 - ctx.main.daily["cash_weight"]).mean())
    for name, span in FUND_SPLITS.items():
        put(name, _gap(main.nav, b, cash, *span))
    *pair, when = _without_best(plan, run, b, cash, FUND)
    put("no_best_exit", pair)
    out["e.best_exit_year"] = when.year
    for name, (lo, hi) in SLUMPS.items():
        for who, nav in (("s", main.nav), ("b", b)):
            first = nav.index.searchsorted(pd.Timestamp(lo)) - 1
            out[f"e.{who}_maxdd.{name}"] = metrics.max_drawdown(nav.iloc[first:][:hi]).depth

    # 买得到的 ETF
    plan, run, etf, b = _one(ctx, ETF)
    share = float((1 - etf.daily["cash_weight"]).mean())
    level = metrics.summary(ctx.rerun({d: {ETF: share} for d in plan}, start=str(etf.nav.index[0].date())).nav, BASIS, cash)
    for who, m in (("s", metrics.summary(etf.nav, BASIS, cash)), ("b", metrics.summary(b, BASIS, cash)), ("level", level)):
        out |= {f"e.hyg.{who}.{k}": m[k] for k in ("cagr", "maxdd", "sharpe")}
    out["e.hyg.exits"], out["e.hyg.hold_share"] = len(_episodes(plan)), share
    put("hyg", _gap(etf.nav, b, cash))
    put("hyg.from2010", _gap(etf.nav, b, cash, "2010-01-01", END))
    *pair, when = _without_best(plan, run, b, cash, ETF)
    put("hyg.no_best_exit", pair)
    out["e.hyg.best_exit_year"] = when.year

    # 换标的、换月数
    for name, code, n in (("jnk", ETF2, MONTHS), ("prhyx", FUND2, MONTHS), ("m6", FUND, 6), ("m12", FUND, 12), ("hyg.m6", ETF, 6), ("hyg.m12", ETF, 12)):
        _, _, s, hold = _one(ctx, code, n)
        put(name, _gap(s.nav, hold, cash))

    # 机制：月收益的一阶自相关，同一段时间比基金与 ETF
    monthly = ctx.panel.close[[FUND, ETF]].dropna()[:END]
    monthly = monthly.groupby(monthly.index.to_period("M")).last().pct_change().dropna()
    for name, code in (("fund", FUND), ("hyg", ETF)):
        out[f"e.ac1.{name}"] = monthly[code].autocorr(1)
    return {k: float(v) for k, v in out.items()}


def _main_rule(prefix, label, name, on_fail):
    gain, worse = f"e.cagr_pp.{name}", f"e.dd_worse_pp.{name}"
    return (Check(f"{prefix}a", f"{label}：年化差大于回撤加深", gain, ">", worse, on_fail),
            Check(f"{prefix}b", f"{label}：年化差不低于 −1 个百分点", gain, ">=", -1.0, on_fail))


SPEC = StudySpec(
    parse=parse,
    raw_time={"prices": "date", "bills": "date"},
    build_panel=build_panel,
    strategy=HighYieldTrend,
    config=config,
    benchmark=benchmark,
    late_fill=FillRule(lag_bars=6),
    start=START,
    end=END,
    basis=BASIS,
    gate="objective",
    replicate_tol=1e-9,
    checks=(
        Check("1", "基金离场至少 10 次", "e.exits", ">=", 10, "样本不足"),
        *_main_rule("2", "ETF（HYG）全期", "hyg", "不通过"),
        Check("3", "循环平移 p ≤ 0.05", "p.shift", "<=", 0.05, "不通过"),
        Check("4A", "基金年化高于同平均仓位的恒定持有", "s.cagr", ">", "k.cagr", "不通过"),
        Check("4B", "ETF 年化高于同平均仓位的恒定持有", "e.hyg.s.cagr", ">", "e.hyg.level.cagr", "不通过"),
        *_main_rule("5A", "ETF 去掉贡献最大的一次离场", "hyg.no_best_exit", "部分成立"),
        *_main_rule("5B", "ETF 2010 年起", "hyg.from2010", "部分成立"),
        *_main_rule("6A", "基金 1980-11 至 2000 年", "to2000", "部分成立"),
        *_main_rule("6B", "基金 2001 年起", "from2001", "部分成立"),
        *_main_rule("6C", "基金去掉贡献最大的一次离场", "no_best_exit", "部分成立"),
        *_main_rule("7A", "换成 JNK", "jnk", "部分成立"),
        *_main_rule("7B", "换成 PRHYX", "prhyx", "部分成立"),
        *_main_rule("8A", "基金改用 6 个月", "m6", "部分成立"),
        *_main_rule("8B", "基金改用 12 个月", "m12", "部分成立"),
        *_main_rule("8C", "ETF 改用 6 个月", "hyg.m6", "部分成立"),
        *_main_rule("8D", "ETF 改用 12 个月", "hyg.m12", "部分成立"),
    ),
    extra=extra,
)
