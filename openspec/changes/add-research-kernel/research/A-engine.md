# A 研究引擎：gs-quant 与 csp 该学什么、怎么写

调研日期 2026-12-29。上游版本：gs-quant `3c41af6`（2026-12-16），csp `379b2ed`（2026-12-28），源码在 `~/.cache/quant-upstream/`。实测用 PyPI 发布包 gs-quant 2.5.1、csp 0.19.1（源码与发布包未逐文件对比，未核实）。两者都是 Apache-2.0（各仓库 `LICENSE`）。
上游出处写 `仓库/文件:行号`，gs-quant 省略前缀 `gs_quant/`。

## 1. 结论

| 仓库 | 结论 | 理由 |
|---|---|---|
| gs-quant | **学设计自己写，不引依赖** | 能离线跑的只有 `PredefinedAssetEngine` 和一部分 `timeseries`；定价、风险、`GenericEngine` 要高盛账号。离线那部分单币种（USD 现金），引擎里没看到成本和现金利息的产生方（见 3 节）。 |
| csp | **学设计自己写，不用** | 模型干净，回放与实时共用一张图，但为事件驱动高频设计。我们一天到一月决策一次，为此带 18 个包、339 MB 依赖不划算；它也挡不住用闭包拿整段数据的前视（实测，5.3）。 |

**我们缺的不是回测库，是一个所有研究共用的小内核**（`DECISIONS.md`：`docs/research` 里 sharpe 有 24 份、simulate 57 份）。

## 2. 值得搬过来的设计

### 2.1 数据只能经「带时钟的入口」读

- 上游：`gs-quant/backtests/data_handler.py:23-52`（`Clock` 只能前进，读未来抛错）、`:55-80`（`DataHandler` 每次读先 `time_check`）。实测有效（5.4 A2）。
- 解决：策略拿到数据源也读不到当前时刻之后。
- 我们现在：事后抽查 `research-py/factorlab/registry.py:86-104`（`compute_strict` / `check_no_lookahead`）；锁箱在数据层截断 `factorlab/store.py:114-127`、`factorlab/guard.py:407-419`。因子有保护，一次性研究脚本没有：`docs/research/cbond-double-low-2026-11-30/run.py:48` 直接拿全量矩阵按下标取。
- 改进：上游是「给全量、读时检查」，我们应「只给截断后的副本」，绕不过检查函数。

```python
class AsOf:                       # labkit/view.py
    now: pd.Timestamp             # 决策时刻
    def history(self, field: str, bars: int, codes: Sequence[str] | None = None) -> pd.DataFrame: ...
    def last(self, field: str, codes: Sequence[str] | None = None) -> pd.Series: ...
    def universe(self) -> pd.Index: ...
```

### 2.2 决策时刻与成交时刻分开，订单自带成交时点

- 上游：`gs-quant/backtests/order.py:27-60`（`generation_time` 与 `execution_end_time()` 分开）、`:73`、`:102`（TWAP、MOC 子类）；`backtests/execution_engine.py:37-50`（时间到了才成交）。
- 解决：信号和成交之间的时滞写在数据里，不靠脚本里的下标 `+1`。
- 我们现在：各写各的。`research-py/engines/e1.py:27`（`EXEC_DAY = 3`）、`factorlab/backtest.py:222-260`（`execution='open'|'close'`）、`cbond-double-low-2026-11-30/run.py:77`（`rebalance_points`）、JS 侧 `scripts/lib/cbond-forward.mjs:171`（`execDeadline`）。

```python
@dataclass(frozen=True)
class FillRule:
    lag_bars: int = 1             # 决策后第几个交易日
    price: Literal["open", "close"] = "close"
    day_of_month: int | None = None   # 「次月第 3 个交易日」
    def fill_time(self, decided_at: pd.Timestamp, cal: Calendar) -> pd.Timestamp | None: ...  # None = 还没到
```

### 2.3 一个事件循环，回测与前推都走它

