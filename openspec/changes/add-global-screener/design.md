# 设计：全市场选股与财务库

本文件只写选股器。与另外两项共用的约束（部署预算、仓库体积、授权分级、全局开发顺序、待用户决定的问题）写在总索引 `docs/superpowers/specs/2026-12-19-market-data-upgrade-design.md`。

## 1. 现状盘点

| 已有 | 位置 | 覆盖 | 更新方式 | 能否复用 |
|---|---|---|---|---|
| A 股量化选股器 | `src/features/fundamental-quant/`，数据 `public/data/fundamental-quant/screen-cn.json`（2.0 MB） | 全 A 5,583 只（池内 5,494，剔除小市值后 3,846），13 个因子、8 套预设、申万一级行业内百分位 | 每月在本机由 `research-py/factorlab/fq_site.py` 导出，需要完整的 A 股数据包 | **列式文件格式**（`rows.code[]`、`rows.display[key][]`）和 `screen/filters.ts` 的筛选思路直接照搬；数据本身是月频因子，不适合做通用日更选股 |
| 证券主数据 | `public/data/security-master.json`、`scripts/lib/security-id.mjs` | 1,686 只股票（CN 833 / HK 258 / US 595）+ 52 个指数；主键 `CN.SZ.000001`、`HK.00700`、`US.AAPL` | 研究池变动时重建 | 新文件一律用这套主键，研究池成员可直接跳研究页 |
| DCF 预填库 | `scripts/dcf-prefill.mjs` → `public/data/dcf-prefill.json`（683 家，5 年年报 + TTM + 最新资产负债表） | 指数成分与研究公司；A 股、港股取东方财富 F10，美股取 SEC companyfacts | `dcf-prefill.yml` 每天两次，Actions 上用密钥 `SEC_USER_AGENT` | SEC 解析（`collectUsFacts`、年报与 YTD 推单季、SIC 归并、金融企业识别）抽出来共用；港股 F10 报表名与币种处理照用 |
| SEC 代码与交易所 | `scripts/fetch-sec-tickers.mjs` → `data-raw/sec-tickers/company-tickers-exchange.json` | 只保留主数据里的 580 只美股 | 手动 | 改成保留全部 NYSE / Nasdaq / Cboe 代码，作选股器的美股股票池 |
| factorlab 数据源 | `research-py/factorlab/sources/sec.py`（companyfacts 点时规则）、`hk_fin.py`（巨潮港股全市场点时财报）、`cn_fin.py` / `cn_pit.py` | 全市场 | 只在本机运行；港股、A 股的冻结文件目前与原快照不一致（见 TODO 文档顶部） | 用作**离线交叉核对**，不进 Actions |
| A 股全市场估值与业绩 | `scripts/kpl-disclosure.mjs` 已每日抓东方财富 `RPT_VALUEANALYSIS_DET`（全市场收盘价、总市值、总股本）与 `RPT_LICO_FN_CPD`（定期报告业绩） | 全 A | `kpl-tabs.yml` 每个交易日 | V3 的 A 股选股器直接复用这两张报表的取数与解析 |
| 汇率 | `public/data/fx.json` | 主要货币 | 每日 | 跨市场比较时折算 |
| CSV 导出 | `src/features/return-attribution/csv.ts`（导入）、`us-data-center/putCallHistory.ts`（导出） | — | — | 参考已有写法，新写一个带 BOM 的通用导出函数 |

## 2. 数据源与授权

本轮请求 SEC 3 次（1 次 frames GET、2 次 HEAD 查批量文件大小，见总索引第 2 节），没有请求东方财富、Yahoo、腾讯。表里「Actions 可用」一栏以仓库现有工作流的运行记录为证据，没有记录的写「未验证」。

### 2.1 美股

