# 指数全景 跨境按“有场内 ETF”补 16 只恒生系列（2026-12-15）

## 1. 起因与筛选

用户要求：「跨境的按投资数据网 indice/#/7 来，按有场内 ETF 的来，没有的就去掉」。投资数据网指数列表的港股（36 只）与美股（4 只）两个页签，逐只核对是否有场内 ETF。

判断依据用两所当前 ETF 清单登记的跟踪指数代码（上交所 `INDEX_CODE`、深交所 `index`，与 `etf_catalog.py` 同源），不用投资数据网的“场内|场外”数：后者每只最多列 10 只基金，且与交易所登记有出入——

| 指数 | 投资数据网 场内 | 交易所登记的场内 ETF | 处理 |
|---|---|---|---|
| 恒生生物科技 HSBIO | 0 | 11 只（513930、159615 等） | 收录 |
| 恒生综合小型股 HSSI | 1 | 无 | 不收 |
| 恒生综合中型股 HSMI | 1 | 无 | 不收 |
| 恒生中国(香港上市)25 HSCHK25 | 1 | 无（520560 登记的是 HSFML25「恒生中国（香港上市）30」，另一只指数） | 不收 |
| 纳斯达克综指 IXIC | 1 | 无 | 已于同日换成纳斯达克100 |

结果：美股 3 只（标普500、纳斯达克100、道琼斯工业）不变；港股由 3 只扩到 19 只，跨境共 22 只，全库 127 只。

## 2. 新增 16 只与 ETF

| 本地代码 | 名称 | 官网 indexCode | 基日（floor） | 直接跟踪场内 ETF |
|---|---|---|---|---|
| HSHYLV.HK | 恒生港股通红利低波 | 02033.00 | 2010-09-03 | 4 |
| HSSCNE.HK | 恒生港股通新经济 | 02023.00 | 2014-12-31 | 1 |
| HSMCHYI.HK | 恒生港股通内地红利 | 02053.00 | 2014-12-31 | 1 |
| HSSCHKY.HK | 恒生港股通红利 | 02055.00 | 2014-12-31 | 1 |
| HSHCI.HK | 恒生医疗保健 | 02017.00 | 2015-08-17（方法文件未解析出基日，取发布日） | 3 |
| HSIDI.HK | 恒生创新药 | 02198.00 | 2019-12-31 | 1 |
| HSBIO.HK | 恒生生物科技 | 02077.00 | 2013-12-31 | 11 |
| HSSCSOY.HK | 恒生港股通央企红利 | 02200.00 | 2019-06-14 | 2 |
| HSCSOE.HK | 恒生中国央企 | 02194.00 | 2018-12-31 | 1 |
| HSSSHID.HK | 恒生沪深港创新药50（人民币计价） | 02081.00 | 2021-12-13（方法文件官网 404，取点位首日） | 1 |
| HSSCID.HK | 恒生港股通创新药 | 02204.00 | 2019-12-31 | 1 |
| HSCGSI.HK | 恒生消费 | 02018.00 | 2010-03-05 | 4 |
| HSIII.HK | 恒生互联网科技 | 02016.00 | 2010-03-05 | 3 |
| HSSCITI.HK | 恒生港股通科技 | 02215.00 | 2020-12-31 | 8 |
| HSSCT.HK | 恒生港股通中国科技 | 02079.00 | 2014-12-31 | 2 |
| HSISC.HK | 恒指港股通 | 02256.00 | 2020-09-04 | 8（526070 登记为 `HSISC.HK`，列为 benchmarkAliases） |

基日取恒生官网各指数方法文件 IM_*.pdf 的 Base Date。floor 只用于裁数据，均不晚于点位首日 2021-12-13，不影响数据。

## 3. 数据来源与覆盖（数据包 asOf 2026-12-14）

| 字段 | 来源 | 覆盖 |
|---|---|---|
| 点位 | 恒生官网指数详情页走势图的公开接口 `indexes/metadata/v2?data=valueHistoryPub&indexCodes=…`（页面匿名请求；“高级走势图”要登录，不用） | 只给近 5 年：2021-12-13~2026-12-14（1230 日，HSSSHID 跨市场 1266 日），之后每晚全量取回与 store 合并、逐次累积。同接口的恒生指数与腾讯 store 1230 日逐日一致 |
| PE / 股息率 | 官方日报 idx csv | 只有 HSHYLV 带这两列（31 期起累积）；其余 15 只日报只有点位，官网也没有它们的月末 PE/DY 文件 |
| PE/PB/ROE | 蛋卷 HKHSSCNE（仅 HSSCNE） | 周频 416 期（2018-11-21 起）；股息率蛋卷单期累积 |
| 成交额 | 官方 Index Performance Summary 的 Index Turnover（港元 → ECB 参考汇率换算人民币） | 30 个交易日（11-02~12-11）起累积；HSSSHID 以人民币计价，暂未取 |
| 成分数 | 官网成分股 rt 接口 numOfConsList | 这 16 只官网不公开成分明细（viewConsDetail 为空），日期取抓取时该系列最新日报交易日并在来源说明里注明 |
| PB/EPS/BPS/市值/换手 | — | 无公开来源，缺失（不合成） |

