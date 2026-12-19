# 设计：统一 K 线工作台

## 1. 现状盘点

| 组件 | 位置 | 库 | 数据 | 能力 | 测试 |
|---|---|---|---|---|---|
| 个股工作台 | `src/features/stock-lookup/chart/ChartWorkbench.tsx`（1,134 行）+ `indicators.ts`、`settings.ts`、`time.ts`、`volumeProfile.ts` | lightweight-charts 5.2.1，`chart.addPane()` 做副图 | `/api/grid-market?kind=lookup-bars`（`server/stockLookup.mjs`：美股 Yahoo、沪深港腾讯；每页 400 根，`before` 往前翻） | 9 个周期；MA 5/10/20/60/120/250；MACD；成交量；价位成交量；金叉死叉、放量标记；新闻打点；设置存 `localStorage`（`stock-lookup.chart.settings`）；网址参数 `s`（标的）、`tf`（周期）；触屏 `vertTouchDrag: false` + 双指缩放 | `ChartWorkbench.test.tsx` 403 行、指标 / 设置 / 时间 / 价位成交量单测、Playwright 调试钩子 `SlChartTestApi` |
| 公司走势图 | `src/features/company-chart/LwChart.tsx`（280 行）、`levelsModel.ts`、`PriceLevels.tsx` | 同上 | `/api/grid-market?kind=candles`（腾讯前复权日线 / Yahoo 拆股调整日线），近 3 年，周线前端聚合 | 日 / 周线、情景价位线、进入视口才加载 | 有单测与快照 |
| 网格行情图 | `src/features/grid-trading/CandleChart.tsx`（128 行）+ `candleModel` | 同上 | 同 `kind=candles`，本机缓存 | 区间、少量指标 | 有 |
| ETF 计划价格图 | `src/features/etf-signal-plans/PlanPriceChart.tsx` | 同上 | 静态数据 | 价格 + 信号 | 有 |
| 指标公式（Node） | `scripts/ths-screener-lib.mjs`（`rsi`、`boll`、`kdj`）、`scripts/lib/etf-technical.mjs`（`rsiSeries`） | — | 技术选股、ETF 技术面 | — | 有 |

**两站**：GitHub Pages 构建时 `VITE_API_BASE` 指向 Vercel 生产地址（`package.json` 的 `build:pages`），所以两站的图表都经 Vercel 函数取数，Pages 上同样可用。

**包体积**（主检出 2026-12-19 13:02 的构建产物，本工作树未安装依赖、未构建）：`lightweight-charts.production-*.js` 199,280 字节 / gzip 63,854 字节；`ChartWorkbench-*.js` 28,158 字节 / gzip 10,692 字节。

## 2. 方案比较

| 方案 | 包体积 | 390 px 触控 | 迁移面 | 授权 | 结论 |
|---|---|---|---|---|---|
| **A. 继续用 lightweight-charts，自建指标库与画线插件** | 不增加依赖；工作台分块预计 +10～15 KB gzip | 已验证的配置可沿用（横向拖动平移、双指缩放、纵向滑动交给页面） | 只改自家组件；指标逻辑从工作台搬到 kernel | Apache-2.0，已按 NOTICE 在图上保留署名 | **推荐** |
| B. 换 KLineChart（Apache-2.0，自带 20 多种指标与画线） | 新增一个依赖（体积需实测）；若不全量迁移会同时加载两套图表库 | 需重新调校 | 4 个组件约 1,600 行 + 测试与快照全部重写 | 可用 | 不推荐：画线省下的工作量抵不上全量迁移与双库并存 |
| C. TradingView Advanced Charts | 数 MB | 好 | 要写 datafeed 适配 | 需申请；不能放公开仓库；不能放在付费墙后 | 排除 |
| D. TradingView 官方小部件（iframe） | 外部脚本 | 好 | 无 | 免费，带对方品牌 | 只作外链；数据不受控，接不进本站情景价和新闻 |
| E. 回到自研 SVG | 0 | 要自己做手势 | 大 | — | 排除 |

lightweight-charts 不自带技术指标和画线工具，这是选 A 要付的代价：指标自己算（本来就有大半），画线用库的插件原语（series primitives）自绘，库官方仓库有画线插件示例可参考。

## 3. 范围与分期

