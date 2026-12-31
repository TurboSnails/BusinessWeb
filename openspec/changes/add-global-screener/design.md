# 设计：全市场选股与财务库

本文件只写选股器。与另外两项共用的约束（部署预算、仓库体积、许可矩阵、全局开发顺序、用户决定、范围变化）写在总索引 `docs/superpowers/specs/2026-12-19-market-data-upgrade-design.md`。

## 1. 现状盘点

| 已有 | 位置 | 覆盖 | 更新方式 | 能否复用 |
|---|---|---|---|---|
| A 股量化选股器 | `src/features/fundamental-quant/`，数据 `public/data/fundamental-quant/screen-cn.json`（2.0 MB） | 全 A 5,583 只（池内 5,494，剔除小市值后 3,846），13 个因子、8 套预设、申万一级行业内百分位 | 每月在本机由 `research-py/factorlab/fq_site.py` 导出，需要完整的 A 股数据包 | **列式文件格式**（`rows.code[]`、`rows.display[key][]`）和 `screen/filters.ts` 的筛选思路直接照搬；数据本身是月频因子，不适合做通用日更选股 |
| 证券主数据 | `public/data/security-master.json`、`scripts/lib/security-id.mjs` | 1,686 只股票（CN 833 / HK 258 / US 595）+ 52 个指数；主键 `CN.SZ.000001`、`HK.00700`、`US.AAPL` | 研究池变动时重建 | 新文件一律用这套主键，研究池成员可直接跳研究页 |
| DCF 预填库 | `scripts/dcf-prefill.mjs` → `public/data/dcf-prefill.json`（683 家，5 年年报 + TTM + 最新资产负债表） | 指数成分与研究公司；A 股、港股取东方财富 F10，美股取 SEC companyfacts | `dcf-prefill.yml` 每天两次，Actions 上用密钥 `SEC_USER_AGENT` | SEC 解析（`collectUsFacts`、年报与 YTD 推单季、SIC 归并、金融企业识别）抽出来共用；港股 F10 报表名与币种处理照用 |
| SEC 代码与交易所 | `scripts/fetch-sec-tickers.mjs` → `data-raw/sec-tickers/company-tickers-exchange.json` | 只保留主数据里的 580 只美股 | 手动 | 改成保留全部 NYSE / Nasdaq / Cboe 代码，作选股器的美股股票池 |
| factorlab 数据源 | `research-py/factorlab/sources/sec.py`（companyfacts 点时规则）、`hk_fin.py`（巨潮港股全市场点时财报）、`cn_fin.py` / `cn_pit.py` | 全市场 | 只在本机运行；港股、A 股的冻结文件目前与原快照不一致（见 TODO 文档顶部） | 用作**离线交叉核对**，不进 Actions |
| A 股全市场估值与业绩 | `scripts/kpl-disclosure.mjs` 每日抓东方财富 `RPT_VALUEANALYSIS_DET`（全市场收盘价、总市值、总股本）与 `RPT_LICO_FN_CPD`（定期报告业绩） | 取数是全 A，但**落盘的只是子集**：`data-raw/kpl-disclosure/days/<日期>.json` 经 `compactDay` 只留 ST、收盘价 < 1.5 元、总市值 < 10 亿元的个股和家数，不存全市场股本；`RPT_LICO_FN_CPD` 按披露窗口（`NOTICE_DATE`）或按亏损、负净资产等条件过滤后拉取，不能证明拿到全 A 的最新一期 | `kpl-tabs.yml` 每个交易日 | **不复用存档**。V3 只复用已验证的解析函数（`scripts/kpl-disclosure-lib.mjs:97` 现成导出的 `parseSnapshot`，返回全市场 `code/name/close/cap/shares`），自己按第 2.3 节口径请求并输出独立文件；`kpl-disclosure` 的存档结构不动 |
| 汇率 | `public/data/fx.json` | 主要货币 | 每日 | 跨市场比较时折算 |
| CSV 导出 | `src/features/return-attribution/csv.ts`（导入）、`us-data-center/putCallHistory.ts`（导出） | — | — | 参考已有写法，新写一个带 BOM 的通用导出函数 |

## 2. 数据源与许可

本节逐项写明每个端点、每类字段在四种用途上是否允许：**公开 Git**（写进本公开仓库）、**页面**（在本站展示）、**导出**（CSV 下载）、**链接**（指向来源页面的超链接）。「允许」必须有条款原文为证，证据见总索引第 2、4.4 节；没有条款原文的一律记「未确认」，按「不允许」处理，对应功能默认关闭。用户已确定本站暂为个人、非商业的公开站，下表按此定位判断。

每个采集任务开工前先过**许可门槛**（总索引第 5 节的 LIC 任务）：实现者读来源的使用条款原文，把端点 × 字段 × 四种用途的结论和引文写进 `docs/research/data-licensing-<日期>.md`。门槛不过的来源不进代码。

### 2.1 美股

| 端点 | 字段 | 公开 Git | 页面 | 导出 | 链接 | 依据与结论 |
|---|---|---|---|---|---|---|
| SEC `www.sec.gov/files/company_tickers_exchange.json` | CIK、名称、代码、交易所 | 允许 | 允许 | 允许 | 允许 | SEC 网站 FAQ：「All Government-created content on sec.gov and EDGAR public filing content are free to access and reuse.」访问条件：≤ 10 次/秒、User-Agent 写明联系方式。**主源** |
| SEC `data.sec.gov/api/xbrl/companyfacts/CIK##########.json` | 财报事实（us-gaap、ifrs-full、dei） | 允许 | 允许 | 允许 | 允许 | 同上。**主源** |
| SEC `data.sec.gov/submissions/CIK##########.json` | SIC、申报列表 | 允许 | 允许 | 允许 | 允许 | 同上 |
| SEC 每日索引 `Archives/edgar/daily-index/<年>/QTR<n>/form.<日期>.idx` | CIK、表格类型、申报日、路径 | 允许 | 允许 | 允许 | 允许 | 同上；索引里**没有 8-K 条目号和受理时间**，时机见第 3.2 节 |
| SEC 申报原件（`Archives/edgar/data/...`） | 封面 dei 标签（按类别的股本、证券名称、交易代码） | 允许 | 允许 | 允许 | 允许 | 同上；多类股、ADS 比例从这里取 |
| SEC 批量 `companyfacts.zip`（1,432,481,847 字节）、`submissions.zip` | 同上 | 允许 | 允许 | 允许 | 允许 | 同上；只用于冷启动（第 3.2 节） |
| Yahoo 行情（yfinance / `query1.finance.yahoo.com`） | 收盘价、52 周高低、均线 | **不允许** | **不允许** | **不允许** | 允许（普通链接，条款未禁止） | Yahoo 服务条款（2026-12-19 读取）：禁止「access or collect data … using any automated means … for any purpose without our express, prior permission」，并禁止用其数据「create any database, archive … data feed」。**不再作为选股器行情源** |
| Alpha Vantage 免费接口 | 行情 | 不允许 | 不允许 | 不允许 | — | 条款只授权「personal, non-commercial use」，并把「provide information … that allows individuals or entities other than User to access information」算作商业使用，公开站展示即属此类 |
| Tiingo 免费接口 | 行情 | 未确认 | 未确认 | 未确认 | — | 条款页本轮请求返回 404，未读到原文，按不允许处理 |
| 东方财富 `push2` 美股 clist | 行情 | 未确认 | 未确认 | 未确认 | 未确认 | 条款未读；且主域名在运行器上偶发不通 |
| Nasdaq `api.nasdaq.com` | 行情 | 未确认 | 未确认 | 未确认 | — | 条款未读；不采用 |

**结论：本轮没有找到条款允许公开再展示的免费美股报价源。** 处理办法：

1. MVP 只交付 **SEC 财务列**（第 4.1 节「MVP 列」）：利润、现金流、资产负债、增长、利润率、ROE、负债率等不需要股价的指标，全部可入库、可展示、可导出。
2. 规模筛选用 SEC 封面的 `dei:EntityPublicFloat`（非关联方持股市值，美元，口径日为上一财年第二季度末，每年随 10-K 更新一次），页面标「公众流通市值（年报封面，非实时）」；外国私人发行人（20-F、40-F）多数不报，这些行为 null。营收、总资产也可作规模筛选。
3. **估值倍数列**（市值、PE、PS、PB、EV/EBIT、FCF 收益率、股息率、距 52 周高点、相对 200 日均线）**默认关闭**：不入库、不导出、不在页面展示，代码里保留第 4.1 节冻结的口径与单测，由 `LIC-USQ` 门槛控制开关。门槛通过的条件是找到一家条款明确允许在公开网站展示（并说明能否入库、导出）的报价源。按许可结论分两种：
   - **允许入库**：按第 3.3 节做全市场行情文件，估值列可全市场筛选、排序、导出（导出另按该来源的导出许可）。
   - **只允许页面展示**：只做「当前页参考估值」——对当前页 ≤ 50 行实时取价，在页面上展示市值与倍数，标「仅当前页、实时、不可筛选」；**不能**用这些列做全市场筛选或排序（否则就是把 50 行即时数据包装成全市场估值筛选），不入库、不进 CSV。这种模式另列交易范围（只对已纳入股票池的普通股与 ADS）和单独验收（第 5 节第 6 条），不与全市场估值筛选共用验收。
