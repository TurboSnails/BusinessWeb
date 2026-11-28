# 数据来源：etf-flow-signal-cn（L-059 A 股 ETF 份额净申购调研）

2026-11-28 取数，供 `docs/research/etf-flow-signal-cn-2026-11-28/SCOPE.md` 使用。所有接口公开、无需密钥，请求不带任何个人信息。按来源串行限速：上交所每次间隔 1.2 秒（实际约 2 秒 / 次），深交所 2.5 秒，东方财富 1.3 秒，新浪 1.5 秒，同花顺 2 次。

**只留本机**：`raw/`（71 MB）与 `derived/`（37 MB，可由脚本重建）都**不在 .gitignore 里**。本任务不允许改已有文件，请 manager 补两行：

```
data-raw/etf-flow-signal-cn/raw/
data-raw/etf-flow-signal-cn/derived/
```

**范围说明（纪律）**：份额、不复权价格只用于换算净申购金额、规模和检测份额折算；没有计算任何信号之后的收益、波动或回撤。沪深 300 价格指数复用 `data-raw/lowvol-core-cn/raw/perf-000300-full-*.json`（中证官网，SHA-256 见该目录 SOURCES.md），只用于事件定义里「截至触发日」的 5 日涨跌和 250 日高点。

## 1. 接口与参数

| 来源 | 接口 | 参数 / 口径 | 注意 |
|---|---|---|---|
| 上交所 ETF 规模 | `GET https://query.sse.com.cn/commonQuery.do?isPagination=true&pageHelp.pageSize=10000&pageHelp.pageNo=1&pageHelp.beginPage=1&pageHelp.cacheSize=1&pageHelp.endPage=1&sqlId=COMMON_SSE_ZQPZ_ETFZL_XXPL_ETFGM_SEARCH_L&STAT_DATE=YYYY-MM-DD`（Referer `https://www.sse.com.cn/`） | 每个工作日一次；返回 STAT_DATE、SEC_CODE、SEC_NAME、TOT_VOL（万份）、ETF_TYPE | **最早 2012-01-04**（2011 年及以前返回空）。节假日返回空。2012-09-20 首次返回空，重取成功（26 行），manifest 里两条记录都在 |
| 深交所基金规模 | `GET https://www.szse.cn/api/report/ShowReport?SHOWTYPE=xlsx&CATALOGID=scsj_fund_jjgm&TABKEY=tab1&txtStart=YYYY-MM-01&txtEnd=YYYY-MM-末&jjlb=ETF&random=0.5`（Referer `https://www.szse.cn/market/fund/volume/etf/index.html`） | 按月区间；列：日期、基金代码、基金简称、基金规模(份) | **最早 2016-11-29**（2016-01 至 2016-10 返回只有表头的空表）。与沪深 300 交易日逐日核对：2016-11-29 至 2026-11-27 共 2,428 个交易日，**无缺日** |
| 东方财富日 K | `GET https://push2his.eastmoney.com/api/qt/stock/kline/get?secid={1\|0}.{code}&klt=101&fqt=0&beg=20040101&end=20261231&lmt=10000&fields1=f1,f2,f3&fields2=f51,f53` | 不复权收盘价 | 已退市 ETF 返回空（107 只） |
| 新浪日 K | `GET https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol={sh\|sz}{code}&scale=240&ma=no&datalen=6000` | 不复权收盘价 | 东财为空的 107 只全部取到（另 2 只为前一轮重复取） |
| 同花顺 gateway | `GET https://fund.10jqka.com.cn/quotation/data/query/gateway/cache/v2/line/48%3A883957/{index}/DAY_1/{start_unix}/{end_unix}/-150`（Referer `https://fund.10jqka.com.cn/`） | index = `a_etf_total_net_buy_flow_amount` / `broad_etf_total_net_buy_flow_amount`；即站内 `/lab/etf-flow` 的数据源（`scripts/lib/etf-flow.mjs`） | 返回 2005-02-04 至 2026-11-27 共 5,019 个点；含 27 个非交易日（季末周六等）的值；供应商会改历史（与站内 2026-11-18 存档比，2024-04 以后有 109 天差 0.02 亿元以上） |

## 2. 清单汇总（逐文件 URL、取数时间、HTTP 状态、行数、SHA-256 见各 manifest CSV）