| 期 | 内容 |
|---|---|
| **MVP** | ① `chart-kernel` 指标库：SMA、EMA、BOLL、MACD、RSI、KDJ、ATR、OBV、VWAP（仅分钟线）、VOL，参数化；**EMA / MACD 保持工作台现有口径**，RSI、BOLL、KDJ 采用技术选股口径（第 4.1 节逐项定义）；② 指标面板：主图叠加 ≤ 3 个、副图 ≤ 3 个，参数可改、可恢复默认；③ 十字光标读数栏（开高低收、涨跌幅、各指标当前值；触屏长按出现、点空白处消失）；④ 对数坐标；⑤ 叠加比较 ≤ 3 个标的（第 4.3 节对齐与基准规则）；⑥ 复权口径标签常显；⑦ 网址状态；⑧ 手机全屏按钮；⑨ 工作台紧凑模式（CHT-2 内完成）；⑩ 新路由 `/invest/chart`，公司详情页换用紧凑模式（CHT-3） |
| MVP 接入范围 | 只有**美股数据中心「个股」页签的工作台、`/invest/chart`、公司详情页**三处从 kernel 取指标。网格计算器（`grid-trading/candleModel.ts` 的 `candleIndicators`）与 ETF 计划价格图在 CHT-6 之前保持原实现，不改读数 |
| CHT-6（独立任务） | 把 EMA / MACD 统一到技术选股口径（读数会变，属用户可见变化，见第 4.1 节「CHT-6」）；网格、ETF 计划两处图表迁到 kernel |
| 二期 | 画线：水平线、趋势线、射线、矩形、斐波那契回撤、文字；选中、拖动、删除；按标的存本机，可导出 / 导入 JSON |
| 三期 | 2×2 多图；A 股、港股分钟线（腾讯分钟接口，先核对限频）；指标模板；选股器结果一键带指标打开 |

## 4. 契约

### 4.1 指标库

```ts
// src/features/chart-kernel/indicators/types.ts
export type IndicatorKey = 'sma' | 'ema' | 'boll' | 'macd' | 'rsi' | 'kdj' | 'atr' | 'obv' | 'vwap' | 'vol'
export type Placement = 'overlay' | 'pane'

export interface IndicatorDef<P extends Record<string, number>> {
  key: IndicatorKey
  label: string                       // 中文名，例：布林带
  placement: Placement
  defaults: P                         // 例：{ n: 20, k: 2 }
  limits: { [K in keyof P]: [number, number] }
  /** 输入按时间升序的 K 线，输出与输入等长；每个输出位置何时为 null 见下表「预热输出」列 */
  compute(bars: readonly KBar[], params: P): Record<string, (number | null)[]>
  /** 副图纵轴：固定区间或自动；基准线（如 0、30/70） */
  scale: { mode: 'auto' } | { mode: 'fixed'; min: number; max: number }
  guides: number[]
  lines: { id: string; label: string; colorToken: string; style?: 'line' | 'histogram' }[]
}
export interface KBar { t: number; o: number; h: number; l: number; c: number; v: number }
```

**逐项口径**（「工作台口径」指 `src/features/stock-lookup/chart/indicators.ts` 现有实现，「选股口径」指 `scripts/ths-screener-lib.mjs`，均已核对源码）：