4. 不用「页面实时取 Yahoo」作过渡：Yahoo 条款禁止的是自动化采集本身，实时取同样不在许可范围内。
5. 这是覆盖承诺的变化，已列入总索引第 7 节「需告知用户的范围变化」。

**行业**：SEC SIC 代码（submissions 里取）归并成约 12 个大类，页面写「SIC 大类，非 GICS」。

### 2.2 港股（V2，门槛 `LIC-HK` 通过后才开工）

港交所没有免费的结构化财报数据（披露易只有 PDF）。

| 端点 | 字段 | 公开 Git | 页面 | 导出 | 链接 | 依据与结论 |
|---|---|---|---|---|---|---|
| 港交所网站、披露易（含 `activestock_sehk_c.json` 股票清单） | 代码、名称、公告 | **不允许** | **不允许** | **不允许** | **不允许** | 港交所网站使用条款：除个人使用外，未经书面许可不得「distribute, display, copy … or otherwise make available … the Information … to any third parties」；「You may not frame, link or deep-link this Website to any other website without HKEX's prior written consent.」披露易检索免责声明：「Reproduction, distribution, use and/or linking without consent from the relevant parties is not permitted.」 |
| 东方财富 F10 港股报表（`datacenter.eastmoney.com/securities/api/data/v1/get`，`RPT_HKF10_*`、`RPT_CUSTOM_HKSK_APPFN_*`） | 财报、所属行业、股票清单 | 未确认 | 未确认 | 未确认 | 未确认 | 条款未读。`LIC-HK` 门槛读后再定 |
| 腾讯 `qt.gtimg.cn` 港股行情 | 收盘价 | 未确认 | 未确认 | 未确认 | 未确认 | 条款未读 |
| 巨潮数据中心港股表（`webapi.cninfo.com.cn`，需带逆向出来的 `Accept-EncKey` 头） | 财报 | — | — | — | — | **从上线后的后备里删除**；也不在 Actions 上用 |
| HSICS 行业分类 | — | 不允许 | 不允许 | 不允许 | — | 恒生指数公司授权产品；不展示 |

- 范围：港股通 + 恒生综合指数成分约 600 家，页面与文件都标「**有限覆盖**（约 600 家，非全市场）」。
- 核对：随机 20 家的营收、归母净利润、股本，对照该公司在披露易上的年报、中期报告与公司投资者关系页的原件（本机阅读核对，只记录差异结论，不复制原件内容进仓库）。
- 币种：财报保留原报告币种；报价单位（港元、人民币柜台）与币种分开记录（`quoteCcy` 字段），倍数按报价日汇率折算，行上标报告币种。
- 若 `LIC-HK` 门槛不过：港股选股不上线，列入「需告知用户的范围变化」。

### 2.3 A 股（V3，门槛 `LIC-CN` 通过后才开工）

| 端点 | 字段 | 公开 Git | 页面 | 导出 | 链接 | 依据与结论 |
|---|---|---|---|---|---|---|
| 东方财富 `RPT_VALUEANALYSIS_DET` | 交易日、收盘价、总市值、总股本 | 未确认 | 未确认 | 未确认 | 未确认 | 条款未读；`kpl-disclosure` 现已在用，但本变更不以「已在用」代替许可 |
| 东方财富 `RPT_LICO_FN_CPD` | 报告期、公告日、营收、归母净利润、扣非每股收益、每股净资产 | 未确认 | 未确认 | 未确认 | 未确认 | 同上 |
| 巨潮、上交所、深交所、北交所官网 | 上市公司清单与家数 | 未确认 | 未确认 | 未确认 | 未确认 | 只用于本机验收时核对家数，不入库 |

**取数与口径**（门槛通过后执行；不读 `data-raw/kpl-disclosure/days/`，该存档结构保持不变）：

- **交易日**：上交所交易日历（仓库 `calendar: 'cn'` 口径）。目标日 = `RPT_VALUEANALYSIS_DET` 已发布的最近交易日；当日没发布用上一交易日。
- **估值快照**：`RPT_VALUEANALYSIS_DET` 按 `TRADE_DATE` 整日一次取全（`pageSize` 6000），直接 import `kpl-disclosure-lib.mjs:97` 的现成导出 `parseSnapshot`（不改该文件），行数 < 4,000 或日期不一致即失败。
- **财报**：`RPT_LICO_FN_CPD` 对最近 5 个报告期（例如 2026-09-30、2026-06-30、2026-03-31、2025-12-31、2025-09-30）**不加条件过滤**逐期翻页取全，`NOTICE_DATE ≤ 目标日`；每只股票取 `REPORTDATE` 最新的一期，同一期取 `NOTICE_DATE` 最新的一条。报告期写 `periodEnd`，公告日写 `filed`。
- **覆盖门槛的分母不取自估值快照**（快照本身漏抓会缩小分母、虚高覆盖率）：分母 = 该交易所上市满 6 个月的股票数，取「估值快照计数」与「基线计数」中较大者。基线计数存 `scripts/lib/screener/cn-listing-baseline.json`（只存沪、深、北三个家数与核对日期，不存名单），由本机按三家交易所官网的独立上市公司清单核对后填写，至少每月更新一次。
- **两道检查**：① 估值快照里每个交易所的家数 ≥ 基线的 99%，否则判定快照不完整，不写文件；② 有最近两个报告期之一财报的股票 ÷ 分母，三个交易所都 ≥ 97% 才写文件。任一不过都保留上一版并让工作流标红。
- **上线验收**：本机用三家交易所官网的独立清单逐一比对代码，列出估值快照漏掉的代码与原因；基线文件的家数与比对结果一致。
- **输出**：`public/data/screener/cn-fundamentals.json`、`public/data/screener/cn-quotes.json`，不写 `data-raw/`。
- 行业：优先证监会行业分类；取不到时用东财行业并标注（随 `LIC-CN` 门槛一并确认）。
- 若 `LIC-CN` 门槛不过：A 股通用选股不上线（`/invest/fundamental-quant` 不受影响），列入「需告知用户的范围变化」。

A 股的因子级数据仍以 `/invest/fundamental-quant` 为准。通用选股器只放报表原值和常用倍数，页面互链。

## 3. 范围、分期、时机与体积

### 3.1 分期

| 期 | 内容 | 前提 |
|---|---|---|
| **MVP（美股 SEC 财务列）** | 美股发行人约 6,000 家（第 4.1 节「范围」，首跑实测为准）；第 4.1 节「MVP 列」约 30 个不需要股价的指标；筛选、排序、选列、比较、导出；EDGAR 增量日更 | 无（SEC 已确认可自由使用） |
| MVP+（美股估值列） | 市值与估值倍数列 | `LIC-USQ` 门槛通过；之后先做 Actions 规模试跑（第 3.3 节） |
| V2（港股，有限覆盖） | 港股通 + 恒生综合成分约 600 家 | `LIC-HK` 门槛通过 |
| V3（A 股） | 全 A 约 5,500 家 | `LIC-CN` 门槛通过 |
| V4（财务历史） | 研究池之外公司的 10 年年报 + 12 个季度，按公司分片 | 第 3.4 节实测体积在预算内 |

### 3.2 EDGAR 时机、水位与冷启动

**时机**。SEC 官方说明（「Accessing EDGAR Data」页，2026-12-19 读取）：「Indexes incorporating the current business day's filings are updated nightly starting about 10:00 p.m., ET; the process is usually completed within a few hours.」并且「Some filing submissions that begin after 5:30 p.m. ET … will be disseminated the next business day, showing up in the following business day's index.」索引里没有 8-K 条目号和受理时间。所以：

- 财报任务**与行情无关、单独排程**：主跑 UTC 09:00（纽约 4:00 或 5:00，索引开始生成后 6～7 小时），兜底 UTC 13:00。
- **索引日「已落地」的判定**：营业日 D 的 `form.<D>.idx` 返回 200，且当前时间已晚于 D 次日纽约时间 4:00。没落地的日子不处理、不算失败。
- **兜底是否运行**：不看主跑那次工作流是否成功，只看「最近一个已落地的营业日」是否已经并入水位（`watermark`）；已并入就跳过，没并入就跑。