| 来源 | 清单 / 文件 | 清单 SHA-256 | 请求数 | 说明 | 起 | 止 | 行数 | 首次取数（UTC） | 末次取数（UTC） |
|---|---|---|---:|---|---|---|---:|---|---|
| 上交所 ETF 规模（按日） | `raw/manifest-sse.csv` | `8c6942098ad5cec39511e04bdd9ed8aa64270429954719e7f1bfa5fe2b940d10` | 3,889 | 3,618 个有数据日，271 个空日（节假日，另 2012-09-20 首次为空后重取） | 2012-01-04 | 2026-11-27 | 969,617 | 2026-11-28T11:28:53Z | 2026-11-28T14:34:50Z |
| 深交所基金规模 ETF（按月区间） | `raw/manifest-szse.csv` | `dc10cc090f77007562bbb2276bd71e156c89ad1804eb15e0f37204ba4d14641c` | 131 | 月度 xlsx（2016-01 起请求，2016-11-29 起有数据） | 2016-11-29 | 2026-11-27 | 609,997 | 2026-11-28T11:28:38Z | 2026-11-28T11:35:33Z |
| 东方财富日 K（不复权） | `raw/manifest-em-kline.csv` | `5a9e30e926778ee42ca54833e41880e845f34ebceb54d0eaebda770b5a57a58b` | 1,505 | 1,398 只有数据，107 只为空 | 2005-02-23 | 2026-11-27 | 1,252,450 | 2026-11-28T11:35:52Z | 2026-11-28T14:36:16Z |
| 新浪日 K（东财为空时） | `raw/manifest-sina-kline.csv` | `ba6a6d624a30ed27dd029ee449f3937ebfb6dc4765c8161a57a0481be1ca6a31` | 109 | 全部有数据 | 2010-10-29 | 2026-09-04 | 85,690 | 2026-11-28T11:56:03Z | 2026-11-28T14:36:20Z |
| 同花顺 全市场 ETF 申购净流入 | `raw/ths/a_etf_total_net_buy_flow_amount.json` | `9eb738edd1a26d05e5d56e9ecf9578c832e07399b3158ead8ea8e2cefdb539ca` | 1 | start 1104508800 / end 1795795200 | 2005-02-04 | 2026-11-27 | 5,019 | 2026-11-28T11:31:40Z | — |
| 同花顺 宽基 ETF 申购净流入 | `raw/ths/broad_etf_total_net_buy_flow_amount.json` | `909362249f7d502a7807eff3a12b697590e6fbadacd295b4b4362021ce0b73a6` | 1 | 同上 | 2005-02-04 | 2026-11-27 | 5,019 | 2026-11-28T11:31:45Z | — |

原始响应：上交所为 `raw/sse/{日期}.json.gz`（gzip 后哈希），空日为 `{日期}.json.gz.empty`；深交所 `raw/szse/{年-月}.xlsx`；K 线 `raw/em-kline/{代码}.json.gz`、`raw/sina-kline/{代码}.json.gz`。

## 3. 派生文件（`derived/`，脚本在 `docs/research/etf-flow-signal-cn-2026-11-28/`）

| 文件 | 脚本 | 内容 | SHA-256 |
|---|---|---|---|
| `shares.csv.gz` | `build-shares.mjs` | 长表：日期、代码、交易所、简称、份额；1,579,614 行，无重复键 | `5c804321a26a1a38118707fa159e101cdc245b16f25138e26d1864a3c998e8fa` |
| `coverage.json` | `build-shares.mjs` | 两所逐日 ETF 只数 | `9621b3c686024ed3ef5f4868ea542b0a5bd89bb677239885a124eed610666fe5` |
| `universe.json` | `fetch-prices.mjs` | 股票类 ETF（宽基 + 行业主题）1,488 只 | `0229898b2556550479eddd1130f82d2f0dfded1c1eaae0de63c959341e778968` |
| `flows.csv.gz` | `build_flows.py` | 逐只日净申购额、规模、前一日规模；1,283,679 行；**折算 v2**（折算日 flow 记 0，2026-11-28 按 REVIEW-1 必改 9 重建） | `2eb07891ff7fc8dfd81b53e92c310b522d169184aba971b3f6d7b4ab23014c6b` |
| `daily-agg.csv` | `build_flows.py` | 宽基 / 行业日度汇总（全部与仅上交所），折算 v2 | `076cb6f4a220c769eb1c4e3cd32ce753b2965adae6444cb3f3668d94ced85680` |
| `daily-agg-v1.csv` | 同上（v1 留档） | 折算 v1（整齐比例残差）口径，供 E4 与触发对照 | `190a9079ec5cb74ba16a143fd31c2f910fc8bfc77cc21309c2e0658e3f88a8ae` |
| `build-summary.json` | `build_flows.py` | 折算 v2 清单（148 次，含 v1 残差报告字段）、全部大额跳变（`jumps_all`，含当日是否有自有价格）、映射计数 | `024282368407d7f9e32fa5e74d1d060bc9bd6b06598ea224eb5dc6102ae1f760` |
| `build-summary-v1.json` | 同上（v1 留档） | 折算 v1 清单（141 次） | `862dee9d8dfbba7d948e12487a51d14be3a0455b891d5dc0afb4c53e4113489d` |

