# 全站蒲公英：统一索引 + ⌘K 全文搜索 + 全站网络页

日期：2026-12-01 · 状态：设计稿（待 Codex 评审） · 用户选择方案 B（搜索 + 蒲公英页都做）

## 1. 问题

- `⌘K` 面板（`src/components/CommandPalette.tsx`）只搜 `SEARCHABLE_PAGES`（88 条，标题/说明/拼音）和 `company-index.json`（1555 家公司名称/代码）。
- `public/sitemap.xml` 有 2045 个地址；书的章节、ETF 笔记、主题研究公司、固态电池公司、宏观大师文章、策略实验室研究、开盘啦/同花顺/几星的子页签、各页 `?tab=` 视图、所有正文，现在都搜不到。
- 蒲公英网络（`src/features/knowledge/*`）只用于私人 Obsidian 资料库，需访问码。

## 2. 目标 / 非目标

目标
1. 构建期生成一份**统一站点索引**：每个公开页面、页签、内容条目一条记录，带能直接落到页签/小节的地址。
2. `⌘K` 能搜到上述所有条目，并能**全文**命中正文（显示命中片段），回车跳到对应页签或小节。
3. 新页面 `/explore`「全站蒲公英」：复用现有 3D 蒲公英引擎，种子 = 站内条目，按栏目聚团，亮线 = 真实站内链接；搜索高亮、点击聚焦、侧栏摘要 + 打开。

非目标
- 不把私人知识库、加密报告、本机数据、云端运行时内容放进公开索引（见 §6）。
- 不做服务端搜索、不引入外部搜索服务；全部静态文件 + 前端检索。
- 不改现有页面的地址与内容。

## 3. 数据：统一索引

### 3.1 生成

- 新脚本 `scripts/build-site-index.mjs`（纯 Node，TS 源用 esbuild 打包导入，同 `scripts/lib/site-routes.mjs` / `build-company-index.mjs` 的做法）。
- 接入 `prebuild`、`predev`、`build:pages`（在 `build-company-index.mjs` 之后）。
- **产物不入库**（加 `.gitignore`）：内容来自代码和已入库数据，构建时重算；避免每天数据提交带出大 diff。生成失败不能让构建失败：打印警告并写一份只含页面注册表的最小索引。
- 输出确定性：同样输入 → 字节相同（排序稳定、无时间戳；`generatedAt` 取输入里最新的日期）。

### 3.2 文件

`public/data/site-index.json`（元数据，⌘K 首次打开时加载，目标 gzip ≤ 150 KB）

```ts
interface SiteIndex {
  version: 1
  generatedAt: string
  clusters: { id: string; label: string }[]          // 蒲公英聚团 & ⌘K 分组
  entries: SiteIndexEntry[]
  edges: [number, number][]                           // entries 下标，真实站内链接（去重，无向）
  text: { kind: string; file: string; chunks: number }[] // 全文分片清单
}
interface SiteIndexEntry {
  id: string          // 稳定唯一；页面就是 u
  u: string           // 不含 base 的站内地址，可带 ?tab= / #anchor
  t: string           // 标题
  k: EntryKind
  c: string           // cluster id
  s?: string          // 摘要 ≤ 140 字
  p?: string          // 拼音首字母（标题含汉字时）
  q?: string          // 全拼（同上）
  up?: number         // 父条目下标（页签 → 页面，章节 → 书，公司 → 列表页）
  a?: 1               // 已舍弃，排最后
  f?: 1               // 需整页跳转（isStaticToolPath / isNotesPath / 外链）
}
type EntryKind = 'page' | 'tab' | 'chapter' | 'note' | 'master' | 'study' | 'strategy'
  | 'trend' | 'trend-company' | 'solid-company' | 'industry' | 'ai' | 'section'
```

研究公司库（`/research-notes/:market/:code`，1555 家）**不重复进 entries**：前端照旧用 `company-index.json` + `searchCompanies`（代码精确/前缀排序已调好）。蒲公英页把它们作为「公司库」聚团的种子，从 company-index 合成。

`public/data/site-text-<kind>.json`（全文分片，按需加载）

