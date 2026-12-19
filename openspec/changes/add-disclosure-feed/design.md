# 设计：公告与研报

## 1. 现状盘点

| 已有 | 位置 | 来源 | 覆盖与窗口 | 更新 | 复用 |
|---|---|---|---|---|---|
| 财经热点 | `/invest/news`，`scripts/finance-news.mjs` + `scripts/lib/finance-news/{wscn,taxonomy,cluster}.mjs` → `public/data/finance-news/week.json`（约 680 KB） | 华尔街见闻 | 7 天，文章 + 热榜 + 重要快讯 | `finance-news.yml`，北京 07:30 / 19:30（Vercel Cron 准点 + GitHub 兜底） | 工作流、外壳、过期提示、关键词分类与「作者组合 / 题材」匹配的做法；新数据作为同一次运行的另一步 |
| 美股新闻、全球快讯、评级、内部人、财报 | 美股数据中心各页签，`server/usDataCenter.mjs`、`server/stockLookup.mjs` | Yahoo、东财 7×24、FINRA | 实时 | 浏览器经 `/api/grid-market` 实时取 | 实时查询类型的写法（缓存头、Yahoo 冷却、逐字段校验的 `api.ts`） |
| A 股业绩预告 / 快报 / 定期报告摘要、预约披露 | `kpl-disclosure.json`（开盘啦「财报避雷」） | 东方财富数据中心 | 30 天 | 每个交易日 | 公告速递里的「业绩」类直接链过去，并借用其结构化数值做无 LLM 摘要 |
| 问询函、关注函、监管措施、纪律处分 | `kpl-abnormal` | 上交所 `query.sse.com.cn`、深交所 `www.szse.cn`、巨潮 `hisAnnouncement/query` | 30 天 | 每个交易日 | 巨潮公告检索的参数与坑（`pageSize` 最大 30，填大了翻页失效）已在注释里写明 |
| 互动问答 | `kpl-irm` | 巨潮互动易、上证 e 互动 | — | 每日 | 不并入 |
| 研报评级 | `ths-tab-datacenter.json`，`scripts/ths-datacenter-lib.mjs` | 东方财富研报列表 `reportapi.eastmoney.com/report/list` | 30 天，个股与行业研报 | 每个交易日 | 研报字段解析（机构、评级、评级变动、目标价、原页链接 `data.eastmoney.com/report/info/<编号>.html`） |
| 港股公告 | `scripts/fetch-hk-research-2026-10-07.py`（一次性） | 港交所披露易 `titleSearchServlet.do` + `activestock_sehk_e.json` | 研究池 | 手动 | 参数写法、标题分类过滤 |
| 美股申报 | `masters-holdings.mjs`（13F）、`dcf-prefill.mjs`（companyfacts） | SEC | — | — | UA 与节流 |
| 公司详情页 | `src/pages/CompanyDetail.tsx`，`research-hub/CompanySources`、`EarningsTrack` | — | — | — | 新增「最新公告」区块的位置：财报跟踪之后 |

## 2. 数据源与授权

本轮抽样：巨潮 1 次、披露易 1 次（结果见总索引第 2 节），EDGAR 每日索引与东方财富研报接口未请求（仓库已有工作流在用或属 sec.gov 同域）。

### 2.1 公告