| 数据 | 候选来源 | 官方 | 再展示 | 收费 | 频率 | 本机 / Actions | 结论 |
|---|---|---|---|---|---|---|---|
| 股票池、名称、交易所 | SEC `company_tickers_exchange.json` | 是 | 美国政府作品，可自由使用 | 免费 | 每日 | 两边都可（`fetch-sec-tickers.mjs`） | **主源** |
| 财报（逐公司） | SEC `data.sec.gov/api/xbrl/companyfacts/CIK##########.json` | 是 | 同上；SEC 公平访问规则：≤10 次/秒、User-Agent 写明联系方式 | 免费 | 申报后几分钟内 | Actions 已在用（`dcf-prefill.yml`）；本机需自设 `SEC_USER_AGENT` | **主源**。首次全量约 6,000 次请求，按 5 次/秒约 20 分钟；之后只重取有新申报的公司 |
| 新申报清单 | EDGAR 每日索引 `Archives/edgar/daily-index/<年>/QTR<n>/form.<日期>.idx` | 是 | 同上 | 免费 | 每日 | 未在仓库用过，属 sec.gov 同域 | 每天 1 次请求，得到当天全部申报的 CIK 与表格类型，用来决定增量重取哪些公司 |
| 截面财报 | SEC XBRL frames `api/xbrl/frames/us-gaap/<科目>/USD/CY2025.json` | 是 | 同上 | 免费 | 每日 | 本轮抽样 200，348,575 字节，2,275 家 | **只作抽样核对**。frames 每家每期只取最贴近日历期的一条事实；同一指标分散在多个科目名下（`Revenues` 只有 2,275 家，其余在 `RevenueFromContractWithCustomerExcludingAssessedTax` 等名下）；年报公司通常不单独标注第四季度，按季 frames 拼不出 TTM。TTM 必须用 companyfacts 按「年报 + 本年累计 − 上年同期累计」推导 |
| 批量财报 | `companyfacts.zip` | 是 | 同上 | 免费 | 每晚 | 本轮 HEAD：1,432,481,847 字节（2026-12-19 05:55 GMT） | 逐公司接口失效时的全量重建后备；平时不用 |
| 财报数据集 | DERA Financial Statement Data Sets（季度 zip） | 是 | 同上 | 免费 | 每季 | 本轮 HEAD：2025q3.zip 127,842,298 字节 | 不用（V4 回填多年历史时再评估） |
| 收盘价、52 周高低、50/200 日均线 | Yahoo（yfinance 批量） | 否 | Yahoo 条款禁止未经许可的再分发；只展示由价格派生的倍数与少量价格字段，标注来源 | 免费 | 每日 | 本机限流；Actions 上 `company-refresh` 实测 1,870 / 1,880 成功，`portfolio-prices` 也在用 | **主源**，但现有证据只覆盖约 1,900 只，6,000 只的规模未验证 |
| 同上（后备） | 东方财富 `push2` clist（美股全市场一页一页取） | 否 | 条款一般禁止未经许可的抓取与转载（未逐条核对原文） | 免费 | 盘中 | `push2` 主域名在运行器上偶发不通（台账 2026-12-08） | 后备，失败时整份保留上一版 |
| 同上（候选） | Nasdaq 官网选股接口 `api.nasdaq.com` | 否 | 网站条款限制再分发 | 免费 | 每日 | 未验证；本轮未请求 | 不采用，除非前两者都失效 |
| 行业 | SEC SIC 代码（companyfacts 里没有，取自 `data.sec.gov/submissions/CIK##########.json`，与 companyfacts 同批增量取） | 是 | 自由使用 | 免费 | 低频 | 已在 `dcf-prefill` 用 | 用 SIC 归并成约 12 个大类，页面写「SIC 大类，非 GICS」 |

### 2.2 港股（V2）

港交所没有免费的结构化财报数据（披露易只有 PDF），所以港股财报**没有官方免费的结构化来源**，只能在非官方来源里选。

| 数据 | 候选来源 | 官方 | 再展示风险 | 本机 / Actions | 结论 |
|---|---|---|---|---|---|
| 股票池 | 港交所 `activestock_sehk_c.json`（`fetch-hk-research-2026-10-07.py` 用过） | 是 | 低（只用代码与名称） | 本机可；Actions 未验证 | 主源 |
| 财报 | 东方财富 F10 港股报表（`datacenter.eastmoney.com/securities/api/data/v1/get`，`RPT_HKF10_*`、`RPT_CUSTOM_HKSK_APPFN_*`） | 否 | 中：条款未逐条核对；只展示派生指标，标来源 | Actions 已在用（`dcf-prefill` 的 157 家港股） | **推荐**。范围先限港股通 + 恒生综合指数成分（约 600 家，覆盖绝大部分市值），每家 3～5 次请求，全量约 40 分钟（1 次/秒）；平时只重取披露易上当天出了业绩公告的公司 |
| 财报（后备 / 核对） | 巨潮数据中心 `webapi.cninfo.com.cn` 港股表 `p_hk4024` 等 | 否（巨潮是 A 股法定披露平台，港股数据来自其数据服务） | 中高：请求要带逆向出来的 `Accept-EncKey` 头 | 本机 factorlab 用过（每批 30 只）；Actions 未验证 | 只在本机做季度交叉核对 |
| 行情 | 腾讯 `qt.gtimg.cn`（`r_hk` 批量）；后备东方财富 clist | 否 | 中 | 腾讯大量请求后返回 501 验证页（`portfolio-prices` 记录）；东财 push2 偶发不通 | 腾讯每批 60 只、请求间隔 ≥1 秒，失败的批次换东财 |
| 行业 | HSICS | 否（恒生指数公司授权） | 高：港交所报价页声明转发 HSICS 须签使用权协议 | — | **不展示**；用东方财富 F10 的所属行业，标「东财行业」 |

