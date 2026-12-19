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

## 2. 数据源与许可

每个端点、每类字段在四种用途上的结论：**公开 Git**（写进本公开仓库）、**页面**（本站展示标题等元数据）、**导出**、**链接**（指向原文的超链接）。只有条款原文为证的才记「允许」；「未确认」按不允许处理，功能默认关闭。证据与请求记录见总索引第 2、4.4 节。用户已确定本站暂为个人、非商业的公开站。

### 2.1 公告

| 市场 | 端点 | 字段 | 公开 Git | 页面 | 导出 | 链接 | 依据与结论 |
|---|---|---|---|---|---|---|---|
| 美股 | SEC 每日索引 `Archives/edgar/daily-index/<年>/QTR<n>/form.<日期>.idx` | CIK、公司名、表格类型、申报日、路径 | 允许 | 允许 | 允许 | 允许 | SEC 网站 FAQ：「All Government-created content on sec.gov and EDGAR public filing content are free to access and reuse.」访问 ≤ 10 次/秒、声明 User-Agent。**MVP 主源** |
| 美股 | 申报头文件 `Archives/edgar/data/<CIK>/<accession 无横线>/<accession>.hdr.sgml` | 8-K 条目号、受理时间 | 允许 | 允许 | 允许 | 允许 | 同上。格式在 DSC-1 第一步用 1 次请求确认；不可用时改取 `submissions` JSON |
| 美股 | EDGAR 全文检索 `www.sec.gov/edgar/search/` | 检索入口 | — | 允许 | — | 允许 | 同上；作为「去官方检索」入口 |
| A 股 | 巨潮资讯 `www.cninfo.com.cn/new/hisAnnouncement/query`、原文 `static.cninfo.com.cn/finalpage/…PDF` | 代码、简称、标题、时间、原文路径 | 未确认 | 未确认 | 未确认 | 未确认 | 本轮检索未找到巨潮的版权或转载声明原文。**默认关闭**，由 `LIC-CN` 门槛决定；门槛通过前 A 股标题与原文直链都不进 `week.json` |
| A 股（后备） | 上交所 `query.sse.com.cn`、深交所、北交所官网 | 同上 | 未确认 | 未确认 | 未确认 | 未确认 | 同上，随 `LIC-CN` 一并核对 |
| 港股 | 港交所披露易 `www1.hkexnews.hk/search/titleSearchServlet.do`、原文 `/listedco/listconews/…pdf` | 标题、分类、时间、原文 | **不允许** | **不允许** | **不允许** | **不允许** | 港交所网站使用条款：未经书面许可不得向第三方「distribute, display, copy … or otherwise make available」网站信息；「You may not frame, link or deep-link this Website to any other website without HKEX's prior written consent.」披露易检索免责声明：「Reproduction, distribution, use and/or linking without consent from the relevant parties is not permitted.」 |
| 港股 | 巨潮港股数据服务（需带逆向请求头） | — | — | — | — | — | 不用，也不作后备 |

**结论**：

- **MVP 只聚合美股 SEC 申报**（标题即「公司名 + 表格类型 + 条目号释义」，链接到 EDGAR 申报索引页）。
- **A 股**：`LIC-CN` 门槛通过前，`/invest/filings` 的 A 股筛选项显示「A 股公告待来源许可确认后开放」，不列标题、不放直链；门槛确认某个官方检索页可以链接后，才放该检索入口。
- **港股**：没有港交所书面许可前不收录、不链接（连披露易首页链接也不放），页面只用纯文本写「港股公告请在港交所披露易网站检索」。
- 以上是覆盖承诺的变化，已列入总索引第 7 节。

### 2.2 研报

| 来源 | 公开 Git | 页面 | 导出 | 链接 | 结论 |
|---|---|---|---|---|---|
| 东方财富研报列表 `reportapi.eastmoney.com/report/list`（元数据：日期、机构、标题、评级、目标价；原页链接） | 未确认 | 未确认 | 未确认 | 未确认 | 研报版权属各券商；东财条款未读。DSC-4 开工前过门槛 `LIC-RPT`，不过则不做 |
| 慧博、萝卜投研、Wind、Choice | — | — | — | — | 付费授权，不用 |
| 美股、港股卖方研报 | — | — | — | — | 没有免费合法来源 |

## 3. 范围、分期、时机与体积