结论：16 只里只有 HSSCNE 有可用的 PE/PB 历史分位；HSHYLV 的 PE 分位要靠逐日累积；其余 14 只没有公开估值，榜单 PE/PB 列显示「—」。PE/PB 历史可用投资数据网会员导出、走「导入 CSV（本机）」补，只在本机浏览器可见。

## 4. 代码改动

- `fetch_data.py`：16 条 meta（`tsym=None`、`hsi=` 官网 indexCode、HSSSHID `ccy="CNY"`）；`parse_hsi_value_history`、`update_hsi_prices`（store 合并，新值覆盖同日旧值，旧日期保留）；价格来源标「恒生指数公司官网」。
- `providers/supplemental.py`：`HSI_MAP` 加 16 只；`HSI_NO_MONTHLY` 跳过月末文件；IPS 文件记下当次查找的 `targets`，已含全部目标的日期才跳过（旧文件按最初 3 只计）；成分数无明细时按日报日期并记 `dateBasis`；无 PE 列的缺失原因写明。
- `providers/domestic.py`：`HSSCNE.HK → HKHSSCNE`，四项取蛋卷（同 HSTECH）。
- `etf_catalog.py`：16 只 `_t(..., csi=False)`，HSISC 加别名 `HSISC.HK`。
- `refresh_runner.py`：`COMMIT_PATTERNS` 加 `data/providers/supplemental_raw/hsi/ips/*`（见第 6 节）。
- 测试：`test_fetch.py`（解析/合并/失败保留/离线不联网/来源与币种）、`test_supplemental.py`（IPS 重抽一次、跳过月末、无明细成分数、缺失原因）、`test_domestic.py`、`test_new_indices.py`（127 只、跨境 22 只、16 只元数据与数据包）、`test_refresh_runner.py`（提交白名单含 IPS）、`amt_trend.test.cjs`（港股 19 只）。

## 5. 采集过程（隔离）

1. 生产目录整份复制到 scratch staging；`update_prices(meta, "2026-12-14")` 只为 16 只取点位，写 `price_*_HK.csv`。
2. `supplemental.collect(only=16 只)` 联网取日报 idx csv、成分数与 IPS（官网窗口内已提交的 10 个旧日期按新 targets 重抽，HSI/HSCEI/HSTECH 行不变）；`domestic.collect([HSSCNE])` 取蛋卷。
3. provider JSON：111 只旧条目原样取生产版本，16 只新条目按指数清单顺序插入（supplemental 111→127，domestic 111→112，original_eps 不变）。
4. 当天抓到的 ECB 12-14 汇率文件不提交：生产 12-14 晚的刷新早于 ECB 当日发布，带上它会让离线重跑多出 12-14 一个成交额点、与生产不一致；今晚刷新会正常取到。
5. `fetch_data.py --enrich-only`：与生产包比，111 只逐键相同，新增 16 只。门禁：bundle_gate 0 问题、0 修订；domestic/supplemental/original_eps provider_gate 均 ok；manager_audit passed（127 只）。
6. `index-panorama-sync.mjs publish`（相对上一次本地发布有 15 条“新指数成交额末日 12-14→12-11”，是本地中间版本，线上没有这些指数，`--allow-regression` 放行）；数据包 21.8 MB。
7. ETF 目录用当天两所清单重建：71→87 只，旧 71 只逐键不变；网格详情 ETF→指数对照 707→759 条（新增 52 只恒生系列 ETF，无删除、无改动）。
8. 测试（CI 方式还原数据包后）：Python 229 OK（skipped=1）、node 182/182、同步与对照脚本 20/20；在线刷新演练见第 7 节。

## 6. 顺带修复：恒生 IPS raw 不随夜间刷新提交

HSI/HSCEI/HSTECH 的成交额由官方 IPS 逐日文件解析，官网只保留约 30 个交易日。仓库里的 IPS raw 是 11-16 手工提交的 10-01~11-13，夜间刷新的提交白名单不含 `hsi/ips/*`，每晚只能靠官网窗口补上后面的日期。窗口起点移过 11-14（约 12-29）后，11-14 起的日期会从重建结果里消失，bundle_gate 判“区间内丢失”拦下当晚发布。现把 `hsi/ips/*` 加入 `COMMIT_PATTERNS`，逐日提交累积（每个文件只有几行）。本次提交同时补上 11-14~12-14 的 IPS 文件。

## 7. 已知限制

- 点位只有近 5 年；分位、回撤等长周期统计对这 16 只样本偏短。
- 14 只没有公开估值；HSHYLV PE/股息率、HSSCNE 股息率、全部成交额都要逐日累积。
- HSSSHID 成交额以人民币计价，`build_hk` 只认港元行，暂缺。
