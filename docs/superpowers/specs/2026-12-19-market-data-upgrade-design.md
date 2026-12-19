# 市场数据三项升级：方案总索引（2026-12-19）

> 状态：**设计稿第 2 版（返修第 1 轮）**。第 6 节的用户决定已写入；第 7 节列出「需告知用户的范围变化」，不等待答复，按本方案继续。任务 BW-MKT-01，作者 Claude，调度 bw-lead。只写了文档，没有改代码、没有安装依赖、没有构建或部署。

## 0. 一页结论

| 维度 | 现状（盘点后） | MVP | 主数据源与许可 | 新依赖 | 规范 |
|---|---|---|---|---|---|
| 全市场选股与财务库 | A 股有月更的因子选股器；美股、港股只有研究池（证券主数据 1,686 只股票） | 美股约 6,000 家发行人的**SEC 财务列**选股器：条件组合、选列排序、5 家比较、CSV 跨页导出、网址可分享。**估值倍数列默认关闭**（没有找到许可允许再展示的免费报价源） | SEC companyfacts + EDGAR 每日索引（SEC 明确允许自由使用）；港股、A 股、美股行情都要先过许可门槛 | 无 | `openspec/changes/add-global-screener/` |
| 图表与技术分析 | 已引入 lightweight-charts 5.2.1，美股数据中心工作台已有 9 个周期、均线、MACD、成交量、价位成交量、新闻打点；4 个图表组件、4 份指标公式各自为政 | 指标库（每个指标的初值、预热、无量处理、基准逐项定义；EMA / MACD 保持工作台现有口径，RSI / BOLL / KDJ 与技术选股同一输入逐值一致）+ 指标面板、读数栏、对数坐标、叠加比较、网址状态 + `/invest/chart` + 公司详情紧凑模式。网格、ETF 计划图在独立任务 CHT-6 再迁 | 现有行情接口，不变 | 无 | `openspec/changes/upgrade-chart-workbench/` |
| 资讯、公告、研报 | 见闻新闻一周页；公告类数据分散在 A 股短线页签；港股、美股没有公告流；研报只有 A 股 30 天评级表 | `/invest/filings` + 公司详情「最新公告」：**MVP 只有美股 SEC 申报**；A 股（巨潮）过许可门槛后开放；港股不收录、不链接（港交所条款不允许） | SEC EDGAR（允许）；巨潮（未确认）；披露易（不允许） | 无 | `openspec/changes/add-disclosure-feed/` |

**AI 摘要**：已决定 MVP 不调用 LLM，用来源自带的官方分类和已有结构化数据给出要点。

**顺序**：图表 → 美股选股器（SEC 列）→ 公告（SEC）→ 许可门槛 → 按门槛结论开放的 A 股公告、港股 / A 股选股、美股估值列、研报 → 画线、CHT-6。

## 1. 为什么走 OpenSpec，为什么分三个变更

按 `.agents/skills/fullstack-workflow/references/modes.md` 的判定规则：三项都涉及两层以上（数据脚本 + 前端，公告还有服务端函数）并新增外部数据源，判为**标准模式**，规范落在 `openspec/changes/`。三项的数据源、上线节奏、回滚面互不相同，各开一个变更，各自归档；本页只放跨变更的内容：现状纠偏、证据、共通约束、许可矩阵、全局顺序、用户决定、范围变化。

每个变更含 `proposal.md`、`design.md`（现状盘点、数据源与许可、分期与体积、契约、验收、风险与回滚）、`specs/<能力>/spec.md`（带场景的需求）、`tasks.md`（任务、允许写路径、依赖）。

## 2. 方法与证据

**读过的**：`AGENTS.md`、`CLAUDE.md`、`.dev-team/PROJECT.md`、`docs/data-maintenance.md`、`docs/TODO-投资工具优化.md`、`docs/superpowers/specs/2026-12-18-finance-news-design.md`；代码 `src/features/fundamental-quant/`、`src/features/stock-lookup/`（含 `chart/indicators.ts`、`chart/settings.ts`）、`src/features/company-chart/`、`src/features/grid-trading/`、`src/features/finance-news/`、`src/features/us-data-center/`、`src/pages/CompanyDetail.tsx`、`src/data/siteMap.ts`、`src/App.tsx`、`server/stockLookup.mjs`、`server/market.mjs`、`server/functions/cron-dispatch.js`、`api/grid-market.js`、`vercel.json`、`.github/workflows/finance-news.yml`、`scripts/dcf-prefill.mjs`、`scripts/finance-news.mjs`、`scripts/kpl-disclosure.mjs`、`scripts/kpl-disclosure-lib.mjs`、`scripts/kpl-abnormal-lib.mjs`、`scripts/ths-datacenter*.mjs`、`scripts/ths-screener-lib.mjs`、`scripts/lib/dataset-envelope.mjs`、`scripts/lib/dataset-specs.mjs`、`scripts/fetch-hk-research-2026-10-07.py`、`research-py/factorlab/sources/{sec,hk_fin,cn_disclose}.py`。

