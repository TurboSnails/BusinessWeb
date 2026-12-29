"""L-411 美国年末消费增速择时：数据、策略、基准与门槛。规则全文见 PLAN.md；冻结后改动要走 amend。"""

import io
import zipfile

import numpy as np
import pandas as pd

from labkit import metrics
from labkit.costs import FlatCost
from labkit.types import Basis, Check, Decision, Feature, FillRule, Panel, PanelMeta, RunConfig, Schedule, StudySpec

START, END = "1967-07-03", "2026-10-30"
MIN_HISTORY, QUANTILE = 19, 0.75
STOCK, CASH_ONLY = {"MKT": 1.0}, {}
BASIS = Basis(years="calendar", periods_per_year=252, excess_over="cash")
SPLITS = {"to2000": (START, "2000-12-31"), "from2001": ("2001-01-01", END), "from2010h2": ("2010-07-01", END),
          "from1976h2": ("1976-07-01", END)}
SLUMPS = {"2000_02": ("2000-01-01", "2002-12-31"), "2007_09": ("2007-01-01", "2009-12-31"),
          "2020": ("2020-01-01", "2020-12-31"), "2022": ("2022-01-01", "2022-12-31")}


def _vintages(path, prefix):
    """版本文件（行 = 季度，列 = 版本）→ 长表。版本 yyQq 记当季中间月所知，按该月月末可知。"""
    wide = pd.read_excel(path, sheet_name=0).set_index("DATE")
    long = wide.rename_axis(columns="col").stack().rename("value").reset_index()
    long["value"] = pd.to_numeric(long["value"], errors="coerce")
    code = long["col"].str.removeprefix(prefix)
    year = code.str[:2].astype(int)
    long["vintage"] = year.where(year > 40, year + 100) + 1900
    long["vintage_q"] = code.str[3].astype(int)
    long["known_on"] = pd.to_datetime({"year": long["vintage"], "month": long["vintage_q"] * 3 - 1, "day": 1}) + pd.offsets.MonthEnd(0)
    long["year"] = long["DATE"].str[:4].astype(int)
    long["quarter"] = long["DATE"].str[-1].astype(int)
    return long.dropna(subset=["value"])[["vintage", "vintage_q", "year", "quarter", "value", "known_on"]]


def parse(paths):
    with zipfile.ZipFile(paths["ff_daily.zip"]) as z:
        lines = z.read(z.namelist()[0]).decode("latin-1").splitlines()
    rows = [line for line in lines if line[:8].isdigit()]
    factors = pd.read_csv(io.StringIO("\n".join(rows)), header=None, names=["date", "mkt_rf", "smb", "hml", "rf"])
    factors["date"] = pd.to_datetime(factors["date"].astype(str))
    return {"factors": factors[["date", "mkt_rf", "rf"]],
            "nondurables": _vintages(paths["rconnd.xlsx"], "RCONND"),
            "services": _vintages(paths["rcons.xlsx"], "RCONS"),
            "calendar": factors[["date"]].copy()}


def build_panel(raw):
    f = raw["factors"].set_index("date").sort_index()
    key = ["vintage", "vintage_q", "year", "quarter", "known_on"]
    both = raw["nondurables"].merge(raw["services"], on=key, suffixes=("_n", "_s"))
    both["c"] = both["value_n"] + both["value_s"]
    q = both.pivot(index=["vintage", "vintage_q", "known_on", "year"], columns="quarter", values="c").reindex(columns=[3, 4])
    growth = (q[4] / q[3] - 1).rename("g").dropna().reset_index().rename(columns={"known_on": "available_at"})
    return Panel(
        calendar=pd.DatetimeIndex(raw["calendar"]["date"]),
        close=pd.DataFrame({"MKT": ((f["mkt_rf"] + f["rf"]) / 100 + 1).cumprod()}),
        meta=PanelMeta(basis="total", ccy="USD", tz="America/New_York", sources=("ff_daily.zip", "rconnd.xlsx", "rcons.xlsx")),
        extra={"rf": f[["rf"]] / 100},
        features={"growth": Feature(growth)},
    )


def leave_stocks(g: pd.Series, year: int) -> bool:
    """g：某一版本里各年的四季度环比。year：决策年 Y。"""
    past = g[g.index <= year - 2]
    if year - 1 not in g.index or len(past) < MIN_HISTORY:
        return False
    return bool(g[year - 1] > np.quantile(past.to_numpy(), QUANTILE))


class YearEndConsumption:
    name = "yearend-consumption"
    version = 1
    fields = ()
    features = ("growth",)
    lookback = 1
    schedule = Schedule("month_end", (6,))

    def decide(self, view, state):
        t = view.feature("growth")
        now = t[(t["vintage"] == view.date.year) & (t["vintage_q"] == 2)]
        return Decision(target=CASH_ONLY if leave_stocks(now.set_index("year")["g"].sort_index(), view.date.year) else STOCK)


def config(panel):
    return RunConfig(fill=FillRule(lag_bars=1), costs=FlatCost(10), cash=panel.extra["rf"]["rf"], hold="drift", charge_initial=False)


