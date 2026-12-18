# 财经热点页 Implementation Plan

> **For agentic workers:** 本计划由 dev_team 执行：Codex 负责数据流水线（Task 1–4），Kimi 负责前端（Task 5–6），Claude（manager）负责注册、集成、审查、发布（Task 7）。Steps 用 `- [ ]` 跟踪。**不要 git commit / push**——manager 统一提交（工作区有其他会话未提交的改动）。

**Goal:** 新增 `/invest/news`「财经热点」：最近 7 天华尔街见闻文章、热榜与重要快讯，按事件归并、分类，可按市场 / 主类 / 题材 / 作者组合 / 关键词筛选。

**Architecture:** GitHub Actions（Vercel Cron 准点派发）每天 2 次运行 `scripts/finance-news.mjs`，抓取 → 过滤 → 分类（主类 / 市场 / 资产）→ 归并事件 → 选本周要闻 → 写 `public/data/finance-news/week.json`。前端只读这份静态文件；题材和作者组合的匹配在浏览器里做。

**Tech Stack:** Node 24 ESM 脚本 + `node:test`；React + TS + Vitest；现有 `scripts/lib/json-io.mjs`、`scripts/lib/dataset-specs.mjs`、`src/utils/dataJson.ts`。

**Spec:** `docs/superpowers/specs/2026-12-18-finance-news-design.md`（先读它）。

## Global Constraints

- 时间窗：北京时间今天加前 6 天。分组日期一律按 `Asia/Shanghai` 计算。
- 每条只存：标题、摘录（≤100 字，超出截断并加「…」）、时间、来源、原文链接、标签。不存正文 HTML 或图片；付费条目不收。
- 普通快讯（`score=1`）不收，只收 `score=2`。
- 本周要闻：最多 8 个事件；每个主类最多 3 个，每家公司（取第一个 symbol）最多 2 个；最多 2 席留给北京时间今天的事件；`unverified` 的事件不进入。
- 文件：`public/data/finance-news/week.json` 紧凑 JSON（indent 0），未压缩不超过 700 KiB（首抓实测去重后 561 条；gzip 后约为三分之一）。超出时先删掉文章的 `excerpt`（快讯保留），仍超出就让脚本失败。
- 失败处理：单个接口失败时保留上一版在窗口内的同类条目，`sourceStatus.<x> = 'carried'`；三个接口全部失败则不写文件、退出码 1。
- 请求间隔 ≥1 秒，超时 20 秒，最多重试 2 次；返回 403/429 立即放弃该接口。UA 用 `Mozilla/5.0 (compatible; market-data-bot/1.0)`。
- 新 `.tsx` 不写 `style={{`；外链加 `target="_blank" rel="noreferrer"`；不用 `dangerouslySetInnerHTML`。
- 文案面向读者：不出现内部文件名，固定写「不构成投资建议」。

## 数据契约（Task 1–4 产出，Task 5–6 消费）

```ts
type CategoryId = 'macro' | 'policy' | 'company' | 'industry' | 'market' | 'geo' | 'other'
// 宏观与央行 / 政策与监管 / 公司与财报 / 产业与科技 / 市场与资金 / 地缘与大宗 / 其他
type MarketId = 'cn' | 'hk' | 'us' | 'global'
type AssetId = 'equity' | 'rates' | 'fx' | 'commodity'
type SourceState = 'ok' | 'carried' | 'error'

interface NewsItem {
  id: string              // 'wscn:article:3788332' | 'wscn:live:2990123'
  kind: 'article' | 'live'
  title: string
  excerpt: string | null  // ≤100 字
  url: string             // http(s) only
  publishedAt: string     // ISO UTC
  day: string             // 北京日期 YYYY-MM-DD
  category: CategoryId
  markets: MarketId[]     // 可空数组
  assets: AssetId[]
  symbols: string[]       // 源站给的代码，原样大写
  important: boolean      // 快讯 score=2
  unverified: boolean     // 标题含 据知情人士/知情人士/爆料/传闻/据悉…称 等
  pageviews: number | null
  eventId: string
}
interface NewsEvent {
  id: string              // 最早那条 item 的 id，跨运行稳定（见 Task 3）
  itemIds: string[]       // [0] 是代表条目
  category: CategoryId
  markets: MarketId[]     // 所含条目的并集
  latestAt: string
  day: string             // 代表条目的北京日期
}
interface Headline { eventId: string; reason: 'week-hot' | 'day-hot' | 'important' | 'followups'; rank: number | null; count: number }
interface HotEntry { rank: number; title: string; url: string; publishedAt: string; pageviews: number; itemId: string | null }
interface FinanceNewsWeek {
  schemaVersion: 1
  fetchedAt: string
  window: { from: string; to: string }  // 北京日期
  sourceStatus: { articles: SourceState; hot: SourceState; lives: SourceState; errors: string[] }
  counts: { items: number; events: number }
  items: NewsItem[]        // publishedAt 倒序
  events: NewsEvent[]      // latestAt 倒序
  headlines: Headline[]    // 0–8，已排好序
  hot: { day: HotEntry[]; week: HotEntry[] }  // 原样名次；week 保留前 20
}
```