**第 0 轮外部请求：5 次，全部 HTTP 200**（原始响应在本机 `/tmp/bwprobe.lCDc/`，未进仓库）：

| # | 请求 | 结果 | 用途 |
|---|---|---|---|
| 1 | GET `data.sec.gov/api/xbrl/frames/us-gaap/Revenues/USD/CY2025.json` | 348,575 字节，2,275 家 | 发现科目分散、按季拼不出 TTM，改用 companyfacts 推导 |
| 2 | POST `www.cninfo.com.cn/new/hisAnnouncement/query`（2026-12-18，`column=szse`，每页 30，空 `plate`） | 共 1,323 条、44 页 | 估算请求量；复核者进一步实测见 `add-disclosure-feed/design.md` 第 3.3 节 |
| 3 | GET `www1.hkexnews.hk/search/titleSearchServlet.do`（2026-12-18 全市场，`rowRange=100`） | `recordCnt` 791 | 确认可按日检索（许可结论见第 4.4 节：不允许） |
| 4 | HEAD `www.sec.gov/Archives/edgar/daily-index/xbrl/companyfacts.zip` | 1,432,481,847 字节 | 冷启动批量文件规模 |
| 5 | HEAD `www.sec.gov/files/dera/data/financial-statement-data-sets/2025q3.zip` | 127,842,298 字节 | 结论：MVP 不用 |

**第 1 轮（返修）外部请求：9 次**（上限 10；原始响应在本机 `/tmp/bwprobe2/`，未进仓库；User-Agent 为通用说明，不含任何个人信息）：

| # | 请求 | 结果 | 结论 |
|---|---|---|---|
| 1 | GET `www.sec.gov/about/webmaster-frequently-asked-questions`（浏览器式 UA） | 403 | SEC 要求声明 UA |
| 2 | 同上（声明式 UA） | 200，96,208 字节 | 「All Government-created content on sec.gov and EDGAR public filing content are free to access and reuse.」；「our current maximum access rate is 10 requests per second」；申报「often available on sec.gov within 1-3 minutes」 |
| 3 | GET 披露易检索免责声明 `www2.hkexnews.hk/-/media/HKEXnews/Homepage/Listed-Company-Publications/Search-Guide/SearchDisclaimer_e.pdf` | 200，32,906 字节 | 「Reproduction, distribution, use and/or linking without consent from the relevant parties is not permitted.」 |
| 4 | GET `www2.hkexnews.hk/Global/Exchange/Hyperlink-Policy?sc_lang=en` | 404 | 免责声明引用的链接政策页不在该域名 |
| 5 | GET `www.hkex.com.hk/Global/Exchange/Hyperlink-Policy?sc_lang=en` | 200，跳转到使用条款页，382,472 字节 | 「You may not frame, link or deep-link this Website to any other website without HKEX's prior written consent.」；未经书面许可不得向第三方「distribute, display, copy … or otherwise make available」网站信息 |
| 6 | GET `legal.yahoo.com/xw/en/yahoo/terms/otos/index.html` | 200，172,977 字节 | 禁止「access or collect data … using any automated means … for any purpose without our express, prior permission」；禁止用其数据「create any database, archive … data feed」 |
| 7 | GET `www.alphavantage.co/terms_of_service/` | 200（PDF） | 只授权「personal, non-commercial use」；向用户以外的人提供信息即属商业使用 |
| 8 | GET `www.tiingo.com/about/terms` | 404 | 未读到条款，按未确认处理 |
| 9 | 网页搜索「巨潮资讯网 法律声明 转载」 | 无巨潮版权或转载声明原文 | 巨潮许可记为未确认 |

**本机测量（不联网）**：