| 指标 | 公式与初值（seed） | 预热输出 | 成交量缺失 | 副图基准 | 来源口径 |
|---|---|---|---|---|---|
| SMA(n) | 收盘价 n 根简单平均 | 前 n−1 根为 null | 不涉及 | 主图叠加 | 两边相同 |
| EMA(n) | `k = 2/(n+1)`；第 n−1 根取前 n 根 SMA 作初值，之后 `prev×(1−k) + x×k` | 前 n−1 根为 null | 不涉及 | 主图叠加 | **工作台口径**（MVP 不变） |
| MACD(f,s,sig) | DIF = EMA(f) − EMA(s)（上行 EMA）；DEA = 只对非 null 的 DIF 序列做 EMA(sig)，同样用 SMA 初值；柱 = DIF − DEA（**不乘 2**，与同花顺、通达信的 2×(DIF−DEA) 不同，柱高约为它们的一半，指标说明写明） | DIF 前 s−1 根 null；DEA 与柱前 s+sig−2 根 null | 不涉及 | 0 线 | **工作台口径**（MVP 不变） |
| RSI(n) | Wilder 平滑 `SMA(X,n,1)`：第 1 根（下标 1）`up = max(d,0)`、`all = |d|`，之后 `(x + (n−1)×prev)/n`；`RSI = up/all×100` | 下标 0 为 null；`all ≤ 1e-9`（完全横盘）为 null | 不涉及 | 固定 0～100，参考线 30 / 70 | **选股口径**：从第 2 根起就有值，没有 n 根预热 |
| BOLL(n,k) | 中轨 = SMA(n)；上下轨 = 中轨 ± k × **样本标准差**（除以 n−1） | 前 n−1 根为 null | 不涉及 | 主图叠加 | **选股口径**。TradingView 默认用总体标准差，带宽略窄，指标说明写明 |
| KDJ(n,m1,m2) | RSV = (C − LLV(L,n))/(HHV(H,n) − LLV(L,n))×100；不足 n 根用已有记录；HHV = LLV 时 RSV 沿用上一值（首根沿用初值 50）；K = (RSV + (m1−1)K′)/m1，D = (K + (m2−1)D′)/m2，K、D 初值 50；J = 3K − 2D | **无 null**：第 0 根起就有值 | 不涉及 | 固定 0～100（J 可越界，不裁剪），参考线 20 / 80 | **选股口径**（选股库只实现 m1 = m2 = 3，kernel 推广到参数化，默认 9,3,3 时逐值相同） |
| ATR(n) | TR₀ = H₀ − L₀；TRᵢ = max(H−L, |H−C′|, |L−C′|)；第 n−1 根取前 n 个 TR 的 SMA，之后 Wilder `(TR + (n−1)prev)/n` | 前 n−1 根为 null | 不涉及 | 自动 | 新增，两边都没有，以本表为准 |
| OBV | OBV₀ = 0；收涨 +v、收跌 −v、平盘 0 | 无 null | `v = 0` 视为当根无量，加减 0；整段数据 `v` 全为 0（多数指数）时不画此副图，提示「该标的无成交量数据」 | 自动 | 新增 |
| VWAP | 仅分钟周期；按交易所当地日期分段重置；Σ(典型价 (H+L+C)/3 × v) / Σv | 当段第一根 `v > 0` 之前为 null | `v = 0` 的根不计入分子分母；整段无量则全为 null 并提示 | 主图叠加 | 新增；日线及以上周期不提供 |
| VOL | 原始成交量柱，颜色随涨跌 | 无 null | `v = 0` 画 0 高柱；全为 0 时同 OBV 处理 | 0 线 | 工作台现有 |

- 服务端 `server/stockLookup.mjs` 在上游成交量缺失时已把 `v` 写成 0（`Number.isFinite(v) && v > 0 ? v : 0`），所以 kernel 区分不了「缺失」和「真为 0」，上表一律按「无量」处理。
- `ths-screener-lib.mjs` 用 `Float64Array` 和 `NaN` 表示不足窗口；kernel 对外一律用 `null`，比较测试里做 `NaN ↔ null` 转换。
- **一致性只对同一输入成立**：技术选股的序列来自它自己的收盘快照仓（`data-raw/kpl-review/closes/`，用昨收价自行前复权），图表用腾讯前复权 / Yahoo 拆股调整 K 线。两页的 RSI、KDJ、BOLL 公式相同，但复权基准与数据源不同时数值可能不同；测试只断言「同一数组输入逐值相等」，页面指标说明写明这一点，不承诺跨页同值。
- `src/features/stock-lookup/chart/indicators.ts` 改为从 kernel 重新导出，现有调用点不改。

**逐值单测用例**（手算可复核，写进 `src/features/chart-kernel/indicators/*.test.ts`，误差 ≤ 1e-6）。输入 6 根：

```
C = [10, 11, 10.5, 11.5, 12, 11]
H = [10.5, 11.2, 11, 11.8, 12.3, 11.6]
L = [9.8, 10.4, 10.2, 10.6, 11.4, 10.9]
V = [100, 200, 0, 150, 300, 250]
```