```ts
interface SiteTextShard { kind: string; chunks: { e: string; h?: string; u?: string; x: string }[] }
// e = 条目 id（公司全文用公司页路径）；h = 小节标题；u = 小节地址（带 #anchor）；x = 纯文本
```

- Markdown 转纯文本：去掉代码块、图片、表格分隔线、HTML；保留表格单元格文字；按 `##`/`###` 切块，每块 ≤ 1200 字，超出再切。
- 分片：`chapter`（书 ~0.9 MB 源）、`note`（ETF 笔记 ~1.4 MB 源，去表格噪音后更小）、`master`、`trend-company`（只取 headline/core/moat/concern/profile/drivers/falsification）、`company`（research-notes 的 headline/thesis/risk/moat）、`misc`（策略研究摘要、AI 方向、行业树节点等短文本）。
- 预算：全部分片源文本 ≤ 4 MB，单片 ≤ 1.5 MB；超出脚本报警告。

### 3.3 收录来源（v1）

| 来源 | 文件 | 地址 | 量 |
|---|---|---|---|
| 页面注册表 | `src/data/siteMap.ts` `SEARCHABLE_PAGES` | path | 88 |
| 未登记的静态路由 | 开盘啦 13 / 同花顺 7 / 几星 6 子页签（`KplTabs.tsx`、`ThsTabs.tsx`、`JixingTabs.tsx` 的页签数组）| `/market-mood/<k>` 等 | 26 |
| 页内 `?tab=` 视图 | strategy-lab 11、verified 9、future-trends 12、industry-landscape 18、us-data ~20、research-notes 5、national-team 6、investment-plan-2026 8、monitor 9、macro-masters 2、index-valuation 2 | `?tab=<k>` | ~100 |
| 书章节 + 小节 | `src/pages/FirstBook.tsx`（done/draft）+ `public/first-book/*.md` | `/first-book/read/<file>`，小节 `#chapter-section-N` | 57 |
| ETF 笔记 | `src/data/notes.ts` + `public/notes/*.md` | `/notes/<slug>` | 80 |
| 宏观大师文章 | `docs/research/macro-masters/*/README.md` | `/invest/macro-masters/<slug>` | 9 |
| 策略实验室研究 | `StrategyLab.tsx` `LAB_STUDIES` | `/invest/strategy-lab?tab=<tab>#<id>` | 74 |
| 已验证策略 | `VerifiedStrategies.tsx` | `/invest/verified?tab=<id>` | 9 |
| 主题研究公司 | `src/data/futureTrendsResearch.index.json` + 详情 JSON | `/future-trends/company/<id>` | 651 |
| 固态电池公司 | `src/data/solidState/mcpSnapshot.json` | `/future-trends/solid-state/<id>` | 68 |
| AI 实验室方向 | `src/data/aiLab.ts` | `/ai/<slug>` | 14 |
| 研究公司库 | `company-index.json`（前端已有）+ `public/data/{us,cn,hk,adr}.json` 全文 | `/research-notes/<m>/<code>` | 1555 |

TS/TSX 源里的数组优先用 esbuild 导入；导入会拖进 React 组件的（StrategyLab、VerifiedStrategies），把数据数组抽到相邻的 `*.data.ts` 再由组件和脚本共用——不用正则解析 TSX。

后续（v2，不在本次）：指数全景 63 条、行业树节点逐条、站点更新日志、`public/research/**` 原始研报正文。

### 3.4 聚团（cluster）

页面按 `INVEST_GROUPS` 的组归团（规则与书 / 我的组合 / 今天做什么 / 研究一家公司 / 候选与决策 / 估值与工具 / 研究与检验 / 实验观察 / 三方平台…），其余：书章节 → 规则与书；ETF 笔记 → ETF 笔记；主题研究公司 + 固态 + 行业 → 主题研究；研究公司库 → 公司库（蒲公英页内按市场着色）；AI → AI 实验室；博客/自由之路/关于 → 其他。

### 3.5 链接图（edges）