报告币种与报价币种不同（人民币、美元报表的港股很多）：财报保留原报告币种，算倍数时用 `fx.json` 按收盘日折成港元，并在行上标出报告币种。

### 2.3 A 股（V3）

| 数据 | 候选来源 | 官方 | 再展示风险 | 本机 / Actions | 结论 |
|---|---|---|---|---|---|
| 全市场收盘价、总市值、股本 | 东方财富 `RPT_VALUEANALYSIS_DET` | 否 | 中 | Actions 已每日在用（`kpl-disclosure`） | 主源，直接读 `data-raw/kpl-disclosure/days/` 里已落盘的当日快照，不重复请求 |
| 最新一期财报摘要 | 东方财富 `RPT_LICO_FN_CPD`（每股收益、营收、净利润、同比、加权 ROE、每股净资产等） | 否 | 中 | Actions 已在用 | 主源。全市场约 11 页（每页 500 行） |
| 官方替代 | 巨潮数据中心、上交所 / 深交所官网 | 巨潮为法定披露平台，交易所为官方 | 巨潮要带 `Accept-EncKey`；深交所在境外 IP 上被 TLS 重置（`kpl-abnormal` 记录） | 均不适合 Actions | 不采用 |
| 行业 | 证监会行业分类（官方，中上协每季公布） / 东财行业 | 前者官方 | 前者低 | — | 优先证监会行业；取不到时用东财行业并标注 |

A 股的因子级数据仍以 `/invest/fundamental-quant` 为准。通用选股器只放报表原值和常用倍数，页面互链。

## 3. 范围、分期与体积

| 期 | 内容 | 前提 |
|---|---|---|
| **MVP（美股）** | 美股约 6,000 家（NYSE、Nasdaq、Cboe 上市的普通股与 ADR 申报人，首跑实测为准）；约 30 个指标；筛选、排序、选列、比较、导出；工作流日更行情、增量更新财报 | 无（SEC 是官方公有领域数据） |
| V2（港股） | 港股通 + 恒生综合指数成分约 600 家；字段与美股同构，加报告币种 | 用户确认港股财报来源（总索引问题 6） |
| V3（A 股） | 全 A 约 5,500 家，复用 `kpl-disclosure` 已抓的两张报表 | 用户确认商用定位（问题 1） |
| V4（财务历史） | 研究池之外公司的 10 年年报 + 12 个季度，按公司分片，选股器行内展开看走势 | 用户接受仓库体积增长（问题 5） |

**体积估算**。用仓库里同类文件实测 git 打包后每个版本占的磁盘（`git cat-file --batch-check='%(objectsize:disk)'`，只统计已打包的对象）：

| 参照文件 | 性质 | 未压缩均值 | 打包后每版本均值 | 比例 |
|---|---|---|---|---|
| `public/data/cn.json`（近 40 版） | 812 家每天全部改价 | 7,809,087 B | 169,735 B | 2.2% |
| `public/data/us-market-data.json`（近 60 版中已打包的 55 版） | 日频序列追加 | 2,119,031 B | 30,786 B | 1.5% |
| `public/data/kpl-disclosure.json`（近 60 版） | 30 天滚动窗口 | 180,295 B | 9,310 B | 5.2% |

刚提交、还没打包的对象是整份 zlib 压缩（`finance-news/week.json` 7 版里 6 版是松散对象，每版约 150 KB），推送到 GitHub 和本机 `git gc` 之后才变成增量。按每次改动约 2～5% 估算：