- 上游：`gs-quant/backtests/predefined_asset_engine.py:218-256`，固定顺序：更新时钟 → 撮合到期订单 → 行情事件 → 触发器产生订单 → 成交入账 → 估值。
- 解决：同一天里「先成交还是先决策」只定义一次。
- 我们现在：e1（`engines/e1.py:84`）、multi_asset（`engines/multi_asset.py:136` 起）、factorlab（`backtest.py:222`）各一个循环；前推另用 JS 重写（`scripts/cbond-forward-record.mjs`、`scripts/limitdown-forward-record.mjs`，逻辑库 605 + 587 行）。

```python
def run(strategy: Strategy, data: Snapshot, start, end, *, fill: FillRule,
        costs: CostModel, cash: CashModel) -> Result: ...
```

### 2.4 回放与实时是「换数据源」，不换策略代码（csp）

- 上游：`csp/docs/wiki/concepts/Execution-Modes.md:35`（realtime 模式先回放到现在，再切实时）、`:44-74`；历史适配器与实时适配器分开（`csp/impl/wiring/adapters.py:219`、`:263`）；节点里用 `csp.now()` 而不是墙钟（`csp/impl/builtin_functions.py:305`）。
- 解决：同一份逻辑两种运行。
- 我们现在：两套语言两套规则，需要额外写核对（`docs/research/limitdown-forward-2026-11-30/check_formula.py`）。更实际的问题是规则本身分叉：回测用事后才知道的最后交易日 L_b 剔除转债（`cbond-double-low-2026-11-30/common_data.py:195-197`，SPEC 第 43 行说明了理由），前推只能改用公告日期加 13 个工作日的近似（`scripts/lib/cbond-forward.mjs:129-133`，`cbond-forward-2026-11-30/SPEC.md:50` 记了这处差异）。**经 `AsOf` 写策略时，前一种写法根本写不出来**（推断：前提是退出信息按公告日进快照）。
- 低频不需要常驻实时引擎：前推 = 「用截至今天的快照从头回放，只追加新行，旧行逐位比对」。旧行比对已有现成实现 `factorlab/forward.py:240`、`cbond-forward.mjs:411`。

```python
def forward(strategy: Strategy, data: Snapshot, asof: pd.Timestamp, previous: Ledger | None) -> Ledger:
    """= run(..., end=asof)；与 previous 重叠的行不一致就抛 FrozenViolation。"""
```

### 2.5 结构上不许「往过去排事件」

- 上游：`csp/cpp/csp/engine/RootEngine.h:169`、`:177`（`Cannot schedule event in the past`）；`csp/docs/wiki/concepts/CSP-Node.md:113`。实测 `ValueError`（5.3）。
- 我们照搬成引擎断言：`fill_time <= decided_at` 直接抛错。同一根收盘成交只允许作稳健性对照（`cbond-double-low-2026-11-30/run.py:101` 的 `same_day`），须显式写 `FillRule(lag_bars=0)`，并记进结果元数据。

### 2.6 声明回看期与预热，不足不出信号

- 上游：`gs-quant/timeseries/helper.py:151-230`（`Window(w, r)`：窗口与预热长度分开）；`csp/csp/stats.py:1686`（`mean(..., interval, min_window)`）。
- 我们现在：`factorlab/registry.py:20-31` 已有 `needs` / `lookback`，但只用于说明和检查字段；一次性脚本自己处理 `i >= STALE_DAYS`（`common_data.py:199`）。
- 做法：`Strategy.lookback` 由引擎执行：历史不足不调用 `decide`，`history(bars > lookback)` 抛错。

### 2.7 成本是可替换、可叠加的对象

- 上游：`gs-quant/backtests/backtest_objects.py:544-600`（常数、按比例、求和/取大/取小组合）；进出场可不同（`backtests/actions.py:118-160`）。
- 我们现在：`factorlab/backtest.py:36-77` 的 `CostModel` 已经比上游细（印花税分段、最低佣金、整手），滑点 `:82-107`；另有 `multi_asset.py:26-27`（换手费与持有费）、`e1.py:28`、cbond 的 `KAPPA`。
- 做法：直接把 factorlab 的挪进内核，加持有费和「成本翻倍」开关（`OFFENSE-OR-DEFENSE-2026-11-30.md` 的 R5）。

```python
class CostModel(Protocol):
    def trade(self, date, asset: str, delta_w: float, *, adv: float | None, capital: float | None) -> float: ...
    def holding(self, asset: str, weight: float, days: int) -> float: ...
    def scaled(self, k: float) -> "CostModel": ...
```