只收真实存在的链接，不造边：
1. 层级：页签 ↔ 所属页面（`tabOf`、子页签、`?tab=`）；章节 ↔ 书目录；公司 ↔ 所属列表页。
2. Markdown 互链：章节之间相对链接（`](第26章-公司.md)`）、笔记之间、大师文章里指向站内的链接。
3. 结构化引用：`industryEtf.json` `referenceUrl` → 笔记；`industryCompanyLinks` 的公司名 → 公司页；主题研究公司与研究公司库同代码 → 互连。
4. 页面组件里的站内链接：从 `App.tsx` 取「路由 → 组件文件」，扫描该组件所在 feature 目录里的 `to="/…"`、`path: '/…'`、`href: '/…'`，落到索引里存在的条目才连。

## 4. ⌘K 升级

- 打开面板时并行取 `company-index.json` 与 `site-index.json`（已有的懒加载与失败重试机制照搬）。
- 有查询词时分组：**公司**（不变）→ **页面与页签** → **研究与文章**（章节/笔记/大师/研究/主题公司…）→ **正文命中**。
- 元数据检索：沿用 `searchPages` 的规则（每个词都要命中；标题开头 > 标题包含 > 拼音 > 摘要/路径；已舍弃最后），推广到 `SiteIndexEntry`。
- 全文：查询 ≥ 2 个字符且停顿 200 ms 后，按需加载分片（首次加载显示“正在载入全文…”），中文直接子串匹配（每个词都要出现在同一块里）；每个条目只出最好的一块；最多 12 条；片段取命中前后各 ~30 字，命中词 `<mark>`。在 Web Worker 里跑与否：先主线程，实测 4 MB 文本单次检索 > 30 ms 再挪 Worker。
- 跳转：`u` 带 `?tab=`/`#anchor` 直接 navigate；`f` 或静态工具/外链用 `window.location.assign(withBase(u))`（顺手修掉现有不加 base 的 bug）。小节锚点：目标页已有 `id` 的直接滚动；没有的不造锚点，落到页面即可。
- 面板底部固定入口「在全站蒲公英中查看 →」，带上当前查询词 `/explore?q=`。
- 输入法组合键、键盘导航、读屏 aria 维持现状。

## 5. `/explore` 全站蒲公英页

- 路由 `/explore`，懒加载；登记进 `siteMap`（导航「首页」区或投资栏目页顶部入口二选一，实现时定）与 sitemap。
- 复用 `GardenScene`/`gardenEngine`，只做一处泛化：`GardenScene` 增加可选 `categoryOf(path)` 和 `groupLabels`，默认仍是 `gardenCategory`，知识库页面行为不变。
- 规模：同屏 ≤ 90 颗种子（沿用分页）。全景视图每团取代表条目（页面优先、度数高优先）；选团 / 搜索 / 聚焦后再展开该团或命中的条目；公司库只在选团或搜索时出现。
- 交互：搜索框（同一套元数据检索，`?q=` 同步到地址）、团筛选、缩放、暂停动效、点种子聚焦一层关联、侧栏显示标题/摘要/所属/关联列表 +「打开」按钮、返回全景。`prefers-reduced-motion` 与暂停沿用引擎。
- 无 WebGL / 移动端窄屏：侧栏列表即完整可用的退化视图（引擎已有的行为确认一下）。

## 6. 隐私边界

不进索引：`/knowledge`、`/life/my-analysis`、`/blog/write`、`/blog/:slug/edit`、私密云端博客、`/research-notes/company/:m/:c/notes`（运行时云端）、`/grid-trading/records/:id`、重定向路由（`/invest/top-masters`、`/invest/ai-tools`、`/lab/etf-timing-portfolio`、`/etf-review`）、`*.zip` 与 `/downloads/`。
`noindex`（SEO）≠ 不进站内搜索：`/watch`、`/candidates`、`/valuation` 等照收；只排除上面的私有/重定向。脚本里写成显式排除表 + 单测。

## 7. 验收