| 文件 | 行数 × 字段 | 未压缩 | 变动频率 | 预计年增量 |
|---|---|---|---|---|
| `us-fundamentals.json` | 6,000 × 约 35 | 约 1.7 MB | 约 150 版 / 年（财报季每天） | 约 5～13 MB |
| `us-quotes.json` | 6,000 × 6 | 约 0.3 MB | 约 250 版 / 年 | 约 2～4 MB |
| 港股两份 | 600 × 同构 | 约 0.3 MB | 同上 | 约 1～2 MB |
| A 股两份 | 5,500 × 同构 | 约 1.9 MB | 同上 | 约 8～20 MB |
| 合计 | | | | **约 15～40 MB / 年**（现有打包约 471 MB） |

上线第一周用同样的命令实测并回写 `docs/data-maintenance.md`。财报与行情拆成两个文件，是为了让每天变化的只有小文件；数值统一保留 4 位有效数字、按主键固定排序，让增量尽量小。原始 SEC 响应不进仓库（`data-raw/` 也算数据路径，会触发部署计数并占体积），用 Actions 缓存保存，缓存丢失时首跑全量重建（约 20 分钟）。

## 4. 契约

### 4.1 文件

`public/data/screener/us-fundamentals.json`（统一外壳，登记到 `scripts/lib/dataset-specs.mjs`；`asOf` 取各行 `filed` 的最大值，`frequency: 'weekly'`，`expectedLagDays: 10`）：

```ts
// src/features/screener/types.ts（契约文件，改动须同步生成脚本）
export type ScreenerMarket = 'us' | 'hk' | 'cn'

export interface FundamentalsFile {
  schema: 'screener-fundamentals/1'
  market: ScreenerMarket
  universe: { total: number; withFinancials: number; rules: string[] }
  coverage: Record<MetricKey, number>        // 每个指标有值的行数，用于页面「覆盖 n / N」
  sectors: string[]                           // 行业大类名，rows.sector 为下标；-1 = 未知
  sectorScheme: 'sic-major' | 'em-industry' | 'csrc'
  rows: {
    id: string[]                // 证券主键 US.AAPL / HK.00700 / CN.SZ.000001，按主键升序
    name: string[]
    exchange: (string | null)[]
    sector: number[]
    reportCcy: string[]         // 报告币种 ISO 代码（美股绝大多数 USD）
    fyEnd: (string | null)[]    // 财年结束 MM-DD
    lastForm: (string | null)[] // 10-K / 10-Q / 20-F / 40-F；港股 A 股填 年报 / 中报 / 季报
    filed: (string | null)[]    // 最近一次财报申报日 YYYY-MM-DD
    periodEnd: (string | null)[] // 最近资产负债表日
    ttmEnd: (string | null)[]   // TTM 截止日（与 periodEnd 不同时页面提示）
    flags: number[]             // 位掩码，见下
    v: Record<MetricKey, (number | null)[]>   // 原值，金额为报告币种「元」，股数为「股」，比例为小数
  }
}
```

`MetricKey`（MVP，美股）：

| 组 | 键 | 含义与口径 |
|---|---|---|
| 利润（TTM） | `revenue`、`grossProfit`、`operatingIncome`、`netIncome`（归母）、`epsDiluted`、`rnd`、`sbc`、`interestExpense` | 最近四个季度合计；年报公司用「最近年报 + 本年累计 − 上年同期累计」 |
| 现金流（TTM） | `ocf`、`capex`（正数）、`dividendsPaid`、`buybacks` | 同上 |
| 资产负债（最近一期） | `totalAssets`、`totalLiabilities`、`equity`（归母）、`cashAndSti`、`totalDebt`、`sharesOut` | `sharesOut` 取 `dei:EntityCommonStockSharesOutstanding`，多类股合计并置 `MULTI_CLASS` |
| 增长 | `revenueYoY`、`netIncomeYoY`、`epsYoY`、`revenueCagr3y`、`epsCagr3y` | TTM 对一年前 TTM；三年年化用年报；基数 ≤ 0 时为 null |
| 年报序列（轻量） | `revenueFy`、`netIncomeFy`：各 4 个数，存成 `v.revenueFy0..3` | 只给比较页画小柱状图；完整历史放 V4 |

`flags`：`FINANCIAL=1`（SIC 6000–6799，自由现金流类指标置空并提示）、`LOSS=2`、`NEG_EQUITY=4`、`STALE_REPORT=8`（`periodEnd` 早于今天 15 个月以上）、`IFRS=16`（用 `ifrs-full` 科目，可能缺项）、`PARTIAL=32`（核心指标缺 ≥1 项）、`MULTI_CLASS=64`、`SHELL=128`（SIC 6770 空白支票公司，默认隐藏）。