**持久状态**。`data-raw/screener-us/edgar-state.json`（随数据同一次提交；不放 Actions 缓存，换运行器、缓存丢失都不影响增量；`data-raw/` 不进站点构建）：

```ts
interface EdgarState {
  schema: 'screener-edgar-state/2'
  watermark: string | null            // 连续已核对的最后一个索引日：它及之前的每个营业日都已落地、已处理
  days: Record<string, {              // 只保留最近 10 个营业日
    status: 'landed' | 'not-landed'
    lines: number                     // 索引行数
    sha256: string                    // 索引内容摘要，用于判断同日重跑的上游输入是否相同
  }>
  accessions: Record<string, {        // 键为 accession 号；只保留 days 范围内的与未结束的
    cik: string
    form: string
    indexDay: string
    state: 'ingested' | 'pending' | 'no-facts'   // ingested：companyfacts 已含该 accession 的事实；no-facts：重试到期仍没有，终态
    attempts: number
    lastAttemptDay: string | null     // 同一自然日（UTC）内最多重试一次
  }>
  coldStart: null | {
    snapshot: string                  // 批量文件的 Last-Modified（ISO）
    mode: 'bulk' | 'batched'
    batchesDone: number[]             // 分批模式下已完成的批号（每批 1,000 个 CIK，按 CIK 升序切分）
    batchCount: number
    stagingKey: string                // Actions 缓存键：screener-us-coldstart-<snapshot 日期>
  }
  coverPending: string[]              // 封面 R1 404、证券结构仍沿用上一版的 CIK
  coverAttemptDay: string | null      // 最近一次封面补取的 UTC 日
  coverAttempt: Record<string, { accn: string, day: string, ok: boolean, applied: boolean }>  // 当天封面取数；applied 表示结构已写入发布行。落盘只留当天，压成 { d, a: { cik: [accn, flags] } }
  rulesVersion: string | null         // 生成当前行时的口径版本
  rulesPending: string[]              // 口径重算时上游暂缺、仍沿用旧行的 CIK
}
```

- **体积上限**：状态文件 ≤ 512 KB（约 3,000 条 accession 记录）；超过时生成脚本失败并标红，不静默截断。按每版约 5% 打包增量估算每年 < 5 MB。
- **入账判定**：每个 accession 的事实是否出现在 companyfacts（companyfacts 的每条事实带 `accn`）。出现即 `ingested`；没出现则 `pending`，每天最多重试一次，`attempts` 到 5 仍没有就转 `no-facts`（终态，例如不含 XBRL 财务事实的 6-K、只改封面的修正）。终态的 accession 在重叠窗口里再次出现时直接跳过，**不会重新入队**。
- **水位推进**：从 `watermark` 的下一个营业日起逐日检查，只有当天「已落地」且当天的所有 accession 都处于 `ingested`、`no-facts` 或已登记的 `pending` 时才推进；遇到没落地的日子就停，后面的日子即使处理过也不越过它。外壳 `asOf` = `watermark`。
- **重叠窗口**：每次运行重读 `watermark` 之前 5 个营业日到最近落地日的索引（晚于 17:30 提交的申报会出现在下一营业日的索引里，窗口覆盖这种情况），按 accession 号去重。
- **先匹配后取数**：只保留表格类型在 `10-K`、`10-Q`、`20-F`、`40-F`、`6-K`、`10-KT`、`10-QT` 及其 `/A` 里、且 CIK 在股票池里的行，再逐家取 companyfacts。8-K 不触发财报重取。
- **限流**：全局节流 5 次/秒；HTTP 429 按 `Retry-After`（没有就 2、4、8 秒）退避，单 URL 最多重试 3 次；403 立即停止。以失败告终的运行不写任何文件（财报文件与状态文件都不写）。每日 form 索引缺文件时，SEC 对象存储回的是 403 而不是 404：只有该季 `index.json` 读得到、且目录里没有这份 form 索引，才把这次 403 当成未落地；目录读不到或目录里有这份文件，仍按 403 停止。
- **临时闭馆**（2026-12-20 修订）：不在 SEC 营业日历（含 `EXTRA_CLOSURES`）里的闭馆，只有同时满足两条才允许水位越过：缺的那天之后已有 3 个营业日落地、且 SEC 季度目录里这 3 天的 `form` 索引都在；季度目录里缺的那天**没有任何**索引（`form`、`master`、`company`、`crawler`、`sitemap`）。目录里有同日其他索引（只缺 `form`）说明那天开门，按未落地停住，等 `form` 索引补上再按正常流程登记一次。目录读不到也停住。
- **上游暂缺不降级**（2026-12-20 修订）：重取时 `submissions` 404，或有定期报告却没有 `companyfacts`，已发布的行与证券整行保留上一版，申报照常 `attempts + 1`（满 5 次转 `no-facts`）；该读的封面 `R1.htm` 404，或响应解析不成封面时，财务列用新值、证券结构沿用上一版，并把该发行人写入状态 `coverPending`。之后每个 UTC 自然日即使没有新申报也重取这些发行人；当天已经失败过的封面不再请求，财务重算仍可进行。发行人仍在 `coverPending` 时，即使 DEI 股数后来出现、表面不再需要封面，也要取回上次没落地的封面。封面取数记录只保留当前 UTC 日，落盘压缩，避免口径整库重算把状态文件顶过 512 KB。封面恢复后更新证券结构，不必等下一次申报。冷启动当天已经取过封面，补缺口同一天不再重取。分批冷启动暂存记下口径版本，恢复时版本不一致就整库重来。口径版本 `rulesVersion` 缺失或与代码不一致时，无新申报的已发布行也整库重算；重算时上游暂缺的发行人记入 `rulesPending`，恢复后补算。只有读到 `submissions`、确认没有财务事实也没有定期报告时才剔除。
- **三份文件同代提交**（2026-12-20 修订）：财报、证券、状态三个文件先写 `.next`；旧文件先复制到独立临时路径 `.prev.tmp`、写完再原子改名为 `.prev`（`.prev` 存在即是完整备份，半写的 `.prev.tmp` 回滚与启动恢复时直接删除，2026-12-20 第 2 轮修订），全部备份就绪后才依次改名替换正式文件，状态文件最后改名（它是提交点，记着两份数据的 SHA-256 `published`）；改名中途出错立即回滚到上一代。进程中途被杀时，下次启动按提交点前滚或回滚；之后核对两份数据的摘要（旧状态没有摘要时核对两份数据的 `edgarCutoff` 都等于水位），混代就停止，不读、不发布。
- **幂等的检验口径**：固定上游输入（录制的索引与 companyfacts，`days[*].sha256` 相同）和固定时钟时，同一水位重跑产出的财报文件与状态文件**逐字节相同**。只有这些变化是合法的「前进」，测试单独断言：跨过一个 UTC 自然日后 `pending` 的 `attempts` 加 1（或转 `no-facts`）；跨过一个 UTC 自然日的封面补取；口径版本缺失或变化引起的整库重算，以及 `rulesPending` 的补算；上游输入变化（新落地的日子、companyfacts 新出现事实）带来的变化。

**冷启动**（首跑、状态文件缺失或 `schema` 不认识时）：

- **批量模式（默认）**：下载 `companyfacts.zip`（约 1.43 GB）与 `submissions.zip`，`unzip` 只解出股票池里的 CIK（运行器系统工具，不新增 npm 依赖）。限制：开工前 `df` 实测可用磁盘 ≥ 6 GB；单文件下载超时 15 分钟（计时覆盖到文件写完，先写 `.part`，失败删除）、可重试错误（429、5xx、网络、超时）最多重试 2 次；作业总时长 60 分钟。下载与逐家请求共用同一个 SEC 请求器：同一节流，429 按 `Retry-After`，**403 立即停止整轮**（不退回分批模式）。
- **补齐批量快照到水位的缺口**：批量文件是某个时刻 T（`Last-Modified`）的快照，T 之后的申报不在里面。冷启动把水位设为「T 所在营业日的前 5 个营业日」，再按增量流程重读这 5 个营业日到最近落地日的索引，把其中的财报申报逐家重取 companyfacts。这样快照与水位之间不留缺口。
- **分批模式（批量下载失败时）**：逐家请求，按 CIK 升序每 1,000 个一批；每批的中间结果（只是派生后的行，不含原始事实，约 1 MB / 批，gzip 后约 0.3 MB）存 Actions 缓存 `stagingKey`，进度记在状态文件 `coldStart.batchesDone`（状态文件随每批提交一次，**财报文件不提交**）。下一次运行先恢复缓存，缓存丢失就把 `batchesDone` 清空重来（幂等）；全部批次完成后才合并、补齐缺口、发布第一版财报文件并清掉 `coldStart`。
- 冷启动未完成前页面继续显示上一版（若没有上一版，页面显示「数据首次生成中」）。

