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
| **MVP** | ① `chart-kernel` 指标库：SMA、EMA、BOLL、MACD、RSI、KDJ、ATR、OBV、VWAP（仅分钟线），参数化，与 `ths-screener-lib.mjs` 逐值一致；② 指标面板：主图叠加 ≤ 3 个、副图 ≤ 3 个，参数可改、可恢复默认；③ 十字光标读数栏（开高低收、涨跌幅、各指标当前值；触屏长按出现、点空白处消失）；④ 对数坐标；⑤ 叠加比较 ≤ 3 个标的（百分比坐标，从可见区间起点归零）；⑥ 复权口径标签常显；⑦ 网址状态；⑧ 手机全屏按钮；⑨ 新路由 `/invest/chart` 与公司详情页换用工作台紧凑模式 |
| 二期 | 画线：水平线、趋势线、射线、矩形、斐波那契回撤、文字；选中、拖动、删除；按标的存本机，可导出 / 导入 JSON |
| 三期 | 2×2 多图；A 股、港股分钟线（腾讯分钟接口，先核对限频）；指标模板；网格、ETF 计划两处图表迁到 kernel；选股器结果一键带指标打开 |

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
  /** 输入按时间升序的 K 线，输出与输入等长；不足窗口的位置为 null */
  compute(bars: readonly KBar[], params: P): Record<string, (number | null)[]>
  lines: { id: string; label: string; colorToken: string; style?: 'line' | 'histogram' }[]
}
export interface KBar { t: number; o: number; h: number; l: number; c: number; v: number }
```

- 公式口径以 `scripts/ths-screener-lib.mjs` 为准（同花顺 / 通达信口径，已核对源码）：RSI 用 Wilder 平滑 `SMA(X,N,1)`；BOLL 中轨 `MA(C,N)`，标准差为样本标准差（除以 N−1）；KDJ(9,3,3) 的 K、D 初值 50，不足 9 根用已有记录，一字横盘时 RSV 沿用上一值。TradingView 的布林带默认用总体标准差，读数会略有差别，在指标说明里写明。
- `ths-screener-lib.mjs` 用 `Float64Array` 和 `NaN` 表示不足窗口；kernel 对外一律用 `null`，比较测试里做转换。
- `src/features/stock-lookup/chart/indicators.ts` 改为从 kernel 重新导出，现有调用点不改。

### 4.2 状态与网址参数

本机：`localStorage` 键沿用 `stock-lookup.chart.settings`，`normalizeSettings` 兼容旧结构（旧字段 `ma`、`macd`、`volume` 迁成新的指标列表），新增 `version: 2`。

网址（`/invest/chart` 与美股数据中心「个股」页签共用）：

| 参数 | 例 | 含义 |
|---|---|---|
| `s` | `sh600519`、`hk00700`、`NVDA` | 标的，沿用现有 `SymbolHit.symbol` 规则 |
| `tf` | `1d` | 周期，沿用 |
| `ind` | `ma:5,20,60~boll:20,2~macd~rsi:14` | 指标与参数，`~` 分隔；无此参数时用本机设置 |
| `cmp` | `SPY,QQQ` | 叠加比较，≤ 3 个 |
| `log` | `1` | 对数坐标 |
| `range` | `1y` | 可见区间预设：`3m` `6m` `1y` `3y` `5y` `max` |

网址里有 `ind` 时以网址为准且不覆盖本机设置，用户改动后才写回本机。

### 4.3 路由与入口

- 新路由 `/invest/chart`（`src/pages/StockChart.tsx`）：顶部搜索 + 报价头 + 工作台；无 `s` 时显示最近看过的标的（本机）和几个常用指数。
- 导航：「公司研究 → 公司研究与数据」组，排在「美股数据中心」之后，标签「K 线图表」，搜索别名「K线、图表、技术分析、指标」。
- 公司详情页走势图区块改用工作台紧凑模式（固定日 / 周线、默认 MA + 成交量、保留情景价位线），右上角「全屏分析」跳 `/invest/chart?s=…`。
- ETF 列表、技术选股结果的代码旁加图表链接（一处小改，三期统一）。

## 5. 390 px 触控

- 沿用已验证的手势配置：横向拖动平移、双指缩放、纵向滑动交给页面滚动（`vertTouchDrag: false`），鼠标滚轮不缩放（避免页面滚动被劫持）。
- 十字光标：触屏长按 300 ms 出现并可拖动，松手保留读数，点图外空白处清除。
- 工具栏：窄屏只留周期、指标、全屏三个按钮，其余收进底部弹层；按钮点击区域 ≥ 44 px。
- 图高：`useElementWidth` + 按宽度算高度（站内约定），副图每个最少 64 px，超过 2 个副图时窄屏提示「建议横屏或全屏」。
- 全屏：用 Fullscreen API，不支持时退化为固定定位铺满视口；横屏时副图高度按比例放大。

## 6. 验收标准

**指标正确性**

1. 用 3 份录制 K 线夹具（`sh600519` 日线、`hk00700` 日线、`AAPL` 日线，各 ≥ 300 根），kernel 的 RSI、KDJ、BOLL 与 `scripts/ths-screener-lib.mjs` 逐值比较，误差 ≤ 1e-9；MACD、均线与现有 `indicators.ts` 的输出逐值一致。
2. 人工抽查：每个指标挑 3 个日期，对照同花顺或 TradingView 的读数截图，口径差异写进指标说明。

**页面实操**（桌面 1440 与 390 宽，Playwright；390 宽用 iPhone 设备仿真开启触控）

1. 打开 `/invest/chart?s=sh600519`，加 BOLL、RSI、KDJ，把 RSI 改成 6，删除 MACD；刷新后状态不丢；复制网址到新标签恢复一致。
2. 叠加 `sh000300` 比较，切对数坐标，切到周线，读数栏数值与指标线一致。
3. 390 宽：在图上纵向滑动时页面能滚动，横向拖动平移，双指缩放（仿真），长按出十字光标；页面无横向溢出；全屏可进可出。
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
| 指标与外部平台读数不一致引发误解 | 指标说明写口径；同一站内（技术选股与图表）保证一致 |
| 画线插件（二期）在触屏上难操作 | 二期单独验收；窄屏只给水平线与趋势线 |

回滚：kernel 抽取、功能升级、新路由、公司详情换组件分别提交，可逐个撤销；`LwChart.tsx` 在公司详情换用新组件并验收后的下一个版本才删除。