- 图表库体积：主检出 2026-12-19 13:02 的构建产物中 `lightweight-charts.production-*.js` 199,280 B / gzip 63,854 B，`ChartWorkbench-*.js` 28,158 B / gzip 10,692 B。
- 仓库：打包约 471 MB（`git count-objects -vH`），另有松散对象约 81 MB。
- 数据文件打包后每版增量（`git cat-file --batch-check='%(objectsize:disk)'`）：`cn.json` 2.2%、`us-market-data.json` 1.5%、`kpl-disclosure.json` 5.2%。
- 指标逐值用例：按 `indicators.ts` 与 `ths-screener-lib.mjs` 的源码在本机手算，写进图表 design 第 4.1 节。

## 3. 对任务描述的纠偏

1. **图表不是「只有日 K 和 MACD」**：最完整的工作台在美股数据中心「个股」页签，已经用 lightweight-charts 做到 9 个周期、6 条均线、MACD、成交量、价位成交量、新闻打点。真正的缺口是分散、入口深、缺常用指标与画线。
2. **GitHub Pages 也能用实时接口**：`build:pages` 把 `VITE_API_BASE` 指向 Vercel 生产地址。
3. **A 股选股器的数据是月更、本机生成的**；`kpl-disclosure` 虽然每天抓全市场估值与业绩报表，但**落盘的只是 ST、低价、小市值子集**，财报也是按条件过滤后拉取的，不能直接复用为通用选股数据（选股 design 第 1、2.3 节）。
4. **仓库是公开的**（`gh repo view`：PUBLIC），这排除了 TradingView Advanced Charts，也让「写进 Git」本身就是公开再分发，许可要按四种用途分开判断。

## 4. 共通约束

### 4.1 架构

- 只用静态 JSON + GitHub Actions + 现有 Vercel 函数（`/api/grid-market` 一个入口按 `kind` 分派）。不加数据库、不加新的云服务、不调用付费服务。
- 新数据文件一律用统一外壳（`writeDatasetFile()`）；`frequency` 只能取 `intraday / daily / weekly / monthly / quarterly / irregular / static`（`scripts/lib/dataset-envelope.mjs`）；前端用 `loadDataset` + `PageDataFreshness`；巡检 `scripts/data-freshness-check.mjs` 加对应条目。
- 新脚本的 HTTP 一律用 `scripts/lib/http.mjs`；单测注入 `fetchImpl`，不联网；读 `public/data` 实时数据的测试不写死条数与日期。
- 页面约定：新 `.tsx` 不写 `style={{}}`；断点只用 `src/styles/breakpoints.ts`；不用省略号截断日期、公司名、数值；点击目标触屏 ≥ 44 px；底部弹层关闭后焦点回到触发按钮；新增导航后跑全量测试；推送前跑 `npm run lint`。

### 4.2 部署预算与工作流约定

- Vercel Hobby 每天 100 次部署，生产跟 `deploy` 分支，纯数据提交 60 分钟节流后才快进。
- 每个数据作业每天至多一次提交，接入 `data-commit-gate.mjs`。公告与财经热点同一次提交。图表无数据。
- **新工作流都要写明**：`concurrency` 组（不取消排队）；生成脚本先写临时文件、校验通过才替换，失败时保留上一版好的文件并以非 0 退出；提交只 `git add` 白名单路径；有提交时 `gh workflow run pages.yml --ref main` 派发 Pages。需要准点时经 `server/functions/cron-dispatch.js` 白名单 + `vercel.json` 的 `crons`。
- 开发期每个变更攒成一到两次推送。

### 4.3 仓库体积（预算区间，先实测）

**35～70 MB / 年**（选股器约 15～40 MB，公告约 20～30 MB）是按同类文件打包增量比例推出的**预算区间**，不是测量值。各变更在首跑与上线第一周按同一顺序实测：JSON 原始与 gzip 大小 → 连续 5 个版本提交并 `git gc` 后的实际增量 → Actions 每次耗时（含冷启动）→ 冷启动覆盖率，写进 `docs/data-maintenance.md`。超预算时先缩短历史保留或改分发方式（分片），最后才降频；行情若降为周更，同步改页面「每日更新」承诺和「落后 3 个交易日置灰」阈值。

### 4.4 数据许可矩阵（2026-12-19，按「个人、非商业的公开站」判断）

四种用途：**公开 Git**（写进本公开仓库）、**页面**（本站展示）、**导出**（CSV）、**链接**（指向来源的超链接）。只有读到条款原文的才写「允许 / 不允许」；其余为「未确认」，按不允许处理、默认关闭。

