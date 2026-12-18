# 「市场雷达」数据来源

整理日期：2026-11-24。雷达由 `scripts/market-radar.mjs` 生成，输出 `public/data/market-radar.json`；
大部分底层序列来自 `public/data/us-market-data.json`（`scripts/us-market-data.mjs`）和本目录的缓存。

更新方式说明：
- **自动**：GitHub Actions 定时任务刷新，不用管。
- **手动**：没有抓取脚本，需要人工把新读数写进 `us-market-data.json` 对应序列的 `history`（并更新 `source`、`releasedAt`）。
- **回补**：一次性往前补的历史，已经写进序列；只有来源方修订历史、或想再往前补时才需要重跑。

## 一、逐项来源

### 流动性

| 指标 | 来源 | 口径 | 历史起点 | 更新方式 |
|---|---|---|---|---|
| 美元净流动性 13 周变化 | FRED [WALCL](https://fred.stlouisfed.org/series/WALCL) − [WTREGEN](https://fred.stlouisfed.org/series/WTREGEN) − [RRPONTSYD](https://fred.stlouisfed.org/series/RRPONTSYD) | 联储总资产扣除 TGA 和隔夜逆回购，13 周变化；**2013-09-23 隔夜逆回购工具启用前缺读数按 0 计**，历史真实回到 2003 年 | 2003-06（WALCL 2002-12 才开始，**物理上限**） | 自动：`market-cycle.yml` → `us-market-data.mjs` |
| 银行准备金 13 周变化 | 站内 `us-market-data.json` → `bankReserves`（FRED WRESBAL） | 13 周涨跌幅 % | 约 2010 起 | 自动：`us-market-data.mjs` |
| 金融条件指数（NFCI） | 站内 `macro-us.json` → `series.nfci` | 芝加哥联储 NFCI；0 为 1971 年以来平均 | 1971-01 | 自动：宏观更新 |
| 金融压力指数·信用分项（OFR） | **新接** [OFR fsi.csv](https://www.financialresearch.gov/financial-stress-index/data/fsi.csv) 的 Credit 列；读数句附 OFR FSI 总指数 | 正值代表压力高于平均 | 2000-01 | 自动（缓存 `ofr-fsi.json`） |
| 高收益债利差 | FRED [BAMLH0A0HYM2](https://fred.stlouisfed.org/series/BAMLH0A0HYM2) | ICE BofA 美国高收益债 OAS，日频 | 2023-11-24（FRED 受 ICE 授权限制只给近 3 年，站内逐日累积） | 自动：`us-market-data.mjs` |
| 企业债利差半年变化 | FRED [BAA](https://fred.stlouisfed.org/series/BAA)、[AAA](https://fred.stlouisfed.org/series/AAA) | Baa − Aaa 的 6 个月变化 | 1919 | 自动：`macro-snapshot.yml` → `market-radar.mjs` |
| 10 年期实际利率 | **新接** FRED [DFII10](https://fred.stlouisfed.org/series/DFII10) | TIPS 10 年实际收益率 % | 2003-01 | 自动（缓存 `DFII10.json`）；FRED 请求不加浏览器 UA |
| 美元指数 13 周变化 | **新接** FRED [DTWEXBGS](https://fred.stlouisfed.org/series/DTWEXBGS) | 贸易加权美元指数 13 周涨跌幅 %；读数句附指数水平 | 2006-01 | 自动（缓存 `DTWEXBGS.json`） |
| 金银比 | 1960-01 至 2000-08：[世界银行 Pink Sheet 月表](https://www.worldbank.org/en/research/commodity-markets)（CC BY 4.0）金、银月均价；之后：Yahoo [GC=F](https://finance.yahoo.com/quote/GC=F/)、[SI=F](https://finance.yahoo.com/quote/SI=F/) 日线 | 金 ÷ 银；历史按月（Yahoo 段取完整月份的月均金 ÷ 月均银），最新读数为最近交易日并附 20 个交易日变化。Yahoo 为连续合约收盘，不是官方结算价；世界银行银价只有一位小数。事后新增，只展示 | 1960-01（月度） | 自动（日线缓存 `gold.json`、`silver.json`）；1960–2000 段见下文回补 |
| COMEX 铜价 | Yahoo 日线开始前：[世界银行 Pink Sheet 月表](https://www.worldbank.org/en/research/commodity-markets)（CC BY 4.0）铜月均价（美元/吨→美元/磅）；之后：Yahoo [HG=F](https://finance.yahoo.com/quote/HG=F/) 日线 | 美元/磅；历史按月（Yahoo 段取完整月份月均），最新为最近交易日并附 20 个交易日变化。叠加标普 500、纳斯达克。事后新增，只展示 | 1960-01（月度） | 自动（日线缓存 `copper.json`）；月度回补见下文 |

### 估值

| 指标 | 来源 | 口径 | 历史起点 | 更新方式 |
|---|---|---|---|---|
| 股债利差 | [Multpl 市盈率](https://www.multpl.com/s-p-500-pe-ratio) + FRED [GS10](https://fred.stlouisfed.org/series/GS10)；当日参考用 `tenYearDaily` | 过去 12 个月盈利收益率 − 10 年期美债月均收益率；读数句写清两个日期并附当日收益率参考 | 1953 | 自动 |
| 过去 12 个月市盈率 | [Multpl](https://www.multpl.com/s-p-500-pe-ratio) | 标普 500 TTM P/E；回测用季末阶梯折算 | 1900 | 自动 |
| 周期调整市盈率 | [Multpl Shiller PE](https://www.multpl.com/shiller-pe) | CAPE | 1900 | 自动 |
| 前瞻市盈率 | [FactSet Earnings Insight](https://advantage.factset.com/hubfs/Website/Resources%20Section/Research%20Desk/Earnings%20Insight/EarningsInsight_112026.pdf)（文件名 `EarningsInsight_MMDDYY.pdf`，每周五发布） | 原文 “The forward 12-month P/E ratio for the S&P 500 is X” | 2016-12（早年按月末取一期，2026-11 起每周一期） | **自动**（2026-12-18 起）：`scripts/factset-earnings-insight.py` 每天两次探测新周报，写进 `factset-earnings-insight.json`，`us-market-data.mjs` 只把最新日期之后的周报追加进 `spxFactSetFpe`；早年历史见下文回补 |
| 标普盈利读数（头条季度同比、下季预估、本年 / 下年增长、前瞻 EPS 较季末变化） | 同一份 FactSet 周报 | 原文 “For Q4 2026, the estimated (year-over-year) earnings growth rate …”、“For CY 2026, … growth in earnings of X%”、“the forward 12-month EPS estimate has increased by X%” | 2025-01（`--since 2025-01-01` 回补，每周一期） | **自动**：同上；并入 `spxEarningsNow` / `spxEarningsNextQuarter` / `spxEarningsThisYear` / `spxEarningsNextYear` / `spxForwardEpsChange`，同日以周报为准 |
| 标普 500 股息率 | 站内 `us-market-data.json` → `spxDividendYield` | % | 月度 + 最新 | 自动 |
| 巴菲特指标 | 站内 `macro-us.json` → `series.buffett.long` | 非金融企业股票市值 ÷ GDP；观测日季末、可得日季末后第 3 个月末 | 1947 | 自动 |

### 仓位与拥挤度

| 指标 | 来源 | 口径 | 历史起点 | 更新方式 |
|---|---|---|---|---|
| 家庭股票占金融资产比例 | FRED [BOGZ1FL153064486Q](https://fred.stlouisfed.org/series/BOGZ1FL153064486Q)（美联储 Z.1） | 季度，季末后约 10 周发布 | 1945 | 自动 |
| 家庭现金占金融资产比例 | FRED [CDCABSHNO](https://fred.stlouisfed.org/series/CDCABSHNO)、[TSDABSHNO](https://fred.stlouisfed.org/series/TSDABSHNO)、[MMFSABSHNO](https://fred.stlouisfed.org/series/MMFSABSHNO) ÷ [TFAABSHNO](https://fred.stlouisfed.org/series/TFAABSHNO) | 支票、储蓄存款与货币基金 ÷ 金融资产 | 1945 | 自动（缓存在本目录） |
| 融资余额同比 | [FINRA Margin Statistics](https://www.finra.org/rules-guidance/key-topics/margin-accounts/margin-statistics)；全历史 [xlsx](https://www.finra.org/sites/default/files/2021-03/margin-statistics.xlsx) | 客户保证金借方余额同比 | 1998 | 自动 |
| 基金经理现金比例、美股净超配、科技股净超配 | 美银全球基金经理调查（BofA FMS），每月第二个周二前后发布；原始报告需授权，用媒体转述（目前是 [MNI/macenews](https://macenews.com/bofa-global-research-fund-manager-survey-fading-inflation-jitters-prompt-shift-out-of-cash-into-fixed-income/)，也可查 Reuters、Investing.com） | 全球基金经理，不限美股组合 | 只有零星读数 | **手动**：每月写进 `managerCash`、`managerUsOverweight`、`managerTechOverweight`（科技股 2026-11 起，读数转述自 [Fortune](https://fortune.com/2026/11/17/ai-bubble-popping-bofa-fund-manager-survey-largest-cut-since-2006/)） |
| NAAIM 主动经理敞口 | [NAAIM Exposure Index](https://naaim.org/programs/naaim-exposure-index/)；公开表 `index.naaim.org/embeddable/table` | 周度平均敞口 | 2006-07 | 自动抓公开表，但 **2026-08-01 起改订阅制**，公开表停在 2026-08-19；早年历史见下文回补 |
| AAII 散户多空差（美银调查的平替） | [AAII 情绪调查](https://www.aaii.com/sentimentsurvey)；全历史 [sentiment.xls](https://www.aaii.com/files/surveys/sentiment.xls) | 看多 − 看空，按调查截止日（周三） | 1987-07 | 自动抓最新一周；早年历史见下文回补 |
| CFTC 资管机构标普期货净多（NAAIM 的平替） | CFTC 交易者持仓报告 TFF：[API](https://publicreporting.cftc.gov/resource/gpe5-46if.json)（合约代码 `13874+`） | 资管机构净多 ÷ 未平仓合约 | 2010-06 | 自动 |
| CFTC 资管机构纳指期货净多（科技股超配的自动口径） | 同上 TFF（合约代码 `20974+`），站内序列 `cftcNdxAsset` | 资管机构净多 ÷ 未平仓合约 | 2010-06 | 自动 |
| CFTC 杠杆基金标普期货净仓 | 站内 `cftcSpxLev` | 杠杆基金净仓 ÷ 未平仓合约 % | 2010-06 | 自动 |
| 对冲基金股票多空比 | 站内 `macro-us.json` → `series.hfEquityLs`（OFR Form PF） | 比值 | 2013-03 | 自动 |
| 融资余额 ÷ GDP | 站内 `macro-us.json` → `series.marginGdp`；1997 年以前用 FRED [BOGZ1FL663067003Q](https://fred.stlouisfed.org/series/BOGZ1FL663067003Q)（Z.1 券商应收客户款项）÷ GDP，按 1997 年季末与 FINRA 的比值缩放（`scripts/macro-snapshot.mjs` 的 `spliceEarlyMarginGdp`） | % | 1947（1997 年前为年度/季度） | 自动 |
| Put/Call 成交量比 | 站内 `macro-us.json` → `series.putCall`；2006-10 以前为 Cboe 早期存档 [pcratioarchive.csv](https://cdn.cboe.com/resources/options/volume_and_call_put_ratios/pcratioarchive.csv)、[totalpcarchive.csv](https://cdn.cboe.com/resources/options/volume_and_call_put_ratios/totalpcarchive.csv) 的月末读数（`npm run macro:putcall-history -- --prepend-archive`） | Cboe 全产品比值 | 1995-09 | 自动 |
| Cboe SKEW | 站内 `us-market-data.json` → `skew` | 点 | 日频 | 自动 |

### 交易结构

| 指标 | 来源 | 口径 | 历史起点 | 更新方式 |
|---|---|---|---|---|
| 标普相对 200 日均线 | 站内 `macro-posture-daily.json` → `rows` | 收盘 ÷ 200 日均线 − 1，% | 1973 | 自动 |
| 标普距 52 周最高收盘 | 同上 | 收盘 ÷ 252 日最高 − 1，% | 1973 | 自动 |
| VIX 水平 | 站内 `us-market-data.json` → `vixDaily` | 点 | 日频 | 自动 |
| 标普 20 日已实现波动率 | `macro-posture-daily.json` | 20 日对数收益标准差 × √252，% | 1973 | 自动 |
| VVIX | **新接** Cboe [VVIX_History.csv](https://cdn.cboe.com/api/global/us_indices/daily_prices/VVIX_History.csv) | VIX 的波动率，点 | 2006 | 自动（缓存 `VVIX.json`） |
| 行业宽度 | [Ken French 49 行业月表](https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/ftp/49_Industry_Portfolios_CSV.zip) | 站上 10 个月均线的行业占比 | 1927 | 自动（缓存 `data-raw/macro-posture-market/industry-breadth.json`） |
| 量价（3 月 / 12 月均量） | [Yahoo ^GSPC](https://query1.finance.yahoo.com/v8/finance/chart/%5EGSPC) | 月均成交量与 10 个月均线 | 1950 | 自动 |
| VIX 期限结构 | Cboe [VIX](https://cdn.cboe.com/api/global/us_indices/daily_prices/VIX_History.csv)、[VIX3M](https://cdn.cboe.com/api/global/us_indices/daily_prices/VIX3M_History.csv)；2009-09 以前用 FRED [VXVCLS](https://fred.stlouisfed.org/series/VXVCLS)（同一指数） | VIX ÷ VIX3M | 2007-12 | 自动（缓存在本目录） |
| 隐含相关性（1 个月） | Cboe [COR1M](https://cdn.cboe.com/api/global/us_indices/daily_prices/COR1M_History.csv)，对照 [COR3M](https://cdn.cboe.com/api/global/us_indices/daily_prices/COR3M_History.csv)（CDN 会 307 跳转到 cdn-api.cboe.com） | 期权隐含的标普成分股平均相关性，附 5 个交易日变化 | 2006-01 | 自动（缓存在本目录） |
| 做市商 Gamma 敞口（GEX） | [SqueezeMetrics](https://squeezemetrics.com/monitor/dix) 公开的 [DIX.csv](https://squeezemetrics.com/monitor/static/DIX.csv)（列为 date,price,dix,gex） | 估算值，按期权未平仓量和做市商持仓方向假设推算，单位换算为亿美元；附近 5 个交易日为负的天数。转载条款不明，按注明出处、研究展示处理 | 2011-05 | 自动（缓存在本目录） |
| 成分股站上 200 日线比例 | [datasets/s-and-p-500-companies](https://github.com/datasets/s-and-p-500-companies) 成分名单 + Yahoo 复权收盘 | 按当前成分名单回算，有幸存者偏差 | 2025-11 | 自动：`us-market-breadth.yml` |
| 行业站上 200 日线比例、行业 52 周新高减新低、行业 10 日涨跌比（49 行业） | [Ken French 49 行业日表](https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/ftp/49_Industry_Portfolios_daily_CSV.zip)（市值加权，CRSP 按当时成分，无幸存者偏差） | 日收益累积成指数后逐日统计；是三项成分股宽度的长历史对照。French 约滞后 1–2 个月更新 | 1926-07 | 自动（缓存 `industry-daily-breadth.json`） |
| 美股 20 日量比 | 2010-08 起：[Cboe 全市场成交](https://www.cboe.com/markets/us/equities/market-statistics/historical-market-volume)（年度文件 `market_history_YYYY.csv`）；此前：Yahoo [^GSPC](https://finance.yahoo.com/quote/%5EGSPC/history/) 日成交量 | 当日成交股数 ÷ 前 20 个完整交易日均量。Cboe 段核心交易场所齐全、剔除半日市；^GSPC 段按周六、12 月 24 日、7 月 3 日、感恩节次日近似剔除半日市，并剔除与前后各 2 日中位数之比超过 4 倍或低于 0.3 倍的孤立错值（1951-06-01、2008-08-05 等） | 1950-01 | 自动；早年历史见下文回补 |

### 盈利

| 指标 | 来源 | 口径 | 历史起点 | 更新方式 |
|---|---|---|---|---|
| 过去 12 个月每股盈利同比 | [Shiller 数据](https://shillerdata.com/)（`data-raw/sp500-backtest/shiller.csv`）；超出快照的月份用 [Multpl 盈利](https://www.multpl.com/s-p-500-earnings/table/by-month) × FRED [CPIAUCNS](https://fred.stlouisfed.org/series/CPIAUCNS) 补算 | 名义 EPS 同比；**只保留季末月**，季末后第 3 个月末可得 | 1872 | 自动（Shiller 快照需定期更新） |
| 前瞻每股盈利修正 | 标普收盘（`data-raw/macro-posture-daily/spx-daily.json`）÷ FactSet 前瞻市盈率 | 隐含前瞻 EPS 较约 3 个月前的变化；FactSet 引用发布日前一交易日收盘 | 2017-04 | 跟着前瞻市盈率走，前瞻市盈率手动更新后自动算出 |
| 企业利润 ÷ GDP | 站内 `macro-masters-fred.json` → `series.profitGdp`（FRED CP ÷ GDP，1947 起） | %；可得日按季末后第 3 个月末 | 季频，1947 | 自动 |

### 新增缓存文件（2026-11-24）

| 文件 | 内容 |
|---|---|
| `ofr-fsi.json` | OFR 金融压力指数（Date, Credit, OFR FSI） |
| `DFII10.json` | FRED 10 年期实际利率 |
| `DTWEXBGS.json` | FRED 贸易加权美元指数 |
| `VVIX.json` | Cboe VVIX 日历史 |

## 二、一次性回补

回补脚本只把早于现有首个观测的部分接到序列前面，不改动已有观测，可以重复运行。

```bash
# Python 工具需要临时虚拟环境（项目本身不依赖它们）
python3 -m venv /tmp/radar-venv && /tmp/radar-venv/bin/pip install pypdf xlrd

/tmp/radar-venv/bin/python scripts/factset-forward-pe.py      # → factset-forward-pe.json（每行附 PDF 原文链接）
/tmp/radar-venv/bin/python scripts/aaii-sentiment-history.py  # → aaii-sentiment.json
node scripts/backfill-us-history.mjs                          # 合并进 public/data/us-market-data.json
node scripts/market-radar.mjs                                 # 重新生成雷达
```

| 序列 | 回补来源 | 本目录文件 |
|---|---|---|
| `volume` / `volumeRatio` | Cboe 2010 年起的年度成交文件（2010 年 7 月 EDGX 成为交易所后核心场所才齐全）；2010–2023 年 NYSE 半日市在 `scripts/lib/us-market-calendar.mjs` | 无（脚本直接下载） |
| `naaim` | NAAIM 改订阅前最后一版免费全历史 [USE_Data-since-Inception_2026-07-29.xlsx](https://naaim.org/wp-content/uploads/2026/07/USE_Data-since-Inception_2026-07-29.xlsx)；与站内重叠的 128 周逐一一致 | 无（脚本直接下载） |
| `spxFactSetFpe` | FactSet 官网存档 2016-12 起；官网返回 429 或缺档时改读 [互联网档案馆](https://web.archive.org/) 的同一 PDF。2014–2016 年只找到 2016-12 一期，2022-08 缺档 | `factset-forward-pe.json` |
| `retailBull` / `retailBear` | AAII 官方 `sentiment.xls`，发布日换成之前最近的周三、保留一位小数；与站内重叠的 4 周一致 | `aaii-sentiment.json` |
| 金银比 1960–2000 月度 | 世界银行 Pink Sheet 月表 `CMO-Historical-Data-Monthly.xlsx`（链接随每期发布变化，脚本从商品市场页找当期文件）；`node scripts/gold-silver-history.mjs` | `gold-silver-worldbank.json` |
| 铜价 1960 起月度（至 Yahoo 日线前） | 同上 Pink Sheet 的 Copper 列（美元/吨÷2204.622621→美元/磅）；`node scripts/copper-history.mjs` | `copper-worldbank.json` |
| `volumeRatio` 2010 年以前 | Yahoo ^GSPC 1950 年起日成交量；`node scripts/spx-volume-ratio-history.mjs`（只保留站内 Cboe 序列首个观测之前的部分） | `spx-volume-ratio-early.json` |

## 三、访问上的坑

- **FRED**：本机 Node 26 的 `fetch` 走 HTTP/2 会被 FRED 断开（CI 不受影响）；用 curl 可以，但不要带 `-A Mozilla/5.0`，会超时。
- **FactSet**：请求密集会返回 429 并封一段时间，抓取脚本已经单线程、间隔 3 秒。
- **Multpl**：短时间内反复抓取会被拒绝连接，等一阵再试。
- **AAII**：需要浏览器 User-Agent；资产配置调查的历史表已改为会员内容（404）。
- **NAAIM**：订阅制以后公开表不再更新，读数会一直显示“较旧”。

## 四、已确认补不了或决定不补

| 指标 | 原因 |
|---|---|
| 高收益债利差更早的历史 | 1996 年起的全历史只在 FRED 2023 年限流前的备份里；FRED 页面写明数据版权归 ICE、未经许可禁止转载，而本仓库公开，**决定不导入**（2026-11-24）。站内继续逐日累积 |
| 美元净流动性更早的历史 | WALCL 2002-12 才开始发布；ON RRP 常设工具 2013-09-23 启用，此前缺读数已按 0 计，无法再往前 |
| 成分股 200 日线比例、新高新低、涨跌比长历史 | TradingView（S5TH）、Barchart（$S5TH）、StockCharts（$SPXA200R）都没有免费数据接口，抓取违反服务条款；自建需要按日的历史成分名单 |
| 美银调查完整历史 | 只在 Bloomberg、Refinitiv 等终端提供 |
| NAAIM 2026-08-19 之后的读数 | 需要订阅 |
| 金银比 1960 年以前的月度历史 | NBER 宏观历史库只有 1833–1933 年伦敦银价的年度数据，没有找到免费的月度金银价；1971 年以前金价又是固定价，意义有限 |
| 前瞻市盈率 2016 年以前的历史 | FactSet 官网和互联网档案馆都没有留存 |

## 科技与半导体（2026-11-26 新增，只展示，L-032）

| 指标 | 来源 | 口径 | 起点 | 更新 |
|---|---|---|---|---|
| 纳指相对 200 日均线 | Yahoo ^IXIC 日线（缓存 `ixic.json`） | 收盘 ÷ 200 日均值 − 1 | 1971 | 自动 |
| 费城半导体相对 200 日均线 | Yahoo ^SOX 日线（缓存 `sox.json`） | 同上 | 1994 | 自动 |
| 科技股占美股市值 | Ken French 49 行业：Hardw + Softw + Chips 的公司数 × 平均规模 ÷ 全部（缓存 `industry-share.json`） | %，第 t 行为 t−1 月末值 | 1926 | 自动（月度） |
| 电子设备（含半导体）占美股市值 | 同上，Chips 行业（含通信设备、防务电子，比半导体宽） | % | 1926 | 自动（月度） |
| 能源占美股市值 | Ken French 49 行业：Oil + Coal（同上缓存 `industry-share.json` 第 4 列） | %，第 t 行为 t−1 月末值 | 1926 | 自动（月度） |
| 金融占美股市值 | Ken French 49 行业：Banks + Insur + RlEst + Fin（第 5 列） | 同上 | 1926 | 自动（月度） |
| 罗素 2000 相对 200 日均线 | Yahoo ^RUT 日线（缓存 `rut.json`） | 收盘 ÷ 200 日均值 − 1 | 1987 | 自动 |
| 恒生指数相对 200 日均线 | Yahoo ^HSI 日线（缓存 `hsi.json`，按香港交易日） | 同上 | 1986 | 自动 |
| 上证综指相对 200 日均线 | Yahoo 000001.SS 日线（缓存 `ssec.json`，按上海交易日；Yahoo 只有 1997 年以后） | 同上 | 1997 | 自动 |

## 已查过、补不了的缺口（2026-11-26）

- 高收益债利差：FRED 上的 ICE BofA 序列受授权限制，只公开最近 3 年，没有免费的长历史替代，保持现状（企业债利差半年变化用穆迪 Baa，1919 年起）。
- VIX 1990 年以前：只有前身 VXO（标普 100、旧算法，1986 年起），是另一条指数，没有拼接。
- NYSE 会员券商融资余额（1959–1997 月度）：存档网站暂时打不开；已用 Z.1 季度数据代用（见上）。
- 成分股宽度类（站上 200 日线比例、新高减新低等）：成分股历史有幸存者偏差，免费来源只能从 2025 年起逐日累积；长历史用 Ken French 49 行业代替（1926 年起）。
- 基金经理调查（美银）：专有数据，只有当期读数。
