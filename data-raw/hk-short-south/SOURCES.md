# 数据来源：hk-short-south（L-058 港股卖空与南向立项调研）

2026-11-28 取数，供 `docs/research/hk-short-south-2026-11-28/SCOPE.md` 使用。原始响应放在 `raw/`，**只留本机**（`.gitignore` 第 65 行 `data-raw/hk-short-south/raw/` 已覆盖）。全部是公开、无需密钥、无需登录的接口；没有发送任何个人信息（User-Agent 为通用浏览器串或 `research-script/0.1`）；请求串行、限速：SFC 每个文件间隔 1.5 秒（实际约 3 秒），东财 1.5–2 秒（超时后退避 10–50 秒），港交所 / Wayback 每次 1.5–3 秒。

**范围说明（纪律）**：没有取任何港股价格或指数日线。东财南向持股原始 JSON 里带有 `CLOSE_PRICE`、`CHANGE_RATE` 字段（接口自带），计数脚本不读取。

## 1. 证监会（SFC）每周淡仓汇总（C1、C2 的数据）

- 列表页：`https://www.sfc.hk/en/Regulatory-functions/Market/Short-position-reporting/Aggregated-reportable-short-positions-of-specified-shares`（存档 `raw/sfc-aggregated-page.html`），从中提取 743 个 CSV 链接（`raw/sfc-spr-urls.txt`）。
- 文件：`https://www.sfc.hk/-/media/EN/pdf/spr/YYYY/MM/DD/Short_Position_Reporting_Aggregated_Data_YYYYMMDD.csv?rev=…`，存为 `raw/sfc-spr/Short_Position_Reporting_Aggregated_Data_YYYYMMDD.csv`。
- 取数时间（UTC）：2026-11-28T11:28:53Z 至 12:05:30Z（逐个时间与 HTTP 状态见 `raw/sfc-spr-manifest.log`，743 个全部 200）。
- **743 个文件，526,803 行（不含表头），参考日 2012-08-31 至 2026-11-20**；逐个文件的日期、行数、股票数、SHA-256 见同目录 `sfc-manifest.csv`（由 `docs/research/hk-short-south-2026-11-28/count_sfc.py` 生成）。
- 格式：`Date, Stock Code, Stock Name, Aggregated Reportable Short Positions (Shares), Aggregated Reportable Short Positions (HK$)`，日期 `DD/MM/YYYY`。
- 公布时间：近年 5 个文件的 HTTP Last-Modified 都是参考日后下一个周五 06:28–08:20 UTC（香港 14:28–16:20）；2020-05-08 的文件为 2020-06-19，应为重新上传。

## 2. 东方财富数据中心（南向）

接口：`https://datacenter-web.eastmoney.com/api/data/v1/get`，Referer `https://data.eastmoney.com/`。

- 南向成交 `RPT_MUTUAL_DEAL_HISTORY`：MUTUAL_TYPE 006 = 南向合计，002 = 港股通（沪），004 = 港股通（深）；单位按站内 `scripts/market-cycle-auto.mjs` 的口径为百万元。每个文件里的 `pages_log` 记录了每页的完整 URL 与时间。
- 南向个股持股 `RPT_MUTUAL_STOCK_HOLDRANKS`：MUTUAL_TYPE 002 与 004 内容重复（都是沪 + 深合计，已用腾讯 00700 核对），只取 002。按交易日逐日查询（日期清单取自 00700 出现过的全部日期，`raw/em-hold/_dates.json`），每日一个文件，文件内 `log` 记录每页 URL 与时间。前 459 个交易日用 pageSize=500，最后 13 个交易日因接口返回截断改为 pageSize=200（内容不受影响，行数核对一致）。只保留约两年（最早 2024-11-28）。
- 2026-11-27 与港交所披露易逐股核对：668 只持股数、占比全部一致（`docs/research/hk-short-south-2026-11-28/check-hkexnews.json`）。

## 3. 文件清单