| 来源与端点 | 公开 Git | 页面 | 导出 | 链接 | 证据（第 2 节请求号） | 本方案用法 |
|---|---|---|---|---|---|---|
| SEC：代码表、companyfacts、submissions、每日索引、申报原件与头文件、批量文件 | 允许 | 允许 | 允许 | 允许 | 第 1 轮 #2 | 选股 MVP、公告 MVP；≤ 10 次/秒（本方案 5 次/秒）、声明 UA |
| Yahoo 行情 | 不允许 | 不允许 | 不允许 | 允许（普通链接，条款未禁止） | 第 1 轮 #6 | 不作为选股器行情源，也不做「页面实时取」过渡 |
| Alpha Vantage 免费层 | 不允许 | 不允许 | 不允许 | — | 第 1 轮 #7 | 不用 |
| Tiingo、Nasdaq、东方财富美股行情 | 未确认 | 未确认 | 未确认 | 未确认 | 第 1 轮 #8；其余未读 | `LIC-USQ` 门槛 |
| 港交所网站与披露易（含股票清单、公告标题与原文） | 不允许 | 不允许 | 不允许 | 不允许（含深链） | 第 1 轮 #3、#5 | 不收录、不链接；需书面许可才另开变更 |
| 东方财富 F10 港股、腾讯港股行情 | 未确认 | 未确认 | 未确认 | 未确认 | 未读 | `LIC-HK` 门槛 |
| 巨潮资讯公告、上交所 / 深交所 / 北交所公告列表 | 未确认 | 未确认 | 未确认 | 未确认 | 第 1 轮 #9 未找到 | `LIC-CN` 门槛；通过前 A 股公告关闭 |
| 东方财富 A 股报表（`RPT_VALUEANALYSIS_DET`、`RPT_LICO_FN_CPD`） | 未确认 | 未确认 | 未确认 | 未确认 | 未读 | `LIC-CN` 门槛 |
| 东方财富研报列表 | 未确认 | 未确认 | 未确认 | 未确认 | 未读 | `LIC-RPT` 门槛 |
| GICS、HSICS、卖方研报正文 | 不允许 | 不允许 | 不允许 | — | 授权产品 | 不用 |

**许可门槛**：每个采集任务开工前，由实现者读条款原文，把「端点 × 字段 × 四种用途」的结论、引文、链接与读取日期写进 `docs/research/data-licensing-<日期>.md`（门槛任务只写文档，不调数据接口）。门槛不过的来源不进代码，并在第 7 节补一条范围变化，不停下等待。

注：现有页面已经在用 Yahoo、东方财富、腾讯、港交所等来源，许可同样没有逐条核对。本方案不扩大它们的使用；现有页面是否整改不在本任务范围，见第 8 节。

### 4.5 回滚写法

三个变更的回滚都按同一顺序写：**停写**（停用或删除写数据的工作流步骤，移除准点派发）→ **回滚兼容入口**（路由、导航、区块、查询类型，含导航顺序测试）→ **清理生成文件**（`public/data/...` 与外壳、巡检登记）→ **两站核对**（`git ls-remote origin main deploy` 两个 SHA 相同后，用 Playwright 按页面内容核对 Pages 与 Vercel；Vercel 对缺失路径也返回 200）。

## 5. 开发顺序与任务拆分

同一时间只有一个写入者，按下表串行（`LIC-*` 只写文档，可以穿插在任何位置，但必须在依赖它的任务之前完成）。每个任务完成后由不同的执行者审查，测试以命令输出为准。