| 期 | 内容 | 前提 |
|---|---|---|
| **MVP** | ① `week.json`：近 7 天美股 SEC 重要申报；② `/invest/filings` 页面；③ `kind=lookup-filings` 实时按公司查美股 180 天；④ 公司详情「最新公告」区块（美股公司） | SEC 已确认 |
| MVP+（A 股） | 巨潮公告进 `week.json` 与实时查询 | `LIC-CN` 通过 |
| 二期 | `kind=lookup-reports` 研报清单 | `LIC-RPT` 通过 |
| 三期 | AI 摘要试点（第 6 节） | 用户另行决定（问题 3 已按推荐「MVP 不用」） |

### 3.1 收录规则（控制在 700 KiB 内，和财经热点同一上限）

- 研究池（证券主数据 `researchPool`）和作者持仓：近 7 天全部申报 / 公告，去掉附件型程序性条目（规则在 `scripts/lib/disclosures/rules.mjs`）。
- 全市场：只收高优先级类别（定期报告、业绩、并购重组、退市与 ST 风险、监管处罚与问询、停复牌、8-K Item 1.01 / 2.01 / 2.02 / 5.02 / 3.01 / 4.02）。
- **展示截取**与**采集不完整**分开记：超出 700 KiB 时先砍全市场部分最旧的条目、再砍研究池的程序性类别，计入 `truncated`；某来源没取全（分页上限、超时、条目号未取到）计入该来源的 `complete: false` 与 `expected / fetched`。

### 3.2 SEC：时机、补齐、全市场 8-K 分类与去重

**时机**。SEC 官方说明（「Accessing EDGAR Data」页）：索引「updated nightly starting about 10:00 p.m., ET; the process is usually completed within a few hours」，且 17:30 之后开始提交的申报会出现在下一营业日的索引里。所以 `week.json` 里的 SEC 申报**滞后约一个营业日**；页面写明，并给 EDGAR 全文检索入口看当天申报。营业日 D 的索引在「返回 200 且已过 D 次日纽约时间 4:00」时才算**已落地**（与选股器同一判定）。

**持久状态** `data-raw/disclosures/state.json`（随 `week.json` 同一次提交；不放 Actions 缓存，换运行器不丢；上限 512 KB，超过时脚本失败并标红，不静默截断）：

```ts
interface DisclosureState {
  schema: 'disclosures-state/1'
  sec: {
    observedThrough: string | null    // 连续已处理完的最后一个已落地索引日（观测日）
    days: Record<string, {            // 窗口内每个营业日（最多 7 个自然日覆盖的营业日 + 1）
      status: 'not-landed' | 'listed' | 'complete'   // listed：索引已读、条目已登记；complete：该日 8-K 全部分类完或进入终态
      filings: number                 // 当日登记的条目数
      unresolved: number              // 当日仍待取条目号的 8-K 数
    }>
    accessions: Record<string, {      // 窗口内全部登记的申报，含被过滤、被截取的
      cik: string
      form: string
      indexDay: string
      items: string | null            // 8-K 条目号，例 "2.02,9.01"；非 8-K 为 null
      acceptedAt: string | null
      state: 'classified' | 'pending' | 'failed'   // failed：头文件 3 次（跨 3 个运行日）仍取不到，终态，itemsKnown: false
      attempts: number
      lastAttemptDay: string | null
      included: boolean               // 是否按收录规则进入 week.json（被过滤或截取的为 false，但分类结果照样保留）
    }>
  }
  cninfo?: { observedThrough: string | null; days: Record<string, { status: 'complete' | 'incomplete'; expected: number; fetched: number }> }
}
```

- **首跑与恢复补齐 7 天**：每次运行从 `max(observedThrough + 1 营业日, 窗口起点)` 起，读到最近一个已落地营业日的全部索引（首跑或停跑超过 7 天时，就是整个 7 天窗口，约 5 个营业日、5 次请求）；另外再重读 `observedThrough` 之前 2 个营业日（重叠窗口，接住 17:30 后提交、出现在次日索引里的申报）。读到的申报按 accession 号登记进 `accessions`，已登记的不重复登记。
- **观测日推进**：`observedThrough` 只按连续的已落地、已登记（`listed` 或 `complete`）的营业日推进，遇到没落地的日子就停。
- **全市场 8-K 条目号**：每日索引里没有条目号，而全市场收录规则按条目号筛选。对窗口内**全部** 8-K / 8-K/A 逐份取申报头文件拿条目号与受理时间，节流 5 次/秒。分类结果记在 `accessions`，**与是否收录无关**——被过滤或被 700 KiB 截取的条目下次不会重读。
- **限额下尾部也能推进**：单次运行最多取 800 份头文件。待取队列的顺序固定为：研究池与作者持仓的公司优先；其余按 `indexDay` 从旧到新、同日按 accession 号升序。没取完的留在 `pending`，下一次运行从队首继续，所以每次运行都在前进，尾部最多几次运行后就会轮到（3 日 1,200 份时两次运行取完）。每份头文件每个 UTC 自然日最多重试一次，跨 3 个运行日仍失败转 `failed`（终态，`itemsKnown: false`、类别 `filing-other`、不进全市场范围）。
- **完整性按实际完成记录**：某日的 8-K 全部处于 `classified` 或 `failed` 时该日为 `complete`；SEC 来源的 `complete` = 窗口内所有营业日都 `complete`；`expected` / `fetched` 分别是窗口内登记的申报数与已分类的申报数。
- `id = sec:<accession>`；`publishedAt` 用受理时间（纽约时间带偏移）；头文件缺失时用申报日 00:00 并在 `sourceType` 里标「无受理时间」。
- 窗口滑过后，`accessions` 与 `days` 里窗口外的记录删除。