`public/data/screener/us-quotes.json`（`frequency: 'daily'`，日历 `us`，`asOf` = 各行 `date` 的众数，即最近交易日）：

```ts
export interface QuotesFile {
  schema: 'screener-quotes/1'
  market: ScreenerMarket
  ccy: string                       // 报价币种
  source: { primary: string; fallbackRows: number }
  rows: {
    id: string[]                     // 与 fundamentals 不要求一一对应，前端按 id 合并
    close: (number | null)[]
    date: (string | null)[]          // 交易所当地交易日 YYYY-MM-DD（scripts/lib/yahoo-bar-date.mjs 的口径）
    high52: (number | null)[]; low52: (number | null)[]
    ma50: (number | null)[]; ma200: (number | null)[]
    advValue20: (number | null)[]    // 20 日成交额中位数，报价币种元
  }
}
```

**价格派生指标在前端算**（`src/features/screener/metrics.ts`，纯函数、带单测）：市值 = `close × sharesOut`（报告币种与报价币种不同时按 `fx.json` 收盘日折算）；PE = 市值 ÷ `netIncome`（≤ 0 为 null 并带 `LOSS`）；PS、PB、EV/EBIT、FCF 收益率（(ocf − capex) ÷ 市值）、股息率、毛利率、营业利润率、净利率、ROE（`netIncome` ÷ 平均归母权益，只有一期时用期末值并标注）、负债率、距 52 周高点、价格相对 200 日均线。

**空值与过期**：缺数一律 `null`，不填 0；页面显示「—」并在悬停或点按时说明原因（未披露、金融企业不适用、亏损、IFRS 科目缺失）。行情 `date` 落后最近交易日超过 3 个交易日的行，价格派生指标显示为灰色并在筛选里默认排除（可勾选包含）。整份文件过期按统一外壳交给 `PageDataFreshness` 和 `data-freshness-check.mjs`。

### 4.2 路由、导航与网址参数

- 路由 `/invest/screener`，页面 `src/pages/Screener.tsx`，功能目录 `src/features/screener/`。
- 导航：`src/data/siteMap.ts`「公司研究 → 公司研究与数据」组，排在「公司研究」之后，标签「全市场选股」，搜索别名「选股、筛选、财务库、Finviz」。`/invest/fundamental-quant` 页首加一行互链。
- 网址参数（全部可省略，非法值忽略）：

| 参数 | 例 | 含义 |
|---|---|---|
| `m` | `us` | 市场，默认 `us` |
| `f` | `mcap.gt.1e10~pe.lt.20~revenueYoY.gt.0.1` | 条件，`指标.运算.值`，`~` 分隔；运算 `gt` `gte` `lt` `lte` `between`（值写 `a_b`） |
| `sector` | `3,7` | 行业大类下标 |
| `sort` | `-mcap` | 排序键，前缀 `-` 为降序 |
| `cols` | `mcap,pe,ps,roe,revenueYoY` | 显示列，默认一组常用列 |
| `q` | `nvidia` | 名称或代码搜索 |
| `cmp` | `US.NVDA,US.AMD,US.INTC` | 比较名单，最多 5 个 |
| `view` | `compare` | `table`（默认）或 `compare` |
| `page` | `2` | 每页 50 行 |
| `stale` | `1` | 包含行情过期的行 |

### 4.3 页面要点

- 结构：顶部市场切换与数据日期 → 条件区（常用条件一行快捷芯片 + 「更多条件」抽屉）→ 结果表（首列固定、表内横向滚动、每页 50 行，不用虚拟列表，避免新增依赖）→ 比较栏（勾选后出现，最多 5 家）。
- 比较视图：指标按组纵向排列，每家一列；同一行里最好与最差标色（不用涨跌色，按本站约定折溢价类也不用）；附年报营收、利润 4 年小柱状图（SVG，按 `inline-style ratchet` 约定不写 `style={{}}`）。
- 导出：导出**当前筛选结果和当前列**，UTF-8 带 BOM，表头写中文名与单位，首两行写来源、数据日期和「不构成投资建议」。文件名 `screener-us-2026-12-19.csv`。数据来自非官方来源的市场是否限制导出行数，见总索引问题 8。
- 公司链接：研究池内跳 `/research-notes/:market/:code`；池外跳个股查询（`/invest/us-data?tab=stock&s=<代码>`，或图表变更落地后的 `/invest/chart?s=`）。
- 390 宽：条件抽屉改底部弹层；快捷芯片横向滚动；表格只在容器内横向滚动，页面本身不得横向溢出；点击目标 ≥ 44 px。断点只用 `src/styles/breakpoints.ts` 登记的值。