| 序 | 任务 | 内容 | 依赖 | 推送批次 |
|---|---|---|---|---|
| 1 | CHT-1 | 抽出指标库，行为不变，逐值用例 | — | 一 |
| 2 | CHT-2 | 工作台升级 + 紧凑模式 | 1 | 一 |
| 3 | CHT-3 | `/invest/chart` 与公司详情接入 | 2 | 一 |
| 4 | SCR-1 | 选股器契约、口径冻结、SEC 共用模块 | — | 二 |
| 5 | SCR-2 | 美股财报管线（EDGAR 水位、冷启动、夹具、原件核对） | 4 | 二 |
| 6 | SCR-3 | `screener-us.yml`（EDGAR 作业）、`cron-dispatch`、`vercel.json` | 5 | 二 |
| 7 | SCR-4 | 选股器页面（SEC 列；估值列由开关控制，默认关） | 4（排在 6 之后） | 二 |
| 8 | DSC-1 | 公告采集（SEC）与 `week.json`、`finance-news.yml` 一步 | — | 三 |
| 9 | DSC-2 | 公告速递页 | 8 | 三 |
| 10 | DSC-3 | `lookup-filings` 与公司详情区块（与 CHT-2 同改 `stock-lookup/`，在其后） | 2、8 | 三 |
| 11 | LIC-CN | 巨潮、交易所、东方财富 A 股报表许可 | — | 文档 |
| 12 | LIC-USQ | 美股报价来源许可 | — | 文档 |
| 13 | LIC-HK | 东方财富 F10 港股、腾讯港股许可 | — | 文档 |
| 14 | LIC-RPT | 东方财富研报元数据许可 | — | 文档 |
| 15 | DSC-1.6 | 巨潮公告（A 股） | 8、11 通过 | 四 |
| 16 | SCR-3.4 | 美股行情与估值列（先 Actions 规模试跑） | 6、7、12 通过 | 四 |
| 17 | SCR-5 | 港股选股（有限覆盖） | 7、**8（DSC-1 的证券匹配模块）**、13 通过 | 四 |
| 18 | SCR-6 | A 股选股（独立取数，不读 `kpl` 子集存档） | 7、11 通过 | 四 |
| 19 | CHT-4 | 画线工具 | 3 | 五 |
| 20 | CHT-6 | EMA / MACD 统一 + 网格、ETF 计划图迁移（用户可见变化） | 3（上线稳定一周后） | 五 |
| 21 | DSC-4 | 研报清单 | 10、14 通过 | 五 |
| 22 | SCR-7 | 财务历史分片 | 17、18，实测体积在预算内 | 视实测 |
| 23 | CHT-5 | 多图、分钟线、模板 | 19 | 视需要 |
| — | DSC-5 | AI 摘要试点（另开严格模式变更） | 10，用户另行决定 | — |

改同一批共享文件（`src/App.tsx`、`src/data/siteMap.ts`、`src/utils/seo.ts`、`scripts/prepare-pages.mjs`）的是 CHT-3、SCR-4、DSC-2；改 `scripts/data-commit-gate.mjs`、`scripts/data-freshness-check.mjs` 的是 SCR-3、DSC-1、SCR-5、SCR-6，均已按串行排开。

## 6. 用户决定（已决定）

用户已确认：站点暂时是个人、非商业的公开站；其余 9 项都按推荐选项；技术口径与来源筛选由团队自行决定，不再逐项询问。只有「在已选范围内找不到允许再展示的来源、导致覆盖承诺或预算必须改变」时，列入第 7 节，写清影响，不停下等待。

1. **站点定位**：已决定 A——暂时是个人、非商业的公开站。许可按此定位判断（第 4.4 节）。
2. **npm 依赖**：已决定 A——不新增，图表继续用 lightweight-charts，指标与画线自建。
3. **付费 LLM 摘要**：已决定 A——MVP 不用；上线一个月后再看。
4. **研报**：已决定 A——只做元数据和原页链接；另受 `LIC-RPT` 门槛约束。
5. **仓库体积**：已决定 A——接受每年约 35～70 MB 的预算区间；先实测，超预算先缩历史或改分片（第 4.3 节）。
6. **港股财报来源**：已决定 A——东方财富 F10，范围港股通 + 恒生综合成分约 600 家，标「有限覆盖」；另受 `LIC-HK` 门槛约束，巨潮港股数据服务从后备中删除。
7. **选股器先做哪个市场**：已决定 A——美股。
8. **导出限制**：已决定 A——美股 SEC 列不限行数；港股、A 股只在许可允许导出时提供，最多 500 行并署名来源。
9. **独立图表页**：已决定 A——新增 `/invest/chart` 并放进导航。
10. **开发顺序**：已决定 A——图表 → 美股选股器 → 公告。

## 7. 需告知用户的范围变化

以下变化来自「在已选范围内找不到允许再展示的来源」，按授权直接调整方案、继续推进，这里写清影响：