**8-K 条目号**：选股器不需要；公告聚合（`add-disclosure-feed`）另行处理。

### 3.3 行情（仅在 `LIC-USQ` 门槛通过后）

- 选定报价源后，先在 Actions 上**连续 3 个交易日规模试跑**（不提交），记录：请求数、耗时、失败分布、**新鲜覆盖率**（`date` 等于最近美股交易日的行 ÷ 股票池行数）。
- 发布门槛：新鲜覆盖率 ≥ 95% 才写文件；< 95% 时整份保留上一版、工作流标红。95%～100% 之间缺的行沿用上一版价格并标 `STALE_QUOTE`。
- 行情与 EDGAR 是两个作业，各自写各自的文件、各自提交（都经过 `data-commit-gate.mjs`），互不阻塞。
- 若因额度只能改为周更：同步改页面上的「每日更新」承诺和第 4.1 节「行情落后 3 个交易日置灰」的阈值（改为 7 个交易日），并写进总索引第 7 节。

### 3.4 体积与预算（预算区间，先实测再定）

**35～70 MB / 年**（三项合计，其中选股器约 15～40 MB）是**预算区间**，不是测量结果。依据是仓库里同类文件实测的打包后每版增量比例（`git cat-file --batch-check='%(objectsize:disk)'`，只统计已打包的对象）：

| 参照文件 | 性质 | 未压缩均值 | 打包后每版本均值 | 比例 |
|---|---|---|---|---|
| `public/data/cn.json`（近 40 版） | 812 家每天全部改价 | 7,809,087 B | 169,735 B | 2.2% |
| `public/data/us-market-data.json`（近 60 版中已打包的 55 版） | 日频序列追加 | 2,119,031 B | 30,786 B | 1.5% |
| `public/data/kpl-disclosure.json`（近 60 版） | 30 天滚动窗口 | 180,295 B | 9,310 B | 5.2% |

刚提交、还没打包的对象是整份 zlib 压缩（`finance-news/week.json` 7 版里 6 版是松散对象，每版约 150 KB）。

**实测优先**：SCR-2 本机首跑后、SCR-3 / 工作流上线第一周内，按顺序实测并写进 `docs/data-maintenance.md`：

1. 每个文件的 JSON 原始大小与 gzip 大小；
2. 连续 5 个样本版本提交后（`git gc` 之后）的实际增量；
3. Actions 每次运行耗时（增量日、财报季高峰日、冷启动各一次）；
4. 冷启动后的覆盖率（第 5 节第 1 条）。

超预算时的处理顺序：先缩短历史保留（V4 只留 5 年、季度只留 8 个）或换分发方式（财报文件按市场或主键哈希分片，只改动的分片变化），最后才降低更新频率；降频时同步改「每日更新」承诺与过期阈值（第 3.3 节）。

## 4. 契约

### 4.1 发行人、证券与指标口径

**发行人与证券分开**：财报属于发行人（CIK），交易属于证券（代码）。

- **范围**：`company_tickers_exchange.json` 里交易所为 NYSE、Nasdaq、Cboe 的代码，以及该文件若单列 NYSE American（AMEX）的代码；OTC 与空值排除。首跑时把交易所取值分布写进核对报告。
- **证券类别**：取发行人最近一份 10-K / 20-F / 40-F 封面的 dei 标签（`Security12bTitle`、`TradingSymbol`、`SecurityExchangeName`，按类别维度）。标题含 Common / Ordinary / Class A、B… 的记为普通股；含 American Depositary 的记为 ADS；含 Preferred、Warrant、Unit、Right、Notes 的排除。封面取不到时按代码表保留并标 `CLASS_UNKNOWN`。
- **行的粒度**：选股器一行 = 一个发行人。`id` 取该发行人的主证券主键：研究池主数据里已有的代码优先，否则取代码表中该 CIK 第一次出现的普通股或 ADS 代码；其他上市类别列在 `tickers` 里，可搜索。
- **多类股**：一个发行人有 ≥ 2 个普通股类别时置 `MULTI_CLASS`。MVP 的股本列显示发行人合计（按类别、按普通股等价求和）并标「多类股」。

**逐类别证券结构（估值放行前冻结并测试）**

估值列需要逐类别股数、股数基准日、报价币种与 ADS 换算比。二选一的结论：**生成端发布可直接消费的逐类别结构，估值在前端算**，而不是由生成端直接输出估值结果。理由：若 `LIC-USQ` 的结论是「只允许页面展示」，价格不能入库，生成端就无法产出估值；只有前端拿到「当前页实时价格 + 已发布的类别结构」才能算。两种许可模式因此共用一套公式与测试。

结构放在 SEC 数据派生的 `public/data/screener/us-securities.json`（SEC 内容，可入库、可展示、可导出），在 SCR-2 随财报一起生成；**SCR-3.4 开工前**，它的字段与下面的市值规则必须已有单测（第 5 节夹具），否则不放行估值列。

```ts
export interface SecuritiesFile {
  schema: 'screener-securities/1'
  rows: {
    id: string[]                      // 证券主键：上市证券用代码（US.GOOGL）；未上市类别用 US.CIK<10 位>.<类别标签>（US.CIK0001652044.CLASS-B）
    issuer: string[]                  // CIK
    kind: ('common' | 'ads' | 'unlisted-common')[]
    classLabel: string[]              // 来自封面 Security12bTitle，原文
    listed: boolean[]
    quoteCcy: (string | null)[]       // 该证券的报价币种；未上市为 null
    shares: (number | null)[]         // 该类别在外股数（普通股口径）；ADS 行为 null（见下）
    sharesAsOf: (string | null)[]     // 该类别股数的基准日（封面日期）
    sharesAccn: (string | null)[]     // 股数出处 accession
    underlyingPerUnit: (number | null)[] // ADS：每份 ADS 代表的普通股数；未上市类别：每股可转换成的 convertsTo 股数；普通上市股为 1
    convertsTo: (string | null)[]     // ADS：指向它代表的普通股类别 id；未上市类别：指向可转换成的上市类别 id
    ratioAccn: (string | null)[]      // 比例出处 accession
    primary: boolean[]                // 发行人主证券（选股器一行的 id）
  }
}
```

比例与转换比的人工来源表 `scripts/lib/screener/share-classes.json`（每条带 accession 号与原文摘句）只是生成脚本的输入；前端只读发布的 `us-securities.json`。

**发行人市值规则**（`metrics.ts` 的 `issuerMarketCap`，全部在报价日计算，结果币种为美元）：

1. 以**普通股类别**为单位求和，每个类别只计一次：`市值 = Σ_类别 c 价格_c(美元) × shares_c`。
2. 类别价格取法：上市普通股用自己的收盘价（先按报价日汇率把 `quoteCcy` 折成美元）；未上市类别用 `convertsTo` 指向的上市类别价格 × `underlyingPerUnit`；某普通股类别不在美国上市、只以 ADS 交易时，用 ADS 价格 ÷ ADS 的 `underlyingPerUnit`。
3. **ADS 去重**：ADS 只提供价格，不提供股数；ADS 与它代表的普通股是同一份权益，不能相加。同一普通股类别同时有多个上市证券（例如 ADS 与原股都在美国上市）时，只用 `primary`（或股数出处所指的那个）上市证券的价格。
4. **不同类别币种不同**：逐类别先折成美元再相加；任一类别的汇率缺失 → 市值 null。
5. **拆股基准**：每个类别的 `sharesAsOf` 与报价日之间的拆股系数由行情逐证券给出（`splitsSinceSharesAsOf`；未上市类别用 `convertsTo` 那只证券的系数）；系数为 null（未知）或 `sharesAsOf` 早于报价日 120 天以上 → 市值 null。
6. **缺关键数据置空**：任一类别缺股数、缺价格、缺换算比（`ADR_RATIO_MISSING`）、缺转换比 → 市值与全部价格派生指标为 null，不用部分类别凑数。

**字段与币种**：