| 文件 | URL / 参数 | 取数时间（UTC） | 行数 | 起 | 止 | SHA-256 |
|---|---|---|---:|---|---|---|
| `em-south-deal-002.json` | https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_MUTUAL_DEAL_HISTORY&columns=ALL&filter=%28MUTUAL_TYPE%3D%22002%22%29&sortColumns=TRADE_DATE&sortTypes=1&pageSize=500&pageNumber={1..6}&source=WEB&client=WEB | 2026-11-28T11:34:12Z | 2761 | 2014-11-17 | 2026-11-27 | `fa042816fd7569670d589ffcd288285022dd971601b3232df0617140db2b6fca` |
| `em-south-deal-004.json` | https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_MUTUAL_DEAL_HISTORY&columns=ALL&filter=%28MUTUAL_TYPE%3D%22004%22%29&sortColumns=TRADE_DATE&sortTypes=1&pageSize=500&pageNumber={1..5}&source=WEB&client=WEB | 2026-11-28T11:37:23Z | 2294 | 2016-12-05 | 2026-11-27 | `ce5e59f9994da2973996b04597f33f8e52007897af52338ddb03d3794950d29e` |
| `em-south-deal-006.json` | https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_MUTUAL_DEAL_HISTORY&columns=ALL&filter=%28MUTUAL_TYPE%3D%22006%22%29&sortColumns=TRADE_DATE&sortTypes=1&pageSize=500&pageNumber={1..6}&source=WEB&client=WEB | 2026-11-28T11:37:49Z | 2761 | 2014-11-17 | 2026-11-27 | `28631e466952d039b744205b58f336bcc52d15e1eef4550869611c8b732495bf` |
| `em-hold/YYYY-MM-DD.json（472 个文件）` | https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_MUTUAL_STOCK_HOLDRANKS&columns=ALL&filter=%28MUTUAL_TYPE%3D%22002%22%29%28TRADE_DATE%3D%27{日期}%27%29&sortColumns=SECURITY_CODE&sortTypes=1&pageSize=500&pageNumber=1&source=WEB&client=WEB | 2026-11-28T12:08:59Z 至 2026-11-28T13:59:00Z | 272855 | 2024-11-28 | 2026-11-27 | `合并哈希（按文件名顺序拼接）01498f44b580cc5b0a56812587a17e9e09c2d3e345d44030c7a8a650d6f90af1` |
| `hkexnews-mutualmarket-hk.html` | https://www3.hkexnews.hk/sdw/search/mutualmarket.aspx?t=hk | 2026-11-28 | — | — | — | `2d28e7c5aca0511c63102cdb4e04b5e7c0c80d1ce0216561c45a72fb02be8433` |
| `sfc-aggregated-page.html` | https://www.sfc.hk/en/Regulatory-functions/Market/Short-position-reporting/Aggregated-reportable-short-positions-of-specified-shares | 2026-11-28 | — | — | — | `13beda6ea442a678aea68617e86f6b16064fa19792dbe595727078b249cdecf8` |
| `wayback-cdx-dayquot-e.txt` | https://web.archive.org/cdx/search/cdx?url=hkex.com.hk/eng/stat/smstat/dayquot/d*&output=txt&fl=original,timestamp,statuscode,length&filter=statuscode:200&collapse=urlkey | 2026-11-28 | 696 | — | — | `3638052d0483c76064b5e8330b6406c8789d212503d8d71808663bec12c1030d` |
| `wayback-cdx-dayquot-c.txt` | （同上，chi 路径） | 2026-11-28 | 14 | — | — | `e084d527921708642a79724e9f0210da659bbc0905c6ce9a3a1f416e4628091c` |
| `wayback-cdx-ashtmain.txt` | https://web.archive.org/cdx/search/cdx?url=hkex.com.hk/eng/stat/smstat/ssturnover/ncms/ASHTMAIN.HTM&output=txt&fl=original,timestamp,statuscode,length&filter=statuscode:200&collapse=timestamp:8 | 2026-11-28 | 37 | — | — | `dc570fb5d7c4d6d468c40d944c5856b9ce65f84c2d0b0a68321635eb3fa31d79` |
| `hkex-docs/CT15723E.pdf` | https://www.hkex.com.hk/-/media/HKEX-Market/Services/Circulars-and-Notices/Participant-and-Members-Circulars/SEHK/2023/CT15723E.pdf | 2026-11-28 | — | — | — | `c6ec665925b0f4420c813b8b58c60a0ad4dc0f52dc697af0692bb51cb77254f4` |
| `hkex-ams/FY_2023-Annual-Market-Stat_Eng.pdf` | https://www.hkex.com.hk/-/media/HKEX-Market/Market-Data/Statistics/Consolidated-Reports/Annual-Market-Statistics/FY_2023-Annual-Market-Stat_Eng.pdf | 2026-11-28 | — | — | — | `5f7a6277aa40e7623ca4b6d2c10d0c49acfd94653c3642dd05b82dff600a7c01` |