文件外面套 `envelopeFor('finance-news/week.json', body)`，前端读取时先 unwrap 再解析。

## Review Focus

1. **源站返回空列表或结构改版**（如 `data.items` 缺失）：读者应看到上一份数据和「部分来源没更新」提示，不能看到空页。→ Task 3 测 carried，Task 6 测 partial 提示。
2. **北京时间零点前后发布的条目**（UTC 15:59 和 16:01）要分到不同的日子。→ Task 1 测 `beijingDay`。
3. **短代码误报**：英文标题里的 `MSFT` 应命中，但「AI」「GOOG」作单词片段时不应命中；中文「白银」应命中 SLV，「白银时代」这种不应命中。→ Task 5 测别名的负例。
4. **数字冲突不合并**：「美联储加息25个基点」和「美联储加息50个基点」必须是两个事件。→ Task 3 测。
5. **筛选后结果为空**：显示「没有符合条件的事件」和「清除筛选」，不能显示「本周没有新闻」。→ Task 6 测。

---

### Task 1: 华尔街见闻采集与解析（Codex）

**Files:**
- Create: `scripts/lib/finance-news/wscn.mjs`
- Create: `scripts/fixtures/finance-news/{articles.json,hot.json,lives.json}`：真实响应，各取一页，录制后删掉 `content` HTML 字段以减小体积
- Test: `scripts/finance-news.test.mjs`

**Interfaces — Produces:**
- `WSCN_HOSTS = ['https://api-one-wscn.awtmt.com', 'https://api-one.wallstcn.com']`：按顺序尝试，第一个能通的用到底
- `parseArticles(payload) → RawItem[]`；`parseLives(payload) → RawItem[]`（只留 `score>=2`）；`parseHot(payload) → { day: RawHot[], week: RawHot[], offlineIds: string[] }`
- `RawItem = { id, kind, title, excerpt, url, publishedAt, symbols, channels, important, pageviews: null }`
- `beijingDay(iso) → 'YYYY-MM-DD'`；`clip(text, 100) → string|null`
- `fetchPaged({ path, params, stopWhen(items) → boolean, maxPages }) → { items, error }`：按游标翻页，`next_cursor` 为空、或和上一页重复、或满足 `stopWhen` 时停止

**过滤规则（在 parse 里做）：**
- 丢弃付费条目：`is_priced || is_paid || is_in_vip_privilege`。
- 丢弃标题匹配 `/早餐FM|见闻历|送礼|年终礼遇|直播预告/` 的条目。
- 丢弃时间比当前晚 5 分钟以上的条目，以及 url 不是 http(s) 的条目。
- 快讯没有 `title` 时，用 `content_text` 前 60 字作标题，`excerpt` 置为 null。
- 文章的 `excerpt` 用 `content_short`，快讯用 `content_text`（如果和标题重复就去掉标题部分）；都先转纯文本再截断。

