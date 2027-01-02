# 全市场选股

在整个市场里打分、选一篮子股票时照这份写。例子跑通过 `check`；把「打分」换成自己的，范围和名单按 `PLAN.md` 改。

立项用 `new … --factor-data`，锁数据用 `lock <研究> --factor-market cn`。

## 开工前知道

- **看不到 2023-11 以后。** `load_prices` 读不到锁箱数据，所以 2024 年初的小盘股大跌不在回测里。结果里要说。
- **一字板没有模拟。** 内核按收盘价成交，停牌会顺延，但涨停买不进、跌停卖不出不管。小盘、低价、动量类会偏乐观，结果里要说。例子只在决策日剔除当天涨停的。
- **港股、美股个股库缺退市股**，体检会拦。只有 A 股能直接用。
- **给前视检查留时间。** `check` 和 `freeze` 都会重放。全市场大表默认抽查，`lookahead_mode="full"` 会逐个检查决策日、首次调用前跳过的日程和全部估值日，含成交及未调仓的持有日。耗时随切点数增加。按计划填写 `expected_first_decision`，注意第一次决策可能早于首个成交日。
- **内存峰值 8 到 15 GB。** 这几条命令放后台跑，同时别跑别的大任务。在 24 GB 的电脑上测过，更小的没试过。

## 例子

`study.json` 的 `data`：`strategy_basis`、`benchmark_basis` 填 `total`，`survivorship` 填 `A`，`limit` 填范围内最大的涨跌幅，如 `0.2`。