### 3.3 巨潮（`LIC-CN` 通过后启用）

复核者实测：`plate=sh` 下 `column=sse` 与 `column=szse` 都返回 532 条且首页都是沪市，说明 `column` 不分市场；沪深两个 `plate` 合计 1,221 条；本轮空 `plate` 抽样首页全是创业板；`totalpages` 比「总数 ÷ 每页条数向上取整」少 1。因此：

- 按 `plate` 显式分区：`sh`、`sz`、`bj` 各查一次（`column` 固定 `szse`，与 `kpl-abnormal` 一致），每页 30 条。另查一次空 `plate` 作对账：三区之和与空 `plate` 总数的差写进 `expected / fetched` 与 `note`。
- 翻页以 `ceil(totalAnnouncement ÷ 30)` 为最后一页，不信 `totalpages`；最后一页实际取到并且条数等于 `total − 30 × (页数 − 1)` 才算取全。单个分区超过 100 页时按公告类别再切；仍超限的计 `complete: false`。
- 按 `announcementId` 去重（`id = cninfo:<announcementId>`）。
- 首跑与恢复同样按日补齐 7 天：每个自然日分区取全后在状态文件 `cninfo.days` 记 `complete`，`observedThrough` 只按连续完成的日子推进；没取全的日子下次运行重取。
- 后备来源（上交所等，同样要过 `LIC-CN`）的条目用各自编号（`sse:<编号>`），与巨潮条目按「市场 + 代码 + 日期 + 规范化标题」去重，保留巨潮的；`sources` 里分别记状态。
- 上线前本机任选 3 天，用沪、深、北三家交易所官网的公告列表核对条数，差异写进验收报告。

### 3.4 请求量与体积

- SEC：每次运行每日索引 3～4 次（首跑或恢复时 ≤ 8 次）+ 头文件 ≤ 800 份（节流 5 次/秒，最多约 3 分钟）。平时每天新增约 200～400 份 8-K，两次运行就能取完。
- 巨潮（门槛通过后）：三区 + 对账，约 50～100 次，间隔 ≥ 1 秒。
- 状态文件 ≤ 512 KB（窗口内约 3,000 条记录），每版打包增量按 5% 计每年约 5～10 MB，计入预算。
- 体积：上限 700 KiB × 每天 2 版。按滚动窗口文件实测比例（打包后每版约为原始大小的 5.2%），预算约 20～30 MB / 年；MVP 只有 SEC 时更小。上线第一周实测 JSON / gzip 大小与连续版本的 git 增量，写进 `docs/data-maintenance.md`。

## 4. 契约

### 4.1 `public/data/disclosures/week.json`

统一外壳登记到 `scripts/lib/dataset-specs.mjs`：`frequency: 'intraday'`（外壳允许的取值为 intraday / daily / weekly / monthly / quarterly / irregular / static，没有 twice-daily），`expectedLagDays: 3`（日历日，覆盖周末）。

**观测日与检查时间分开**：

- **观测日**（实质数据）：每个来源的 `observedThrough`（第 3.2、3.3 节），外壳 `asOf` = 已启用来源中最早的 `observedThrough`。它只在新的索引日 / 公告日处理完时前进，周末与假日不变。
- **检查时间**（时间戳）：每个来源的 `checkedAt`（最近一次成功跑完的时间，零新增也更新）与 `fetchedAt`（最近一次尝试时间）。