1. **美股选股器暂无市值与估值倍数**。原承诺：Finviz 式的市值、PE、PS、PB、EV/EBIT、股息率筛选。原因：本轮读到条款的免费报价源（Yahoo、Alpha Vantage）都不允许公开再展示，其余候选条款未确认。影响：MVP 只能按营收、利润、增长、利润率、ROE 等 SEC 财务指标和年报封面「公众流通市值」（年度、非实时）筛选；估值列的口径与单测先做好、开关默认关。恢复办法：`LIC-USQ` 找到许可允许的来源，或用户另行决定购买有展示授权的数据（会新增费用，需用户同意）。
2. **港股公告不收录、不链接**。原承诺：三地官方公告聚合。原因：港交所条款不允许未经书面许可的展示、再分发和链接（含深链）。影响：`/invest/filings` 与公司详情没有港股公告，只有一句纯文本「港股公告请在港交所披露易网站检索」。恢复办法：取得港交所书面许可后另开变更。
3. **A 股公告待许可确认**。原因：本轮没找到巨潮的版权或转载声明原文。影响：公告 MVP 只有美股 SEC 申报；`LIC-CN` 通过后再开放 A 股；若不通过，A 股公告不进聚合页（`kpl-abnormal` 等现有页签不受本方案影响）。
4. **港股、A 股选股器视门槛而定**。港股即使开放也只是约 600 家的「有限覆盖」；`LIC-HK`、`LIC-CN` 不通过则对应市场不上线（`/invest/fundamental-quant` 不受影响）。
5. **研报清单视门槛而定**：`LIC-RPT` 不通过则不做。
6. **美股申报滞后约一天**：SEC 每日索引在纽约时间约 22:00 才生成，聚合页的 SEC 条目按索引更新，页面提供 EDGAR 检索入口查看当天申报。
7. **预算**：暂不变；以实测为准。若将来行情只能周更，会同步改「每日更新」承诺与过期阈值，届时补记在此。

## 8. 最不确定的三点

1. **8-K 头文件与 companyfacts 的时效**：全市场 8-K 条目号依赖申报头文件，格式在 DSC-1 第一步用 1 次请求确认；companyfacts 在申报后多久反映新数据没有官方承诺，靠 `pending` 重试兜底。
2. **美股封面多类股与 ADS 比例的可得性**：多类股按类别的股本和 ADS 比例要从申报原件的封面标签或正文取，部分发行人标注不全；MVP 不展示估值列，影响面有限，但「股本」列会有一部分标「多类股」或为空。覆盖率在 SCR-2 首跑后才知道。
3. **现有页面的来源许可**：Yahoo、东方财富、腾讯、港交所数据已在现有页面大量使用，条款同样没核对；本方案不扩大使用，但同一份许可记录写出来后，现有页面的合规差距会变得明确，是否整改需要另立任务。

## 9. 暂不做

- 实时行情推送、盘中选股、价格提醒、交易下单。
- 新闻全文库、永久公告档案、情绪打分、利好利空判断、自动荐股。
- 付费数据（Wind、Choice、慧博等）与付费 API。
- 改动 `/invest/fundamental-quant` 的契约与因子研究流程；改动 `kpl-disclosure` 的存档结构。

## 10. 返修记录（第 1 轮）

| 复核阻断项 | 修改位置 |
|---|---|
| 1 图表指标口径 | 图表 `design.md` 第 3 节（MVP 接入范围、CHT-6）、第 4.1 节（逐项口径表、逐值用例、同输入才一致）、第 4.2 节（旧设置兼容用例）、第 4.3 节（休市、基准、对数与比较）、第 4.4 节（紧凑模式归 CHT-2）、第 6 节；`specs/stock-chart/spec.md` 第一条需求改为分阶段接入；`tasks.md` CHT-1～CHT-3、新增 CHT-6 |
| 2 数据许可 | 本页第 2、4.4、7 节；选股 `design.md` 第 2 节；公告 `design.md` 第 2 节、第 8.2 节；两边 `tasks.md` 的许可门槛；两边 `spec.md` 新增许可需求 |
| 3 多类股与 ADR 市值 | 选股 `design.md` 第 4.1 节（发行人与证券、口径冻结表、通用规则）、第 5 节固定夹具；`spec.md` 第二、四条需求 |
| 4 EDGAR 时机与水位 | 选股 `design.md` 第 3.2、3.3 节；`spec.md` 第三条需求；`tasks.md` SCR-2、SCR-3 |
| 5 公告覆盖与契约 | 公告 `design.md` 第 3.1～3.3、4.1、4.2、8.1 节；`spec.md` 第一～三、五条需求；`tasks.md` DSC-1、DSC-3 |
| 6 A 股存档字段 | 选股 `design.md` 第 1 节、第 2.3 节；`tasks.md` SCR-6；本页第 3 节第 3 条 |
| 7 白名单、依赖、回滚 | 选股 `tasks.md` SCR-2（核对报告）、SCR-3（`vercel.json`、`cron-dispatch` 及测试）、SCR-5（依赖 DSC-1）；公告 `design.md` 第 8.1、8.3 节；图表 `design.md` 第 7 节；选股 `design.md` 第 6 节；本页第 4.2、4.5 节 |