```python
import pandas as pd

from labkit.costs import DatedCost, zero_cash
from labkit.inputs import load_prices
from labkit.types import Basis, Decision, FillRule, KnownAt, Panel, PanelMeta, RunConfig, Schedule, StudySpec

FIELDS = ["close", "close_adj", "mcap_float", "is_st", "limit_up"]
BOARDS = ("60", "00", "30")                    # 沪深主板与创业板
HOLDINGS, WINDOW, MIN_TRADED = 30, 120, 100
SLIPPAGE = 0.001                               # 单边


def parse(paths):
    """只选列、转格式。均值、排名、填补都放到 build_panel 或 decide 里。"""
    wide, meta = load_prices("cn", FIELDS, universe="all", start="2005-01-01")
    raw = {}
    for name, table in wide.items():
        out = table[[c for c in table.columns if str(c).startswith(BOARDS)]].astype("float64")
        out.index.name = "date"
        raw[name] = out.reset_index()
    sec = meta["securities"][["code", "list_date", "delist_date"]].copy()
    sec["list_date"], sec["delist_date"] = pd.to_datetime(sec["list_date"]), pd.to_datetime(sec["delist_date"])
    raw["securities"] = sec[sec["code"].str.startswith(BOARDS) & sec["list_date"].notna()].reset_index(drop=True)
    # 日历比行情多一天，才判得出最后一个月末；锁箱起点正好是交易日
    raw["calendar"] = pd.DataFrame({"date": [*raw["close"]["date"], pd.Timestamp(meta["lockbox_cut"])]})
    return raw


def build_panel(raw):
    t = {name: raw[name].set_index("date").sort_index() for name in FIELDS}
    close, sec = t["close_adj"], raw["securities"]
    gone = sec[sec["delist_date"].notna() & sec["code"].isin(close.columns)]
    last = {code: close[code].last_valid_index() for code in gone["code"]}
    rows = [{"asset": code, "last_bar": last[code], "ratio": 0.0, "available_at": when}      # 退市按归零，偏保守
            for code, when in zip(gone["code"], gone["delist_date"]) if last[code] is not None]
    return Panel(
        calendar=pd.DatetimeIndex(raw["calendar"]["date"]),
        close=close,
        extra={"raw_close": t["close"], "mcap": t["mcap_float"], "st": t["is_st"], "limit_up": t["limit_up"]},
        terminations=pd.DataFrame(rows, columns=["asset", "last_bar", "ratio", "available_at"]),
        meta=PanelMeta(basis="total", ccy="CNY", tz="Asia/Shanghai", close_time=pd.Timedelta(15, unit="h")),
    )


def eligible(window, mcap, st, limit_up):
    """可买名单。策略和对照用同一个函数，比的才只是打分。"""
    ok = (window.iloc[-1] > 0) & (window.notna().sum() >= MIN_TRADED) & (mcap > 0) & ~(st == 1) & ~(limit_up == 1)
    return ok[ok].index


class Rule:
    name = "换成研究目录名"
    version = 1
    fields = ("raw_close", "mcap", "st", "limit_up")
    features = ()
    lookback = WINDOW
    schedule = Schedule("month_end")

    def decide(self, view, state):
        window = view.history("raw_close", WINDOW)
        mcap, st, up = (view.last(n).reindex(window.columns) for n in ("mcap", "st", "limit_up"))
        codes = eligible(window, mcap, st, up)
        score = mcap[codes]                                                   # ← 打分：换成自己的，小的入选
        picks = list(score.sort_index().sort_values(kind="stable").index[:HOLDINGS])      # 同分按代码升序
        return Decision(target={c: 1.0 / len(picks) for c in picks})


def config(panel):
    fees = DatedCost.from_factorlab("cn").table                               # 逐期佣金、印花税、过户费
    return RunConfig(
        fill=FillRule(lag_bars=1, max_defer=2000),                            # 次日收盘；停牌顺延到复牌
        costs=DatedCost(tuple((day, buy + SLIPPAGE, sell + SLIPPAGE) for day, buy, sell in fees)),
        cash=zero_cash(panel.calendar),
        hold="drift",
        charge_initial=True,
    )


def benchmark(panel):
    """对照：同一份可买名单全部等权。"""
    cal, price, out = panel.calendar, panel.extra["raw_close"], {}
    month = cal.to_period("M")
    for i in range(WINDOW - 1, len(cal) - 1):
        if month[i] == month[i + 1] or cal[i] not in price.index:             # 检查时会截短行情，日历仍是全长
            continue
        today = (panel.extra[n].loc[cal[i]] for n in ("mcap", "st", "limit_up"))
        codes = eligible(price.loc[:cal[i]].iloc[-WINDOW:], *today)
        if len(codes):
            out[cal[i]] = {c: 1.0 / len(codes) for c in codes}
    return out


SPEC = StudySpec(
    parse=parse,
    raw_time={**{name: KnownAt("date", "close") for name in FIELDS}, "securities": KnownAt("list_date", "close")},
    build_panel=build_panel,
    strategy=Rule,
    config=config,
    benchmark=benchmark,
    late_fill=FillRule(lag_bars=2, max_defer=2000),
    start="2006-01-04",
    expected_first_decision="2005-12-30",
    end="2023-10-31",
    basis=Basis(years="calendar", periods_per_year=252, excess_over="cash"),
    gate="objective",
    replicate_tol=1e-9,
)
```

## 复算

`replicate.py` 一般不许导入 `labkit`。用了行情库的研究有一个例外：`from labkit.inputs import load_prices` 可以用，只许这一种写法。名单、打分、成交、成本都要自己重写，费率从 `PLAN.md` 抄，所以 `PLAN.md` 里要写出逐期费率的数字，光写函数名不够。打印费率：

```bash
.venv/bin/python -c "from labkit.costs import DatedCost; print(DatedCost.from_factorlab('cn').table)"      # 起始日，买，卖
```

## 体检会拦下 `ret_extreme`

全市场总有几百处超过涨跌幅上限的变动。逐处归类，写成豁免，处数照抄体检报的「共 N 处」。归不了类的才是数据毛病，先查清楚。

上面这个范围已经归过两次类，结果相同。体检报的处数和下面一样时照抄，不一样就重新归类：

> - 豁免 ret_extreme：共 114 处形似送转比例（停牌后复牌 82，上市头 6 个交易日 30，标了无涨跌幅限制 2）；超过涨跌幅上限的全部 495 处为复牌 408、上市头 6 日 82、无涨跌幅限制 5，没有归不了类的；只按类别核对，没有逐只对公告

归类用 `load_prices` 的 `close_adj` 和 `no_limit_inferred`：和上一个有价的交易日之间隔了几天、上市第几天、当天有没有标无涨跌幅限制。