- [ ] Step 1: 先用真实接口各录一页 fixture（只读 GET，请求间隔 1 秒）。
- [ ] Step 2: 写失败测试：fixture 解析出的条数大于 0；字段齐全；付费和广告样本被过滤（可以往 fixture 副本里注入一条 `is_priced: true` 和一条「年终礼遇」）；`beijingDay('2026-12-17T15:59:00Z') === '2026-12-17'`，`beijingDay('2026-12-17T16:01:00Z') === '2026-12-18'`；`clip` 截到 100 字并加「…」；`parseLives` 丢弃 `score=1`；`fetchPaged` 用注入的 fetch 测游标重复时停止，以及 429 时返回 error 且不重试。
- [ ] Step 3: 实现，跑 `node --test scripts/finance-news.test.mjs`，通过。

### Task 2: 主类 / 市场 / 资产规则与金标准（Codex）

**Files:**
- Create: `scripts/lib/finance-news/taxonomy.mjs`
- Create: `scripts/fixtures/finance-news/golden.json`：150 条 `{ title, excerpt, kind, channels, expected: { category, markets } }`
- Test: `scripts/finance-news.test.mjs`（追加）

**Interfaces — Produces:**
- `TAXONOMY_VERSION = 1`
- `classify(raw: RawItem) → { category, markets, assets, unverified }`

**规则：**
- **主类**：每个主类一组 `{ pattern: RegExp, weight }`，另配负词。标题命中算 3 分，摘录命中算 1 分。最高分 ≥3 且唯一时取该类，否则归 `other`。按「主体＋动作」判断：央行/美联储/议息/CPI/非农/国债收益率 → macro；国常会/证监会/财政部/关税/出口管制/政策 → policy；财报/营收/净利/指引/回购/并购/IPO/上市首日/退市 → company；产能/量产/发布（产品）/技术/芯片/模型 → industry；美股/A 股/指数/收涨/收跌/资金/期权到期/成交额 → market；冲突/制裁/油轮/原油/黄金/白银/铜 → geo。
- **市场**：快讯先按 channels 映射（`a-stock-channel`→cn，`hk-stock-channel`→hk，`us-stock-channel`→us）。再按关键词：A股/沪指/深成指/创业板/科创板/北向 → cn；港股/恒指/恒生/港交所 → hk；美股/纳指/标普/道指/华尔街/美联储 → us。命中 ≥2 个市场，或只命中「全球/欧央行/日本央行/英国央行/欧元/日元」时，记为 `['global']`。
- **资产**：`forex-channel` 或「美元/日元/人民币/汇率」→ fx；`bond-channel` 或「国债/收益率/利率」→ rates；`gold/commodity` 频道或「原油/黄金/白银/铜/商品」→ commodity；涉及股票或指数 → equity。
- **unverified**：标题命中 `/知情人士|爆料|传闻|据悉.{0,10}称|消息人士/` 即为 true。

- [ ] Step 1: 冻结 golden.json。从一次真实的 7 天抓取里分层抽 150 条，每个主类至少 15 条，含快讯 30 条。逐条人工标注 expected，标注时不看规则输出。
- [ ] Step 2: 写测试 `golden accuracy`：主类准确率 ≥0.85，`other` 占比 ≤0.15；markets 和 expected 完全一致的比例 ≥0.80。测试里打印混淆矩阵（`console.error`）。
- [ ] Step 3: 实现规则，跑测试直到达标。只改规则不改阈值；实在达不到，就把低置信样本的 expected 也标成 other，并在报告里说明。

### Task 3: 事件归并、本周要闻、组装文件（Codex）

**Files:**
- Create: `scripts/lib/finance-news/cluster.mjs`、`scripts/finance-news.mjs`
- Test: `scripts/finance-news.test.mjs`（追加）

**Interfaces — Produces:**
- `clusterItems(items: NewsItem[], previousEvents: NewsEvent[]) → NewsEvent[]`（同时回填每条 item 的 `eventId`）
- `pickHeadlines(events, itemsById, hot, now) → Headline[]`
- `buildWeek({ previous, articles, lives, hot, now }) → FinanceNewsWeek`：这三个入参都是 `{ items|data, error }` 形式
- CLI：`node scripts/finance-news.mjs [--out FILE]`