整理时剔除：上市首条记录 1,476 条（认购份额，不是申赎）；记录间隔超过一个交易所文件日 5 条；当日及前 9 个自然日都没有收盘价 4,323 条（多为基金成立后、上市前已出现在交易所规模表里的日子）。

## 4. 基金公告核对（REVIEW-1 必改 9，2026-11-28）

- **来源**：东方财富基金公告列表 `GET https://api.fund.eastmoney.com/f10/JJGG?fundcode={code}&pageIndex={n}&pageSize=100&type=0`（Referer `https://fundf10.eastmoney.com/`），逐页存 `raw/announcements/em-jjgg-{code}-p{n}.json`，共 83 个文件，逐文件 SHA-256 在 `docs/research/etf-flow-signal-cn-2026-11-28/verify-jumps.json` 的 `manifest`；公告正文 `GET https://np-cnotice-fund.eastmoney.com/api/content/ann?art_code={ID}&client_source=web_fund&page_index=1`。巨潮资讯 `hisAnnouncement/query`（column=fund）对这些上交所 ETF 返回 0 条，不可用。
- **510500 2015-04-14**：公告 AN201504150009203406（2015-04-15）「关于中证500交易型开放式指数证券投资基金份额折算结果及恢复交易和申购赎回公告」：权益登记日 2015-04-13，折算比例 0.28032483，折算前 2,966,093,841 份、折算后 831,467,244 份（交易所规模表 831,467,200 份，万份取整），2015-04-14 完成变更登记、04-15 恢复交易。正文存 `raw/announcements/AN201504150009203406.json`（SHA-256 `d13a8efb5fc6abf58b70b6d95b8ab06afd8f8284236a0530cceec772822072e3`）。**结论：折算，不是赎回**；折算 v1 把它记成 −47.88 亿元赎回，v2 已检出并记 0。
- **其余 15 条**（上交所宽基 2012-01 至 2023-10，份额单日变化 > 1.5 倍、未判为折算，且 |flow| ≥ 上交所宽基规模 0.5% 或当日无自有价格）：±15 日内都没有标题含「折算 / 拆分 / 合并 / 份额变更」的公告，按真实申赎处理。包括 510500 2015-07-06（份额 × 1.79，当日收盘价与前一日相同为 7.409，东财日 K 有当日记录）、510300 2015-05-11（× 0.61）、510180 2015-04-22（× 0.43）/ 2015-06-29（× 1.96）、510310 2013-10-14 至 16、515330 2019-12-27 / 30 等。逐条见 `verify-jumps.json`（SHA-256 `19abbcc97ea1b4066fef5168c0b7af04227ccb4124543e061da40852dd88d8ee`）。公告不披露单日申赎额，单日金额本身无法由公告核实。

## 5. 季末集中度核对（REVIEW-1 必改 9）

每季最后一个交易日占全年 |上交所宽基净申购| 的比例（交易所重建序列，`daily-agg.csv`；均匀分布约 1.6%）：2012 2.6%、2013 2.5%、2014 2.4%、2015 3.9%、2016 0.4%、2017 1.7%、2018 1.1%、2019 2.9%、2020 1.4%、2021 1.2%、2022 1.9%、2023 2.7%、2024 4.7%、2025 1.1%。**季末跳点只存在于同花顺序列**（2009–2012 年 12%–22%），交易所重建序列没有。
