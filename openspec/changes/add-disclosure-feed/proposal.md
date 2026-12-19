# 公告与研报：官方公告聚合（MVP 为美股 SEC），研报只做元数据和链接

模式：标准。理由：新增数据脚本、外部数据源和行情代理里的一个查询类型，新增页面并改动公司详情页，涉及数据、服务端函数、前端三层；不涉及认证、支付与迁移。用户已决定 MVP 不用付费 LLM（总索引第 6 节第 3 项）；将来若接入摘要，该部分另开变更，按严格模式处理密钥与费用上限。

状态：设计稿第 2 版（2026-12-19，任务 BW-MKT-01 返修第 1 轮），只有文档。总索引：`docs/superpowers/specs/2026-12-19-market-data-upgrade-design.md`。

需求来源（调度者转述）：对标东方财富、同花顺的全量聚合与 AI 摘要；现有财经新闻页公告和研报不全。

## Why

- `/invest/news` 只接华尔街见闻（文章、热榜、重要快讯），按规则分类、不调用 LLM，设计时已把「重要事件接原始公告」列为二期。
- 公告类数据已有不少，但分散在 A 股短线页签里：业绩预告 / 快报 / 定期报告摘要（`kpl-disclosure`）、问询函与监管措施（`kpl-abnormal`）、互动问答（`kpl-irm`）、研报评级 30 天表（`ths-datacenter`）。港股只有一次性的研究池抓取脚本；美股只有 13F 和 companyfacts，没有 8-K 等申报流。
- 公司详情页没有「最新公告」，读者要自己去巨潮、披露易、EDGAR 查。
- 研报只有 A 股近 30 天的评级列表，没有按公司看的研报清单。

## What Changes

- 新数据文件 `public/data/disclosures/week.json`：近 7 天的**重要官方公告元数据**（研究池全部 + 全市场高优先级类别），每天两次，和财经热点同一个工作流、同一次提交，但两步互不拖累（design 第 8.1 节）。外壳频率 `intraday`，每个来源记录最近成功时间，区分「零新增」与「采集失败」。
- **来源按许可分级开放**：MVP 只有 SEC EDGAR（SEC 明确允许自由使用）；巨潮等 A 股来源的条款原文本轮未找到，默认关闭，过 `LIC-CN` 门槛后再开；港交所条款不允许未经书面许可的展示与链接（包括深链），港股不收录、不链接，只给纯文本检索说明。这是总索引第 7 节列出的范围变化。
- 新页面 `/invest/filings`「公告速递」：按市场、类别、研究池 / 作者持仓、关键词筛选，只列标题、时间、类别、公司和原文链接，行旁给官方检索入口；来源状态条写明已开放 / 未开放、最近成功时间、本次新增与是否取全。
- 服务端新增查询类型 `kind=lookup-filings`（`server/stockLookup.mjs`，经 `/api/grid-market`）：单个 `symbol`、固定每页 50 条、不透明游标、规范网址缓存、官方域名白名单；公司详情页新增「最新公告」区块用它。Pages 构建本来就把接口指向 Vercel，两站都能用。
- 全市场 8-K 的条目号逐份从申报头文件取（每日索引里没有），取不到的不进全市场范围；巨潮启用后按沪、深、北显式分区并核对最后一页。
- 二期：按公司的研报清单（东方财富研报元数据），过 `LIC-RPT` 门槛才做。
- 三期：AI 摘要试点，用户另行决定才做（已决定 MVP 不用）。
- 分类全部用来源自带的官方分类映射到本站 8 类，不用 LLM。

## 不做什么

- 不存公告正文或 PDF，不镜像研报 PDF，不对研报内容做摘要或改写。
- 不做实时推送、利好利空判断、自动评级。
- 不建永久公告档案（按公司历史走实时接口）。
- 不重复已有页签的内容：业绩预告数值、问询函、互动问答仍在原页签，新页面链过去。

## Impact

- 新增：`scripts/disclosures.mjs`、`scripts/lib/disclosures/`、`public/data/disclosures/week.json`、`src/features/disclosures/`、`src/pages/Filings.tsx`。
- 修改：`.github/workflows/finance-news.yml`（加一步；新闻与公告各自失败不挡对方，提交后统一标红）、`scripts/data-commit-gate.mjs`（时间戳字段与心跳）、`server/stockLookup.mjs` 与 `src/features/stock-lookup/types.ts`、`api.ts`（新查询类型）、`src/pages/CompanyDetail.tsx`（新区块）、`src/App.tsx`、`src/data/siteMap.ts`、`src/utils/seo.ts`、`scripts/prepare-pages.mjs`、`scripts/lib/dataset-specs.mjs`、`scripts/data-freshness-check.mjs`、`docs/data-maintenance.md`。
- 部署预算：与财经热点同一次提交，不新增提交次数。
- 仓库体积：`week.json` 上限 700 KiB，滚动 7 天，每天 2 版。按同为滚动窗口的 `kpl-disclosure.json` 实测比例（打包后每版约为原始大小的 5.2%），预算区间约每年 20～30 MB（MVP 只有 SEC 时更小）；上线第一周实测 JSON / gzip 大小与 git 增量。
- 回滚：停写 → 回滚入口 → 清理生成文件 → 两站核对，见 `design.md` 第 8.3 节。