| 市场 | 来源 | 官方 | 再展示 | 收费 | 本机 / Actions | 抽样与要点 | 结论 |
|---|---|---|---|---|---|---|---|
| A 股 | 巨潮资讯 `www.cninfo.com.cn/new/hisAnnouncement/query`（POST），原文 `static.cninfo.com.cn/finalpage/...PDF` | 是：证监会指定的信息披露网站 | 公告是法定公开披露；网站内容的版权声明未逐条核对。只展示标题、时间、类别并链回原文，风险低 | 免费 | Actions 已在用（`kpl-abnormal`） | 2026-12-18、`column=szse`：200，共 1,323 条、44 页（每页 30）；字段有代码、简称、标题、公告时间（毫秒）、PDF 路径、大小、栏目编号。上交所是否要另用 `column=sse` 查，实现时先核对 | **主源** |
| A 股（后备） | 上交所 `query.sse.com.cn`；深交所官网 | 是 | 同上 | 免费 | 上交所 Actions 可用；深交所在境外 IP 上被 TLS 重置 | — | 只作巨潮失败时的上交所后备 |
| A 股（不用） | 东方财富公告接口 | 否 | 条款一般禁止未经许可的抓取转载（未逐条核对） | 免费 | — | — | 不用：已有官方源 |
| 港股 | 港交所披露易 `www1.hkexnews.hk/search/titleSearchServlet.do`，原文 `/listedco/listconews/...pdf` | 是：港交所 | 网站条款未逐条核对，一般限个人非商业使用；只展示标题与链接 | 免费 | 本机可；Actions 未验证 | 2026-12-18 全市场（`stockId=-1`、`rowRange=100`）：200，`recordCnt` 791，首页 100 行，`hasNextRow` 为真；每行带标题、港交所标题分类（如「公告及通告 - [股東特別大會通告]」）、时间（香港时间）、文件链接、大小 | **主源**；首次上 Actions 时先手动触发一次确认不被挡 |
| 美股 | EDGAR 每日索引 `Archives/edgar/daily-index/<年>/QTR<n>/form.<日期>.idx`；按公司 `data.sec.gov/submissions/CIK##########.json`（含表格类型、申报日、受理时间、主文件名、8-K 条目号） | 是 | 美国政府作品，可自由使用 | 免费 | Actions 上 sec.gov 已在用 | 未请求 | **主源**：每日索引 1 次请求得到全部申报，研究池与选股器股票池内的公司再取 submissions 拿 8-K 条目号 |

### 2.2 研报

| 来源 | 官方 | 再展示 | 结论 |
|---|---|---|---|
| 东方财富研报列表 `reportapi.eastmoney.com/report/list`（A 股个股、行业研报；原文 PDF 在东财域名下） | 否 | 研报版权属各券商；东财条款未逐条核对。展示标题、机构、评级、目标价并链回东财原页，风险中；镜像 PDF、摘要或改写研报内容风险高 | **只做元数据 + 链接**（已在 `ths-datacenter` 这样做） |
| 慧博、萝卜投研、Wind、Choice | 否 | 付费授权 | 不用 |
| 美股、港股卖方研报 | — | 没有免费合法来源 | 只放评级变动（美股已有 Yahoo `upgradeDowngradeHistory`） |

## 3. 范围、分期与体积

| 期 | 内容 |
|---|---|
| **MVP** | ① `week.json`：近 7 天三地重要公告；② `/invest/filings` 页面；③ `kind=lookup-filings` 实时按公司查 180 天；④ 公司详情「最新公告」区块 |
| 二期 | `kind=lookup-reports`：按公司的研报清单（A 股），公司详情「研报评级」区块；美股评级变动并入同一区块 |
| 三期（问题 3 选了 LLM 才做） | 研究池官方公告的 AI 摘要试点两周，过质量门槛再常设 |

**`week.json` 收录规则**（控制在 700 KiB 内，和财经热点同一上限）：

- 研究池（证券主数据 `researchPool`，约 1,577 只）和作者持仓：近 7 天全部公告，去掉纯程序性的（例如「董事会决议公告」之外的独立董事述职、法律意见书、保荐机构核查意见这类附件型公告，按来源分类规则列在 `scripts/lib/disclosures/rules.mjs`）。
- 全市场：只收高优先级类别（定期报告、业绩预告与快报、重大资产重组 / 收购、退市与 ST 风险、监管处罚与问询、停复牌、8-K Item 2.02 / 1.01 / 2.01 / 5.02、港股盈利警告与内幕消息）。
- 超出上限时先砍全市场部分最旧的条目，再砍研究池部分的程序性类别。

**请求量**（每次运行）：巨潮按日期和类别翻页，全市场约 45～100 次（含上交所核对）、间隔 ≥1 秒；披露易全市场每天约 8 页；EDGAR 每日索引 1 次 + submissions 约 50～200 次（只取池内当天有申报的公司，节流 5 次/秒）。合计每次运行约 3～5 分钟。

