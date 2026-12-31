# 任务

全局顺序与依赖见总索引第 5 节。同一时间只有一个写入者；每个任务完成后由不同的执行者审查，验证以命令输出为准。任务编号 `SCR-n`、`LIC-*` 在总索引里引用。

## 许可门槛（只写文档，不写代码）

每个门槛的产出：在 `docs/research/data-licensing-<日期>.md` 里为每个端点 × 字段写出公开 Git、页面、导出、链接四种用途的结论（允许 / 不允许 / 未确认）、条款原文引文、链接与读取日期。只读条款页，不调用数据接口。门槛不过的来源保持关闭，并在总索引第 7 节「需告知用户的范围变化」补一条影响说明，不停下等待。

- 允许写：`docs/research/data-licensing-<日期>.md`、总索引第 7 节
- **LIC-USQ 美股报价**：至少再查 3 家候选（交易所自有的免费延时数据、券商或数据商的免费层），找条款明确允许公开网站展示的，并写明属于「允许入库」还是「只允许页面展示」；**只有 SCR-3.4 依赖它**，SCR-1～SCR-3.3（EDGAR 财务列）独立开工
- **LIC-HK 港股**：东方财富 F10 港股报表、腾讯港股行情；SCR-5 依赖它
- **LIC-CN A 股**：东方财富 `RPT_VALUEANALYSIS_DET`、`RPT_LICO_FN_CPD`，证监会行业分类，三家交易所上市公司清单（只用于本机核对家数）；SCR-6 依赖它（与 `add-disclosure-feed` 的巨潮门槛合并做一次）

## SCR-1 契约与 SEC 共用模块

- 允许写：`src/features/screener/types.ts`、`src/features/screener/__fixtures__/`、`scripts/lib/sec-facts.mjs`（新）、`scripts/lib/sec-facts.test.mjs`、`scripts/dcf-prefill.mjs`（只改为 import）、`scripts/lib/screener/fields.mjs`、`scripts/lib/dataset-specs.mjs`、`package.json` 的 `test:scripts` 列表
- 依赖：无（SEC 许可已确认，见总索引第 4.4 节）
- [ ] 1.1 按 design 第 4.1 节写 `types.ts`、字段清单与口径冻结表（含估值列的公式，先不接数据），加「两边键名一致」测试
- [ ] 1.2 把 `dcf-prefill.mjs` 的 SEC 解析抽到 `sec-facts.mjs`；用录制响应验证 `dcf-prefill` 输出逐字节不变
- [ ] 1.3 外壳登记 `screener/us-fundamentals.json`（`asOf` = `edgarCutoff`）
- 验收：`npm run test:scripts`、`npm run typecheck`、`npm run lint`

## SCR-2 美股财报管线（EDGAR 增量、水位、冷启动）

- 允许写：`scripts/screener-us.mjs`、`scripts/screener-us.test.mjs`、`scripts/lib/screener/**`（含 `share-classes.json`）、`scripts/fixtures/screener/**`、`scripts/fetch-sec-tickers.mjs`、`data-raw/sec-tickers/`、`public/data/screener/us-fundamentals.json`、`public/data/screener/us-securities.json`、`data-raw/screener-us/edgar-state.json`、`docs/research/screener-us-check-<日期>.md`（原件核对报告）
- 依赖：SCR-1
- [ ] 2.1 股票池：交易所取值分布写进核对报告；封面 dei 标签分类证券类别；发行人与证券分开；标 `SHELL`、`CLASS_UNKNOWN`
- [ ] 2.2 EDGAR 增量（design 第 3.2 节）：索引落地判定、连续水位、状态文件（逐 accession 状态、每日一次重试、`no-facts` 终态、512 KB 上限）、5 个营业日重叠窗口、先匹配后取数、`/A`、429 退避与 403 停止、失败不写任何文件
- [ ] 2.3 冷启动：批量 `companyfacts.zip` / `submissions.zip`（磁盘 ≥ 6 GB、单文件 15 分钟、重试 2 次、作业 60 分钟）+ 补齐快照到水位的缺口；失败退回分批（每批 1,000 个 CIK，中间结果存 Actions 缓存，进度存状态文件，缓存丢失重来）
- [ ] 2.4 口径冻结表全部指标；事实匹配（瞬时 / 期间、同科目同单位、单季 / 半年 / 九个月 / 年度、YTD 起点对齐、同日排序）；52 / 53 周、10-KT；`us-securities.json` 逐类别结构与比例来源表（带 accession 号）
- [ ] 2.5 design 第 5 节固定夹具全部入单测（含第二、第三财季、IFRS 半年报、同日修订、多类股与 ADS 结构）；第 5 节第 5 条的 EDGAR 增量用例（同日重跑、换运行器、合法前进、索引未齐、中间缺口、冷启动中断）
- [ ] 2.6 本机首跑（`SEC_USER_AGENT` 由用户在本机设置，代码不写联系方式），做原件核对，写核对报告；实测 JSON / gzip 大小与冷启动耗时，写进核对报告
- 验收：`npm run test:scripts`；核对报告列出覆盖率、夹具结论、差异原因

