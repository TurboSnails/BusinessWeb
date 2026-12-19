# 市场数据三项升级：方案总索引（2026-12-19）

> 状态：**设计稿，待用户拍板第 6 节**。任务 BW-MKT-01，作者 Claude，调度 bw-lead。只写了文档，没有改代码、没有安装依赖、没有构建或部署。

## 0. 一页结论

| 维度 | 现状（盘点后） | MVP | 主数据源 | 新依赖 | 规范 |
|---|---|---|---|---|---|
| 全市场选股与财务库 | A 股有月更的因子选股器；美股、港股只有研究池（证券主数据 1,686 只股票） | 美股约 6,000 家的选股器：条件组合、选列排序、5 家比较、CSV 导出、网址可分享 | SEC companyfacts + EDGAR 每日索引（官方、公有领域）；行情 Yahoo（Actions 上） | 无 | `openspec/changes/add-global-screener/` |
| 图表与技术分析 | **比任务描述里写的多**：已引入 TradingView 开源库 lightweight-charts 5.2.1，美股数据中心的工作台已有 9 个周期、均线、MACD、成交量、价位成交量、新闻打点；但 4 个图表组件、4 份指标公式各自为政，入口藏在美股数据中心 | 统一指标库（与技术选股逐值一致）+ 指标面板、读数栏、对数坐标、叠加比较、网址状态 + 独立页 `/invest/chart` + 公司详情页换用 | 现有行情接口，不变 | 无（继续用已有的 lightweight-charts） | `openspec/changes/upgrade-chart-workbench/` |
| 资讯、公告、研报 | 见闻新闻一周页；公告类数据分散在 A 股短线页签；港股、美股没有公告流；研报只有 A 股 30 天评级表 | 三地官方公告 7 天聚合页 `/invest/filings` + 公司详情「最新公告」（实时接口）；研报二期，只做元数据与链接 | 巨潮资讯、港交所披露易、SEC EDGAR | 无 | `openspec/changes/add-disclosure-feed/` |

**AI 摘要**：MVP 不调用 LLM，用来源自带的官方分类和已有结构化数据给出要点。若接入，只对研究池的官方公告做摘要，Claude Haiku 5.5 用 Batch 接口约每月 2 美元，见 `add-disclosure-feed/design.md` 第 6 节。

**建议顺序**：图表（不需要等任何决定）→ 美股选股器 → 公告 → 港股、A 股选股 → 画线、研报 → 可选的 AI 与财务历史。

## 1. 为什么走 OpenSpec，为什么分三个变更

按 `.agents/skills/fullstack-workflow/references/modes.md` 的判定规则：三项都涉及两层以上（数据脚本 + 前端，公告还有服务端函数）并新增外部数据源，判为**标准模式**，规范落在 `openspec/changes/`。三项的数据源、上线节奏、回滚面互不相同，各开一个变更，各自归档；本页只放跨变更的内容：现状纠偏、证据、共通约束、全局顺序、待决问题。

每个变更含 `proposal.md`（模式与理由、为什么、改什么、不做什么、影响）、`design.md`（现状盘点、数据源与授权、分期与体积、契约、验收、风险与回滚）、`specs/<能力>/spec.md`（带场景的需求，即验收依据）、`tasks.md`（任务、允许写路径、依赖）。

## 2. 方法与证据

**读过的**：`AGENTS.md`、`CLAUDE.md`、`.dev-team/PROJECT.md`（逐节教训）、`docs/data-maintenance.md`（过期判断、部署预算、HTTP 约定、各数据组）、`docs/TODO-投资工具优化.md`、`docs/superpowers/specs/2026-12-18-finance-news-design.md`；代码 `src/features/fundamental-quant/`、`src/features/stock-lookup/`（含 `chart/`）、`src/features/company-chart/`、`src/features/grid-trading/CandleChart.tsx`、`src/features/finance-news/`、`src/features/us-data-center/`、`src/pages/CompanyDetail.tsx`、`src/data/siteMap.ts`、`src/App.tsx`、`server/stockLookup.mjs`、`server/market.mjs`、`api/grid-market.js`、`scripts/dcf-prefill.mjs`、`scripts/finance-news.mjs`、`scripts/kpl-disclosure*.mjs`、`scripts/kpl-abnormal-lib.mjs`、`scripts/ths-datacenter*.mjs`、`scripts/ths-screener-lib.mjs`、`scripts/fetch-hk-research-2026-10-07.py`、`research-py/factorlab/sources/{sec,hk_fin,cn_disclose}.py`；`public/data` 下相关文件的结构与条数。