### 2.8 订单与成交留台账

- 上游：`gs-quant/backtests/backtest_objects.py:802-806`（成交改持仓与现金）、`:807` 起 `trade_ledger()`；实测输出见 5.4。
- 我们现在：`cbond-forward.mjs:180` 的 `ledger` 有分期明细；e1 只有逐日和每期表（`e1.py:84-107`）。
- 做法：`Result.ledger` 每行含 `decided_at, filled_at, asset, weight_before, weight_after, price, cost`。复算对不上时能定位到某一笔。

### 2.9 指标只写一份

- 上游：`gs-quant/risk/__init__.py:17-24`、`risk/measures.py:26-75`，风险度量是声明对象，计算与名字分离（但计算在服务端）。
- 我们现在：`e1.py:110-122`、`factorlab/backtest.py:160-172`、`cbond-double-low-2026-11-30/run.py:144`、`cbond-forward.mjs:323`，年化分母与夏普无风险口径各不相同（e1 按月超额 ×√12，factorlab 默认日频 252、rf=0，cbond 按自然日年化）。

```python
def cagr(nav: pd.Series, *, basis: Literal["calendar", "periods"]) -> float: ...
def sharpe(returns: pd.Series, rf: pd.Series | float, periods_per_year: int) -> float: ...
def max_drawdown(nav: pd.Series) -> Drawdown: ...   # 值、峰日、谷日、修复日
```

`basis`、`rf`、`periods_per_year` 不给默认值，强制每个研究写明。

## 3. 不要搬的东西

| 东西 | 出处 | 原因 |
|---|---|---|
| `GenericEngine`、`PricingContext`、`instrument`、`GsDataSource` | `gs-quant/backtests/generic_engine.py:88`、`:409-432`；`data_sources.py:61-97` | 要 Marquee 会话；为衍生品定价设计，我们是现货与指数权重。 |
| 缺数据时插值、前值填充并改写原序列 | `gs-quant/backtests/data_sources.py:139-156` | `interpolate()` 用到缺口之后的值，等于前视；而且改了传入数据。缺数据应显式失败或保持上期持仓（我们现有做法 `factorlab/backtest.py` 模块说明「不调仓」）。 |
| 状态挂在触发条件对象上 | `gs-quant/backtests/triggers.py:344-378`（`current_position`） | 重复运行不复位（推断：代码里没看到复位），回放与前推会不一致。状态应由引擎传入传出。 |
| 默认参数里放可变对象、按子类自动注册、`dataclass_json` 序列化层 | `predefined_asset_engine.py:116-118`（`data_mgr=DataManager()`）；`triggers.py:58-72` | 复杂度换不来我们需要的东西。 |
| 触发器 / 动作两套类层次 | `triggers.py` 641 行、`actions.py` 510 行 | 我们的策略都是「定期或每日算目标权重」，一个 `decide()` 够了。 |
| 单币种现金、无成本的默认引擎 | `backtest_objects.py:788`（`Cash('USD')`）、`:237`（多币种现金直接报错） | `OrderCost` 类存在（`order.py:129`），但在 `backtests/` 里没找到生成它的地方（推断：按 grep 结果）。 |
| csp 的图 DSL、C++ 核、推送适配器、`feedback`、`dynamic` | `csp/impl/wiring/node.py:260`、`graph.py:162`、`feedback.py:39` | 对低频研究过重；节点语法靠改写函数体，调试和读代码成本高（推断）。 |
| csp.stats / baselib | `csp/csp/stats.py`（3310 行）、`baselib.py`（851 行） | 增量统计节点只能在图里用；我们用 pandas `rolling` 即可。 |

### 3.1 gs-quant 哪些离线可用