```ts
// src/features/disclosures/types.ts
export type DisclosureMarket = 'cn' | 'hk' | 'us'
export type DisclosureClass =
  | 'periodic' | 'earnings' | 'deal' | 'capital' | 'governance' | 'risk' | 'filing-other'
  | 'procedural'   // 只在实时查询里出现，不进 week.json

export type DisclosureSourceId = 'sec' | 'cninfo' | 'sse' | 'szse' | 'bse'

export interface DisclosureItem {
  id: string                 // 来源 + 来源编号：sec:0001193125-26-102079、cninfo:1225735342、sse:<编号>
  source: DisclosureSourceId
  market: DisclosureMarket
  security: string | null    // 证券主键；匹配不到主数据时 null，仍显示来源给的代码与名称
  code: string
  name: string
  title: string              // 纯文本；SEC 为「公司名 表格类型 条目号释义」
  cls: DisclosureClass
  sourceType: string         // 来源分类原文，例 "8-K 2.02,9.01"
  itemsKnown?: boolean       // 仅 SEC 8-K：是否取到了条目号
  publishedAt: string        // ISO 8601 带时区偏移
  url: string                // 只允许 https，且主机在已开放来源的官方域名白名单内
  sizeKb: number | null
  scope: ('pool' | 'holding' | 'market')[]
  facts?: { label: string; value: string }[]
}

export interface DisclosureSourceStatus {
  id: DisclosureSourceId
  enabled: boolean           // 许可门槛未过的来源为 false，页面显示「未开放」而不是「失败」
  status: 'ok' | 'carried' | 'failed' | 'disabled'
  observedThrough: string | null // 观测日：连续已处理完的最后一个索引日 / 公告日（实质数据）
  checkedAt: string | null       // 最近一次成功跑完的时间（时间戳，零新增也更新）
  fetchedAt: string | null       // 最近一次尝试的时间（时间戳；沿用闸门已有的 fetchedAt 键名）
  complete: boolean
  expected: number | null
  fetched: number
  note?: string
}

export interface DisclosureWeekFile {
  schema: 'disclosures-week/2'
  window: { from: string; to: string }        // 北京时间自然日
  sources: DisclosureSourceStatus[]
  truncated: { market: number; pool: number } // 只记展示截取
  items: DisclosureItem[]                      // 按 publishedAt 降序
}
```

- **周末「零新增」与「采集失败」的区分**：成功跑完但观测日没前进（周末、假日）或前进了但没有新条目时 `status: 'ok'`、`checkedAt` 更新，页面显示「<checkedAt> 已检查，没有新申报」；失败时 `status: 'carried'`（保留上一版仍在窗口内的条目）或 `failed`，`checkedAt` 不变，页面显示「<来源> 采集失败，显示的是 <checkedAt> 的结果」。
- **提交闸门**：`checkedAt`、`fetchedAt` 都已在现有 `data-commit-gate.mjs` 的 `VOLATILE_KEYS` 里，不改闸门代码；只有它们变化时不提交，旧 `checkedAt` 超过 20 小时时按闸门现有的心跳规则提交一次。`asOf` 与 `observedThrough` 只在观测日前进时变化，属于实质变化。所以**跨北京时间午夜的零新增运行不会产生实质变化**（观测日不随检查时间变），只在心跳到期时提交一次。
- **巡检**：`data-freshness-check.mjs` 对每个已启用来源检查两件事：`checkedAt` 超过 26 小时告警（采集停了）；`observedThrough` 落后最近已落地营业日超过 2 个营业日告警（采集在跑但没前进）。不按条目日期判断。
- 空值：缺字段用 `null`；`facts` 没有就不写。
- 时间：页面统一显示北京时间，悬停 / 点按显示来源当地时间。

### 4.2 实时查询 `kind=lookup-filings`

- **请求**：`/api/grid-market?kind=lookup-filings&symbol=<SymbolHit.symbol>[&cursor=<游标>]`。只接受**一个** `symbol`；每页固定 50 条（不接受 `limit` 参数）；窗口固定 180 天。
- **规范网址与缓存**：服务端把请求规范成「参数按字母序、代码按证券主键规则规范、去掉未知参数」的网址；收到非规范网址时 308 跳到规范网址，CDN 只缓存规范网址（`s-maxage=1800`），同一公司共享缓存。
- **上游预算（每次调用）**：
  - 数据来自 SEC `data.sec.gov/submissions/CIK##########.json`（含表格类型、条目号、受理时间、主文件名），不逐份取头文件。
  - 上游请求最多 3 次：1 次 submissions 主文件 + 最多 2 次较早的分页文件（`filings.files`，只有 180 天内申报超过主文件容量的发行人才需要）；CIK 映射表 `company_tickers.json` 在函数实例内缓存一天，冷实例另加 1 次。
  - 并发 1（串行）；单次上游请求超时 4 秒；整次调用总时长上限 8 秒，到时停止并返回已得结果。