| 调用 | 期望输出 |
|---|---|
| `sma(C,3)` | null, null, 10.5, 11, 11.333333, 11.5 |
| `ema(C,3)`（工作台口径） | null, null, 10.5, 11, 11.5, 11.25 |
| 对照：选股库 `ema(C,3)` | 10, 10.5, 10.5, 11, 11.5, 11.25（初值不同，第 2 根起已收敛；测试里写明两者不同是预期） |
| `macd(C,2,3,2)` DIF | null, null, 0, 0.166667, 0.222222, −0.009259 |
| 同上 DEA | null, null, null, 0.083333, 0.175926, 0.052469 |
| 同上 柱 | null, null, null, 0.083333, 0.046296, −0.061728 |
| `rsi(C,3)` | null, 100, 80, 87.5, 90.243902, 54.411765 |
| `boll(C,3,2)` 上轨 | null, null, 11.5, 12, 12.860859, 12.5 |
| 同上 下轨 | null, null, 9.5, 10, 9.805808, 10.5 |
| `kdj(H,L,C,3,3,3)` K | 42.857143, 57.142857, 54.761905, 63.59127, 70.965608, 55.153543 |
| 同上 D | 47.619048, 50.793651, 52.116402, 55.941358, 60.949442, 59.017475 |
| 同上 J | 33.333333, 69.84127, 60.05291, 78.891093, 90.997942, 47.425678 |
| `atr(H,L,C,3)` | null, null, 0.9, 1.033333, 0.988889, 1.025926 |
| `obv(C,V)` | 0, 200, 200, 350, 650, 400（第 3 根 v = 0、收跌，加减 0） |
| 横盘 `rsi([5,5,5],3)` | null, null, null |
| 横盘 `kdj` 三根 H = L = C = 5 | K、D 全为 50，J 全为 50（RSV 沿用初值 50） |

另用 3 份录制日线夹具（`sh600519`、`hk00700`、`AAPL`，各 ≥ 300 根）把 kernel 的 RSI(14)、BOLL(20,2)、KDJ(9,3,3) 与 `ths-screener-lib.mjs` 对同一数组逐值比较（误差 ≤ 1e-9）；SMA、EMA、MACD 与现有 `indicators.ts` 逐值比较（MVP 前后必须完全相同）。

**CHT-6：统一 EMA / MACD（独立任务，用户可见变化）**

- 内容：kernel 的 EMA 改为选股口径（首值取 X₀、从第 0 根起有值），MACD 随之改；网格（`candleIndicators`）与 ETF 计划价格图改为从 kernel 取值。
- 影响：两种初值的差按 `((n−1)/(n+1))^k` 衰减，EMA26 约 100 根后差异小于初始差的 0.05%，所以只有数据最前面约 60～100 根的 MACD 读数会变；但网格页的金叉死叉标记可能在早期区间增减。上线说明写进 `docs/data-maintenance.md` 与页面指标说明，并附改前改后同一夹具的读数对比。
- 柱是否改为 2×(DIF−DEA) 在 CHT-6 一并决定（默认改为与同花顺一致，指标说明同步）。

### 4.2 状态与网址参数

本机：`localStorage` 键沿用 `stock-lookup.chart.settings`，新增 `version: 2` 与指标列表 `indicators: { key, params, placement }[]`。**v2 同时保留旧字段 `ma`、`macd`、`volume`、`volumeProfile`、`commonSignals`、`newsMarkers` 并保持同步**，这样回滚到旧版本代码时旧的 `normalizeSettings` 仍能读出接近的图。

旧设置兼容用例（写进 `settings.test.ts`）：

| 本机存的值 | 迁移结果 |
|---|---|
| 旧默认 `{ma:[5,10,20,60], macd:true, volume:true, volumeProfile:true, commonSignals:false, newsMarkers:true}` | `indicators` = SMA 5/10/20/60（主图）、VOL（副图 1）、MACD(12,26,9)（副图 2）；其余布尔字段原样 |
| `{ma:[], macd:false, volume:false}` | 现有代码把空 `ma` 当成默认 5/10/20/60，用户眼下看到的就是这 4 条，迁移后保持 4 条 SMA、无副图 |
| `{ma:[7,20]}`（7 不在允许列表） | 只留 SMA 20；其他字段取默认 |
| 不是对象、JSON 解析失败、键缺失 | 全部取默认；价位成交量按设备（手机关、桌面开） |
| 已是 v2，含未知指标键或副图超过 3 个 | 丢弃未知键；副图按列表顺序保留前 3 个 |
| v2 写入后被旧代码读取（回滚） | 旧代码只读 `ma`、`macd`、`volume` 等旧字段，显示均线、MACD、成交量；新增指标不显示，不报错 |

网址（`/invest/chart` 与美股数据中心「个股」页签共用）：