**外部请求：共 5 次，全部 HTTP 200**（原始响应存在本机 `/tmp/bwprobe.lCDc/`，未进仓库）：

| # | 请求 | 结果 | 用途 |
|---|---|---|---|
| 1 | GET `data.sec.gov/api/xbrl/frames/us-gaap/Revenues/USD/CY2025.json`（通用 UA，不含个人信息） | 348,575 字节，2,275 家 | 确认 frames 可用，并发现科目分散、按季拼不出 TTM，决定改用 companyfacts 推导 |
| 2 | POST `www.cninfo.com.cn/new/hisAnnouncement/query`（2026-12-18，`column=szse`，每页 30） | 共 1,323 条、44 页；字段含代码、标题、时间、PDF 路径 | 估算 A 股公告请求量；是否含沪市待实现时核对 |
| 3 | GET `www1.hkexnews.hk/search/titleSearchServlet.do`（2026-12-18 全市场，`rowRange=100`） | `recordCnt` 791，首页 100 行，带港交所标题分类 | 确认可按日全市场检索 |
| 4 | HEAD `www.sec.gov/Archives/edgar/daily-index/xbrl/companyfacts.zip` | 1,432,481,847 字节，2026-12-19 05:55 GMT | 全量后备的规模 |
| 5 | HEAD `www.sec.gov/files/dera/data/financial-statement-data-sets/2025q3.zip` | 127,842,298 字节 | 评估是否用财报数据集（结论：MVP 不用） |

没有请求东方财富、腾讯、Yahoo、Nasdaq；它们在 Actions 上的可用性以仓库现有工作流的记录为证据。

**本机测量（不联网）**：

- 图表库体积：主检出 2026-12-19 13:02 的构建产物中 `lightweight-charts.production-*.js` 199,280 B / gzip 63,854 B，`ChartWorkbench-*.js` 28,158 B / gzip 10,692 B（本工作树未安装依赖、未构建）。
- 仓库：打包约 471 MB（`git count-objects -vH`），另有松散对象约 81 MB。
- 数据文件打包后每版增量（`git cat-file --batch-check='%(objectsize:disk)'`，只计已打包对象）：`cn.json` 2.2%、`us-market-data.json` 1.5%、`kpl-disclosure.json` 5.2%。三项的体积估算都以此为准。

## 3. 对任务描述的纠偏

1. **图表不是「只有日 K 和 MACD」**：最完整的工作台在美股数据中心「个股」页签，已经用 lightweight-charts 做到 9 个周期、6 条均线、MACD、成交量、价位成交量、新闻打点，A 股、港股也能看。真正的缺口是分散（4 个组件、4 份指标公式）、入口藏得深、缺常用指标与画线。所以「自研 SVG 还是引开源库」已经有了答案，要比较的是「继续用这个库自建指标和画线」还是「换一个自带画线的库」，结论是前者（见图表变更 design 第 2 节）。
2. **GitHub Pages 也能用实时接口**：`build:pages` 把 `VITE_API_BASE` 指向 Vercel 生产地址，图表、个股查询、新增的公告实时查询在两站都可用，不需要为 Pages 另做静态数据。
3. **A 股选股器的数据是月更、本机生成的**，不在 Actions 上跑；通用日更选股（V3）改用东方财富全市场报表，复用 `kpl-disclosure` 已经每天抓的两张表。
4. **仓库是公开的**（`gh repo view`：PUBLIC），这排除了 TradingView Advanced Charts（文件不能放公开仓库）。

## 4. 共通约束

### 4.1 架构

- 只用静态 JSON + GitHub Actions + 现有 Vercel 函数（`/api/grid-market` 一个入口按 `kind` 分派）。不加数据库、不加新的云服务。
- 新数据文件一律用统一外壳（`scripts/lib/dataset-specs.mjs` 的 `writeDatasetFile()`），`asOf` 取载荷里的真实观测日期；前端用 `loadDataset` + `PageDataFreshness`；巡检 `scripts/data-freshness-check.mjs` 加对应条目。
- 新脚本的 HTTP 一律用 `scripts/lib/http.mjs`；单测注入 `fetchImpl`，不联网；读 `public/data` 实时数据的测试不写死条数与日期。
- 页面约定：新 `.tsx` 不写 `style={{}}`（棘轮测试）；断点只用 `src/styles/breakpoints.ts`；不用省略号截断日期、公司名、数值；点击目标触屏 ≥ 44 px；新增导航后跑全量测试（`siteMap.test.ts`、`SectionChrome.test.tsx` 按顺序断言）；推送前跑 `npm run lint`。

