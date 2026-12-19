# 任务

全局顺序见总索引第 5 节。任务编号 `DSC-n`。

## DSC-1 公告采集与 `week.json`

- 允许写：`scripts/disclosures.mjs`、`scripts/disclosures.test.mjs`、`scripts/lib/disclosures/**`（`cninfo.mjs`、`hkex.mjs`、`edgar.mjs`、`rules.mjs`、`classify.mjs`）、`scripts/fixtures/disclosures/**`、`src/features/disclosures/types.ts`、`scripts/lib/dataset-specs.mjs`、`.github/workflows/finance-news.yml`（加一步）、`scripts/data-freshness-check.mjs`、`docs/data-maintenance.md`、`public/data/disclosures/week.json`、`package.json` 的 `test:scripts` 列表
- 依赖：无代码依赖（需用户先回答问题 1；披露易首次上 Actions 时手动触发核对）
- [ ] 1.1 录制三家响应作夹具（每家 ≤ 3 次请求，计入验收报告）；解析与失败注入单测
- [ ] 1.2 巨潮：先核对 `column=szse` 是否含沪市，再定查询切分；`pageSize` 30
- [ ] 1.3 披露易：全市场按日翻页；EDGAR：每日索引 + 池内公司 submissions
- [ ] 1.4 证券匹配（主数据）、分类映射（design 第 5 节）、收录规则与 700 KiB 上限
- [ ] 1.5 工作流一步、`continue-on-error`、末尾按产物日期判定；巡检一项；台账一节
- 验收：`npm run test:scripts`；本机跑一次，做 design 第 7 节数据核对 1～4

## DSC-2 公告速递页面

- 允许写：`src/features/disclosures/**`、`src/pages/Filings.tsx`、`src/pages/Filings.test.tsx`、`src/App.tsx`、`src/data/siteMap.ts`、`src/data/siteMap.test.ts`、`src/components/SectionChrome.test.tsx`、`src/utils/seo.ts`、`scripts/prepare-pages.mjs`、`src/pages/FinanceNews.tsx`（页首互链一处）
- 依赖：DSC-1 的 `types.ts`（可用夹具先做）
- [ ] 2.1 筛选、网址往返、过期与单源失败提示、外链属性
- [ ] 2.2 桌面 1440 与 390 宽实操
- 验收：`npm run typecheck`、`npm run test`、`npm run lint`、`npm run build`、`npm run build:pages`

## DSC-3 实时查询与公司详情区块

- 允许写：`server/stockLookup.mjs`、`server/stockLookup.test.mjs`、`src/features/stock-lookup/types.ts`、`src/features/stock-lookup/api.ts`、`src/features/stock-lookup/api.test.ts`、`src/features/disclosures/CompanyFilings.tsx`（新）、`src/pages/CompanyDetail.tsx`（加一个区块）
- 依赖：DSC-1（共用解析与分类）；与 CHT-2 都改 `src/features/stock-lookup/`，必须排在 CHT-2 之后
- [ ] 3.1 `kind=lookup-filings`：代码映射缓存、30 分钟共享缓存、冷却
- [ ] 3.2 区块组件与失败时的官方检索链接
- [ ] 3.3 Vercel 与 Pages 各开三地公司各一家核对
- 验收：`node --test server/stockLookup.test.mjs`（不联网）、`npm run test`、`npm run lint`

## DSC-4 研报清单（二期）

- 允许写：`server/stockLookup.mjs`（`kind=lookup-reports`）、`src/features/stock-lookup/types.ts`、`api.ts`、`src/features/disclosures/CompanyReports.tsx`、`src/pages/CompanyDetail.tsx`
- 依赖：DSC-3
- [ ] 4.1 复用 `ths-datacenter-lib.mjs` 的研报字段解析（只读引用或抽共用模块）
- [ ] 4.2 美股评级变动并入同一区块

## DSC-5 AI 摘要试点（三期，问题 3 选了 LLM 才做；另开严格模式变更）

- 范围、费用上限、防编造检查、50 条人工核对，见 design 第 6 节