| 参数 | 例 | 含义 |
|---|---|---|
| `s` | `sh600519`、`hk00700`、`NVDA` | 标的，沿用现有 `SymbolHit.symbol` 规则 |
| `tf` | `1d` | 周期，沿用 |
| `ind` | `ma:5,20,60~boll:20,2~macd~rsi:14` | 指标与参数，`~` 分隔；无此参数时用本机设置 |
| `cmp` | `SPY,QQQ` | 叠加比较，≤ 3 个 |
| `log` | `1` | 对数坐标；与 `cmp` 同时出现时忽略并提示（见第 4.3 节） |
| `range` | `1y` | 可见区间预设：`3m` `6m` `1y` `3y` `5y` `max` |

网址里有 `ind` 时以网址为准且不覆盖本机设置，用户改动后才写回本机。

### 4.3 叠加比较：对齐、基准与坐标

- **周期**：日线、周线、月线可跨市场比较。分钟周期只允许同一市场（同一交易时段）的标的比较，跨市场时比较按钮置灰并说明「分时不能跨市场比较」。
- **对齐键**：日线按各自交易所当地日期（`YYYY-MM-DD`）对齐；周线按 ISO 年周，月线按 `YYYY-MM`。时间轴以主标的为准：比较标的在主标的没有 K 线的日期上的点丢弃（避免主图出现空 K 线）。
- **休市不补值**：比较标的在某个主标的交易日休市（如港股节假日、美股感恩节）时不前向填充，该处没有点，折线直接连到下一个有值的点；十字光标停在该日时，图例显示「休市」及最近一个有值的读数和日期。
- **基准**：比较模式下主标的与比较标的都改画收盘价折线，数值换算为相对基准的涨跌幅 `close / base − 1`。主标的的基准是可见区间第一根 K 线的收盘价；比较标的的基准是它在「≤ 主标的可见区间第一天」的最近一个交易日的收盘价。可见区间变化时（防抖 150 ms）重算。比较标的在该日之前没有数据时，从它第一根 K 线开始画并在图例标「上市晚于区间起点」。
- **坐标**：比较模式用普通坐标显示百分比；对数坐标按钮置灰，说明「叠加比较时用百分比坐标，对数不可用」。打开比较时记住原来的对数设置，移除全部比较标的后恢复。
- **失败隔离**：任一比较标的取数失败只影响该标的，图例标「暂不可用」。

### 4.4 路由与入口

- 新路由 `/invest/chart`（`src/pages/StockChart.tsx`）：顶部搜索 + 报价头 + 工作台；无 `s` 时显示最近看过的标的（本机）和几个常用指数。
- 导航：「公司研究 → 公司研究与数据」组，排在「美股数据中心」之后，标签「K 线图表」，搜索别名「K线、图表、技术分析、指标」。
- **紧凑模式在 CHT-2 完成**（`ChartWorkbench` 新增 `variant: 'full' | 'compact'` 与 `priceLines` 属性：固定日 / 周线、默认 MA + 成交量、显示情景价位线、无指标面板），因为它改的是 `src/features/stock-lookup/chart/**`，只有 CHT-2 有该目录的写权限。CHT-3 只在公司详情页接入它，右上角「全屏分析」跳 `/invest/chart?s=…`；接入时若需修工作台的小问题，CHT-3 白名单含 `ChartWorkbench.tsx`。
- ETF 列表、技术选股结果的代码旁加图表链接（三期统一）。

## 5. 390 px 触控

- 沿用已验证的手势配置：横向拖动平移、双指缩放、纵向滑动交给页面滚动（`vertTouchDrag: false`），鼠标滚轮不缩放（避免页面滚动被劫持）。
- 十字光标：触屏长按 300 ms 出现并可拖动，松手保留读数，点图外空白处清除。
- 工具栏：窄屏只留周期、指标、全屏三个按钮，其余收进底部弹层；按钮点击区域 ≥ 44 px。
- 图高：`useElementWidth` + 按宽度算高度（站内约定），副图每个最少 64 px，超过 2 个副图时窄屏提示「建议横屏或全屏」。
- 全屏：用 Fullscreen API，不支持时退化为固定定位铺满视口；横屏时副图高度按比例放大。

## 6. 验收标准

**指标正确性**