| 模块 | 离线 | 证据 |
|---|---|---|
| `backtests/predefined_asset_engine` + `order`、`execution_engine`、`data_handler`、`GenericDataSource` | 可 | 断网实测跑通（5.4 A） |
| `backtests/generic_engine` | 否 | `generic_engine.py:409-432` 经 `PricingContext` 定价；实测 `MqUninitialisedError`（5.4 B） |
| `backtests/equity_vol_engine`、`strategy_systematic` | 否 | `strategy_systematic.py:22-24` 引 Marquee API，`:214`、`:306-312` 服务端执行；`equity_vol_engine.py:378-397` 调它 |
| `backtests/data_sources.GsDataSource` | 否 | `data_sources.py:74`、`:85` 用 `Dataset(...)` |
| `triggers.EventTriggerRequirements` | 默认否 | `triggers.py:467` 取 `MACRO_EVENTS_CALENDAR` 数据集；传自备数据源是否可离线未核实 |
| `backtest_objects.ScaledTransactionModel`（按风险度量计费） | 否 | `backtest_objects.py:574` `PricingContext`；按属性名（名义金额）计费那条分支不联网 |
| `backtest_objects.OisFixingCashAccrualModel` | 否 | `backtest_objects.py:962-992` 计算利率互换现金流取 OIS |
| `risk/` | 否（只有声明对象可导入） | 实际数值来自 `instrument.calc`（`instrument/core.py:116`） |
| `timeseries/` 的 `returns`、`volatility`、`correlation`、`beta`、`max_drawdown`、`moving_average`、`rsi`、`zscores`、`percentiles`、`annualize`、给定利率的 `excess_returns` | 可 | 实测（5.4 C） |
| `timeseries.sharpe_ratio`（币种无风险利率） | 否 | `econometrics.py:218-219` `plot_session_function`，`:95-105` 查行情；实测报会话未初始化 |
| `timeseries/measures*.py`、`tca.py` | 大多否 | 引 `GsDataApi` / 实体对象（grep 到引用；逐函数未核实） |

即便离线函数也先要装并导入整套包：`timeseries/helper.py:29-35` 无条件引 `gs_quant.api.gs.data` 和 `Dataset`。

## 4. 新引擎接口建议

### 4.1 策略接口

```python
class Strategy(Protocol):
    name: str
    version: int
    needs: tuple[str, ...]          # 字段
    lookback: int                   # 最多回看交易日数
    schedule: Schedule              # Daily() / MonthEnd() / Weekly()
    def decide(self, view: AsOf, state: Mapping) -> Decision: ...

@dataclass(frozen=True)
class Decision:
    target: Mapping[str, float] | None   # None = 不调仓；{} = 全现金
    state: Mapping                        # 可 JSON 序列化
    note: str = ""                        # 触发原因，写进台账
```

- **触发器 / 动作**：不建类层次。`schedule` 决定何时调用；条件写在 `decide` 里。跌停潮「半仓 20 天」用 `state={"days_left": n}`（对应 `scripts/lib/limitdown-forward.mjs:440` 的 `derive`）。
- **目标权重而不是订单**：现有研究全是权重口径；订单与股数由引擎按 `capital`、整手推出（沿用 `factorlab/backtest.py` 的整手逻辑）。

### 4.2 下单与成交时点

`FillRule`（2.2）由研究在预注册里写定。规则：收盘后决策、默认下一交易日成交；成交日行情未到则订单保持 `pending`（前推时常见）；停牌、涨跌停的处理沿用 `factorlab/backtest.py:222-300`。

### 4.3 成本、现金、多币种

- 成本：2.7。
- 现金：`CashModel.rate(date, ccy) -> float`，默认零利率须显式写 `ZeroCash()`。权重和 > 1 直接抛错（用户默认不借钱，`OFFENSE-OR-DEFENSE-2026-11-30.md`）。
- 多币种：组合有 `base_ccy`；快照里每个资产带 `ccy`，加载时用当日汇率把价格换成 `base_ccy`，引擎内部单一币种。汇率缺失抛错，不插值。汇率对冲、外币现金账户不做。

### 4.4 组合

```python
@dataclass(frozen=True)
class Sleeve:
    strategy: Strategy
    capital: float
    fill: FillRule

def run_portfolio(sleeves: Sequence[Sleeve], data: Snapshot, start, end, *,
                  rebalance: Schedule, costs: CostModel, cash: CashModel) -> Result: ...
```

### 4.5 同一份代码既回测又回答「今天做什么」

```python
def today(strategy, data: Snapshot, asof) -> Decision:     # 同一事件循环跑到 asof，取最后一次决策
    return run(strategy, data, start=data.start, end=asof, ...).latest_decision
```