```ts
// src/features/screener/types.ts（契约文件，改动须同步 scripts/lib/screener/fields.mjs）
export type ScreenerMarket = 'us' | 'hk' | 'cn'

export interface FundamentalsFile {
  schema: 'screener-fundamentals/2'
  market: ScreenerMarket
  edgarCutoff?: string                        // 美股：= 状态文件的 watermark（连续已核对的最后一个索引日）
  universe: { total: number; withFinancials: number; rules: string[]; coverageLabel: 'full' | 'limited' }
  coverage: Record<MetricKey, number>         // 每个指标有值的行数
  sectors: string[]
  sectorScheme: 'sic-major' | 'em-industry' | 'csrc'
  rows: {
    id: string[]                // 主证券主键，按主键升序
    issuer: string[]            // 美股 CIK（10 位）；港股、A 股同 id
    tickers: string[][]         // 该发行人全部纳入的上市代码
    name: string[]
    exchange: (string | null)[]
    sector: number[]
    reportCcy: string[]
    fyEnd: (string | null)[]    // 财年结束 MM-DD
    lastForm: (string | null)[]
    filed: (string | null)[]    // 最近一次财报申报日
    periodEnd: (string | null)[] // 最近资产负债表日
    ttmEnd: (string | null)[]
    sharesAsOf: (string | null)[]
    flags: number[]
    v: Record<MetricKey, (number | null)[]>  // 金额为报告币种「元」，股数为「股」，比例为小数
  }
}
```

`flags`：`FINANCIAL=1`、`LOSS=2`、`NEG_EQUITY=4`、`STALE_REPORT=8`（`periodEnd` 早于截止日 15 个月以上）、`IFRS=16`、`PARTIAL=32`、`MULTI_CLASS=64`、`SHELL=128`（SIC 6770，默认隐藏）、`FY_CHANGE=256`（财年变更过渡期）、`ADR_RATIO_MISSING=512`、`CLASS_UNKNOWN=1024`、`STALE_QUOTE=2048`、`REVENUE_UNVERIFIED=4096`（营收口径待核，见第 4.1 节「营收合并口径校验」）。

**口径冻结表**（MVP 列 = 不需要股价的列；估值列在 `LIC-USQ` 通过前不计算、不入库、不导出，但口径与单测先冻结）：

| 键 | 字段（按优先级，取期末最新的科目） | 公式 | 分母 / 期间 | 报告日 | 汇率日 | 缺项 |
|---|---|---|---|---|---|---|
| `revenue` | `Revenues` → `RevenueFromContractWithCustomerExcludingAssessedTax` → `…IncludingAssessedTax` → `SalesRevenueNet` → `RevenuesNetOfInterestExpense`；IFRS `Revenue` → `RevenueFromContractsWithCustomers`；**合并口径校验**见表下（2026-12-20 修订） | TTM：最近 10-K 年度值 + 本年累计 − 上年同期累计；最近一期就是年报时取年报值 | — | `ttmEnd` | 不折算（原报告币种） | 任一项缺 → null；优先科目被勾稽否决、排在后面的总额科目没有每个分量都勾稽得上 → null |
| `grossProfit` | `GrossProfit`；否则同期 `revenue − CostOfRevenue`（或 `CostOfGoodsAndServicesSold`） | 同上 | — | `ttmEnd` | — | null |
| `operatingIncome` | `OperatingIncomeLoss`；IFRS `ProfitLossFromOperatingActivities` | 同上 | — | `ttmEnd` | — | null |
| `netIncome`（归母） | `NetIncomeLoss`；IFRS `ProfitLossAttributableToOwnersOfParent` | 同上 | — | `ttmEnd` | — | null；≤ 0 置 `LOSS` |
| `ocf` / `capex` / `dividendsPaid` / `buybacks` | `NetCashProvidedByUsedInOperatingActivities` / `PaymentsToAcquirePropertyPlantAndEquipment` / `PaymentsOfDividendsCommonStock`（否则 `PaymentsOfDividends`）/ `PaymentsForRepurchaseOfCommonStock`；IFRS 对应科目 | 同上；`capex` 取正数 | — | `ttmEnd` | — | null；`FINANCIAL` 行 `ocf`、`capex` 不展示 |
| `totalAssets`、`totalLiabilities`、`equity`（归母）、`cashAndSti`、`totalDebt`、`preferred`、`minority` | `Assets`、`Liabilities`、`StockholdersEquity`、`CashAndCashEquivalentsAtCarryingValue + ShortTermInvestments`（或合并科目）、`LongTermDebt`（含一年内到期；否则 `LongTermDebtNoncurrent + LongTermDebtCurrent`）`+ ShortTermBorrowings + CommercialPaper + FinanceLeaseLiability`（不含经营租赁）、`PreferredStockValue`、`MinorityInterest` | 最近一期期末值 | — | `periodEnd` | — | 单项缺 → null；`totalDebt` 各分项全缺才 null，部分缺按 0 计并置 `PARTIAL` |
| `equityPrior`、`totalAssetsPrior` | 同上科目 | 与 `periodEnd` 同一财季、早一年的期末值 | — | `periodEnd − 1 年` | — | null |
| `sharesOut` | 封面 `dei:EntityCommonStockSharesOutstanding`（按类别求和） | — | — | `sharesAsOf` | — | null |
| `publicFloat` | `dei:EntityPublicFloat` | — | — | 上一财年第二季度末 | 美元原值 | null（20-F、40-F 多数不报） |
| `epsDilutedFy` | `EarningsPerShareDiluted`（年度期间） | 只取年报值，**不用累计值相减推导** | — | 最近财年末 | — | null |
| `grossMargin`、`opMargin`、`netMargin` | — | 分子 ÷ `revenue` | TTM | `ttmEnd` | 同币种，不折算 | `revenue ≤ 0` 或缺 → null |
| `roe` | — | `netIncome ÷ ((equity + equityPrior) / 2)` | 平均归母权益 | `periodEnd` | — | `equityPrior` 缺 → null（不退化为期末值）；平均权益 ≤ 0 → null |
| `roa` | — | `netIncome ÷ ((totalAssets + totalAssetsPrior) / 2)` | 平均总资产 | `periodEnd` | — | 同上 |
| `debtRatio` | — | `totalLiabilities ÷ totalAssets` | — | `periodEnd` | — | null |
| `fcf` | — | `ocf − capex` | TTM | `ttmEnd` | — | 任一缺 → null；`FINANCIAL` → null |
| `revenueYoY`、`netIncomeYoY` | — | 本 TTM ÷ 一年前同截止日的 TTM − 1 | 一年前 TTM | `ttmEnd` | — | 一年前 TTM 缺、基数 ≤ 0、或两期报告币种不同 → null |
| `epsYoY` | — | `epsDilutedFy ÷ 上一财年 epsDilutedFy − 1` | 上一财年 | 财年末 | — | 可比期缺、基数 ≤ 0、币种变化、财年变更 → null |
| `revenueCagr3y`、`epsCagr3y` | — | 年报值三年年化 | 三年前年报 | 财年末 | — | 同上 |
| `revenueFy0..3`、`netIncomeFy0..3` | 年报值 | — | — | 各财年末 | — | null |
| 估值列（门槛后）`mcap` | `us-securities.json` 逐类别结构 + 行情 | 上面「发行人市值规则」1～6 | — | 报价日 | 报价日，逐类别 | 任一类别缺价、缺股数、缺比例、拆股未知 → null |
| `mcapUsd` | — | `mcap × fx(报价币种→USD)` | — | 报价日 | 报价日收盘汇率（`fx.json`） | 汇率缺 → null |
| `pe`、`ps`、`pb` | — | `mcap ÷ (netIncome / revenue / equity × fx(报告币种→报价币种))` | TTM / TTM / 最近一期 | 报价日 | 报价日 | 分母 ≤ 0 → null（PE 置 `LOSS`、PB 置 `NEG_EQUITY`） |
| `evEbit` | — | `EV = mcap + (totalDebt + preferred + minority − cashAndSti) × fx`；`EV ÷ (operatingIncome × fx)` | EBIT 取 TTM 营业利润 | 报价日 | 报价日 | 任一缺、EBIT ≤ 0、`FINANCIAL` → null |
| `fcfYield`、`divYield` | — | `fcf × fx ÷ mcap`、`dividendsPaid × fx ÷ mcap` | — | 报价日 | 报价日 | 任一缺 → null |

**营收合并口径校验**（2026-12-20 复审修订，`fields.mjs` 的 `totals` / `ties`）：