**归并：**
- 文章 id 与快讯 `article` 字段指向的同一篇文章 → 并入该文章所在的事件。
- 其余按时间先后贪心合并：候选事件需满足四条：时间差 ≤48 小时；主类相同；标题规范化（去标点、统一全半角、转小写）后字符二元组 Jaccard ≥0.5；标题中的数字集合不冲突（两边都有数字且没有交集，就不合并）。只和事件的代表条目比较，不传递。
- 事件 id 沿用上一份文件里包含该条目的事件 id；新事件取最早一条的 item id。代表条目的优先级：热榜 > 重要快讯 > 最新文章。

**本周要闻（`pickHeadlines`）：**
- 候选是满足以下任一条件、且 `unverified=false` 的事件：代表条目在周榜（reason `week-hot`，rank 为名次）；在日榜（`day-hot`）；含重要快讯（`important`）；条目数 ≥3（`followups`，count 为条数）。
- 排序：week-hot 名次 → day-hot 名次 → important 按时间新到旧 → followups 按条数多到少。
- 按顺序填入，同时守住两个上限：每个主类最多 3 个，每个首个 symbol 最多 2 个。
- 当天留位：如果填满 8 个后今天的事件不足 2 个，而候选里还有今天的事件，就用它们替换排在最后的非今天事件，直到今天的事件够 2 个或候选用完。

**组装与保留：**
- 合并上一份文件的 items 与新抓到的 items，按 id 去重，新抓的覆盖旧的。只保留窗口内的条目。
- 热榜 `offlineIds` 里的条目直接删除。
- 某个接口出错时，保留上一份文件中该 kind 的条目，状态记为 `carried`。三个接口都出错就抛异常。
- 写文件用 `writeJsonIfChanged`，比较除 `fetchedAt`、`generatedAt` 以外的全部内容。
- 文件超过 300 KiB 时，先清空文章 excerpt；仍超出就抛异常。

- [ ] Step 1: 写测试：
  - 「美联储加息25个基点」与「美联储加息50个基点」是 2 个事件；两条近似标题、相差 10 小时的是 1 个事件；
  - 上一份文件里的事件 id 在本次运行中保持不变；
  - 主类上限：5 个同属 macro 的热榜事件只入选 3 个；
  - 当天留位按上述规则生效；unverified 的事件不入选；
  - 文章接口出错时保留上一份的文章、状态为 carried；三个接口都出错时抛异常；
  - 超出体积时文章 excerpt 被清空；`offlineIds` 里的条目被删除；
  - 窗口：`now=2026-12-18T12:00Z` 时 window 是 `2026-12-12` 到 `2026-12-18`。
- [ ] Step 2: 实现，测试通过。
- [ ] Step 3: 真实运行 `node scripts/finance-news.mjs`（首次会补七天，文章最多 18 页、快讯最多 6 页）。检查输出：window 正确，items 约 400–600 条，headlines 6–8 条，文件 <700 KiB。在报告中贴出 headlines 的标题和 reason。

### Task 4: 发布接线（Codex）

**Files:**
- Create: `.github/workflows/finance-news.yml`：仿照 `us-market-news.yml`，排程 cron `'10 0,12 * * *'`（GitHub 兜底，比准点晚 40 分钟）加 `workflow_dispatch`；只 `git add -- public/data/finance-news/week.json`；提交信息用 `data(finance-news): 更新财经热点 $(TZ=Asia/Shanghai date '+%Y-%m-%d %H:%M')`；有变化时派发 pages.yml
- Modify: `scripts/lib/dataset-specs/us.mjs`：新增 `'finance-news/week.json'` 规则（如有更合适的 specs 文件，放那里）。`frequency: 'intraday'`、`calendar: 'days'`、`expectedLagDays: 2`；`asOf` 取 items 中最新的 publishedAt 日期；`sourceStatus` 中有任一项不是 ok 时，status 记为 `partial`
- Modify: `scripts/data-freshness-check.mjs`：新增 THRESHOLDS 项 `financeNews: { unit: 'days', max: 2 }`，并加一项巡检 `financeNews.latest`（「财经热点 · 最新一条发布日期」），写法参照 `checkUsFeeds`
- Modify: `server/functions/cron-dispatch.js`：WORKFLOWS 白名单加 `'finance-news.yml': { skipIfSucceededWithinMinutes: 360, ignoreScheduledRuns: true }`
- Modify: `vercel.json` crons：加 `{ "path": "/api/market-data/cron-dispatch?workflow=finance-news.yml", "schedule": "30 23,11 * * *" }`。如果 Hobby 限制每条 cron 每天只能触发一次，就拆成两条
- Modify: `package.json` 的 `test:scripts` 无需改（它已经 glob `scripts/*.test.mjs`）