- 快照要记 `fetched_at` 与内容哈希。前推每天存当天用到的观测（现有做法：`data-raw/*/raw/*.json.gz`）。数据商会回改复权价，重放必须用当时的观测，否则 2.4 的逐位比对会误报。
- 网站的 JS 前推脚本：内核跑通后，抓数可以继续用 Node，计算改读内核产物。是否迁移由 manager 定；**已冻结的前推记录不动**。

### 4.6 怎样让策略拿不到未来数据

Python 里做不到绝对隔离（实测两库都能用闭包绕过，5.3、5.4），分四层：

1. **接口**：`decide` 只收 `AsOf`；`history` 返回截到 `now` 的副本，数组设为只读。
2. **可得时间**：快照里每个字段带 `available_at`（财报用公告日，指数估值用发布日，转债赎回用公告日），截断按它而不是按数据所属期。
3. **强制测试**（注册策略就跑，不靠自觉）：
   - 截断重放：快照**在磁盘上**截到 t 再跑，t 及以前的决策与全量跑逐位一致。这样能抓到策略自己读文件、读全局变量的写法。
   - 毒化重放：t 之后的值换成随机数，结论同上。抓全样本标准化、插值。
   - 故意写前视的样例策略必须被判失败（BRIEF 验收第三条）。
4. **评审规则**：策略模块禁止 import 数据层（一个扫 import 的测试即可）。

抓不到的：股票池幸存者偏差、数据源事后修订、研究者看过数据后定参数。前两项靠数据审计，后一项靠现有的登记簿、锁箱、预注册。

### 4.7 最小可用版本与明确不做

**最小版**（建议顺序）：

1. `AsOf` + `Snapshot`（日频，宽表，带 `available_at`、`ccy`、哈希）。
2. `Strategy` / `Decision` / `FillRule` / 单循环 `run`，长仅多头、权重和 ≤ 1。
3. `CostModel`、`CashModel`、`metrics`。
4. `assert_no_lookahead`（截断 + 毒化）。
5. `forward`（回放 + 冻结比对）。
6. 复算两项旧研究作验收。建议 E1（`engines/e1.py` 已有逐层对照与阈值）和 L-093 可转债双低（`cbond-double-low-2026-11-30/results.json` 加 `replicate.py`）。注意后者的资格规则用了事后 L_b，逐位复算需要一个「仅供复算」的字段并在结果里标明。

**明确不做**：分钟级与逐笔、实时常驻进程、订单簿撮合、TWAP、做空与杠杆、期权定价与风险敏感度、节点图 DSL、引 gs-quant / csp 依赖、改 factorlab 的锁箱与登记簿（内核调用它，不替换）。

## 5. 实测记录

环境：macOS arm64，Python 3.12.14，`uv venv` 建在 `$TMPDIR/A-venvs/`，未改仓库 `pyproject.toml` / `uv.lock`。脚本在 `$TMPDIR/A-scripts/`（临时，不入库）。

### 5.1 安装与体积

| 项 | csp 0.19.1 | gs-quant 2.5.1 |
|---|---:|---:|
| 装入的包数（含自身） | 18 | 46 |
| site-packages 总量 | 339 MB | 211 MB |
| 包自身 | 127 MB | 7–12 MB（测量时 7.1 MB，导入生成字节码后 12 MB） |
| 最大依赖 | pyarrow 116 MB、pandas 44 MB | scipy 83 MB、pandas 53 MB、statsmodels 51 MB |
| `uv pip install` 耗时 | 6.9 s | 4.4 s |

### 5.2 导入时间（秒）

| 语句 | 首次 | 之后 |
|---|---:|---:|
| `import csp` | 18.2 | 2.7、8.2 |
| `import csp, csp.stats` | — | 3.2–7.5 |
| `import gs_quant` | 29.1 | 2.3、2.6 |
| `gs_quant.timeseries` + 回测引擎 | 约 33 | 12.4–16.9 |

本机当时还有别的会话在跑，波动大，只当量级看。

### 5.3 csp 最小例子（日线均线择时，历史回放）