1. 第 4.1 节的逐值单测用例全部通过（误差 ≤ 1e-6），横盘、无量用例单列。
2. 3 份录制日线夹具：kernel 的 RSI、KDJ、BOLL 与 `scripts/ths-screener-lib.mjs` 对同一数组逐值一致（误差 ≤ 1e-9，`NaN` 对 `null`）；SMA、EMA、MACD 与 CHT-1 之前的 `indicators.ts` 输出完全相同。
3. 第 4.2 节旧设置兼容用例全部通过。
4. 人工抽查：每个指标挑 3 个日期，对照同花顺或 TradingView 的读数截图，口径差异（MACD 柱不乘 2、BOLL 样本标准差、复权基准）写进指标说明。

**页面实操**（桌面 1440 与 390 宽，Playwright；390 宽用 iPhone 设备仿真开启触控）

1. 打开 `/invest/chart?s=sh600519`，加 BOLL、RSI、KDJ，把 RSI 改成 6，删除 MACD；刷新后状态不丢；复制网址到新标签恢复一致。
2. 先开对数坐标，再叠加 `sh000300` 与 `hk00700`：对数按钮置灰并有说明；在港股假日（夹具里固定一个）十字光标显示「休市」与上一读数；移除比较后对数坐标恢复；切到周线，读数栏数值与指标线一致；切到 5 分钟线时跨市场比较按钮置灰。
3. 390 宽：在图上纵向滑动时页面能滚动，横向拖动平移，双指缩放（仿真），长按出十字光标；页面无横向溢出；全屏可进可出；底部弹层（指标面板）关闭后焦点回到打开它的按钮，屏幕阅读器不会落到页首。
4. 公司详情页：情景价位线仍在，进入视口才加载，「全屏分析」跳转后标的一致。
5. 美股数据中心「个股」页签原有功能（价位成交量、新闻打点、往前翻页）回归正常。

触控仿真不等于真机。上线前请用户用自己的手机打开一次 `/invest/chart` 试手势，结果记入验收报告；做不到就在报告里写明未做真机验证。

**性能与体积**：2,000 根日线 + 6 个指标时，切换一个指标不出现 > 200 ms 的长任务（Chrome 性能面板）；工作台分块 gzip ≤ 25 KB，库分块不变。

**必须运行的检查**：`npm run typecheck`、`npm run test`（全量）、`npm run lint`、`npm run build`、`npm run build:pages`；上线后两站打开 `/invest/chart?s=NVDA` 与一家 A 股公司详情页核对图表与数据日期。

## 7. 风险与回滚

| 风险 | 缓解 |
|---|---|
| 工作台改动让美股数据中心回归 | 保留现有测试与 `SlChartTestApi` 钩子；先抽 kernel（行为不变）再加功能，分两个提交 |
| 旧本机设置不兼容 | `normalizeSettings` 迁移 + 单测覆盖旧结构 |
| 叠加比较让上游请求翻倍（腾讯大量请求会返回 501、Yahoo 429） | 叠加最多 3 个；沿用服务端缓存（`s-maxage`）与 Yahoo 冷却；失败的叠加只提示、不影响主图 |
| 指标与外部平台读数不一致引发误解 | 指标说明写口径；同一站内只保证「同一输入同一公式」，技术选股与图表的复权基准不同时读数可能不同，说明里写明 |
| CHT-6 改 EMA / MACD 初值让网格页早期信号变化 | 独立任务、独立提交；附改前改后读数对比；页面与台账写明 |
| 画线插件（二期）在触屏上难操作 | 二期单独验收；窄屏只给水平线与趋势线 |

回滚（本变更没有数据写入，所以第一步「停写」为空）：

1. 停写：无数据文件、无工作流，不需要。
2. 回滚兼容入口：按提交顺序倒撤——先撤公司详情换用（恢复 `LwChart.tsx`，该文件在新组件验收后的下一个版本才删），再撤 `/invest/chart` 路由与导航（同时撤 `siteMap.test.ts`、`SectionChrome.test.tsx` 的顺序断言改动），最后撤工作台升级；kernel 抽取是行为不变的重构，可以保留。本机设置 v2 同步写旧字段，撤回后旧代码可直接读。
3. 清理生成文件：无数据文件；`scripts/prepare-pages.mjs` 生成的 `/invest/chart` 静态入口随提交一起撤。
4. 两站核对：Pages 与 Vercel 各打开美股数据中心「个股」页签和一家 A 股公司详情页，图表正常、`/invest/chart` 不再出现在导航里。