### BW-MKT-03 遗留（2026-12-20 登记）

来源：bw-check 第 4 轮复审（快照 011b24f7，HEAD d2f5820a8），结论为 fail；核对报告指 `docs/research/screener-us-check-2026-12-19.md`。

- [x] 2.7 **营收冲突可能绕开 `REVENUE_UNVERIFIED` 标记**（`scripts/lib/screener/facts.mjs` `totalStatus`）
  - 路径一：弱勾稽命中被提升为证据。复现输入：年报 `Revenues` 1,000，合同收入 1,200，毛利 600，成本 400，无强证据。结果发布了 TTM/FY0 1,000，同比 +5.26%，旗标为 0。
  - 路径二：总额科目分量凑不齐时，后备科目被直接标为 plain。复现输入：最近半年两个总额候选为 400 和 550，都缺年度分量。结果用 `IncludingAssessedTax` 发布 TTM 1,200，同比 +9.09%，旗标为 0。
  - 修法：把冲突、弱勾稽的排除结果、是否独立确认分开记录；选后备科目时带上该期的冲突状态；补两个发布级回归（即上面两组输入）。
  - 本轮营收数值有变化的行均已置位；现有快照未确认这两条漏标路径。另有 12 家只有增长率留空，未置位（CANG CAPS FATN GVH LUNR OPCH OTTR PRE SE VICR XTIA YDKG）。
  - 验收门槛：启用美股选股器的增量发布（Actions 定时任务）之前必须修复；用上面两组复现输入做发布级回归，并经复审通过。2026-12-31 两条发布级回归已过：路径一发布 1,200 并置位，路径二后备科目带上该期冲突并置位；NetApp 式弱否决仍不置位。
- [x] 2.8 营收列显示「口径待核」，支持按 `REVENUE_UNVERIFIED` 筛选或排除，并验证标记能跟随营收相关的衍生指标。
  - 归属 SCR-3；允许写的路径限 `src/features/screener/**` 及其测试。
- [x] 2.9 **【P1，财务库批次】** 核实核对报告第 16.4、16.5 节中取最大值偏大的 31 家，优先核实 AD 和 TIPT，补同报告、同范围的原件证据和回归。
  - 2027-01-01 对照最新申报：AD 当前 TTM 220,281,000、FY0 162,961,000 已等于 10-Q / 10-K 持续经营总收入（162,961 + 159,952 − 102,632）；TIPT 当前 TTM 3,000、FY0 488,000 已等于持续经营口径（488,000 + 0 − 485,000）。仍错的是 FY1：AD 取到旧合同收入 3,667,000,000，重述后的 2024 年经营收入是 102,933,000；TIPT 取到旧合同收入 341,469,000，重述后的 2024 年持续经营收入是 1,520,000。旧科目只留在出售业务前的年报里。同规则重算后，31 家里只有 AD、TIPT、FGC 的 FY1 变化；FGC 的 2026 年 10-K 把 2024 年总收入重述为 779 千美元。2027-01-01 已用 `--refetch-ciks 0000821130,0001393726,0001591890` 重算：AD FY1 102,933,000、FY2 100,469,000；TIPT FY1 1,520,000、FY2 2,118,000；FGC FY1 779,000。同一份年报里合同收入仍大于总营收的，继续取最大值并保留口径待核。
