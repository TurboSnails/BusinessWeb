# 任务

全局顺序见总索引第 5 节。任务编号 `CHT-n`。

## CHT-1 抽出指标库（行为不变）

- 允许写：`src/features/chart-kernel/**`（新）、`src/features/stock-lookup/chart/indicators.ts`（改为重新导出）、`src/features/stock-lookup/chart/indicators.test.ts`、`src/features/chart-kernel/__fixtures__/`
- 依赖：无（问题 2 默认「不新增依赖」即可开工）
- [ ] 1.1 搬入 SMA、EMA、MACD；新增 BOLL、RSI、KDJ、ATR、OBV、VWAP
- [ ] 1.2 录制 3 份日线夹具；与 `scripts/ths-screener-lib.mjs` 逐值比较的测试（测试里 import 该 `.mjs`，只读）
- [ ] 1.3 指标注册表与参数夹取
- 验收：`npx vitest run src/features/chart-kernel src/features/stock-lookup`、`npm run typecheck`、`npm run lint`；工作台现有测试全过、截图无变化

## CHT-2 工作台升级

- 允许写：`src/features/stock-lookup/chart/**`、`src/features/stock-lookup/StockLookup.tsx`（只改网址参数读写）、`src/features/chart-kernel/**`
- 依赖：CHT-1
- [ ] 2.1 设置 v2 与旧版迁移
- [ ] 2.2 指标面板、副图管理（≤ 3）、参数编辑
- [ ] 2.3 读数栏、长按十字光标
- [ ] 2.4 对数坐标、区间预设、叠加比较
- [ ] 2.5 网址参数 `ind` `cmp` `log` `range`
- [ ] 2.6 窄屏工具栏、全屏
- 验收：组件测试 + design 第 6 节实操 1～3（在美股数据中心「个股」页签上做）；工作台分块 gzip ≤ 25 KB

## CHT-3 独立图表页与公司详情

- 允许写：`src/pages/StockChart.tsx`、`src/pages/StockChart.test.tsx`、`src/App.tsx`、`src/data/siteMap.ts`、`src/data/siteMap.test.ts`、`src/components/SectionChrome.test.tsx`、`src/utils/seo.ts`、`scripts/prepare-pages.mjs`、`src/features/company-chart/**`、`src/pages/CompanyDetail.tsx`（只换图表区块）
- 依赖：CHT-2
- [ ] 3.1 `/invest/chart` 页面、导航、SEO、Pages 入口
- [ ] 3.2 工作台紧凑模式 + 情景价位线；公司详情换用；保留 `LwChart.tsx` 一个版本
- [ ] 3.3 两站上线核对 + 请用户真机试手势（记入验收报告）
- 验收：`npm run typecheck`、`npm run test`、`npm run lint`、`npm run build`、`npm run build:pages`

## CHT-4 画线工具（二期）

- 允许写：`src/features/chart-kernel/drawing/**`、`src/features/stock-lookup/chart/**`
- 依赖：CHT-3
- [ ] 4.1 水平线、趋势线、射线、矩形、斐波那契回撤、文字；选中、拖动、删除
- [ ] 4.2 按标的存本机，导出 / 导入 JSON
- [ ] 4.3 触屏只开放水平线与趋势线，单独验收

## CHT-5 三期（按需）

- 2×2 多图；A 股 / 港股分钟线（先核对腾讯分钟接口限频）；指标模板；网格与 ETF 计划图迁到 kernel；选股器带指标打开