**体积**：700 KiB × 每天 2 版。滚动窗口文件打包后每版约为原始大小的 5.2%（`kpl-disclosure.json` 实测，见 screener 设计第 3 节），约 37 KB / 版，每年约 27 MB。

## 4. 契约

### 4.1 `public/data/disclosures/week.json`

统一外壳登记到 `scripts/lib/dataset-specs.mjs`：`frequency: 'twice-daily'`，`asOf` = 最新一条的 `publishedAt` 日期（北京时间），巡检按自然日 > 2 天告警（与财经热点同规则）。

```ts
// src/features/disclosures/types.ts
export type DisclosureMarket = 'cn' | 'hk' | 'us'
export type DisclosureClass =
  | 'periodic'     // 定期报告：年报、中报、季报、10-K、10-Q、20-F
  | 'earnings'     // 业绩预告、快报、盈利警告、8-K 2.02
  | 'deal'         // 并购重组、重大合同、资产买卖、8-K 1.01 / 2.01
  | 'capital'      // 增减持、回购、股权激励、再融资、分红
  | 'governance'   // 董事高管变动、股东大会、章程、8-K 5.02 / 5.07
  | 'risk'         // 监管函、处罚、诉讼、退市 / ST 风险、停复牌
  | 'filing-other' // 其他有实质内容的公告
  | 'procedural'   // 程序性附件（只在实时查询里出现，不进 week.json）

export interface DisclosureItem {
  id: string                 // 来源 + 来源编号，例 cninfo:1225735342、hkex:2026121801814、sec:0001193125-26-102079
  market: DisclosureMarket
  security: string | null    // 证券主键 CN.SZ.300027；匹配不到主数据时 null，仍显示来源给的代码与名称
  code: string               // 来源原样代码
  name: string               // 来源原样简称
  title: string              // 纯文本，去 HTML
  cls: DisclosureClass
  sourceType: string         // 来源自带分类原文：巨潮栏目 / 港交所标题分类 / SEC 表格类型 + 条目号，例 "8-K 2.02,9.01"
  publishedAt: string        // ISO 8601 带时区偏移；巨潮、港交所按当地时间，SEC 用受理时间（纽约）
  url: string                // 官方原文链接（PDF 或 EDGAR 申报索引页），只允许 https
  sizeKb: number | null
  scope: ('pool' | 'holding' | 'market')[]   // 为什么被收录
  facts?: { label: string; value: string }[] // 无 LLM 的结构化要点，见第 6 节；没有就省略
}

export interface DisclosureWeekFile {
  schema: 'disclosures-week/1'
  window: { from: string; to: string }       // 北京时间自然日
  sources: { id: 'cninfo' | 'hkex' | 'sec'; status: 'ok' | 'carried' | 'failed'; fetchedAt: string; count: number; note?: string }[]
  truncated: { market: number; pool: number } // 因上限被砍掉的条数
  items: DisclosureItem[]                     // 按 publishedAt 降序
}
```

- 空值：缺字段用 `null`；`facts` 没有就不写。
- 过期：页面超过 26 小时没更新显示过期提示；单个来源失败时保留它上一版仍在窗口内的条目并标 `carried`；三个来源都失败不写文件、工作流标红（与财经热点一致）。
- 时间：页面统一显示北京时间，悬停 / 点按显示来源当地时间。

### 4.2 实时查询 `kind=lookup-filings`

- 请求：`/api/grid-market?kind=lookup-filings&s=<SymbolHit.symbol>&days=180`。
- 响应：`{ symbol, market, items: DisclosureItem[], source: 'cninfo' | 'hkex' | 'sec', fetchedAt, hasMore }`，失败时沿用现有 `lookupError` 结构（`unsupported` / `not-found` / `upstream`）。
- 缓存：`s-maxage=1800`；上游 429 / 403 时 60 秒内不再请求（沿用 Yahoo 冷却写法）。
- 代码映射：巨潮按代码需要 `orgId`（从巨潮的全市场代码表取，函数实例内缓存一天）；披露易需要内部 `stockId`（从 `activestock_sehk_c.json` 取，同样缓存）；SEC 用 CIK（`company_tickers.json`，缓存）。
- 前端类型放 `src/features/stock-lookup/types.ts`（该文件头写明改动要经 manager 同意，本任务按此执行），解析放 `api.ts`，逐字段校验。