- 起因：NetApp 2026 年 6 月的 10-K 起另报 `Revenues`，数值是分部栏（FY2026 6,237 百万），损益表合计「Net revenues」6,925 百万挂在 `RevenueFromContractWithCustomerExcludingAssessedTax`；按原优先级取到分部值，TTM 少 9.6%。
- 总额科目（`totals`）：`Revenues`、`RevenueFromContractWithCustomerExcludingAssessedTax`、`SalesRevenueNet`；IFRS `Revenue`、`RevenueFromContractsWithCustomers`。同一期间（起止日相同）两个总额科目都有值、相差超过 0.05% 时，用同期损益表勾稽判断哪个是合并合计：
  - **强勾稽**（2026-12-20 第 3 轮修订）：只有能独立闭合的报表关系才能确认合并总额、否决其他候选；只凭某个营收候选恰好对得上，不能确认费用是否含营业成本（第 2 轮的「含 / 不含营业成本两种假设只有一种对得上候选」已取消：合并 1,000 已由毛利 600 + 营业成本 400 闭合时，营业费用 300 + 营业利润 200 + 营业成本 400 = 900 恰好等于较窄的合同收入，会把正确的 1,000 推翻）。成本费用合计（`CostsAndExpenses`）与局部营业费用（`OperatingExpenses`，按准则定义不含营业成本）分开处理。逐期判定：
    - 毛利与营业成本（`CostOfRevenue` / `CostOfGoodsAndServicesSold`）都有值：`OperatingIncomeLoss` + 费用（任一种）= 毛利 + 营业成本 → 整表闭合；`OperatingIncomeLoss` + 费用 = 毛利 → 费用在毛利线以下、与营业成本不重叠（营业成本只有一个值时）。两种情形下毛利 + 营业成本都是强证据。
    - 单步式报表（没有毛利小计；营业成本若有，只是成本费用合计里的一行，如 Hasbro）：营收 − 成本费用合计 = 营业利润是独立的报表关系，`OperatingIncomeLoss + CostsAndExpenses` 是强证据；局部营业费用不算（`CostsAndExpenses` 800、`OperatingExpenses` 400、营业利润 200 时，营收是 1,000，不是 600）。只报 `OperatingExpenses`、没有成本费用合计的单步式报表因此没有强证据，按下面「没有勾稽证据」处理（见核对报告第 15、16 节）。
    - 有毛利却没有营业成本、或毛利与营业成本都在但闭合不了：没有强证据。
    - 多组强证据指向不同的值（例如两个营业成本科目各自闭合出不同合计）：全部作废，按下面「没有勾稽证据」处理。
    IFRS 没有强勾稽；
  - **弱勾稽**：`GrossProfit + CostOfRevenue`（或 `CostOfGoodsAndServicesSold`；IFRS `GrossProfit + CostOfSales`）等于某个候选——它是算毛利用的那行，可能是不含其他收入的净销售额（Dollar Tree），所以只用来否决**比它小**的候选（分部或口径更窄的值）。
- 优先科目的任一 TTM 分量被否决时，继续检查排在后面的总额科目，中间的非总额后备科目（`…IncludingAssessedTax`、`RevenuesNetOfInterestExpense`）跳过、不采用（2026-12-20 第 2 轮修订：原实现在第一个非总额科目处停止，漏掉排在后面的 `SalesRevenueNet`）；替代科目的三个分量都必须有勾稽证据或与同期其他总额科目一致，找不到这样的科目时 TTM 为 null（范围无法确认，不估算）。年报值（`revenueFy0..3`）逐年同样处理，被否决又没有可确认的替代时那一年为 null。
- **没有勾稽证据时取同期总额候选的最大值，并置 `REVENUE_UNVERIFIED`（营收口径待核）**（2026-12-20 第 4 轮修订，此前沿用科目优先级）。
  - 理由：合并总额不会小于它的组成部分（合同收入、分部栏）。第 3 轮收紧证据后，只报局部营业费用的报表（资管、Kopin 式）按优先级会取到较窄的值，进入排序、筛选与增长率。
  - 不用「无证据即置空」：全量实测会让沃尔玛、伯克希尔、雪佛龙、大都会人寿等 245 家的正确营收变空（核对报告第 16 节）。
  - 取最大值也有已知例外：Williams、Devon、Ares 这类合同收入大于含衍生品损益或业绩分成冲回的总营收的发行人，会取到合同收入。全量对比的逐家说明见核对报告第 16 节。
  - 只在未被否决的总额候选里取。TTM 在每个能凑齐三个分量的总额科目里各自相减，再取最大的那个，不跨科目拼；年报值逐年取同期最大值。
  - 比较前先看该期最晚一份年报，同日 `/A` 按事实优先级算更晚。这份年报重述了该年、却不再包含某个旧总额科目时，旧科目不属于同一次申报的范围，先排除，再在剩下的候选里做勾稽和取大。离开范围不等于被勾稽否决：剩下的候选仍冲突时继续取最大值，不能因为优先科目已被排除就要求替代值必须有勾稽证据。判断累计起点是否对齐财年时仍看原来的年度日期；离开范围的旧科目只是不参加 TTM 计算，不能因此把正常财年标成财年变更。后来的 10-Q 只重报其中一个科目，不把年报里的另一个科目踢出年度序列；年报序列、年报期 TTM 分量和年报期勾稽仍取各科目最新的年报表格事实，不被后来的 10-Q 比较栏盖掉。同一份年报里仍冲突的，继续取最大值。
  - 被否决又没有可确认的替代而为空的期间，也置 `REVENUE_UNVERIFIED`。
  - 旗标覆盖的期间：当前 TTM（财年变更期除外）、同比用到的一年前 TTM、FY0–FY3。
  - 营收同比与 CAGR：两端都没有总额科目冲突时照常计算。任一端有冲突时，两端必须来自同一总额科目，并且不能一端是无证据取的最大值、另一端是证据确认值，否则为 null。
  - 页面显示（营收列「口径待核」提示、按旗标筛选）在 SCR-3 实现。
- 不针对任何一家发行人写特例。

**通用规则**：

- **事实匹配**：companyfacts 的每条事实按（科目、单位、起始日、结束日）区分。**瞬时值**（资产负债表、股数，只有结束日）按结束日匹配；**期间值**按起止日匹配。TTM 的三个分量必须来自**同一科目、同一单位**（例如都是 `Revenues`、都是 `USD`）；某个分量在第一优先科目下缺失时，整组换下一个优先科目重新匹配，不跨科目拼。
- **期间分类**（按天数，`fy`、`fp` 字段只作提示，不作依据）：季度 80～100 天；**半年累计** 175～190 天；**九个月累计** 265～280 天；年度 357～378 天（含 52 / 53 周）。累计值（YTD）的起始日必须等于该财年的起始日（同财年年度事实的起始日，或上一财年年度事实结束日的次日，允许 ±7 天以容纳 52 / 53 周历）。
- **TTM 公式**：最近一期为年报时取年报值。否则 `TTM = 上一财年年度值 + 本年 YTD − 上年同期 YTD`，其中本年 YTD 是最近一期的累计值（第一财季即单季，第二财季为半年累计，第三财季为九个月累计），上年同期 YTD 的结束日 = 本年 YTD 结束日 − 1 年（±7 天），且两者期长分类相同。任一分量缺失 → TTM 为 null。
- **IFRS 半年报**：20-F 发行人若 companyfacts 里有半年累计事实，按上式用「年度 + 本年上半年 − 上年上半年」；没有就只用年报，`ttmEnd` = 财年末，超过 15 个月置 `STALE_REPORT`。
- **财年变更**：期长不在上述任一区间（10-KT 过渡期等）或 YTD 起始日对不上任何财年起点的，置 `FY_CHANGE`，TTM 与同比在凑齐可比分量前为 null。
- **修订与同日排序**：同一（科目、单位、起始日、结束日）有多条事实时，按以下顺序取第一条，结果确定、可复现：① `filed` 最新；② 同一天时，表格类型带 `/A` 的优先于原申报；③ 仍相同时，accession 号按字符串降序（同一申报代理人的序号递增）；④ 仍相同（同一 accession 里重复事实）时取数值出现的第一条并在核对报告里记录。选股器只给最新数据，不做时点版本。
- **非日历财年**：TTM 截止日即最近一期期末日，不对齐到日历季度。
- **汇率与报价单位分开**：`reportCcy` 是财报币种，`quoteCcy` 是报价币种，报价单位（每股、每份 ADS、港股人民币柜台）由证券类别决定；汇率只做币种换算，不处理单位。

`public/data/screener/us-quotes.json`（仅在 `LIC-USQ` 允许入库时生成；只允许页面展示时，前端从实时接口拿同样字段的当前页数据，不落文件）：

```ts
export interface QuotesFile {
  schema: 'screener-quotes/3'
  market: ScreenerMarket
  source: { id: string; licenceRef: string; freshCoverage: number }   // licenceRef 指向许可记录文件的小节
  rows: {
    id: string[]                     // 证券主键（每个上市证券一行，与 us-securities.json 对应）
    quoteCcy: string[]               // 逐行报价币种（不再用文件级币种）
    close: (number | null)[]
    date: (string | null)[]          // 交易所当地交易日
    splitsSinceSharesAsOf: (number | null)[]  // 累计拆股系数，1 = 无拆股；null = 未知
    high52: (number | null)[]; low52: (number | null)[]
    ma50: (number | null)[]; ma200: (number | null)[]
  }
}
```