- [ ] Step 1: 补上相关测试：`scripts/dataset-specs-us.test.mjs` 里新增 spec 的用例，`scripts/data-freshness-check.test.mjs` 里新增巡检项的用例，`server/functions/cron-dispatch*.test.mjs` 若断言了白名单就同步更新。
- [ ] Step 2: 跑 `npm run test:scripts`、`npm run lint`、`npm run test:functions`，全部通过。
- [ ] Step 3: 用 Task 3 的真实输出重新生成带外壳的 `week.json`，确认 `node scripts/data-freshness-check.mjs` 里 financeNews 这一项是正常。

### Task 5: 前端数据层：解析、匹配、筛选（Kimi）

**Files:**
- Create: `src/features/finance-news/types.ts`：照抄上面的数据契约，另加 `FinanceNewsView = FinanceNewsWeek & { itemsById: Map<string, NewsItem>; eventsById: Map<string, NewsEvent> }`
- Create: `src/features/finance-news/parse.ts`：`parseFinanceNews(value: unknown): FinanceNewsView`，结构不合法时抛错
- Create: `src/features/finance-news/labels.ts`：`CATEGORY_LABEL`、`MARKET_LABEL`、`ASSET_LABEL`、`REASON_LABEL`（「见闻周榜 #2」「见闻日榜 #1」「见闻重要快讯」「3 条跟进报道」）
- Create: `src/features/finance-news/relevance.ts`
- Create: `src/features/finance-news/filters.ts`
- Create: `src/features/finance-news/__fixtures__/week.sample.json`：按契约手写约 30 条，覆盖 7 个主类、4 个市场、跨天、一个 3 条报道的事件、一条 unverified
- Test: `src/features/finance-news/{parse,relevance,filters}.test.ts`

**Interfaces — Produces:**
- `THEME_TERMS: Record<MidTermTheme['id'], string[]>`：每个题材 8–15 个有区分度的词或词组。例：ai → `['大模型','算力','数据中心','GPU','AI芯片','推理','OpenAI','Anthropic','英伟达']`；oncology → `['MRD','ctDNA','肿瘤','癌症疫苗','个体化疫苗','液体活检']`；adas → `['智驾','智能驾驶','Robotaxi','NOA','激光雷达','自动驾驶']`；robotics → `['人形机器人','机器人','灵巧手','减速器','Optimus']`；cn-semis → `['中芯','长江存储','长鑫','国产芯片','光刻','出口管制','华为昇腾','存储芯片']`；biotech-global → `['创新药','对外授权','License-out','BIOSECURE','III期','FDA批准']`。另外合并 `midTermTheme(id).companies` 里每家公司的 `name`（≥2 字）。
- `ownerAliases(): Array<{ code: string; terms: string[] }>`：来源是 `OWNER_LINES`（`src/features/investment-plan/ownerPortfolio.ts`）的 code 和 name，再加人工表 `EXTRA_ALIASES`（如 GOOG → 谷歌/Alphabet/Google；MSFT → 微软/Microsoft；TSM → 台积电/TSMC；AVGO → 博通/Broadcom；MRVL → 迈威尔/Marvell；AXP → 美国运通/American Express；NTRA → Natera；RKLB → Rocket Lab；CBRS → Cerebras；SLV → 白银）。
- `matchThemes(item: NewsItem): MidTermTheme['id'][]`；`matchOwner(item: NewsItem): string[]`（返回命中的代码）。在 `title + ' ' + excerpt` 上匹配，另外直接比对 `item.symbols`。
  - 英文词和代码必须前后都是非字母数字才算命中。
  - 长度 ≤3 的英文代码只认 `symbols` 精确命中，或者名称和别名命中。
  - 中文别名在 `NEGATIVE_CONTEXT`（如 `白银时代`、`白银市`）里出现时不算命中。