- [x] 2.10 封面 404 的独立补取，归 SCR-3（核对报告第 12 节已有记录）。
  - 2027-01-01：封面 404 写入 `coverPending`，之后每个 UTC 日即使没有新申报也重取；封面恢复后更新证券结构。旧状态没有该名单时，先按 `CLASS_UNKNOWN` / `ADR_RATIO_MISSING` 列入。`companyfacts` 暂缺时不把发行人从 `coverPending` 去掉。仍在名单里的发行人即使后来出现 DEI 股数也要取回封面。当天封面取数只留当前 UTC 日并压缩落盘。口径版本写入 `rulesVersion`，缺失或变化时无新申报的旧行也整库重算；重算时上游暂缺的记入 `rulesPending`。

## SCR-3 美股工作流（EDGAR 作业；行情作业在 LIC-USQ 通过后追加）

- 允许写：`.github/workflows/screener-us.yml`、`scripts/data-commit-gate.mjs` 及其测试（加入工作流名单）、`scripts/data-freshness-check.mjs` 与 `scripts/data-freshness-check.test.mjs`、`scripts/lib/workflow-outputs.mjs`（如需）、`vercel.json`（`crons` 加两档）、`server/functions/cron-dispatch.js` 与 `server/functions/cron-dispatch.test.mjs`（白名单加一项）、`docs/data-maintenance.md`、`public/data/screener/**`；行情部分另加 `scripts/screener-us-quotes.mjs` 及其测试
- 依赖：SCR-2；只有 3.4 另依赖 LIC-USQ
- [ ] 3.1 工作流：`concurrency: screener-us`（不取消排队）；临时文件校验通过才替换；失败保留上一版并标红；提交白名单只含 `public/data/screener/` 下本作业的文件；有提交时 `gh workflow run pages.yml --ref main`
- [ ] 3.2 排程：GitHub 排程 UTC 09:00 + 13:00 兜底（兜底按水位是否落后决定是否执行，不看主跑结论）；Vercel Cron 经 `cron-dispatch` 准点派发；接时间戳闸门；提交白名单含状态文件
- [ ] 3.3 巡检加一项（按 `edgarCutoff` 与营业日判断）；`data-maintenance.md` 补「全市场选股」一节、部署预算表一行、实测体积与 CI 耗时
- [ ] 3.4（LIC-USQ 通过后）**放行前检查**：`us-securities.json` 与 `metrics.ts` 的逐类别市值规则已有第 5 节夹具单测且通过，否则不开工。允许入库时：先在 Actions 上连续 3 个交易日规模试跑不提交，记录新鲜覆盖率；≥ 95% 才发布，否则保留上一版；逐证券报价币种与拆股系数；行情作业单独提交。只允许页面展示时：改为当前页实时取价（服务端查询类型另列），不生成行情文件，按第 5 节第 6 条单独验收
- 验收：`npm run test:scripts`、`node --test server/functions/cron-dispatch.test.mjs`；手动触发一次工作流，核对产物截止日与提交数

## SCR-4 选股器页面

