# 任务

全局顺序见总索引第 5 节。任务编号 `CHT-n`。本变更不新增数据源，不需要许可门槛。

## CHT-1 抽出指标库（行为不变）

- 允许写：`src/features/chart-kernel/**`（新）、`src/features/stock-lookup/chart/indicators.ts`（改为重新导出）、`src/features/stock-lookup/chart/indicators.test.ts`、`src/features/chart-kernel/__fixtures__/`
- 依赖：无
- [ ] 1.1 搬入 SMA、EMA、MACD，**口径保持工作台现有实现**（SMA 初值、预热为 null、柱 = DIF − DEA）；新增 BOLL、RSI、KDJ（选股口径）、ATR、OBV、VWAP、VOL，逐项按 design 第 4.1 节口径表
- [ ] 1.2 design 第 4.1 节的逐值单测用例（含横盘、无量）
- [ ] 1.3 录制 3 份日线夹具；RSI、BOLL、KDJ 与 `scripts/ths-screener-lib.mjs` 同一数组逐值比较（测试里 import 该 `.mjs`，只读）；SMA、EMA、MACD 与抽取前输出完全相同
- [ ] 1.4 指标注册表、参数夹取、副图纵轴与参考线
- 验收：`npx vitest run src/features/chart-kernel src/features/stock-lookup`、`npm run typecheck`、`npm run lint`；工作台现有测试全过、截图无变化

## CHT-2 工作台升级与紧凑模式

- 允许写：`src/features/stock-lookup/chart/**`、`src/features/stock-lookup/StockLookup.tsx`（只改网址参数读写）、`src/features/chart-kernel/**`
- 依赖：CHT-1
- [ ] 2.1 设置 v2（同步保留旧字段）与 design 第 4.2 节全部兼容用例
- [ ] 2.2 指标面板、副图管理（≤ 3）、参数编辑；无量标的隐藏 OBV / VOL 并提示
- [ ] 2.3 读数栏、长按十字光标
- [ ] 2.4 对数坐标、区间预设、叠加比较（design 第 4.3 节：对齐、休市不补值、基准、比较时禁用对数并在移除后恢复、分时不跨市场）
- [ ] 2.5 网址参数 `ind` `cmp` `log` `range`
- [ ] 2.6 窄屏工具栏、全屏、底部弹层关闭后焦点回到触发按钮
- [ ] 2.7 紧凑模式：`variant: 'compact'`、`priceLines`（情景价位线）、固定日 / 周线、默认 MA + 成交量、无指标面板；组件测试覆盖
- 验收：组件测试 + design 第 6 节实操 1～3（在美股数据中心「个股」页签上做）；工作台分块 gzip ≤ 25 KB

## CHT-3 独立图表页与公司详情接入

- 允许写：`src/pages/StockChart.tsx`、`src/pages/StockChart.test.tsx`、`src/App.tsx`、`src/data/siteMap.ts`、`src/data/siteMap.test.ts`、`src/components/SectionChrome.test.tsx`、`src/utils/seo.ts`、`scripts/prepare-pages.mjs`、`src/features/company-chart/**`、`src/pages/CompanyDetail.tsx`（只换图表区块）、`src/features/stock-lookup/chart/ChartWorkbench.tsx` 与 `ChartWorkbench.test.tsx`（只修接入时发现的问题，不加新功能）
- 依赖：CHT-2
- [ ] 3.1 `/invest/chart` 页面、导航、SEO、Pages 入口
- [ ] 3.2 公司详情换用 CHT-2 的紧凑模式 + 情景价位线；保留 `LwChart.tsx` 一个版本
- [ ] 3.3 两站上线核对 + 请用户真机试手势（记入验收报告）
- 验收：`npm run typecheck`、`npm run test`、`npm run lint`、`npm run build`、`npm run build:pages`

## CHT-4 画线工具（二期）

- 允许写：`src/features/chart-kernel/drawing/**`、`src/features/stock-lookup/chart/**`
- 依赖：CHT-3
- [ ] 4.1 水平线、趋势线、射线、矩形、斐波那契回撤、文字；选中、拖动、删除
- [ ] 4.2 按标的存本机，导出 / 导入 JSON
- [ ] 4.3 触屏只开放水平线与趋势线，单独验收

## CHT-5 三期（按需）

- 2×2 多图；A 股 / 港股分钟线（先核对腾讯分钟接口限频）；指标模板；选股器带指标打开

## CHT-6 统一 EMA / MACD 并迁移网格、ETF 计划图（用户可见变化）

- 允许写：`src/features/chart-kernel/indicators/**`、`src/features/grid-trading/candleModel.ts` 及其测试、`src/features/grid-trading/CandleChart.tsx`、`src/features/etf-signal-plans/PlanPriceChart.tsx` 及其测试、`src/features/stock-lookup/chart/indicators.test.ts`、`docs/data-maintenance.md`（口径说明一段）
- 依赖：CHT-3（MVP 上线并稳定一周后再做）
- [ ] 6.1 EMA 改为选股口径（首值取 X₀），MACD 随之改；决定柱是否改为 2×(DIF − DEA)（默认改，与同花顺一致）
- [ ] 6.2 网格、ETF 计划图改为从 kernel 取值
- [ ] 6.3 同一夹具改前改后读数对比表（附在验收报告），网格页金叉死叉标记的增减逐条列出
- [ ] 6.4 页面指标说明与台账同步更新
- 验收：`npm run typecheck`、`npm run test`、`npm run lint`、`npm run build`；逐值测试改为选股口径后与 `ths-screener-lib.mjs` 的 `ema`、`macd` 一致（误差 ≤ 1e-9）