- **游标**：base64url 编码的 JSON `{ v: 1, security, from, to, after }`：`security` 是规范后的证券主键；`from` / `to` 是第一页请求时固定下来的 180 天窗口（之后翻页不随时间漂移）；`after` 是上一页最后一条的（受理时间、accession 号），列表按受理时间降序、同时间按 accession 号降序。服务端校验 `v`、`security` 与本次 `symbol` 规范后相同、窗口长度为 180 天，任一不符返回 400（游标不能拿去翻别的公司）。
- **响应**：`{ symbol, security, market, window: { from, to }, items: DisclosureItem[], nextCursor: string | null, complete: boolean, truncated: boolean, source, fetchedAt }`。
  - `nextCursor` 为 null 表示窗口已列完；
  - `truncated: true` 表示本次因上游预算或超时没凑满 50 条就停了，`nextCursor` 指向续取位置，`complete: false`；
  - `complete` 表示到本页为止窗口内的申报是否都已列出、没有被截断。
- **错误**：
  - 400 `bad-request`：缺 `symbol`、多个 `symbol`、游标无法解析或与标的、窗口不符；
  - 422 `unsupported`：港股（无许可）或许可门槛未过的市场，`message` 说明原因，只给已确认可链接的官方检索入口；
  - 404 `not-found`：代码不存在；
  - 429 `cooldown`：上游 429 / 403 后 60 秒冷却期内，带 `Retry-After`，不重试上游；
  - 502 `upstream`：上游其他错误（第一次上游请求就失败时；后续分页失败则返回已得结果并 `truncated: true`）。
- **输出校验**：每条 `url` 必须是 https 且主机在白名单（MVP：`www.sec.gov`；`LIC-CN` 通过后加巨潮域名），不在白名单的条目丢弃并计数。
- 前端类型放 `src/features/stock-lookup/types.ts`（该文件头写明改动要经 manager 同意，本任务按此执行），解析放 `api.ts`，逐字段校验。

### 4.3 页面、路由与参数

- 路由 `/invest/filings`「公告速递」，页面 `src/pages/Filings.tsx`，功能目录 `src/features/disclosures/`。
- 导航：「新闻与事件 → 新闻热点」组，排在「财经热点」之后；搜索别名「公告、披露、8-K、年报、EDGAR」。财经热点页首加一行互链。
- 网址参数：`m`（`all` 默认 / `us` / `cn`；`hk` 显示未开放说明）、`cls`、`scope`（`all` / `pool` / `holding`）、`q`、`day`。
- 列表行：时间、市场、公司（研究池内可跳研究页）、类别标签、标题（外链，`target="_blank" rel="noopener noreferrer"`）、文件大小；有 `facts` 的行可展开。
- 每行旁给「官方检索」入口（SEC：EDGAR 该公司页面），原文链接失效时用户仍能自己找到。
- 来源状态条：每个来源一行（已开放 / 未开放、最近成功时间、本次新增条数、是否取全），区分「零新增」和「失败」。
- 公司详情「最新公告」：默认显示 10 条，「查看更多」按游标再取 50 条；400 / 422 / 429 / 502 / 不完整各有不同提示；港股公司显示「港股公告请在港交所披露易网站检索」（纯文本）。
- 页面固定说明：「只列官方公告的标题与链接，按来源分类自动归类，可能有遗漏；以原文为准。不构成投资建议。」

## 5. 分类映射

来源自带的分类比关键词可靠，所以先用来源分类，标题关键词只作补充：