SFC 743 个 CSV 的逐个 SHA-256 见 `sfc-manifest.csv`。

## 4. 只核对了可得性、没有存数据的来源

| 来源 | URL | 核对结果（2026-11-28） |
|---|---|---|
| 港交所日报（含卖空章节） | `https://www.hkex.com.hk/chi/stat/smstat/dayquot/d{yymmdd}c.htm` | Range 请求探测：2026-09-29 及以后 206，2026-09-28 及以前（抽查 2026-09-16 至 09-28、2026-06、2026-01、2025、2023、2020、2015、2010）全部 404。只保留约两个月 |
| 港交所披露易南向持股 | `https://www3.hkexnews.hk/sdw/search/mutualmarket.aspx?t=hk` | 页面提示只能查过去 12 个月；当日（2026-11-27）全表已存 `raw/hkexnews-mutualmarket-hk.html` |
| 东财分参与者持股 `RPT_MUTUAL_HOLD_DET` | 同上接口 | 00700 只有 130 行（2022-04-14 起、稀疏），不用 |
| 港交所月报 / 证券统计档案 / 月度市场概况 | `https://www.hkex.com.hk/Market-Data/Statistics/Consolidated-Reports/…` | 页面靠脚本加载，HTML 里没有下载链接（页面存于 `raw/hkex-*.html`） |
| 港交所 2023 年度市场统计 PDF | 见上表 | 不含卖空数据 |
| Webb-site | `https://webb-site.com/` 各路径 | 全部跳转到 `webbhk.substack.com`，数据库不可访问 |
| SSRN 摘要页 / PDF | `papers.ssrn.com` | 对脚本返回 403 |

## 5. 审稿后补充（2026-11-28，REVIEW-1 必改 7、8）

### 5.1 SFC 淡仓申报门槛（规则原文核实）

| 文件 | URL | SHA-256 | 要点 |
|---|---|---|---|
| `raw/rules/FAQs_on_SPR_EN_29-May-2023.pdf` | https://www.sfc.hk/-/media/EN/files/SOM/SPR/FAQ/FAQs_on_SPR_EN_29-May-2023.pdf?rev=e0b298f52a82454badc3cb99342b8310 | `21f49fa68585738ee502faf6e13e38bdf4461383958ecd17eb485d78ea007642` | 问 4：自 2017-03-15 起门槛「已发行股份市值的 0.02% 或 3,000 万港元，取较低者」适用于全部指定证券（ETF / REIT 为 3,000 万港元）；问 14：规则第 3(2)(b) 条公式按「已发行的指定股份总数」；问 15：跌破门槛无须申报；时间：周五头寸须在下周二午夜前申报 |
| `raw/rules/Notes-Reportable-Short-Position-Form_EN.pdf` | SFC 淡仓申报表格附注 | `76ea6685378259b33f20cc65f283e102205a6b275f411936c3b8bb9c52d67e28` | 未发现与门槛有关的其他内容 |
| `raw/rules/https___www.sfc.hk_en_Regulatory_functions_Market_Short_position_reporting` | https://www.sfc.hk/en/Regulatory-functions/Market/Short-position-reporting | `8ac7d0c8643711ac92a3c0ec2319069e2a3402e6e7c033e2ad83f3337c00a13a` | 文件索引页（用户指南 2012-08-21、2017-03-15 起版本 2019-01-07；常见问题 2023-05-29） |

