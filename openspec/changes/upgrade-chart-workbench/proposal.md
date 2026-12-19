# 图表与技术分析：把现有 K 线工作台升级为全站统一图表

模式：标准。理由：前端多处图表组件合并、新增独立路由和导航入口，并改动公司详情页；不新增后端接口、不新增 npm 依赖（推荐方案）、不涉及认证、支付与迁移。

状态：设计稿第 2 版（2026-12-19，任务 BW-MKT-01 返修第 1 轮），只有文档。总索引：`docs/superpowers/specs/2026-12-19-market-data-upgrade-design.md`。

需求来源（调度者转述）：对标 TradingView 级交互 K 线和指标。

## Why

任务描述里的现状写的是「有日 K 和 MACD，比较基础」。盘点后发现实际更多，问题在于分散，没有统一：

- 已经引入 TradingView 开源库 `lightweight-charts` 5.2.1（Apache-2.0），4 个组件在用，都已按需懒加载。构建产物里该库约 199 KB，gzip 后约 64 KB。
- 最完整的是美股数据中心「个股」页签里的工作台（`src/features/stock-lookup/chart/ChartWorkbench.tsx`，1,134 行）：1 分钟到月线 9 个周期、均线 5～250、MACD、成交量、价位成交量、金叉死叉与放量标记、新闻打点，支持美股、港股、A 股。但入口藏在美股数据中心里。
- 公司详情页用的是另一个简单组件（`company-chart/LwChart.tsx`：3 年日线 / 周线 + 情景价位线），网格计算器、ETF 信号计划又各有一个。
- 指标公式有四份：图表的 `indicators.ts`（均线、EMA、MACD）、网格的 `candleModel`、技术选股的 `scripts/ths-screener-lib.mjs`（RSI、BOLL、KDJ）、`scripts/lib/etf-technical.mjs`（RSI）。同一只股票在技术选股页和图表上的 RSI 可能对不上。
- 缺：RSI / KDJ / BOLL 等常用指标在图上、指标参数可调、多副图自由组合、十字光标读数栏、对数坐标、多标的叠加比较、画线工具、可分享的图表网址、独立的图表页。

## What Changes

- 新增 `src/features/chart-kernel/`：指标库（纯函数）+ 指标注册表 + 副图管理。MVP 里 EMA / MACD 保持工作台现有口径，RSI、BOLL、KDJ 与 `ths-screener-lib.mjs` 对同一输入逐值一致；每个指标的初值、预热、无量处理与基准在 design 第 4.1 节逐项定义。MVP 只有工作台、`/invest/chart`、公司详情页三处接入。
- 独立任务 CHT-6：EMA / MACD 统一到技术选股口径（读数可见变化），网格与 ETF 计划两处图表迁入 kernel。
- 升级工作台：指标面板（主图叠加 MA / EMA / BOLL，最多 3 个副图选 VOL / MACD / RSI / KDJ / ATR / OBV，参数可改）、十字光标读数栏、对数坐标、最多 3 个标的的百分比叠加、复权口径标签、手机全屏。状态存本机并写进网址。
- 新独立路由 `/invest/chart?s=<代码>`「K 线图表」，美股数据中心「个股」页签与公司详情页都用同一个工作台（公司详情用紧凑模式并保留情景价位线；紧凑模式在 CHT-2 里做）。
- 二期：画线工具（水平线、趋势线、射线、矩形、斐波那契回撤、文字），用库的插件原语自绘，按标的存本机。三期：多图布局、A 股 / 港股分钟线、指标模板、选股器一键带指标打开。

## 不做什么

- 不引入 TradingView Advanced Charts（Charting Library）：非开源，需要申请授权，文件不能放进公开仓库，而本仓库是公开的。
- 不嵌 TradingView 官方小部件作为主图：数据和标的覆盖由对方控制，接不进本站的情景价、新闻打点；可作「在 TradingView 打开」外链。
- 不做服务端保存画线、价格提醒、交易下单、自定义脚本语言。
- 不改行情接口（`/api/grid-market?kind=lookup-bars`、`kind=candles`）的契约。

## Impact

- 新增：`src/features/chart-kernel/`、`src/pages/StockChart.tsx`。
- 修改：`src/features/stock-lookup/chart/**`、`src/features/company-chart/**`、`src/pages/CompanyDetail.tsx`（换组件）、`src/App.tsx`、`src/data/siteMap.ts`、`src/utils/seo.ts`、`scripts/prepare-pages.mjs`。网格与 ETF 信号计划的图在 CHT-6 再迁，之前保持原实现。
- 包体积：库的分块不变；工作台分块预算 gzip ≤ 25 KB（现约 10.7 KB）。
- 数据与部署：无新数据文件、无新工作流，不占部署额度。
- 回滚：停写（无）→ 回滚兼容入口（倒序撤公司详情、路由、工作台）→ 清理生成文件（无数据文件）→ 两站核对，见 design 第 7 节；公司详情页的旧组件保留到新组件验收后再删。