`public/data/screener/us-fundamentals.json` 与 `us-securities.json` 外壳：`frequency: 'daily'`（营业日），`asOf` = `edgarCutoff`（水位），`expectedLagDays: 4`（日历日，覆盖周末与 SEC 假日）。

**空值与过期**：缺数一律 `null`，不填 0；页面显示「—」并在悬停或点按时说明原因（未披露、金融企业不适用、亏损、IFRS 科目缺失、多类股缺比例、许可未开放）。整份文件过期按统一外壳交给 `PageDataFreshness` 和 `data-freshness-check.mjs`。

### 4.2 路由、导航与网址参数

- 路由 `/invest/screener`，页面 `src/pages/Screener.tsx`，功能目录 `src/features/screener/`。
- 导航：`src/data/siteMap.ts`「公司研究 → 公司研究与数据」组，排在「公司研究」之后，标签「全市场选股」，搜索别名「选股、筛选、财务库、Finviz」。`/invest/fundamental-quant` 页首加一行互链。
- 网址参数（全部可省略，非法值忽略）：

| 参数 | 例 | 含义 |
|---|---|---|
| `m` | `us` | 市场，默认 `us` |
| `f` | `revenue.gt.1e10~netMargin.gt.0.15~revenueYoY.gt.0.1` | 条件，`指标.运算.值`，`~` 分隔；运算 `gt` `gte` `lt` `lte` `between`（值写 `a_b`）；引用未开放的估值列时忽略该条件并提示「该指标暂未开放」 |
| `sector` | `3,7` | 行业大类下标 |
| `sort` | `-revenue` | 排序键，前缀 `-` 为降序 |
| `cols` | `revenue,netMargin,roe,revenueYoY,publicFloat` | 显示列，默认一组常用列 |
| `q` | `nvidia` | 名称或代码搜索 |
| `cmp` | `US.NVDA,US.AMD,US.INTC` | 比较名单，最多 5 个 |
| `view` | `compare` | `table`（默认）或 `compare` |
| `page` | `2` | 每页 50 行 |
| `stale` | `1` | 包含行情过期的行（估值列开放后才有意义） |

分享链接只保证**同一数据快照**下状态相同：网址记录的是条件、排序、列与比较名单，数据更新后打开同一网址，结果行可能变化；页面在顶部显示当前数据截止日（`edgarCutoff`）。

### 4.3 页面要点

- 结构：顶部市场切换与数据日期 → 条件区（常用条件一行快捷芯片 + 「更多条件」抽屉）→ 结果表（首列固定、表内横向滚动、每页 50 行，不用虚拟列表，避免新增依赖）→ 比较栏（勾选后出现，最多 5 家）。
- 比较视图：指标按组纵向排列，每家一列；同一行里最好与最差标色（不用涨跌色，按本站约定折溢价类也不用）；附年报营收、利润 4 年小柱状图（SVG，按 `inline-style ratchet` 约定不写 `style={{}}`）。
- 导出：导出**当前筛选结果的全部行（跨页，不只是当前页）和当前列**，UTF-8 带 BOM，表头写中文名与单位，首两行写来源（含许可依据，如「SEC EDGAR，美国政府公开数据」）、数据截止日和「不构成投资建议」。文件名 `screener-us-2026-12-19.csv`。
  - 美股 SEC 列不限行数（总索引第 6 节第 8 项已决定）；港股、A 股只在许可门槛允许导出时提供，且最多 500 行，超出时文件末行与页面都提示「已截取前 500 行」。
  - 估值列在许可未开放时不出现在导出里。
  - 防公式注入：以 `=`、`+`、`-`、`@`、制表符、回车开头的文本单元格前加单引号；数值单元格按数字写出，不受影响。
- 公司链接：研究池内跳 `/research-notes/:market/:code`；池外跳个股查询（`/invest/us-data?tab=stock&s=<代码>`，或图表变更落地后的 `/invest/chart?s=`）。
- 390 宽：条件抽屉改底部弹层，关闭后焦点回到「更多条件」按钮；快捷芯片横向滚动；表格只在容器内横向滚动，页面本身不得横向溢出；点击目标 ≥ 44 px。断点只用 `src/styles/breakpoints.ts` 登记的值。
- 未开放的估值列：列选择器里不出现；页面条件区下方一行说明「市值与估值倍数待行情数据许可确认后开放；规模可用营收或公众流通市值筛选」。

## 5. 验收标准

**数据核对**

1. 覆盖：冷启动后与之后每次运行，`universe.withFinancials ÷ universe.total` ≥ 90%（剔除 `SHELL` 后）；每个核心指标的 `coverage` 写进文件，页面可见。
2. **固定夹具核对**（录制的 SEC 响应进 `scripts/fixtures/screener/`，单测不联网），每个夹具对应第 4.1 节一条规则，期望值写在测试里：

| 场景 | 夹具（实现时按最新申报选定，写明 accession 号） | 断言 |
|---|---|---|
| 多类股 | Alphabet（GOOGL / GOOG 上市，B 类未上市、可 1:1 转换为 A 类）、Berkshire（BRK-A / BRK-B，B 类按原文比例折算为 A 类） | 财报一行；`us-securities.json` 每个类别一行（含未上市 B 类的 `US.CIK…CLASS-B`）；用合成价格算出的市值等于手算的逐类别之和 |
| ADS | TSM（20-F，IFRS，报告币种 TWD，ADS 代表 5 股普通股，比例出自 20-F 原文） | 市值 = ADS 价格 ÷ 5 × 普通股总数；ADS 行不提供股数、不与普通股相加 |
| ADS 去重 | 合成发行人：同一普通股类别既有 ADS 又有美国上市原股 | 只用主证券价格计一次，不重复计数 |
| 类别币种不同 | 合成发行人：两个上市类别报价币种不同 | 逐类别按报价日汇率折成美元再相加；任一汇率缺 → null |
| 比例缺失 | 合成 ADS 无 `underlyingPerUnit` | 市值与全部价格派生为 null，`ADR_RATIO_MISSING` |
| 拆股 | NVDA 2024 年 10 拆 1 前后两个时点的封面股数 | 口径日与报价日跨拆股、拆股系数为 null 时市值为 null；系数为 10 时市值正确 |
| 跨币种财报 | 一家以非美元报告的 20-F 发行人 | 比率类指标同币种计算不折算；估值列折算按报价日汇率 |
| 修正申报 | 一份 10-K/A 或 10-Q/A 改过数值的发行人 | 取 `filed` 最新的事实 |
| 同日修订 | 原申报与 `/A` 同一天提交且同一期间数值不同 | 取 `/A`；再构造两条同日同类型事实，取 accession 号较大的；重复运行结果相同 |
| 第二财季 | 任一日历财年公司的 Q2 10-Q | TTM = 年度 + 半年累计 − 上年半年累计，三个分量同科目同单位 |
| 第三财季 | 同上公司的 Q3 10-Q | TTM = 年度 + 九个月累计 − 上年九个月累计 |
| 分量换科目 | 合成：本年 YTD 只在 `RevenueFromContractWithCustomerExcludingAssessedTax` 下，上年同期只在 `Revenues` 下 | 不跨科目拼；两个科目都凑不齐三分量时 TTM 为 null |
| 非日历财年 | AAPL（九月）、MSFT（六月）、NVDA（一月） | TTM = 年报 + 本年累计 − 上年同期累计，`ttmEnd` 为最近一期末 |
| 53 周财年 | 一家 52 / 53 周财年零售企业的 53 周年度 | 年度期长 371 天仍识别为年度，并在报告中列出 |
| IFRS 半年报 | 一家 companyfacts 里有半年累计事实的 20-F 发行人；另一家只有年报的 | 前者 TTM = 年度 + 本年上半年 − 上年上半年；后者 TTM = 年报值，`ttmEnd` = 财年末 |
| 财年变更 | 一家提交 10-KT 的发行人 | `FY_CHANGE`，TTM、同比在凑齐四个标准季度前为 null |
| EPS 不推导 | 任一年报 EPS 缺失、只有季度 EPS 的发行人 | `epsDilutedFy` 为 null，不用累计相减补出 |
| 银行 | JPM | `FINANCIAL`，FCF 类为 null |
| 亏损 | 一家 TTM 亏损公司 | `LOSS`，`netMargin` 为负值照常显示 |