法例原文（e-Legislation Cap. 571AJ，`https://www.elegislation.gov.hk/hk/cap571AJ`）页面靠脚本加载，curl 只取到「Loading」占位页，未能读到；以 SFC 常见问题为准。

### 5.2 Wayback 修订核对（早期 SFC 文件是否被修订）

- CDX 查询：`https://web.archive.org/cdx/search/cdx?url=sfc.hk/web/EN/pdf/spr/&matchType=prefix&output=txt&fl=original,timestamp,statuscode,digest,length&filter=statuscode:200&limit=20000`（`raw/wayback-sfc/cdx-sfc.hk_web_EN_pdf_spr_.txt`，821 行，SHA-256 `1231e9631a2c35404c07f4ae189dd02a43244fce605558826fa4935980191d19`）；新路径 `sfc.hk/-/media/EN/pdf/spr/` 没有 CSV 存档。
- 结果（`raw/wayback-sfc/compare.json`）：258 次 CSV 抓取、254 个参考日（2012-08-31 至 2018-04-13）；Wayback 内容摘要（base32 SHA-1）**全部与现有文件相同**。抓取滞后：最短 16 天、中位 938 天、最长 1,834 天；参考日后 28 天内的只有 5 次（参考日 2017-06-23、2017-07-07、2017-08-18、2017-08-25、2018-04-13）。
- 下载核对 10 个存档（`raw/wayback-sfc/wb_*.csv`，`https://web.archive.org/web/{timestamp}id_/{原 URL}`；`sample-compare.json`）：行数、合计淡仓股数、SHA-256 全部相同。
- 结论（REVIEW-2 必改 2 改准）：Wayback 只存有参考日 2012-08-31 至 2018-04-13 的旧路径文件（254 个参考日、258 次抓取，多在 2017 年），全部与现有文件逐字节相同：**这些文件自被抓取以来没有改过**。2012–2016 年的文件在被抓取之前是否修订、**2018-05 以后的文件是否修订（新路径无任何存档）**，都无法核对。历史部分只作证伪，接受这一风险；G4 前半段依赖的 2012–2016 年文件尤其如此。

### 5.3 743 个文件的 HTTP Last-Modified（REVIEW-2 建议 2）

- 方法：对 `raw/sfc-spr-urls.txt` 的 743 个 URL 逐个发 HEAD 请求（间隔 1.5 秒，2026-11-28 14:27–14:59 UTC），记录 Last-Modified；明细 `sfc-last-modified.tsv`（文件名、Last-Modified、请求时间），汇总脚本 `docs/research/hk-short-south-2026-11-28/lastmod_summary.py`。「公布日」按参考日 + 7 天计。
- 结果：743 个全部有 Last-Modified。参考日 2012–2019 年的 383 个文件与 2020 年的 34 个文件（合计 417 个，2020 年为年初及年中分散的部分）晚于公布日 7 天以上；其中 **396 个集中在 2020-04-26**（像是网站迁移时整体重传），其余分散在 2020-06-19（9）、08-25（5）、09-24（3）、07-12（2）、06-26（1）、10-06（1）。按参考日看：2020-06-05 及以前全部被重传；2020-06-12 至 09-18 之间混杂；**2020-09-25 起全部在公布日 7 天以内**（7 天以内的共 326 个，含 2020 年 19 个），上传后未重传。
- 含义：Last-Modified 只说明是否重传，不等于内容改过。2012-08 至 2018-04 的文件有 Wayback 存档证明自 2017 年抓取以来未改；2018-05 至 2020-09 的文件大多被重传过且无存档可比，是点时性最弱的一段（落在主窗口后半段）；2020-09-25 起的文件保留原始上传时间。