- 允许写：`src/features/screener/**`、`src/pages/Screener.tsx`、`src/pages/Screener.test.tsx`、`src/App.tsx`、`src/data/siteMap.ts`、`src/data/siteMap.test.ts`、`src/components/SectionChrome.test.tsx`、`src/utils/seo.ts`、`scripts/prepare-pages.mjs`、`src/features/fundamental-quant/` 页首互链一处
- 依赖：SCR-1（可用夹具先做，不必等 SCR-3）
- [ ] 4.1 `metrics.ts`：MVP 比率与估值列公式（估值列由许可开关控制，默认关），`issuerMarketCap` 按 design 第 4.1 节规则 1～6，单测覆盖多类股含未上市类别、ADS 去重、类别币种不同、比例缺失、拆股未知、亏损、负权益、过期
- [ ] 4.2 条件解析与网址往返（`f`、`sort`、`cols`、`cmp`、`page`；未开放列的条件忽略并提示）及单测
- [ ] 4.3 结果表、选列、分页；比较视图；CSV 跨页导出、来源与截止日、防公式注入、500 行截取提示（港股、A 股）
- [ ] 4.4 路由、导航、SEO、Pages 静态入口
- [ ] 4.5 桌面 1440 与 390 宽实操验收（design 第 5 节，含焦点回到触发按钮），截图人工看
- 验收：`npm run typecheck`、`npm run test`（全量）、`npm run lint`、`npm run build`、`npm run build:pages`

## SCR-5 港股（V2，有限覆盖）

- 允许写：`scripts/screener-hk.mjs`、`scripts/lib/screener/hk-*.mjs`、测试与夹具、`public/data/screener/hk-*.json`、`.github/workflows/screener-hk.yml`、`scripts/data-commit-gate.mjs`、`scripts/data-freshness-check.mjs`、`src/features/screener/`（市场切换、报告币种与「有限覆盖」提示）
- 依赖：SCR-4、LIC-HK、**DSC-1**（共用 DSC-1 建立的证券匹配与港股代码规范化模块 `scripts/lib/disclosures/match.mjs`，只读引用）
- [ ] 5.1 股票池：港股通 + 恒生综合成分（来源随 LIC-HK 确定，不用港交所网站数据）；东财 F10 财报；报价源随 LIC-HK 确定
- [ ] 5.2 增量：按 F10 的最新报告期与公告日判断是否重取（不依赖披露易）
- [ ] 5.3 随机 20 家与披露易年报 / 中期报告、公司投资者关系页原件核对（本机阅读，只记差异结论）
- [ ] 5.4 工作流同 SCR-3 的要求（并发组 `screener-hk`、失败保留上一版、提交白名单、派发 Pages）

## SCR-6 A 股（V3）

- 允许写：`scripts/screener-cn.mjs`、`scripts/lib/screener/cn-*.mjs`、测试与夹具、`public/data/screener/cn-fundamentals.json`、`public/data/screener/cn-quotes.json`、`scripts/lib/screener/cn-listing-baseline.json`、`.github/workflows/screener-cn.yml`、`scripts/data-commit-gate.mjs`、`scripts/data-freshness-check.mjs`、`src/features/screener/`
- 依赖：SCR-4、LIC-CN
- [ ] 6.1 按 design 第 2.3 节：估值快照整日一次取全（直接 import `scripts/kpl-disclosure-lib.mjs:97` 的现成导出 `parseSnapshot`，不改该文件）；财报最近 5 个报告期不加条件逐期取全；交易日、公告日、报告期口径
- [ ] 6.2 覆盖门槛：分母取估值快照计数与基线计数的较大者；快照家数 < 基线 99% 判快照不完整；沪、深、北分别 ≥ 97%，不达标保留上一版；本机用三家交易所官网独立清单逐码比对漏抓并写基线文件
- [ ] 6.3 与 `screen-cn.json` 重叠字段（市值、PE、PB）抽 30 只交叉核对
- [ ] 6.4 不读、不改 `data-raw/kpl-disclosure/days/`；`kpl-disclosure` 现有测试全过

## SCR-7 财务历史分片（V4）

- 允许写：`scripts/lib/screener/history-*.mjs`、`public/data/screener/history/<市场>/<分片>.json`、`src/features/screener/`
- 依赖：SCR-2、SCR-5、SCR-6，以及 design 第 3.4 节实测体积在预算内
- [ ] 7.1 先在临时分支上量一周体积，再决定分片粒度（按公司或按主键哈希 256 片）与保留年限