- `node --test scripts/build-site-index.test.mjs`：来源覆盖（每类至少一条、数量下限）、排除表生效、确定性（跑两次字节相同）、边只连存在的条目、全文切块上限、体积预算。
- vitest：⌘K 新分组与排序、全文片段与 `<mark>`、`f` 条目走 `withBase`、`/explore` 渲染（jsdom 下引擎打桩，同 `KnowledgeGarden.test.tsx`）、`GardenScene` 默认行为不变。
- `npm run typecheck && npm run test && npm run lint && npm run build`；`build:pages` 下地址带 `/BusinessWeb/` 前缀正确。
- 线上（Vercel + GitHub Pages）用 Playwright 真机 Chrome：⌘K 搜「龙虎榜」「第26章里的一句话」「固态 电解质」「txkg」各命中并跳对页签/小节；`/explore` 渲染种子、搜索高亮、点击打开。
- 首屏不新增请求（索引只在打开 ⌘K / 进入 /explore 时加载）。

## 8. 分工（Orca）

- Claude（manager）：本设计、⌘K 与 `/explore` 前端、整合、发布与线上验证。
- Codex：①评审本设计；②实现 `scripts/build-site-index.mjs` + 测试 + 数据数组抽取（§3.3），按 §3.2 契约产出。
- 收尾：Codex 对前端改动做一轮独立代码审查（额度不足时改由 Claude worker）。

## 9. 评审后的决定（2026-12-01，采纳 Codex 评审 `2026-12-01-site-dandelion-search-review-codex.md`）

以下条目覆盖前文的冲突之处。

1. **Pages 直达**：`scripts/prepare-pages.mjs` 额外读取 `dist/data/site-index.json`（以及 company-index），给每个不带查询/锚点的内部 SPA 路径补建 `index.html`；sitemap 的 SEO 筛选不变。
2. **只认白名单**：每个来源只从显式公开记录取白名单字段（书只取 done/draft；ETF 笔记只取 `NOTES` 里登记的；博客只取 manifest 里 published 的静态文章）；不做通配扫描，不把 HTML 注释转文本。`/invest/my-plan` 等工具页只收公共入口元数据，不收 `#owner-sync`、用户记录。脚本末尾对正常产物和降级产物统一校验：条目地址不在排除表、分片 `e` 都能解析、边两端都存在。
3. **深链按页面实际契约**：书 `#chapter-section-N` 只按原始 `##` 计数、从 0 开始，`###` 块继承上级锚点，章首块不带锚点；宏观大师用 `?view=top`；公司库视图用页面实际读取的参数。页签数组（StrategyLab、VerifiedStrategies、开盘啦/同花顺/几星）抽到纯数据模块，组件与脚本共用。
4. **公司正文**用 `resolveMarket().merge()`（同 `build-company-index.mjs`），按市场分片（`site-text-company-<m>.json`）；固态电池正文来自 `solidCompanyReport`；补收博主文章（`src/content/blogger-views`）与已发布静态博客。
5. **分片**：单片 ≤ 1.5 MB 源文本；超出则继续按市场/批次拆。分片文件名固定（`site-text-<kind>[-<part>].json`），先写分片、最后写清单；生成前清掉 `public/data/site-text-*.json` 旧分片。前端加载全部分片限并发 3。
6. **构建与降级**：正式构建（`CI` 或 `npm run build`）校验覆盖下限与体积预算，不达标报错退出；本地/开发失败时写最小索引并警告。运行时缺文件 → ⌘K 回退到旧的页面 + 公司搜索。`generatedAt` 取输入里的最新内容日期。测试在临时目录生成产物。
7. **边**：删除 §3.5 第 4 条（目录扫描）。v1 只收：明确父子关系、已解析的 Markdown 站内链接、可核验的结构化引用（industryEtf.referenceUrl → 笔记；主题研究公司 ↔ 研究公司库须按 市场+代码 核对）。研究公司库节点在前端合成，ID = `companyPath()`；跨库边在索引里以 `[entryIndex, "company:<m>:<code>"]` 形式另列 `companyEdges`，前端接合。
8. **GardenScene 复用**：已加可选 `categoryOf`、`text`，默认值即知识库原行为；分页留在各自页面。

### 9.1 契约增补

```ts
interface SiteIndex {
  // …同 §3.2
  companyEdges?: [number, string][]   // [entries 下标, 研究公司页路径 companyPath()]
}
interface SiteTextChunk { e: string; t?: string; h?: string; u?: string; x: string }
// t：条目不在 entries 里时的标题（研究公司库全文用）
```
