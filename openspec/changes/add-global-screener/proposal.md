# 全市场选股与财务库：美股先行，再到港股、A 股

模式：标准。理由：新增数据脚本、GitHub Actions 工作流和外部数据源，新增页面与路由，涉及数据与前端两层；不涉及认证、支付、数据库和破坏性迁移。

状态：设计稿（2026-12-19，任务 BW-MKT-01），只有文档，尚未实现。三项升级的总索引、全局开发顺序和待用户决定的问题见 `docs/superpowers/specs/2026-12-19-market-data-upgrade-design.md`。同批另有 `upgrade-chart-workbench`、`add-disclosure-feed` 两个变更。

需求来源（调度者转述用户原话）：站点要往商业投资平台靠，对标理杏仁、Koyfin、Finviz；全市场选股和财务库要覆盖全市场，能自定义条件、能比较、能导出。

## Why

- A 股已有全市场选股器（`/invest/fundamental-quant`，`screen-cn.json` 覆盖 5,583 只上市股票，截面日 2026-11-26），但它是因子研究工作台：每月在本机用 factorlab 数据包生成一次，条件只有 13 个因子和 8 套预设，GitHub Actions 上跑不了。
- 美股、港股只有研究池：证券主数据 1,686 只（A 股 833、港股 258、美股 595），DCF 预填库 683 家有 5 年年报原值。研究池之外的公司查不到财务数据，也不能按条件筛选。
- 全站没有跨公司的比较表，也没有导出功能。读者想做 Finviz 式的筛选（市值 > 100 亿美元、市盈率 < 20、营收同比 > 10%）做不到。

## What Changes

- 新页面 `/invest/screener`「全市场选股」：按市场切换（`m=us|hk|cn`），条件可组合，列可选、可排序；最多 5 家并排比较；当前筛选结果导出 CSV。条件、排序、列和比较名单都写进网址。
- 新数据文件 `public/data/screener/<市场>-fundamentals.json`（财报，有新申报才变）和 `<市场>-quotes.json`（每个交易日的收盘价、52 周高低、50/200 日均线），列式存储。估值倍数在浏览器里用两份文件现算，所以每天只改小的行情文件。
- 新脚本 `scripts/screener-<市场>.mjs` 与 `scripts/lib/screener/`，新工作流 `.github/workflows/screener.yml`（美股收盘后一次，财报增量与行情同一次提交）。
- 美股财报取 SEC EDGAR companyfacts（官方、免费、公有领域），用 EDGAR 每日索引只重取当天有新申报的公司。DCF 预填库里已有的 SEC 解析逻辑抽成共用模块 `scripts/lib/sec-facts.mjs`。
- 分期：MVP 只做美股；V2 港股（港股通 + 恒生综合指数成分，约 600 家）；V3 A 股（用东方财富数据中心全市场报表，Actions 上日更）；V4 研究池之外公司的多年财务历史（按公司分片，等用户确认仓库体积）。

## 不做什么

- 不替代 `/invest/fundamental-quant`：因子证据、回测、前推都留在那里，两页互链。
- 不给综合打分、不出「推荐」名单。预设只是一组公开的筛选条件。
- 不做实时行情、盘中筛选、技术形态筛选（A 股技术选股已有 `/ths-mood/screener`）。
- 不用 GICS、HSICS 这类需要授权的行业分类做公开展示。美股用 SEC SIC 代码归并的大类，并注明口径。
- 不做时点（PIT）财报版本：选股器只给最新数据，回测级 PIT 数据仍由 factorlab 负责。
- 不购买付费数据。

## Impact

- 新增：`src/features/screener/`、`src/pages/Screener.tsx`、`scripts/screener-*.mjs`、`scripts/lib/screener/`、`scripts/lib/sec-facts.mjs`、`public/data/screener/`、`.github/workflows/screener.yml`。
- 修改：`src/App.tsx`、`src/data/siteMap.ts`（及其按顺序断言的测试）、`src/utils/seo.ts`、`scripts/prepare-pages.mjs`、`scripts/lib/dataset-specs.mjs`、`scripts/data-freshness-check.mjs`、`scripts/dcf-prefill.mjs`（只改成 import 共用模块，输出不变）、`docs/data-maintenance.md`。
- 部署预算：交易日多一次数据提交，经 `deploy-branch.yml` 的 60 分钟节流后合入其他数据批次，Vercel 预计每天多 0～1 次部署。
- 仓库体积：三市场合计预计每年增加约 15～40 MB（现有打包约 471 MB）。估算按仓库里同类文件实测的打包后增量比例（每版约为原始大小的 1.5%～5.2%），方法见 `design.md` 第 3 节。
- 现有页面不受影响；回滚只需撤掉新文件和导航入口。