- `type NewsFilter = { market: MarketId | 'all'; category: CategoryId | 'all'; theme: MidTermTheme['id'] | 'all'; mine: boolean; q: string; asset: AssetId | 'all'; signal: 'all' | 'important' | 'hot' }`
- `filterFromSearch(params: URLSearchParams): NewsFilter`；`filterToSearch(f: NewsFilter): URLSearchParams`（默认值不写进 URL）
- `filterEvents(view: FinanceNewsView, f: NewsFilter): NewsEvent[]`：事件里任一条目命中就保留。`q` 不区分大小写，匹配标题、摘录、symbols。
- `groupByDay(events): Array<{ day: string; events: NewsEvent[] }>`：日期倒序

- [ ] Step 1: 写测试，至少覆盖：
  - parse：合法 fixture 能解析；缺 `items` 时抛错。
  - relevance：`'Microsoft (MSFT) beats'` 命中 MSFT；`'GOOGLE'` 命中 GOOG（别名）；`'AIGC 应用'` 不命中 ai 题材里的英文词片段；`'白银时代'` 不命中 SLV、`'白银价格创新高'` 命中 SLV；symbols 含 `'TSM'` 时命中。
  - filters：URL 往返不变；默认 filter 序列化为空串；`mine=true` 只留命中事件；组合筛选；空结果返回 `[]`。
- [ ] Step 2: 实现，跑 `node scripts/run-vitest.mjs run src/features/finance-news`，通过。

### Task 6: 页面（Kimi）

**Files:**
- Create: `src/pages/FinanceNews.tsx`（默认导出）
- Create: `src/features/finance-news/components/{HeadlineList,DayTimeline,EventCard,HotBoard,NewsFilters}.tsx`
- Create: `src/features/finance-news/financeNews.css`：类名前缀 `fn-`，颜色和字号用全站现有 CSS 变量
- Test: `src/pages/FinanceNews.test.tsx`

**Interfaces — Consumes:** Task 5 的全部接口；用 `loadDataset('finance-news/week.json')` 或仿照 `src/features/us-data-center/feeds.ts` 的 `useStaticData` 读取，再交给 `parseFinanceNews` 解析。UI 组件复用 `src/components/ui` 的 `Page / Card / Callout / EmptyState / LoadError`。

**页面结构**（与 spec §3 线框一致，文案照下面写）：
- **标题**「财经热点」，副标题「最近一周的财经要闻，按事件整理。只列标题和摘录，点开读原文。不构成投资建议。」
- **元信息行**：「{window.from 月日}–{window.to 月日} · 每天更新两次 · 最近更新 {fetchedAt 北京时间 MM-DD HH:mm}」。再加一行「近 7 天 {counts.items} 条 / 归并为 {counts.events} 个事件」，以及两个链接：「看实时快讯 →」指向 `/invest/us-data?tab=flash`，「美股英文新闻 →」指向 `/invest/us-data?tab=news`。
- **过期与缺源提示**：`fetchedAt` 超过 26 小时，显示 Callout「新闻已有 N 小时没有更新，可能缺少最新消息。」；`sourceStatus` 中有 carried 或 error 时，显示「部分来源本次没有取到，列表可能不完整。」
- **本周要闻**：按 `headlines` 顺序渲染 EventCard，每张卡显示 REASON_LABEL。
- **筛选条**：市场、主类、题材三个下拉；「与我相关」开关（默认关）；搜索框；「更多」展开后有资产和来源信号；有筛选时显示「清除筛选」。所有状态写进 URL，用 `useSearchParams` 和 `filterToSearch`。
- **按天回看**：`groupByDay(filterEvents(...))`。今天和昨天默认展开，其余折叠；每天默认显示 5 个事件，点「展开当天全部 N 个」显示全部。分组标题写「12 月 18 日 周五 · N 个事件」。
- **EventCard**：
  - 标签行：主类、市场、理由（如有）、「待核实」（unverified）。
  - 标题是外链；下面是摘录，最多两行，CSS 用 line-clamp。
  - 元信息：「{HH:mm 或 MM-DD} · 华尔街见闻 · {n} 条相关报道 [展开]」。展开后列出其余条目的标题、时间和外链。
  - 有命中时显示「相关：AI 主题 · MSFT」。题材链接到对应的 `theme.path`。