3. 原件核对：上表夹具 + 随机 20 家，TTM 营收、归母净利润、经营现金流、股本与 SEC 原件（10-K / 10-Q）逐项对照，误差 ≤ 0.5%；不符的列出原因，写进 `docs/research/screener-us-check-<日期>.md`。
4. 与研究池对照：与 `dcf-prefill.json` 重叠的约 590 家，营收、净利润、股本差异 > 1% 的逐条列出原因，作为验收附件，不要求清零。
5. EDGAR 增量（录制的 SEC 响应，固定时钟）：
   - **同日重跑**：同一上游输入、同一时钟跑两次，财报、证券、状态三个文件逐字节相同。
   - **换运行器**：清空 Actions 缓存、全新检出后重跑，结果与原运行器相同（状态全在仓库里）。
   - **合法前进**：把时钟推过一个 UTC 自然日，只有 `pending` 的 `attempts` 加 1；到第 5 次转 `no-facts`，之后重叠窗口里再见到它直接跳过、不再入队。
   - **索引未齐**：最近一天的索引 404 或时间未到次日 4:00，水位停在前一天、作业正常结束、不标红；兜底运行看到水位落后才跑。
   - **中间缺口**：第 3 天未落地、第 4 天已落地，水位停在第 2 天，第 4 天的申报照常处理但不越过。
   - **滞后入账**：一份 10-Q 的 companyfacts 滞后两天，先 `pending`，出现后转 `ingested`。
   - **限流**：注入 429（带与不带 `Retry-After`）与 403，确认退避、停止，且财报文件与状态文件都不写。
   - **冷启动**：批量模式下快照之后才落地的申报被补齐（缺口测试）；分批模式在第 2 批后中断，下次运行从第 3 批继续；再模拟缓存丢失，确认清空进度重来且最终结果相同；冷启动完成前不发布财报文件。
6. 估值列（门槛通过后才验收，按许可模式分开）：
   - 允许入库：随机 20 只的收盘价与第二来源核对，同日误差 ≤ 0.1%；新鲜覆盖率达到第 3.3 节门槛；估值列可全市场筛选、排序，CSV 是否含估值列按该来源的导出许可。
   - 只允许页面展示：估值列只出现在当前页，标「仅当前页、实时、不可筛选」；条件区、排序、`f` 参数、CSV 都不能引用这些列（引用时忽略并提示）；翻页只对新页的 ≤ 50 只发请求；交易范围只含股票池里的普通股与 ADS。
7. 测试不写死行数与日期（教训：读 `public/data` 实时数据的测试写死读数会让 Pages 部署失败）。

**页面实操**（桌面 1440 与 390 宽各走一遍，Playwright + 截图人工看）

1. 选「美股」→ 加三个条件（营收 > 100 亿美元、净利率 > 15%、营收同比 > 10%）→ 按营收降序 → 加两列 → 勾三家进比较 → 导出 CSV。
2. 复制网址在新标签打开，条件、排序、列、比较名单全部恢复。
3. CSV 用 Excel 与 Numbers 打开中文不乱码；结果有 3 页时导出的数据行数等于全部结果行数（不是 50 行）；首两行有来源与截止日；名称以 `=` 开头的夹具行被加单引号、不被当成公式。
4. 网址里带估值列条件（如 `f=pe.lt.20`）打开：该条件被忽略并有提示，其余条件生效。
5. 390 宽：页面无横向溢出，条件弹层可开关、关闭后焦点回到触发按钮，表格首列固定，比较视图可横向滑动。
6. 键盘：Tab 能到达所有条件与表头排序按钮，焦点环完整。

**必须运行的检查**：`npm run typecheck`、`npm run test`（全量，含 `src/data/siteMap.test.ts`、`src/components/SectionChrome.test.tsx` 的导航顺序断言）、`npm run test:scripts`（新脚本单测用录制的 SEC 响应，不联网）、`npm run lint`、`npm run build`、`npm run build:pages`。上线后两站用 Playwright 打开，按页面上显示的数据日期核对，不能只看 HTTP 200。

## 6. 风险与回滚

| 风险 | 影响 | 缓解 |
|---|---|---|
| 抽 SEC 解析模块时改坏 DCF 预填 | `dcf-prefill.json` 数值变化 | 抽取前后对同一份录制响应跑 `dcf-prefill` 的生成函数，输出逐字节一致才合并 |
| SEC 限流或封禁（超 10 次/秒、UA 不合规） | 当天财报不更新 | 全局节流 5 次/秒；429 退避、403 立即停止；保留上一版、不推进水位、工作流标红；不换 IP |
| 冷启动超时或磁盘不足 | 首版发布推迟 | 批量文件 + 磁盘、时长、重试上限；失败退回分批逐家请求，进度存状态文件 |
| 一直找不到许可允许的美股报价源 | 估值列长期不开放 | 已列为范围变化；SEC 财务列与公众流通市值照常提供 |
| 公司名称、代码变更、退市 | 链接错或旧数据残留 | 股票池每次运行按 SEC 交易所表重建，退市代码从文件移除 |
| 仓库体积超预算 | clone 变慢、Pages 构建变慢 | 第 3.4 节先实测；超预算先缩历史、改分片，最后才降频 |
| 部署额度 | 超 100 次/天 | 每个作业每天至多一次提交；接入 `data-commit-gate.mjs` |

**工作流**：`.github/workflows/screener-us.yml`

- `concurrency: { group: screener-us, cancel-in-progress: false }`，同一时间只跑一次，排队的不取消。
- 生成脚本先写临时文件，全部校验（外壳、覆盖率门槛、键名一致）通过后才替换正式文件；任何失败都保留上一版好的文件与状态文件，作业以非 0 退出（标红）。
- 提交白名单：`public/data/screener/us-fundamentals.json`、`public/data/screener/us-securities.json`、`data-raw/screener-us/edgar-state.json`（行情允许入库后加 `us-quotes.json`）；`git add` 只加这些路径。分批冷启动期间只提交状态文件。
- 有提交时派发 Pages：`gh workflow run pages.yml --ref main`（与财经热点同法）；Vercel 由 `deploy-branch.yml` 的数据节流负责。
- 排程：GitHub 排程 + Vercel Cron 经 `cron-dispatch` 准点派发（需把工作流加进 `server/functions/cron-dispatch.js` 的白名单与 `vercel.json` 的 `crons`）。主跑 UTC 09:00；兜底 UTC 13:00 的第一步读状态文件，若「最近已落地营业日」已并入水位就直接结束（不看主跑是否成功）。
- 生成脚本在没有新落地的日子、也没有到期重试时正常结束（退出码 0，不提交）；只有真实失败（限流停止、校验失败、状态超上限）才以非 0 退出。

**回滚**（按顺序执行）：

1. **停写并等在途写入结束**：
   - `gh workflow disable screener-us.yml`（之后不再有新运行）；
   - `gh run list --workflow screener-us.yml --status in_progress` 与 `--status queued` 为空才继续；有在途运行就等它结束（或 `gh run cancel <id>` 后确认状态为 cancelled）；
   - 再从 `vercel.json` 的 `crons` 与 `cron-dispatch` 白名单里删掉该工作流（代码提交，会触发一次部署）；
   - `git pull` 后确认 `main` 上最后一次改动 `public/data/screener/` 的提交早于停用时间，后面的步骤都基于这个版本。
2. **回滚兼容入口**：撤 `/invest/screener` 路由、导航与 `fundamental-quant` 页首互链（同时撤 `siteMap.test.ts`、`SectionChrome.test.tsx` 的顺序断言改动）；`dcf-prefill.mjs` 改回原来的内联解析（或保留共用模块，因为它的输出逐字节不变）。
3. **清理生成文件**：`git rm -r public/data/screener/ data-raw/screener-us/`，并从 `scripts/lib/dataset-specs.mjs`、`scripts/data-freshness-check.mjs` 删掉对应条目，避免巡检报缺失。
4. **两站核对**：`git ls-remote origin main deploy` 两个 SHA 相同后，用 Playwright 打开两站：导航里没有「全市场选股」，`/invest/fundamental-quant` 与公司详情页正常；直接访问 `/invest/screener` 落到站内 404 页（Vercel 对缺失路径也返回 200，按页面内容判断）。

## 7. 架构自审（契约、数据、兼容）

- 契约：`types.ts` 一处定义，生成脚本用同一份字段清单（`scripts/lib/screener/fields.mjs`）并有测试比对两边键名一致；schema 版本号随字段变化递增。
- 数据：财报与行情分文件、按主键合并，任何一份缺失时页面仍能显示另一份能算的列；估值列由许可开关控制，关闭时前端不渲染、导出不含。
- 兼容：不改任何现有文件的结构；`kpl-disclosure` 存档与 `fundamental-quant` 契约不动。
- 待门槛：美股行情（`LIC-USQ`）、港股（`LIC-HK`）、A 股（`LIC-CN`）；V4 等第 3.4 节实测。
