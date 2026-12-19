# 任务

全局顺序见总索引第 5 节。任务编号 `DSC-n`、`LIC-*`。

## 许可门槛（只写文档）

- 允许写：`docs/research/data-licensing-<日期>.md`、总索引第 7 节
- **LIC-CN**（与 `add-global-screener` 合并做一次）：巨潮资讯（公告检索接口、原文 PDF、检索页链接）、上交所 / 深交所 / 北交所公告列表；逐端点 × 字段写公开 Git、页面、导出、链接四种用途的结论与引文。通过前 DSC-1 的巨潮部分不开工
- **LIC-RPT**：东方财富研报列表元数据与原页链接；DSC-4 依赖它
- 港交所：条款已明确不允许（总索引第 4.4 节），不设门槛；只有取得书面许可才另开变更

## DSC-1 公告采集与 `week.json`（MVP：SEC）

- 允许写：`scripts/disclosures.mjs`、`scripts/disclosures.test.mjs`、`scripts/lib/disclosures/**`（`edgar.mjs`、`cninfo.mjs`、`rules.mjs`、`classify.mjs`、`match.mjs`）、`scripts/fixtures/disclosures/**`、`src/features/disclosures/types.ts`、`scripts/lib/dataset-specs.mjs`、`scripts/data-commit-gate.mjs` 及其测试（时间戳字段与 20 小时心跳）、`.github/workflows/finance-news.yml`（design 第 8.1 节的改动）、`scripts/data-freshness-check.mjs` 与 `scripts/data-freshness-check.test.mjs`、`docs/data-maintenance.md`、`public/data/disclosures/week.json`、`package.json` 的 `test:scripts` 列表
- 依赖：无代码依赖
- [ ] 1.1 用 1 次请求确认 SEC 头文件 `.hdr.sgml` 的格式（条目号、受理时间）；不可用则改用 `submissions`；录制夹具（每家 ≤ 3 次请求，计入验收报告）
- [ ] 1.2 SEC：重叠窗口 3 个营业日、按 accession 去重、全市场 8-K 逐份取条目号（单次上限 800）、`itemsKnown`、`complete`
- [ ] 1.3 证券匹配（`match.mjs`，供 SCR-5 只读复用）、分类映射、收录规则、700 KiB 上限与 `truncated`
- [ ] 1.4 来源状态（`enabled`、`lastSuccessAt`、`newItems` 等）；外壳 `frequency: 'intraday'`；临时文件校验通过才替换
- [ ] 1.5 工作流（design 第 8.1 节）：新闻与公告各自 `continue-on-error`，提交 `always()` + 白名单，末尾标红；巡检按 `lastSuccessAt`；提交闸门心跳；台账一节
- [ ] 1.6（`LIC-CN` 通过后）巨潮：`plate` 分区、空 `plate` 对账、按 `ceil(total ÷ 30)` 取到最后一页、按 `announcementId` 去重、后备来源编号与去重；本机 3 天与交易所官网核对
- 验收：`npm run test:scripts`；本机跑一次，做 design 第 7 节数据核对

## DSC-2 公告速递页面

- 允许写：`src/features/disclosures/**`、`src/pages/Filings.tsx`、`src/pages/Filings.test.tsx`、`src/App.tsx`、`src/data/siteMap.ts`、`src/data/siteMap.test.ts`、`src/components/SectionChrome.test.tsx`、`src/utils/seo.ts`、`scripts/prepare-pages.mjs`、`src/pages/FinanceNews.tsx`（页首互链一处）
- 依赖：DSC-1 的 `types.ts`（可用夹具先做）
- [ ] 2.1 筛选、网址往返、来源状态条（零新增 / 失败 / 未开放）、截取与不完整提示、外链属性、行旁官方检索入口
- [ ] 2.2 港股、A 股未开放说明（港股为纯文本，无链接）
- [ ] 2.3 桌面 1440 与 390 宽实操（含焦点回到触发按钮）
- 验收：`npm run typecheck`、`npm run test`、`npm run lint`、`npm run build`、`npm run build:pages`

## DSC-3 实时查询与公司详情区块

- 允许写：`server/stockLookup.mjs`、`server/stockLookup.test.mjs`、`src/features/stock-lookup/types.ts`、`src/features/stock-lookup/api.ts`、`src/features/stock-lookup/api.test.ts`、`src/features/disclosures/CompanyFilings.tsx`（新）与其测试、`src/pages/CompanyDetail.tsx`（加一个区块）
- 依赖：DSC-1（共用解析与分类）；与 CHT-2 都改 `src/features/stock-lookup/`，必须排在 CHT-2 之后
- [ ] 3.1 `kind=lookup-filings`：单个 `symbol`、固定 50 条、不透明游标、非规范网址 308、规范网址缓存 30 分钟、冷却、官方域名白名单
- [ ] 3.2 错误码 400 / 422 / 404 / 429 / 502 与 `complete: false` 的单测（不联网）
- [ ] 3.3 区块组件：各错误与不完整的不同提示；港股纯文本说明
- [ ] 3.4 Vercel 与 Pages 各开一家美股公司核对（A 股在 `LIC-CN` 通过后补）
- 验收：`node --test server/stockLookup.test.mjs`、`npm run test`、`npm run lint`

## DSC-4 研报清单（二期）

- 允许写：`server/stockLookup.mjs`（`kind=lookup-reports`）、`server/stockLookup.test.mjs`、`src/features/stock-lookup/types.ts`、`api.ts`、`src/features/disclosures/CompanyReports.tsx`、`src/pages/CompanyDetail.tsx`
- 依赖：DSC-3、LIC-RPT
- [ ] 4.1 复用 `ths-datacenter-lib.mjs` 的研报字段解析（只读引用或抽共用模块）
- [ ] 4.2 美股评级变动并入同一区块（来源同样要过门槛）

## DSC-5 AI 摘要试点（三期，用户另行决定才做；另开严格模式变更）

- 范围、费用上限、防编造检查、50 条人工核对，见 design 第 6 节