- **见闻热榜**：日榜 / 周榜切换，显示名次、标题外链和日期。标题旁注明「原样保留源站名次，与上方本站选择无关」。
- **空结果**：显示 EmptyState「没有符合条件的事件」，并带「清除筛选」按钮。
- **页脚**：「新闻按规则自动归类，可能有遗漏、误分类或后续更正；重要事实请核对原始公告。来源：华尔街见闻。不构成投资建议。」

- [ ] Step 1: 写测试（MemoryRouter，mock 掉读取，喂入 fixture）：
  - 默认渲染出本周要闻和按天分组；
  - 选「美股」后只剩美股事件，URL 带 `market=us`；
  - 打开「与我相关」后结果正确；无结果时显示空态，点「清除筛选」恢复；
  - `fetchedAt` 设为 30 小时前时显示过期提示；`sourceStatus.lives='carried'` 时显示缺源提示；
  - 外链带 `rel="noreferrer"`；
  - 「展开当天全部」生效。
- [ ] Step 2: 实现，跑 `node scripts/run-vitest.mjs run src/pages/FinanceNews.test.tsx src/features/finance-news`，通过。
- [ ] Step 3: 跑 `npm run lint` 和 `npx tsc --noEmit -p tsconfig.json`，通过。

### Task 7: 注册、集成与发布（Claude manager）

**Files:**
- Modify: `src/App.tsx`：加 lazy import `FinanceNews` 和 `<Route path="/invest/news" …/>`
- Modify: `src/data/siteMap.ts`：在「市场与周期」的 `/watch` 后插入 `{ path: '/invest/news', label: '财经热点', short: '最近一周要闻，按事件归类', desc: '华尔街见闻最近 7 天的文章、热榜与重要快讯，按事件归并，分宏观与央行、政策与监管、公司与财报等六类；可按市场、六个中线题材、作者组合与关键词筛选；只列标题与摘录，链接原文；每天更新两次，不构成投资建议' }`。如有关键词别名表，就加 `['热点','新闻','头条','快讯','华尔街见闻']`
- Modify: `src/utils/seo.ts`：加 `'/invest/news'` 条目，`noindex: true`
- 这三个文件里有其他会话未提交的改动，只暂存本任务的修改块（用 `git diff` 生成补丁后 `git apply --cached`）

- [ ] Step 1: 注册路由、导航和 SEO，跑 `node scripts/run-vitest.mjs run src/data/siteMap.test.ts src/components/SectionChrome.test.tsx`，通过。
- [ ] Step 2: 跑完整门禁：`npm run lint`、`npm run typecheck`、`npm run test`、`npm run test:scripts`、`npm run build`。
- [ ] Step 3: 审查 Codex 和 Kimi 的改动（代码和文案），本地用 Playwright 打开 `/invest/news` 看桌面和 375px 两种宽度。
- [ ] Step 4: 用显式路径提交并推送 `main`。代码改动会立即同步到 `deploy`。然后触发 `finance-news.yml` 和 `pages.yml`。
- [ ] Step 5: 用 Playwright 打开两站线上页面，核对数据日期和本周要闻；随机抽 10 条，与见闻原页核对标题、时间和链接。确认 `git ls-remote origin main deploy` 两个 SHA 一致。
- [ ] Step 6: 在 `docs/data-maintenance.md`「部署预算」表加一行 finance-news（每天 2 次）。