| 本站类别 | 巨潮（栏目或标题；`LIC-CN` 通过后启用） | 港交所标题分类（未取得书面许可前不启用，保留映射备用） | SEC |
|---|---|---|---|
| periodic | 年度 / 半年度 / 季度报告 | 年報、中期報告、季度報告 | 10-K、10-Q、20-F、40-F、6-K（含 interim report 的） |
| earnings | 业绩预告、业绩快报 | 業績公告、盈利警告、盈利預告 | 8-K Item 2.02 |
| deal | 重大资产重组、收购、重大合同 | 須予披露的交易、主要交易、非常重大的收購 | 8-K 1.01、2.01；SC TO、S-4、DEFM14A |
| capital | 增减持、回购、股权激励、增发、可转债、分红 | 翌日披露報表、股份購回、配售、股息 | 8-K 3.02、SC 13D/G、S-1、S-3、424B |
| governance | 董监高变动、股东大会、章程 | 董事名單、股東大會通告、章程 | 8-K 5.02、5.03、5.07；DEF 14A |
| risk | 监管函、问询函、处罚、诉讼、退市风险、停复牌 | 停牌、復牌、內幕消息（含調查） | 8-K 3.01、4.02；NT 10-K / NT 10-Q |
| filing-other | 其余 | 其余 | 8-K 7.01、8.01 等；条目号未取到的 8-K（`itemsKnown: false`） |
| procedural | 法律意见书、核查意见、独董意见等附件 | 翌日披露以外的表格附件 | 附件型（EX-…）不单列 |

验收用分层金标准（每个已开放市场 50 条），主类准确率 ≥ 90%（来源分类为主，应高于财经热点的 85%），拿不准的归 `filing-other`。

## 6. AI 摘要

**MVP 不调用 LLM。** 不调用时能给出的结构化要点（`facts`）：

- 业绩类：A 股从已抓的 `kpl-disclosure` 结构化数据带出预告净利润区间与同比；美股 8-K 2.02 只标「业绩发布」并链到申报索引。
- 并购、增减持、回购：标出来源分类原文与 8-K 条目号释义（例「Item 1.01 签订重大协议」）。
- 港股：不开放（第 2.1 节）。

**如果用户将来决定接入**（总索引第 6 节第 3 项目前为「MVP 不用」），只对**官方公告**做摘要，不对研报和新闻做摘要：

| 范围 | 每日篇数（估计） | 输入 / 篇 | 输出 / 篇 | Claude Haiku 5.5 | Claude Sonnet 5.5 |
|---|---|---|---|---|---|
| 研究池重要公告 | 约 150 | 约 8k token（正文前约 10 页） | 约 300 token | 约 $0.14 / 天，约 $4 / 月；Batch 半价约 $2 / 月 | 约 $2.85 / 天，约 $86 / 月；Batch 约 $43 / 月 |
| 全市场重要公告 | 约 1,500 | 同上 | 同上 | 约 $1.4 / 天，约 $43 / 月；Batch 约 $21 / 月 | 约 $28.5 / 天，约 $855 / 月 |

价格按 Anthropic 第一方 API 价目（Haiku 5.5 每百万 token 输入 $0.10、输出 $0.50，提示 ≤ 100k token 时；Sonnet 5.5 输入 $2、输出 $10；Batch 接口半价），取自本机 claude-api 参考资料 2026-11-03 的缓存，接入前要按官网核对。

接入时的约束：

- 每天费用上限与总开关写进工作流（环境变量），超限当天停止；API 密钥放 GitHub Actions 密钥，不进仓库。
- 摘要按公告 `id` 缓存，同一份公告永不重算。
- PDF 取文本需要新工具：运行器上装 `poppler-utils`（`pdftotext`，系统包，不进 `package.json`）或新增 npm 依赖 `pdfjs-dist`（需用户改变第 6 节第 2 项「不新增依赖」的决定）。扫描版 PDF 不做 OCR，标「无法摘要」。
- 防编造：摘要里出现的每个数字必须能在抽出的原文里找到，找不到的整条摘要丢弃；上线前人工核对 50 条，事实错误为 0、遗漏关键数字 ≤ 10% 才常设。
- 页面标「AI 摘要，可能有误，以原文为准」。

## 7. 验收标准

**数据核对**

1. 完整性（SEC）：任选 3 个营业日，用当天每日索引按收录规则手工筛出应收条目，`week.json` 应 100% 包含，或在 `truncated`（展示截取）/ `complete: false`（采集未完成）里如实计数，两者分开。
2. 完整性（巨潮，门槛通过后）：任选 3 天，三区之和与空 `plate` 对账；最后一页按 `ceil(total ÷ 30)` 实际取到；与三家交易所官网列表条数核对，差异写原因。
3. 准确性：随机 20 条，标题、时间、公司、链接与原文一致；20 个链接逐个打开为 200 且是对应文件（这 20 次请求记入验收报告）。
4. 分类：第 5 节金标准门槛；8-K 头文件取不到时 `itemsKnown: false` 且不进全市场范围。
5. 证券匹配：美股多类股、A 股交易所判断；匹配不到的显示来源原样代码，不得错配（抽 50 条，错配 0）。
6. 幂等与闸门：同一上游输入、同一时钟连续运行两次，`week.json` 与状态文件除 `checkedAt`、`fetchedAt` 外逐字节相同，闸门不提交。另测三种情况：
   - **跨午夜零新增**：周六北京时间 23:50 与周日 00:10 各跑一次，观测日不变，`asOf` 不变，第二次不提交；
   - **心跳到期**：把已提交版本的 `checkedAt` 改到 21 小时前再跑，闸门提交心跳版本；
   - **观测日前进但零条目**：新落地一个没有任何收录条目的营业日，`observedThrough` 前进，属于实质变化，提交。