## 5. 验收标准

**数据核对**

1. 覆盖：`universe.withFinancials ÷ universe.total` ≥ 90%（剔除 `SHELL` 后），每个核心指标的 `coverage` 写进文件，页面可见。
2. 原件核对：固定 10 家（AAPL 九月财年、MSFT 六月财年、NVDA 一月财年、BRK.B 多类股、GOOGL 多类股、JPM 银行、TSM 20-F、SHOP 40-F 或 IFRS 申报人、一家近期拆股公司、一家亏损公司）+ 随机 20 家，TTM 营收、归母净利润、经营现金流、最新股本与 SEC 原件（10-K / 10-Q）逐项对照，误差 ≤ 0.5%；不符的列出原因（科目选择、重述、多类股）。
3. 与研究池对照：与 `dcf-prefill.json` 重叠的约 590 家，营收、净利润、股本差异 > 1% 的逐条列出原因，作为验收附件，不要求清零。
4. 行情：随机 20 只的收盘价与腾讯或东财第二来源核对，同日误差 ≤ 0.1%；`date` 均为最近美股交易日。
5. 测试不写死行数与日期（教训：读 `public/data` 实时数据的测试写死读数会让 Pages 部署失败）。

**页面实操**（桌面 1440 与 390 宽各走一遍，Playwright + 截图人工看）

1. 选「美股」→ 加三个条件（市值 > 100 亿美元、PE < 25、营收同比 > 10%）→ 按市值降序 → 加两列 → 勾三家进比较 → 导出 CSV。
2. 复制网址在新标签打开，条件、排序、列、比较名单全部恢复。
3. CSV 用 Excel 与 Numbers 打开中文不乱码，行数与页面结果一致。
4. 390 宽：页面无横向溢出，条件弹层可开关，表格首列固定，比较视图可横向滑动。
5. 键盘：Tab 能到达所有条件与表头排序按钮，焦点环完整。

**必须运行的检查**：`npm run typecheck`、`npm run test`（全量，含 `src/data/siteMap.test.ts`、`src/components/SectionChrome.test.tsx` 的导航顺序断言）、`npm run test:scripts`（新脚本单测用录制的 SEC 响应，不联网）、`npm run lint`、`npm run build`、`npm run build:pages`。上线后两站用 Playwright 打开，按页面上显示的数据日期核对，不能只看 HTTP 200。

## 6. 风险与回滚

| 风险 | 影响 | 缓解 |
|---|---|---|
| 抽 SEC 解析模块时改坏 DCF 预填 | `dcf-prefill.json` 数值变化 | 抽取前后对同一份录制响应跑 `dcf-prefill` 的生成函数，输出逐字节一致才合并 |
| SEC 限流或封禁（超 10 次/秒、UA 不合规） | 当天财报不更新 | 全局节流 5 次/秒；遇 403 立即停止、保留上一版、工作流标红；不换 IP |
| Yahoo 在 6,000 只规模下限流 | 部分行情缺失 | 分批 + 间隔；失败的代码换东财；整份失败不写文件；行级过期显示 |
| 公司名称、代码变更、退市 | 链接错或旧数据残留 | 股票池每天按 SEC 交易所表重建，退市代码从文件移除 |
| 仓库体积超预期 | clone 变慢、Pages 构建变慢 | 第一周实测；半年增量超过 30 MB（约为预计上限的 1.5 倍）就把行情改为周更，或按总索引问题 5 改外置存储 |
| 部署额度 | 超 100 次/天 | 行情与财报同一次提交；接入 `data-commit-gate.mjs`（只改时间戳不提交） |

回滚：每期都是新增文件。撤销提交、停用 `screener.yml`、删 `public/data/screener/` 与导航入口即可，现有页面与工作流不受影响；`dcf-prefill.mjs` 的改动只是 import 路径，单独回滚。

## 7. 架构自审（契约、数据、兼容）

- 契约：`types.ts` 一处定义，生成脚本用同一份字段清单（`scripts/lib/screener/fields.mjs`）并有测试比对两边键名一致。
- 数据：财报与行情分文件、按主键合并，任何一份缺失时页面仍能显示另一份能算的列。
- 兼容：不改任何现有文件的结构；`fundamental-quant` 的契约不动。
- 未决：港股财报来源（问题 6）、导出限制（问题 8）、V4 是否做（问题 5）。