### 4.2 部署预算

- Vercel Hobby 每天 100 次部署，生产跟 `deploy` 分支，纯数据提交 60 分钟节流后才快进。
- 选股器：交易日一次数据提交（财报增量与行情合并），接入 `data-commit-gate.mjs`。公告：与财经热点同一次运行、同一次提交，不新增提交。图表：无数据。
- 开发期：每个变更攒成一到两次推送，整轮不超过三四次。

### 4.3 仓库体积

按第 2 节实测比例：选股器三市场约 15～40 MB / 年，公告约 20～30 MB / 年，合计约 35～70 MB / 年（现有打包约 471 MB）。原始 SEC 响应、PDF 不进仓库。上线第一周实测，半年超出预计上限 1.5 倍时降频或外置（问题 5）。

### 4.4 数据授权分级

| 级 | 来源 | 本站做法 |
|---|---|---|
| 甲：官方且明确可自由使用 | SEC EDGAR（美国政府作品） | 可展示原值、可导出 |
| 乙：官方披露平台 | 巨潮资讯（证监会指定）、港交所披露易、上交所 | 展示标题、时间、分类与原文链接，署名来源；不镜像原文 |
| 丙：非官方聚合与行情商 | 东方财富、腾讯、新浪、Yahoo | 只展示派生指标与少量价格字段，署名来源；导出限量；商用前需取得授权或换源 |
| 丁：需授权的分类与内容 | GICS、HSICS、卖方研报正文 | 不展示 |

三家乙级、四家丙级来源的使用条款本轮**没有逐条核对原文**（避免额外请求），只按常见条款写了风险等级。用户若选择商用（问题 1），上线前需人工读一遍。

## 5. 开发顺序与任务拆分

同一时间只有一个写入者，按下表串行。每个任务完成后由不同的执行者审查，测试以命令输出为准。任务内的允许写路径见各变更的 `tasks.md`。

| 序 | 任务 | 内容 | 依赖 | 被哪些问题卡住 | 推送批次 |
|---|---|---|---|---|---|
| 1 | CHT-1 | 抽出指标库，行为不变 | — | 问题 2（默认不新增依赖即可开工） | 一 |
| 2 | CHT-2 | 工作台升级（指标面板、读数栏、对数、叠加、网址） | 1 | — | 一 |
| 3 | CHT-3 | `/invest/chart` 与公司详情换用 | 2 | 问题 9 | 一 |
| 4 | SCR-1 | 选股器契约、SEC 共用模块（DCF 预填输出不变） | — | 问题 1、5、7 | 二 |
| 5 | SCR-2 | 美股财报管线 + 原件核对 | 4 | — | 二 |
| 6 | SCR-3 | 美股行情与 `screener.yml` | 5 | — | 二 |
| 7 | SCR-4 | 选股器页面（可用夹具与 5、6 交错，但仍按单写入者排在 6 之后） | 4 | 问题 8 | 二 |
| 8 | DSC-1 | 公告采集与 `week.json` | — | 问题 1 | 三 |
| 9 | DSC-2 | 公告速递页 | 8 | — | 三 |
| 10 | DSC-3 | `lookup-filings` 与公司详情区块（与 CHT-2 同改 `stock-lookup/`，必须在其后） | 2、8 | — | 三 |
| 11 | SCR-5 | 港股选股 | 7 | 问题 6 | 四 |
| 12 | SCR-6 | A 股选股 | 7 | 问题 1 | 四 |
| 13 | CHT-4 | 画线工具 | 3 | — | 五 |
| 14 | DSC-4 | 研报清单 | 10 | 问题 4 | 五 |
| 15 | DSC-5 | AI 摘要试点（另开严格模式变更） | 10 | 问题 3 | 视决定 |
| 16 | SCR-7 | 财务历史分片 | 11、12 | 问题 5 | 视决定 |
| 17 | CHT-5 | 多图、分钟线、模板等 | 13 | — | 视需要 |

改同一批共享文件（`src/App.tsx`、`src/data/siteMap.ts`、`src/utils/seo.ts`、`scripts/prepare-pages.mjs`）的是 CHT-3、SCR-4、DSC-2，已按串行排开。

## 6. 需要用户决定的事项

每题第一个选项是推荐项。

