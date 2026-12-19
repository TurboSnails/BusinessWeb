# 公告与研报：三地官方公告聚合，研报只做元数据和链接

模式：标准。理由：新增数据脚本、外部数据源和行情代理里的一个查询类型，新增页面并改动公司详情页，涉及数据、服务端函数、前端三层；不涉及认证、支付与迁移。若用户选择接入付费 LLM 摘要（总索引问题 3），该部分另开变更，按严格模式处理密钥与费用上限。

状态：设计稿（2026-12-19，任务 BW-MKT-01），只有文档。总索引：`docs/superpowers/specs/2026-12-19-market-data-upgrade-design.md`。

需求来源（调度者转述）：对标东方财富、同花顺的全量聚合与 AI 摘要；现有财经新闻页公告和研报不全。

## Why

- `/invest/news` 只接华尔街见闻（文章、热榜、重要快讯），按规则分类、不调用 LLM，设计时已把「重要事件接原始公告」列为二期。
- 公告类数据已有不少，但分散在 A 股短线页签里：业绩预告 / 快报 / 定期报告摘要（`kpl-disclosure`）、问询函与监管措施（`kpl-abnormal`）、互动问答（`kpl-irm`）、研报评级 30 天表（`ths-datacenter`）。港股只有一次性的研究池抓取脚本；美股只有 13F 和 companyfacts，没有 8-K 等申报流。
- 公司详情页没有「最新公告」，读者要自己去巨潮、披露易、EDGAR 查。
- 研报只有 A 股近 30 天的评级列表，没有按公司看的研报清单。

## What Changes

- 新数据文件 `public/data/disclosures/week.json`：三地官方来源近 7 天的**重要公告**（研究池全部 + 全市场高优先级类别），每天两次，和财经热点同一个工作流、同一次提交。
- 新页面 `/invest/filings`「公告速递」：按市场、类别、研究池 / 作者持仓、关键词筛选，只列标题、时间、类别、公司和原文链接。
- 服务端新增查询类型 `kind=lookup-filings`（`server/stockLookup.mjs`，经 `/api/grid-market`）：按公司实时查巨潮、披露易、EDGAR 最近 180 天的公告，带缓存；公司详情页新增「最新公告」区块用它。Pages 构建本来就把接口指向 Vercel，两站都能用。
- 二期：按公司的研报清单（东方财富研报列表，只放日期、机构、标题、评级、目标价和原页链接），新增 `kind=lookup-reports`。
- 三期（视用户决定）：只对研究池的官方公告做 AI 摘要，用 Batch 接口，每天设费用上限。
- 分类全部用来源自带的官方分类（巨潮公告类别、港交所标题分类、SEC 表格类型与 8-K 条目号）映射到本站 8 类，不用 LLM。

## 不做什么

- 不存公告正文或 PDF，不镜像研报 PDF，不对研报内容做摘要或改写。
- 不做实时推送、利好利空判断、自动评级。
- 不建永久公告档案（按公司历史走实时接口）。
- 不重复已有页签的内容：业绩预告数值、问询函、互动问答仍在原页签，新页面链过去。

## Impact

- 新增：`scripts/disclosures.mjs`、`scripts/lib/disclosures/`、`public/data/disclosures/week.json`、`src/features/disclosures/`、`src/pages/Filings.tsx`。
- 修改：`.github/workflows/finance-news.yml`（加一步，失败不挡新闻）、`server/stockLookup.mjs` 与 `src/features/stock-lookup/types.ts`、`api.ts`（新查询类型）、`src/pages/CompanyDetail.tsx`（新区块）、`src/App.tsx`、`src/data/siteMap.ts`、`src/utils/seo.ts`、`scripts/prepare-pages.mjs`、`scripts/lib/dataset-specs.mjs`、`scripts/data-freshness-check.mjs`、`docs/data-maintenance.md`。
- 部署预算：与财经热点同一次提交，不新增提交次数。
- 仓库体积：`week.json` 上限 700 KiB，滚动 7 天，每天 2 版。按同为滚动窗口的 `kpl-disclosure.json` 实测（打包后每版约为原始大小的 5.2%），预计每年增加约 20～30 MB；上线第一周实测。