7. 补齐与限额（录制的 SEC 响应，固定时钟）：
   - **停跑恢复**：状态文件的 `observedThrough` 停在 10 天前，一次运行补齐整个 7 天窗口，窗口外记录被删除；
   - **超过 800 份**：窗口内 1,200 份 8-K，第一次运行取前 800 份（研究池优先、其余从旧到新），第二次取完剩下 400 份，两次后 SEC 来源 `complete: true`；
   - **截取后重跑**：一批 8-K 已分类但被过滤或被 700 KiB 截取，重跑时不再请求它们的头文件；
   - **头文件持续失败**：同一份 8-K 跨 3 个运行日都取不到，转 `failed`，`itemsKnown: false`，之后不再请求；
   - **换运行器**：清空缓存、全新检出后重跑，结果相同。
8. 实时查询（录制响应，不联网）：上游请求数不超过 3（冷实例 4）；总时长到 8 秒时返回已得结果、`truncated: true` 与可续游标；用 A 公司的游标请求 B 公司返回 400；窗口在第一页固定，翻页时不漂移。

**页面实操**（桌面 1440 与 390 宽）：按市场、类别、研究池筛选，搜代码；刷新与复制网址恢复；外链属性正确；用夹具模拟并逐一核对可见状态——单源失败（carried）、全部失败、周末零新增、`truncated` 截取、`complete: false`、港股与 A 股「未开放」；实时查询 400、422、429（显示多少秒后可重试）、502 与不完整的提示；原文链接 404 时行旁的「官方检索」入口可用；底部弹层关闭后焦点回到触发按钮；公司详情「最新公告」在 Pages 与 Vercel 都能加载（美股一家）。

**工作流**：`scripts/workflow-step-verdict.mjs` 的单测覆盖（news, disclosures）=（failure, success）、（success, failure）、（success, success）、（skipped, skipped）、（success, cancelled）；上线前用 `inject_failure=news` 与 `inject_failure=disclosures` 各手动跑一次，核对：另一侧的文件照常提交、运行标红、兜底排程随后重跑。

**必须运行的检查**：`npm run typecheck`、`npm run test`、`npm run test:scripts`（解析用录制响应，覆盖 403、429、5xx、超时、返回 HTML、结构改版、空列表、游标循环、重叠窗口去重）、`node --test server/stockLookup.test.mjs`、`npm run lint`、`npm run build`、`npm run build:pages`。上线后两站按页面数据日期核对。

## 8. 工作流、风险与回滚

### 8.1 在 `finance-news.yml` 里的位置

公告与财经热点同一个工作流、同一次提交（不新增提交次数），但互不拖累。判定一律用步骤的 **`outcome`**（`continue-on-error` 生效之前的结果），不用 `conclusion`（`continue-on-error` 之后失败也记为 success）。

| 步骤 | `id` | 条件 | 失败时 | 写入 |
|---|---|---|---|---|
| 检出（现有） | `checkout` | — | 作业直接失败，后续步骤都不跑 | — |
| 兜底判断（现有，见下） | `fallback` | 仅排程触发 | — | — |
| 宏观日历（现有） | `calendar` | 非兜底跳过 | `continue-on-error`，沿用上次文件 | `public/data/macro-calendar.json` |
| 财经热点（现有，改为 `continue-on-error`） | `news` | 非兜底跳过 | 不写文件，后续步骤照常 | `public/data/finance-news/week.json` |
| 公告（新增，`timeout-minutes: 8`，`continue-on-error`） | `disclosures` | 非兜底跳过 | 部分来源失败：写文件、来源标 `carried`、步骤成功；**全部已启用来源失败**：不写文件、步骤失败 | `public/data/disclosures/week.json`、`data-raw/disclosures/state.json` |
| 提交（现有，条件改写） | `commit` | `${{ !cancelled() && steps.checkout.outcome == 'success' && steps.fallback.outputs.skip != 'true' }}` | — | `git add` 只加上面四个路径；失败的步骤不写文件，所以只提交成功的产物；之后照旧过 `data-commit-gate.mjs` |
| 派发 Pages（现有） | — | `steps.commit.outputs.changed == 'true'` | — | `gh workflow run pages.yml --ref main` |
| 标记结果（新增） | `verdict` | `${{ !cancelled() && steps.fallback.outputs.skip != 'true' }}` | 运行 `node scripts/workflow-step-verdict.mjs --news "${{ steps.news.outcome }}" --disclosures "${{ steps.disclosures.outcome }}"`，任一为 `failure` 时以非 0 退出，让本次运行标红 | — |