### 4.3 页面、路由与参数

- 路由 `/invest/filings`「公告速递」，页面 `src/pages/Filings.tsx`，功能目录 `src/features/disclosures/`。
- 导航：「新闻与事件 → 新闻热点」组，排在「财经热点」之后；搜索别名「公告、披露、8-K、年报、巨潮、披露易、EDGAR」。财经热点页首加一行互链。
- 网址参数：`m`（`all` 默认 / `cn` / `hk` / `us`）、`cls`（类别，逗号分隔）、`scope`（`all` / `pool` / `holding`）、`q`（代码或名称）、`day`（`YYYY-MM-DD`，只看某天）。
- 列表行：时间、市场、公司（研究池内可跳研究页）、类别标签、标题（外链，`target="_blank" rel="noopener noreferrer"`）、文件大小；有 `facts` 的行可展开。
- 公司详情「最新公告」：默认显示 10 条，「查看全部」展开到 180 天；取不到时显示该公司在官方网站的检索链接。
- 页面固定说明：「只列官方公告的标题与链接，按来源分类自动归类，可能有遗漏；以原文为准。不构成投资建议。」

## 5. 分类映射

来源自带的分类比关键词可靠，所以先用来源分类，标题关键词只作补充：

| 本站类别 | 巨潮（栏目或标题） | 港交所标题分类 | SEC |
|---|---|---|---|
| periodic | 年度 / 半年度 / 季度报告 | 年報、中期報告、季度報告 | 10-K、10-Q、20-F、40-F、6-K（含 interim report 的） |
| earnings | 业绩预告、业绩快报 | 業績公告、盈利警告、盈利預告 | 8-K Item 2.02 |
| deal | 重大资产重组、收购、重大合同 | 須予披露的交易、主要交易、非常重大的收購 | 8-K 1.01、2.01；SC TO、S-4、DEFM14A |
| capital | 增减持、回购、股权激励、增发、可转债、分红 | 翌日披露報表、股份購回、配售、股息 | 8-K 3.02、SC 13D/G、S-1、S-3、424B |
| governance | 董监高变动、股东大会、章程 | 董事名單、股東大會通告、章程 | 8-K 5.02、5.03、5.07；DEF 14A |
| risk | 监管函、问询函、处罚、诉讼、退市风险、停复牌 | 停牌、復牌、內幕消息（含調查） | 8-K 3.01、4.02；NT 10-K / NT 10-Q |
| filing-other | 其余 | 其余 | 8-K 7.01、8.01 等 |
| procedural | 法律意见书、核查意见、独董意见等附件 | 翌日披露以外的表格附件 | 附件型（EX-…）不单列 |

验收用 150 条分层金标准（每市场 50 条），主类准确率 ≥ 90%（来源分类为主，应高于财经热点的 85%），拿不准的归 `filing-other`。

## 6. AI 摘要

**MVP 不调用 LLM。** 不调用时能给出的结构化要点（`facts`）：

- 业绩类：A 股从已抓的 `kpl-disclosure` 结构化数据带出预告净利润区间与同比；美股 8-K 2.02 只标「业绩发布」并链到申报索引。
- 并购、增减持、回购：标出来源分类原文与 8-K 条目号释义（例「Item 1.01 签订重大协议」）。
- 港股：港交所两级标题分类原文。

**如果用户选择接入**（问题 3），只对**官方公告**做摘要，不对研报和新闻做摘要：