def benchmark(panel):
    return {pd.Timestamp("1967-06-30"): STOCK}


def _gap(s, b, cash, start=START, end=END):
    """一段时间里的（年化差，回撤加深），百分点；带上段首前一个收盘作起点。"""
    first = max(s.index.searchsorted(pd.Timestamp(start)) - 1, 0)
    s, b = s.iloc[first:][:end], b.iloc[first:][:end]
    m = metrics.compare(s, b, BASIS, cash)
    return m["x.cagr_pp"], m["x.dd_worse_pp"]


def extra(ctx):
    s, b, cash = ctx.main.nav, ctx.bench.nav, ctx.config.cash
    plan = {pd.Timestamp(d): dict(t) for d, t in zip(ctx.main.decisions["decided_on"], ctx.main.decisions["target"])}
    exits = [d for d, t in plan.items() if not t]
    out = {"e.exits": len(exits), "e.decisions": len(plan)}
    for name, (start, end) in SPLITS.items():
        out[f"e.cagr_pp.{name}"], out[f"e.dd_worse_pp.{name}"] = _gap(s, b, cash, start, end)
    for name, (start, end) in SLUMPS.items():
        for who, nav in (("s", s), ("b", b)):
            first = nav.index.searchsorted(pd.Timestamp(start)) - 1
            out[f"e.{who}_maxdd.{name}"] = metrics.max_drawdown(nav.iloc[first:][:end]).depth

    # 贡献最大的一次离场：改成持股后「年化差 − 回撤加深」降得最多的那次
    without = {d: _gap(ctx.rerun({**plan, d: STOCK}).nav, b, cash) for d in exits}
    if without:
        worst = min(without, key=lambda d: without[d][0] - without[d][1])
        out["e.cagr_pp.no_best_exit"], out["e.dd_worse_pp.no_best_exit"] = without[worst]
        out["e.best_exit_year"] = worst.year

    share = float((1 - ctx.main.daily["cash_weight"]).mean())
    level = metrics.summary(ctx.rerun({d: {"MKT": share} for d in plan}).nav, BASIS, cash)
    out |= {"e.stock_share": share, "e.level.cagr": level["cagr"], "e.level.maxdd": level["maxdd"]}

    # 只报告：用最新版本代替当年版本
    t = ctx.panel.features["growth"].table
    newest = t[t["available_at"] == t["available_at"].max()].set_index("year")["g"].sort_index()
    revised = {d: CASH_ONLY if leave_stocks(newest, d.year) else STOCK for d in plan}
    out["e.revised_changes"] = sum(revised[d] != plan[d] for d in plan)
    out["e.cagr_pp.revised"], out["e.dd_worse_pp.revised"] = _gap(ctx.rerun(revised).nav, b, cash)
    return {k: float(v) for k, v in out.items()}


def _main_rule(prefix, label, gain, worse, on_fail):
    return (Check(f"{prefix}a", f"{label}：年化差大于回撤加深", gain, ">", worse, on_fail),
            Check(f"{prefix}b", f"{label}：年化差不低于 −1 个百分点", gain, ">=", -1.0, on_fail))


SPEC = StudySpec(
    parse=parse,
    raw_time={"factors": "date", "nondurables": "known_on", "services": "known_on"},
    build_panel=build_panel,
    strategy=YearEndConsumption,
    config=config,
    benchmark=benchmark,
    late_fill=FillRule(lag_bars=None, month_day=1, month_offset=2),
    start=START,
    end=END,
    basis=BASIS,
    gate="none",
    replicate_tol=1e-9,
    checks=(
        Check("1", "离场至少 5 次", "e.exits", ">=", 5, "样本不足"),
        *_main_rule("2", "全期", "x.cagr_pp", "x.dd_worse_pp", "不通过"),
        *_main_rule("3", "2010 年 7 月起", "e.cagr_pp.from2010h2", "e.dd_worse_pp.from2010h2", "不通过"),
        Check("4", "循环平移 p ≤ 0.05", "p.shift", "<=", 0.05, "不通过"),
        *_main_rule("5", "去掉贡献最大的一次离场", "e.cagr_pp.no_best_exit", "e.dd_worse_pp.no_best_exit", "不通过"),
        *_main_rule("6A", "1967 年 7 月至 2000 年", "e.cagr_pp.to2000", "e.dd_worse_pp.to2000", "部分成立"),
        *_main_rule("6B", "2001 年起", "e.cagr_pp.from2001", "e.dd_worse_pp.from2001", "部分成立"),
        *_main_rule("7A", "晚一期", "x.cagr_pp@late", "x.dd_worse_pp@late", "部分成立"),
        *_main_rule("7B", "成本加倍", "x.cagr_pp@cost2x", "x.dd_worse_pp@cost2x", "部分成立"),
        Check("8", "年化高于同平均股票比例的恒定组合", "s.cagr", ">", "e.level.cagr", "部分成立"),
    ),
    extra=extra,
)