```python
@csp.node
def target_weight(close: ts[float], sma: ts[float]) -> ts[float]:
    if csp.ticked(close) and csp.valid(sma):
        return 1.0 if close > sma else 0.0

@csp.node
def account(close: ts[float], target: ts[float], cost: float) -> ts[float]:
    with csp.state():
        s_nav, s_w, s_prev, s_pending = 1.0, 0.0, None, None
    if csp.ticked(close):
        if s_prev is not None: s_nav *= 1 + s_w * (close / s_prev - 1)
        s_prev = close
        if s_pending is not None:          # 上一交易日的决策，今天收盘成交
            s_nav *= 1 - cost * abs(s_pending - s_w); s_w, s_pending = s_pending, None
    if csp.ticked(target): s_pending = target
    if csp.ticked(close): return s_nav

@csp.graph
def strategy(close: ts[float]):
    w = target_weight(close, csp.stats.mean(close, interval=200, min_window=200))
    csp.add_graph_output("nav", account(close, w, 0.001)); csp.add_graph_output("w", w)

csp.run(lambda: strategy(csp.curve(float, rows)), starttime=rows[0][0], endtime=rows[-1][0])
```

输出（2500 根合成日线）：

```
bars 2500 nav 1.3558282077802872 last_w 0.0 seconds 0.096
plain loop nav 1.3558282077802872 diff 0.0        # 与手写 numpy 循环一致
prefix identical True                             # 只喂前 1500 根，前缀逐位一致
past alarm -> ValueError ... Cannot schedule event in the past
closure lookahead works: True                     # 节点参数传整段数据即可看到下一根
replay+realtime ticks 2502 live ticks 2           # 同一张图，回放后接 2 个推送数据
```

接实时要改的地方（策略节点一行不改）：

1. 输入从 `csp.curve(float, rows)` 换成 `csp.merge(csp.curve(float, warmup), live_close(...))`。
2. `live_close = py_push_adapter_def("live_close", Feed, ts[float], values=list)`，`Feed(PushInputAdapter)` 实现 `start`（起线程、`self.push_tick`）和 `stop`（`csp/impl/pushadapter.py:7-15`）。
3. `csp.run(..., realtime=True, endtime=<覆盖回放与实时的时长>)`。
4. 进程要一直开着。`state` 不自动持久化，重启靠历史回放补回（文档 `Execution-Modes.md:74`：实时适配器不提供历史）。

本次实时端是线程推固定值，没有接真实行情源。

### 5.4 gs-quant 不联网回测

做法：把 `socket.getaddrinfo` 与 `socket.connect` 换成抛错，再跑。

A. `PredefinedAssetEngine` + 自备 129 个交易日合成序列 + 20 日均线（`OrdersGeneratorTrigger` + `OrderMarketOnClose`）——**跑通**：

```
OK perf 981.8117 orders 24 sec 0.57          # 初值 1000，无成本、无现金利息
Security(SPX) 2024-02-01 → 2024-02-05 102.82 → 98.20 closed -4.62
A2  RuntimeError: accessing data at 2024-03-01 not allowed, current time is 2024-02-01 23:00
```

踩到的点：`Security` 构造不接受 `name`，要事后赋值 `stock.name`，否则 `DataManager` 拒收（`data_sources.py:192` 起）。例子里策略直接读了全局序列（含取下一交易日日期），引擎没有拦：时钟只管经 `data_handler` 的读取。

B. `GenericEngine` + 月度 10 年利率互换——**要求登录**：`PricingContext` 退出时计算（`markets/core.py:346`）→ `GsSession` 当前会话（`context_base.py:52-59`）→ `MqUninitialisedError: GsSession is not initialised`。

C. `timeseries`：`returns`、`volatility`、`max_drawdown`、`moving_average`、`zscores`、`relative_strength_index`、`correlation`、`beta`、`excess_returns(s, 0.02)`、`percentiles`、`annualize` 通过；`sharpe_ratio(s)` 报 `GsSession is not initialised`。数值正确性未逐项核对。

### 5.5 没做的

- csp 的 Kafka、WebSocket、Parquet 适配器，numba 节点，性能剖析器：未读未测。
- gs-quant `equity_vol_engine` 未实测（按源码判定要联网）。
- 两库在更大数据量下的性能：未测。