| 范围 | 每日篇数（估计） | 输入 / 篇 | 输出 / 篇 | Claude Haiku 5.5 | Claude Sonnet 5.5 |
|---|---|---|---|---|---|
| 研究池重要公告 | 约 150 | 约 8k token（正文前约 10 页） | 约 300 token | 约 $0.14 / 天，约 $4 / 月；Batch 半价约 $2 / 月 | 约 $2.85 / 天，约 $86 / 月；Batch 约 $43 / 月 |
| 全市场重要公告 | 约 1,500 | 同上 | 同上 | 约 $1.4 / 天，约 $43 / 月；Batch 约 $21 / 月 | 约 $28.5 / 天，约 $855 / 月 |

价格按 Anthropic 第一方 API 价目（Haiku 5.5 每百万 token 输入 $0.10、输出 $0.50，提示 ≤ 100k token 时；Sonnet 5.5 输入 $2、输出 $10；Batch 接口半价），取自本机 claude-api 参考资料 2026-11-03 的缓存，接入前要按官网核对。

接入时的约束：

- 每天费用上限与总开关写进工作流（环境变量），超限当天停止；API 密钥放 GitHub Actions 密钥，不进仓库。
- 摘要按公告 `id` 缓存，同一份公告永不重算。
- PDF 取文本需要新工具：运行器上装 `poppler-utils`（`pdftotext`，系统包，不进 `package.json`）或新增 npm 依赖 `pdfjs-dist`（问题 2 的范围）。扫描版 PDF 不做 OCR，标「无法摘要」。
- 防编造：摘要里出现的每个数字必须能在抽出的原文里找到，找不到的整条摘要丢弃；上线前人工核对 50 条，事实错误为 0、遗漏关键数字 ≤ 10% 才常设。
- 页面标「AI 摘要，可能有误，以原文为准」。

## 7. 验收标准

**数据核对**

1. 完整性：任选 3 天，按收录规则从官方网站手工检索同一范围的条数（巨潮检索页、披露易检索页、EDGAR 每日索引），`week.json` 应 100% 包含，或在 `truncated` 里如实计数。
2. 准确性：随机 20 条，标题、时间、公司、链接与原文一致；20 个链接逐个打开为 200 且是对应文件（这 20 次请求记入验收报告）。
3. 分类：第 5 节金标准门槛。
4. 证券匹配：港股补足五位、A 股交易所判断、美股多类股；匹配不到的显示来源原样代码，不得错配到别的公司（抽 50 条，错配 0）。

**页面实操**（桌面 1440 与 390 宽）：按市场、类别、研究池筛选，搜代码；刷新与复制网址恢复；外链属性正确；过期与单源失败的提示可见（用夹具模拟）；公司详情「最新公告」三地各开一家（A 股、港股、美股），Pages 与 Vercel 都能加载。

**必须运行的检查**：`npm run typecheck`、`npm run test`、`npm run test:scripts`（解析用录制响应，覆盖 403、429、5xx、超时、返回 HTML、结构改版、空列表、游标循环）、`npm run lint`、`npm run build`、`npm run build:pages`。上线后两站按页面数据日期核对。

## 8. 风险与回滚

| 风险 | 缓解 |
|---|---|
| 披露易在 Actions 上被挡 | 首次手动触发核对；被挡时港股部分标 `failed`，页面提示，其余照常；不换 IP、不绕过 |
| 条款不允许商用展示 | 只展示标题与链接并署名来源；若用户选择商用（问题 1），上线前人工读三家条款，必要时港股只给检索链接 |
| 巨潮分页上限、翻页失效 | 按日期 × 类别切小查询，每查询页数有上限，超限记 `truncated` |
| 与财经热点同一工作流互相拖累 | 公告是独立一步、`continue-on-error`，末尾按产物日期判定；新闻照常提交 |
| 实时查询放大上游请求 | 30 分钟共享缓存；冷却；只有用户打开公司页才请求 |
| 付费 LLM 失控（三期） | 费用上限、总开关、按 `id` 缓存、试点两周 |

回滚：工作流去掉该步并删除 `public/data/disclosures/`；页面与导航入口撤销；`lookup-filings` 是新增的查询类型，撤掉不影响其他类型；公司详情区块独立组件，单独撤销。