1. **站点定位：会不会收费、放广告或给第三方商用？**
   - A（推荐）**暂时仍是个人、非商业的公开站**。理由：现有大量页面已依赖东方财富、腾讯、Yahoo；按非商业口径，三项 MVP 都能做，港股、A 股选股也能用非官方来源。
   - B 计划商用。理由：「商业投资平台」若指收费或广告，丙级来源需取得授权或替换；港股、A 股选股和研报范围会明显缩小，美股（SEC）不受影响。
2. **是否新增 npm 依赖？**
   - A（推荐）**不新增**，图表继续用已有的 lightweight-charts，指标与画线自建。理由：库已在 4 处使用，换库要重写约 1,600 行和测试，并且两套库会并存。
   - B 为画线引入 KLineChart。
   - C 只在接入 AI 摘要时允许加一个 PDF 文本库（或用运行器系统包 `pdftotext`，不进 `package.json`）。
3. **是否调用付费 LLM 做摘要？**
   - A（推荐）**MVP 不用**，用官方分类和已有结构化数据给要点；上线一个月后再看是否需要。
   - B 用 Claude Haiku 5.5 对研究池官方公告试点两周，Batch 接口约每月 2 美元（不用 Batch 约 4 美元），设每日费用上限。
   - C 用 Claude Sonnet 5.5，同范围约每月 43～86 美元。
4. **研报做到什么程度？**
   - A（推荐）**只做元数据和原页链接**（日期、机构、标题、评级、目标价）。理由：研报版权属券商，镜像或摘要风险高。
   - B 在 A 的基础上对研报内容做 AI 摘要（不推荐）。
5. **是否接受仓库体积增长？**
   - A（推荐）**接受每年约 35～70 MB**，第一周实测，半年超出预计上限 1.5 倍时自动降频。
   - B 只做研究池范围（体积约四分之一，但不再是全市场）。
   - C 数据改放外部存储（需要新服务与费用，改变现有静态架构）。
6. **港股财报用哪个来源？**（港股没有官方免费的结构化财报）
   - A（推荐）**东方财富 F10，范围限港股通 + 恒生综合指数成分约 600 家**。理由：DCF 预填已在 Actions 上用它取 157 家，覆盖绝大部分市值。
   - B 巨潮数据中心，全市场（要带逆向出来的请求头，Actions 上未验证）。
   - C 港股只做研究池。
7. **选股器先做哪个市场？**
   - A（推荐）**美股**。理由：缺口最大、来源官方免费，没有授权顾虑。
   - B 港股。　C A 股（已有月更选股器，缺口最小）。
8. **导出限制？**
   - A（推荐）**美股不限；港股、A 股只导出当前筛选结果且最多 500 行，带来源署名**。理由：后两者来自非官方来源，避免整库转发。
   - B 都不限。　C 不提供导出。
9. **新增独立图表页 `/invest/chart` 并放进导航？**
   - A（推荐）**新增**，美股数据中心与公司详情共用同一个工作台。理由：图表支持三地市场，放在美股数据中心里不好找。
   - B 不新增，只增强美股数据中心里的工作台。
10. **开发顺序？**
    - A（推荐）**图表 → 美股选股器 → 公告**。理由：图表不需要等任何决定、不占数据与部署额度，可以在等其他答复时先做。
    - B 选股器 → 图表 → 公告。　C 公告先做。

## 7. 最不确定的三点

1. **条款**：东方财富、港交所披露易、巨潮、Yahoo 的再展示条款没有逐条核对原文。按非商业口径影响不大；若定位商用，港股、A 股选股与研报的范围要重新评估。
2. **规模化后的可用性**：Yahoo 在 Actions 上的证据只到约 1,900 只，6,000 只每天是否会被限流未验证；披露易在 Actions 上没有跑过；巨潮 `column=szse` 的 1,323 条是否含沪市还没核对。这三点都放在对应任务的第一步验证。
3. **美股 TTM 的覆盖率**：companyfacts 对非日历财年、IFRS 申报人（20-F、40-F）、多类股的 TTM 与股本推导要处理不少例外，「有财报的行 ≥ 90%」能否一次达到不确定。体积估算也只是按同类文件的比例推算，要上线一周实测。

## 8. 暂不做

- 实时行情推送、盘中选股、价格提醒、交易下单。
- 新闻全文库、永久公告档案、情绪打分、利好利空判断、自动荐股。
- 付费数据（Wind、Choice、慧博等），除非问题 1 选了商用并决定购买。
- 改动 `/invest/fundamental-quant` 的契约与因子研究流程。