- **单侧失败**：新闻失败、公告成功 → 提交公告，运行标红；公告失败、新闻成功 → 提交新闻，运行标红；全部公告来源失败 → **先提交新闻，再标红**（提交步骤在标记步骤之前）。
- **兜底**：现有兜底只看「6 小时内有没有一次成功的手动派发运行」。由于单侧失败会被「标记结果」标红，这样的运行不算成功，排程兜底会再跑一次两步；重跑是幂等的（新闻与公告都只在有实质变化时提交），代价是多一次上游请求，可以接受。兜底判定为跳过时，所有采集、提交、标记步骤都不运行，运行结论为成功（与现状相同）。
- **没检出仓库**：检出失败时作业在第一步就失败，提交条件要求 `steps.checkout.outcome == 'success'`，不会在空目录里提交。
- **被取消**：条件用 `!cancelled()` 而不是 `always()`，取消后不再提交、不再标记；临时文件没替换正式文件，下次运行从上一版继续。
- **故障注入**：`workflow_dispatch` 增加输入 `inject_failure`（`none` 默认 / `news` / `disclosures`），只在手动运行时让对应脚本在写文件前以非 0 退出，用来在真实 Actions 上验证两种单侧失败；排程运行不读该输入。
- 每个生成脚本先写临时文件、校验通过才替换正式文件，失败时上一版好的文件原样保留。
- 并发沿用 `concurrency: finance-news`（不取消排队）；作业超时从 15 分钟调到 20 分钟。

### 8.2 风险

| 风险 | 缓解 |
|---|---|
| 一直取不到巨潮许可 | A 股公告保持未开放，已列为范围变化；`kpl-abnormal` 等现有页签不受本变更影响 |
| 港交所许可 | 不收录、不链接；如将来取得书面许可，另开变更 |
| SEC 8-K 头文件格式变化或缺失 | 退回 `submissions` JSON；仍失败则 `itemsKnown: false`，不进全市场范围 |
| 与财经热点同一工作流互相拖累 | 见 8.1：各自 `continue-on-error`，末尾统一标红 |
| 实时查询放大上游请求 | 规范网址共享缓存 30 分钟；冷却；固定每页 50 条；只有用户打开公司页才请求 |
| 付费 LLM 失控（三期） | 费用上限、总开关、按 `id` 缓存、试点两周 |

### 8.3 回滚（按顺序执行）

1. **停写并等在途写入结束**：
   - 从 `finance-news.yml` 删掉公告步骤、`verdict` 里对它的判断与 `inject_failure` 的公告选项，`git add` 白名单去掉 `disclosures/week.json` 与 `data-raw/disclosures/state.json`；新闻步骤可保留 `continue-on-error` 与末尾标红（行为与原来等价）。
   - 这个改动推上去之前，先确认 `gh run list --workflow finance-news.yml --status in_progress` 与 `--status queued` 为空；有在途运行就等它结束（它可能还会提交一次公告文件）。
   - 推上去后再看一次没有在途运行，`git pull`，确认 `main` 上最后一次改动 `public/data/disclosures/` 的提交早于停写提交。
2. **回滚兼容入口**：撤 `/invest/filings` 路由与导航（连同 `siteMap.test.ts`、`SectionChrome.test.tsx` 的顺序断言改动）、财经热点页首互链、公司详情「最新公告」区块；`kind=lookup-filings` 从 `server/stockLookup.mjs` 删除后，旧前端若仍请求会得到现有的「未知查询类型」错误，区块已撤所以无影响。
3. **清理生成文件**：`git rm -r public/data/disclosures/ data-raw/disclosures/`，并从 `dataset-specs.mjs`、`data-freshness-check.mjs` 删掉条目。
4. **两站核对**：`git ls-remote origin main deploy` 两个 SHA 相同后，用 Playwright 打开两站：导航没有「公告速递」，`/invest/news` 正常更新，公司详情页正常；按页面内容判断（Vercel 对缺失路径也返回 200）。
