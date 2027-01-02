# 数据维护台账

最近盘点及数据刷新：**2026-12-08**（[盘点与刷新报告](research/data-refresh-2026-12-08.md)），时区 Asia/Yerevan（UTC+4）。本文件是以后例行更新的入口；每次盘点保留一份日期报告，不覆盖历史证据。

- [本次盘点、数量及证据](research/data-freshness-audit-2026-10-23.md)
- [本轮更新结果、真实数据日期与剩余缺口](research/data-refresh-2026-10-23.md)
- [按数据组维护的 CSV 台账](data-maintenance.csv)：优先级、状态、文件、更新入口、周期及验收条件。
- [本轮四市场公司价格明细](research/company-price-audit-2026-10-23.csv)：1,299 条来源记录（us 294 / cn 811 / hk 127 / adr 67），含价格、行情日、核验时间、来源、行情日口径与可交易性标记。
- 历史证据保留：[2026-10-13 盘点](research/data-freshness-audit-2026-10-13.md)、[2026-10-13 更新结果](research/data-refresh-2026-10-13.md)、[2026-10-13 价格明细](research/company-price-audit-2026-10-13.csv)、[2026-10-20 刷新经验](#2026-10-20-刷新经验)。

- [港股通南向持股与月初名单](research/SOUTHBOUND-ARCHIVE.md)仅保存在研究机。运行 `npm run research:southbound -- audit` 核对首次持股存档和缺日。

## 如何判断过期

维护时分开记录 **研究日期、报价时间、报告期末、披露日、实际核验时间、下次检查日**。文件修改时间、Git 提交时间和 `generatedAt/asOf` 都不能代替字段本身的数据日期。

| 状态 | 含义 | 处理 |
| --- | --- | --- |
| 已超期 | 超过项目现有规则，或明确的事件检查日期已过 | 优先重新取数或核实事件结果 |
| 待刷新 | 带日期的有效快照，但不足以代表当前行情 | 使用现价、估值、赔率前刷新；历史研究仍保留 |
| 待核 | 缺核验日期、来源停更、版本或覆盖范围不一致 | 先查源及口径，不能靠改日期解除 |
| 等待披露 | 报告期较旧，但尚未确认有更新披露 | 保留原报表，轮询新公告；不编造新季度数据 |
| 按计划维护 | 尚在当前维护窗口内 | 到期检查，不因旧报告期自动重抓 |
| 历史归档／教学样例 | 固定案例、历史回测、假设输入或旧版留痕 | 不做日常刷新，纠错或新版本另建记录 |

**统一文件外壳（2026-12-01 起）**：`public/data` 文件顶层带 `schemaVersion / source / asOf / generatedAt / frequency / expectedLagDays / calendar / units / currency / status`，规范写在 [datasetEnvelope.ts](../src/utils/datasetEnvelope.ts) 文件头。外壳的 `asOf` 由生产脚本从载荷里的真实观测日期推算（例如公司库取最新 `marketRefresh.priceDate`），不是生成时间。原本是对象的文件把外壳并列在顶层；数组、映射文件（cn/hk/us/adr、lynch、kpl-stock-*）的载荷放进 `data`。各文件的频率、日历、允许滞后、单位登记在 [dataset-specs.mjs](../scripts/lib/dataset-specs.mjs)，生产脚本用 `writeDatasetFile()` 写，Python 用 [dataset_envelope.py](../scripts/dataset_envelope.py) 沿用原外壳；读取一律经 `unwrapDataset` / `datasetPayload`（旧文件照常读）。前端用 `loadDataset(name, schema)` 读并把新鲜度交给 `PageDataFreshness`。规则调整后用 `node scripts/migrate-dataset-envelope.mjs` 统一重写，`--check` 只检查。巡检 `checkEnvelopes` 会自动覆盖所有带外壳的文件。

现有量化规则：公司价格超过 **7 个自然日**才触发提示，见 [priceAnchor.ts](../src/features/dcf/priceAnchor.ts)；宏观使用 [quality.ts](../src/features/macro/quality.ts) 的逐指标阈值。提示未超期也不等于价格实时可用。月度指标日期通常代表统计月份，季度指标代表报告期间；阈值越界只表示需要查新，不证明源已经发布下一期。交易日判断以市场日历和接口实际行情日期为准，不按自然日机械补档。

## 2027-01-01 前推记录核对

监控页、月报与健康摘要共用 [输入检查](../src/features/strategy-lab/monitorReading.ts)。整份文件读取失败、逐行留档中有坏行，或一条策略解析出错时，对应记录显示中断，其他记录继续核对。交易日读数按市场当地日期检查，月度影子记录只接受已结束的 UTC 月份。正常更新只说明最近的记录按时到达，历史断档仍要保留。

- L-039 分开统计留档天数和按时取得的均线信号。若当日收盘缺失或读数迟到，沿用最近可核对的按时状态，并注明来源日。缺失的日子不补写。2026-12-03 的留档缺口对应 2026-12-02 的收盘。
- L-110 和 L-140 的仓位状态必须是数字 0 或 1，缺失时不能按空仓展示。
- L-117 按北京时间核对连续的信号月份。成功冻结月必须有两地各四张票、正式宏观档位和匹配的次月目标权重。缺失月沿用上次成功冻结的权重，首次成功前用 43/36/21。缺失月不计入 36 个有效月。发生冲突时保留原档，停止续写与进度展示。

## 2026-12-28 盘点：两处采集缺陷与一处来源拒绝

- **巡检**：告警 3 项，修复后本地复跑（`--no-gh`）为 0 项过期。叙事引擎仍未恢复，见下。
- **国家队 ETF 现价日缺失**：每周一的 `national-team-etf-snapshot.mjs` 重写 `etf.json`，丢掉行情刷新写入的 `priceAsOf`、逐只 `priceDate` 和口径说明。脚本改用新浪日 K 同时取收盘价与日期，并沿用口径说明。只补报价用 `node scripts/national-team-etf-snapshot.mjs --prices`，约半分钟，不扫描持有人。
- **恒指换手率 52 周比停发**：成分日线缓存只比对末根日期，盘中抓到的半截成交额会被当成收盘值复用。12-24 北京时间 10:17 的运行存下过缓存，12-26 起该日核对偏差 -8.73%。重抓后与官方日报逐日吻合，名单没有变。缓存现在带抓取时间，早于最近交易日 16:30（香港）的重抓。以后再报「成分池与官方不符」，先重抓再怀疑名单。
- **ETF 报价**：56 只都带 2026-12-28 报价日。
- **叙事引擎停在 12-23**：同花顺周线接口对运行器和本机都回 HTTP 403。这是来源拒绝访问，不换身份绕过，等排程重试；长期不恢复需另选来源。
- **指数名单**：标普、纳指、恒指、恒科、沪深 300、中证 500 与官方文件一致（中证文件日期 12-28）。本机跑 `check-index-members.mjs` 需要 `xlrd`，缺了会报 `write EPIPE`。
- **仍未处理**：白银上海溢价停在 12-23（东财接口本机也连不上）；人工复核项 COMPANY-05、PRODUCT-01、RULE-01 等见台账。

## 2026-12-26 指数成分与宏观公布日

收盘任务运行 `node scripts/check-index-members.mjs`。它逐只核对纳指、中证和恒生的官方名单，也检查研究页、筛选器、宽度和热力图的副本。标普整表用公开 CSV 交叉核对，每季另查标普公告，在 `scripts/refresh-sp500-membership.mjs` 更新人工核对日。官方文件暂时取不到，而且名单已过本季调整日时，任务报错。[纳指名单](https://indexes.nasdaqomx.com/index/weighting/ndx) · [标普调整公告](https://www.spglobal.com/spdji/en/documents/indexnews/announcements/20261204-1485929/1485929_shuffle546-december2026.pdf) · [沪深 300](https://oss-ch.csindex.com.cn/static/html/csindex/public/uploads/file/autofile/cons/000300cons.xls) · [中证 500](https://oss-ch.csindex.com.cn/static/html/csindex/public/uploads/file/autofile/cons/000905cons.xls) · [恒生季度检讨](https://www.hsi.com.hk/content/dam/wpb/hsil/en_hk/press_releases/content/20261120T174500.pdf)

只订正当前市盈率时，按代码准备同一天的市值、预期与滚动市盈率，调用 `server/indexes.mjs` 的 `aggregateMembers(key, quotes, date)`。核对返回的证券数、有报价数和有盈利预测的公司数，仅替换对应指数的 `agg` 和 `members`，在 `agg.quoteNote` 标明报价来源。这次美股取 12 月 24 日收盘，使用雅虎快照和 TradingView 市值，缺少的盈利预测取自雅虎公开页或 Finviz。A 股取 12 月 25 日 TradingView 收盘和东方财富 2027 年每股盈利预测。缺预测的公司仍显示在名单里。

只订正宏观读数时，用 `buildRadarSeries` 的 `current` 和 `buildIndicators` 重算受影响的指标，核对收盘日。季度数据用美联储已公布的资产负债表和同期 GDP，历史回放沿用原来的季末滞后。VIX 和国债优先取 FRED，末尾的交易日用 Cboe 和财政部补齐。核心 PCE 的所属月写在 `observedOn`，用首次出现该月的 ALFRED 版本核对 `releasedOn`。暂缺版本时只记已看到该值的日期。[美联储季度表](https://www.federalreserve.gov/releases/z1/) · [美国国债曲线](https://home.treasury.gov/resource-center/data-chart-center/interest-rates) · [Cboe 日线](https://cdn.cboe.com/api/global/us_indices/daily_prices/VIX_History.csv) · [核心 PCE 发布版本](https://alfred.stlouisfed.org/series?seid=PCEPILFE)

## 2026-12-21 FRED 拦截默认 UA，宏观攻守快照停在 12-17

- **现象**：`macro-snapshot.yml` 自 2026-12-18 22:45 UTC 起每次都「成功」，但日志里 FRED 全部 `HTTP 403`，`macro-posture.mjs` 只打 warning、不写文件，`macro-posture.json` 停在 asOf 12-17。页面上表现为宏观攻守的宽度（45.2%，12-16 读数）和标普收盘（12-17）都比仪表盘、市场快览晚一天，同一指标两种结论。
- **根因**：FRED（`*.stlouisfed.org`）开始按 User-Agent 和请求频率拦截。Node 默认 UA、浏览器 UA（含 `lib/http.mjs` 的 `DEFAULT_UA`）被拒；自定义 UA 能取到 200。本机一次并发约 30 个请求后，连自定义 UA 和 curl 也被 403 一段时间。
- **处理**：新增 `scripts/lib/fred-user-agent.mjs`，引入后包装全局 fetch：只对 stlouisfed.org 的请求换中性 UA（`data-fetch/1.0`，不含个人或项目信息），并逐个排队发出、间隔 `FRED_GAP_MS`（默认 500ms）；排队不消耗调用方的超时。17 个抓 FRED 的脚本 / 库顶部已引入。`server/macro.mjs` 在 Vercel 函数里有 30 秒上限，只换 UA、不排队（读 `fred-user-agent-value.mjs`）。
- **换 UA 仍被拦（12-21 手动重跑验证）**：运行器上 fredgraph.csv 仍 76 次 403，封的是 IP 段；本机这时 fred 也 403、alfred 与官方 API 可达。于是包装层加了第二条路：环境变量 `FRED_API_KEY` 存在时，单序列 `fredgraph.csv?id=X[&cosd=…]` 改走官方 API（`api.stlouisfed.org/fred/series/observations`），拼回同格式 CSV，调用方不用改；API 出错退回原地址；日志不输出带 key 的地址。ALFRED 不改写。7 个工作流（macro-snapshot、market-cycle、spread-snapshot、company-refresh、l077k2-forward、refill-shadow、turbulence-mf-forward）顶层 `env` 传 `secrets.FRED_API_KEY`。
- **ALFRED 后备（12-21 验证有效）**：fredgraph 403 时改取 alfredgraph.csv 最新版本，列名改回原序列名。手动重跑 `macro-snapshot.yml`（run 50662601429）81 个序列经 ALFRED 取到，`macro-posture.json` 恢复到 asOf 12-18。SP500（授权序列，ALFRED 没有）再退到 Yahoo `^GSPC` 收盘（同口径标普 500 价格指数，默认近 10 年），标普回撤不再沿用旧值。
- **可选（用户）**：在 https://fredaccount.stlouisfed.org 申请免费 API key，`gh secret set FRED_API_KEY` 存进仓库后官方 API 优先；ALFRED 将来若也被封，这是唯一不依赖网页端点的路。本机刷新时同样 `export FRED_API_KEY=…`。
- **教训**：抓取失败只打 warning 的步骤，巡检要能看出「文件没变」。当时 `macro-posture.json` 的观测日宽限为 5 个交易日，巡检只提示 partial。12-21 起按下文的连续降级规则单独计时。

## 2026-12-08 盘点：四项过期的根因与研究池退市

- **巡检**：539 项中过期 4、工作流失败 1。详见 [报告](research/data-refresh-2026-12-08.md)，台账 CSV 已按真实观测日期重写。
- **A 股股债利差停在 12-01**：乐咕乐股接口删了 `peSpreadAverage` 列，AkShare `stock_ebs_lg` 抛 `KeyError`；`spread-snapshot.yml` 该步 `continue-on-error`，工作流一直显示成功。脚本改为直连接口只取 date / close / peSpread。**教训**：`continue-on-error` 的采集步骤要靠巡检兜底，巡检报 `spread.cn` 过期时先看该步日志，不要看工作流结论。
- **港元汇率停在 11-23**：FRED 的 H.10 整批没同步（DEXJPUS 同样停在 11-23），美联储官网已到 12-04。新增 `scripts/lib/fed-h10.mjs`，FRED 之后的日子从 H.10 周报原页补，`market-cycle-auto.mjs` 与 `server/macro.mjs` 共用。`macro.hk.hkd` 白名单（至 12-15）不延长：H.10 兜底生效后应自然消警。
- **东财 push2his 主域名在运行器上偶发不通**：L-093 / L-139 转债前推的交易日历、港股 MA200 宽度的逐股日线改为依次试 33 / 91 / 7.push2his 同源备用域名（ETF 影子记录 11-28 起已这样做）。
- **退市**：TECH（2026-12-02 Merck KGaA $73 现金收购）、AES（2026-12 GIP/EQT $15 现金私有化）移出研究池，研究页存档，`security-master.mjs` 的 `RETIRED` 登记。以后发现某只证券行情日停住、其他正常时，先查是否被收购退市（Yahoo chart 只剩停牌前的最后一根），再按 QRVO / TECH 做法处理：companyCore 或 us.json、行情快照、林奇、DCF 预填与 dcf-auto、RETIRED，然后重建估值覆盖层、公司索引、证券主数据。
- **`refresh-sp500-membership.mjs` 不再写 `data-refresh-<日期>/`**：工作日运行会让当晚 `company-refresh.yml` 误判为手动全量刷新而跳过行情。证据改放 `research/sp500-membership-<日期>/`。标普名单 12-08 刷新（AES、TECH 移出，RKT、SN 纳入）。
- **研究内容过期**：`src/data/details` 里约 82 条「下一验证节点」日期已过、结果未回填（Q3 财报为主），本轮只登记（台账 COMPANY-05 / EVENT-01），待逐家按原件回填。

## 2026-12-01 收盘后页签采集失败不再被吞；宏观文件只留一个生产者

- **起因**：`kpl-tabs.yml` 11-30 两次运行都是 success，但 `kpl-plates / funds / auction / stock` 停在 11-27（run 46384686962、46397675988：东财 push2 / push2his 在运行器上 `fetch failed`、`other side closed`、HTTP 502）。这些脚本失败时大多「保留上一份、退出码 0」（放弃本次），少数退出码 1 也只打 warning。按提交历史，11-09 以来 `kpl-funds`、`kpl-stock`、`kpl-auction` 只在 11-18、11-27 两天更新过；`jixing-table` 只有 11-17、11-27；`ths-tab-cbond / datacenter / industry` 也是隔几天才成功一次；11-25 `market-mood`、`ths-mood` 整天没写（东财股池只能查当天，已永久缺档）。
- **工作流末尾按产物判定**：`kpl-tabs`、`ths-tabs`、`jixing-tabs`、`market-mood`、`ths-mood`、`cn-market` 六个工作流在提交、部署之后加一步 `node scripts/check-workflow-outputs.mjs <工作流>`：读各产物里的观测日期（不看退出码、不看 generatedAt），落后「应到交易日」超过允许天数、文件标 `status: partial`、读不到或缺日期时任务失败；已更新的页签照常提交。三个页签工作流把脚本失败记到 `$RUNNER_TEMP/failed-scripts.txt`，脚本失败但产物已是当天的（早些时候的运行写好了）只提示。
- **应到交易日**：A 股交易日历（`scripts/lib/trading-calendar.mjs`）+ 每个工作流的 `readyAfter`（北京时间，取当天最后一次兜底排程：开盘啦 18:30、同花顺 23:30、今天几星 23:55、短线情绪 / 同花顺情绪 / 中国市场 17:30）。之前的运行只要求上一交易日，周末、长假运行自动回退到最近交易日，排程迟到到次日凌晨也照样按前一交易日判。允许落后：两融类 T+1（`kpl-holders`、`market-mood-margin`、`cn-market-data` 两融余额）、同花顺 ETF 资金流 T+1、几星信号各 1 天，其余 0。深交所份额不可达（`ths-tab-etf` `exchanges.szse.status`）是已知降级，只提示。
- **巡检同一份清单**：清单与规则在 `scripts/lib/workflow-outputs.mjs`；`data-freshness-check.mjs` 新增「页签产物」组（`tabs.<工作流>.<文件>`），阈值 `cnTabs`：落后 > 1 个交易日（加各自 T+1 宽限）才告警——当天的失败由工作流自己标红，巡检兜「连续两天没更新」。`jixing-table`、`etf-flow` 已有专门条目，不重复。A 股 ETF 择时（`etf-timing.json`）早已由影子记录组 `shadow.etf.*` 覆盖，`etf-timing-shadow.yml` 快照不完整时也已在末尾判失败。
- **宏观文件去重**：`macro-cn/us/hk.json` 此前由 `macro-snapshot.yml` 与 `market-cycle.yml`（「Refresh macro background independently」）各自重抓重写；两者同在 `market-data-publish` 并发组里串行，但 market-cycle 推送用 `-X theirs`，会把另一方刚写的版本盖回去。现只由 `macro-snapshot.yml` 生产（同一任务里的宏观攻守、市场雷达要读刚抓到的值），market-cycle 只读已提交版本（周期周报 `market-cycle-report.mjs` 读 macro-cn/us，最多晚一个交易日）。同理 `market-cycle.json` 原来两边都跑 `market-cycle-snapshot.mjs`，现只由 `market-cycle.yml`（`market-cycle-update.mjs` 每日两次）生产，macro-snapshot 里的下游脚本都不读它。本地全量刷新（`8f4f4048` 一类手动提交）仍可能改写宏观文件，属人工操作，不在此列。

## 2026-11-29 全量刷新与重新分类

执行日期：2026-11-29（周日，Asia/Yerevan）。证据目录 `public/research/data-refresh-2026-11-29/`（手动全量，**无 AUTO.txt**；目录按执行日命名，与周一定时任务的纽约日期 2026-11-30 不冲突），林奇输入证据 `public/research/lynch-inputs-2026-11-29/`，港股 HSICS 核对 `data-raw/hk-hsics-2026-11-29/hsics.json`。

- **行情**：本地复刻 `company-refresh.yml`（universe → macro → indexes → Yahoo 批量 → 腾讯 `quotes` / `quotes-etf` → normalize → `apply-companies`），加跑 MCP `collect` 与冷却后的 `retry-info`。最近完整交易日为 11-27（周五，美股半日），1,556 条公司记录（us 506 / cn 833 / hk 140 / adr 67 / ndx 10）全部取得报价，行情日均为 2026-11-27，价格与 11-27 定时任务相同；本轮新增的是 MCP 公司资料（供应商最新财务期末、财务币种等）。Yahoo 批量 1,870/1,880、腾讯 1,832/1,832、ETF 55/55。腾讯首轮在 uvx Python 下全部 `CERTIFICATE_VERIFY_FAILED`，按 10-20 经验设 `SSL_CERT_FILE`（certifi）后正常——本机该变量又成了必需项。
- **MCP 启动器**：`../.agents/mcp` 仍不存在（`collect-market-mcp.py` 按 `ROOT.parent/.agents/mcp` 找，worktree 下即 `.claude/worktrees/.agents`）。本轮用一个两行的临时启动器（`from main import main; main()`，即固定版本 `yfinance-mcp-server==1.0.4` 自带的入口）经软链接接入，仍是真实 initialize / list_tools / call_tool，用完删除，未改外部配置。akshare 启动器缺失，`ak-financial` / `probe` 未跑（只服务固态电池复核）。`collect` 后段被 Yahoo 限流：117 个证券资料与 69 份固态电池盈利预测失败；冷却 4 分钟后 `retry-info` 补回 115 个；盈利预测未重试，固态电池复核层不变。仍缺资料：601059／601198（换股停牌）、北交所旧代码 4 个与 920185／920522、GWH、KVUE、PSTG、WBD、ZF，均保留原值。
- **证据精简**：先 `slim-refresh-evidence.mjs` 再删掉它写下的 `AUTO.txt`（否则会被当成自动目录 14 天后清理）。MCP 资料文件只留行情、估值、财务期与板块字段（18.4MB → 3.8MB），重跑 normalize 后 `companyMarketSnapshot.json` 与 `lynch.json` 与精简前逐字节一致。目录合计 6.4MB。
- **林奇输入用新财报重算**（`fetch-lynch-financials.py` 全量 1,556 键 → `build-lynch-inputs.mjs --emit --keep-judgment` → `--merge --replace` → `rebuild-lynch-classification.mjs`）：
  - 取数：cn 833/833（新浪）、hk 139/140（东方财富；00823 领展无数据）、us/adr/ndx 489/583（东方财富单季；94 家无数据，均为银行、保险、资管、REIT 与只有年报的 20-F 发行人，与 11-13 校验时的已知缺口一致）。SEC / yfinance 兜底与原数据一致率低，本轮没用。
  - 替换规则：新键（18 个：us:HONA/OKTA/TWLO/VYLR、cn:002294、11-27 补入的 13 家恒指/恒科成分）全部新增；已有条目**只在新财报最新窗口晚于原数据时替换**（原生成器条目按 11-13 校验得出的 2026-08-31 截止日，11-13 重算条目按其 `inputWindows[0]`）。结果替换 1,217 条（cn 824 / us 349 / adr 44，最新窗口多为 2026-09-30 季报），保留 321 条：港股 126 条最新财年仍是 2025-12-31、无新年报；95 条无首选源数据（上述 94 家与 00823）；34 条美股疑似拆股或股本剧变未折算（近 13 季隐含股本最大/最小 >1.6，如 NFLX 10:1、ORLY 15:1、BKNG、ANET、KLAC），EPS 三窗不可比；16 条新窗口不全；其余 50 条新窗口未晚于原数据。逐键原因见 `lynch-inputs-2026-11-29/selection.json`。
  - **为什么加 `--keep-judgment`**：先不加干跑时类型变了 451 条，其中 193 条「周期型→非周期」里 172 条原有「行业属强周期」标记——新生成器按现行板块口径（中证一级 / GICS 一级）识别强周期，覆盖面比原生成器窄；另有 81 条因 Yahoo `bookValue` 算出 PB<1 被新判资产型（含美的 PB 0.27× 这类口径异常）；困境反转型的关注度原由杠杆与季度序列给出，新生成器不复现，会整批变「待定」。这些都是方法差异，不是新财报。`--keep-judgment` 对已有条目沿用原行业强周期标记与资产型认定、类型未变的困境反转/数据不足保留原关注度；增速、护城河、亏损/困境反转、三窗波动照常按新财报重算。
  - 证据：被采用的 1,235 份原始表经新增的 `scripts/slim-lynch-evidence.mjs` 只留生成器读取的列（A 股摘要另截近 7 年；美股/港股/SEC 保留全部期间，因为拆股识别看全历史）。全量 1,461 份 214MB → 21MB；对精简前后两份目录各跑一次 `--emit`，输出逐字节一致。
  - **分类结果**（对比本轮开始前的 `lynch.json`）：1,556 条中 315 条类型或关注度有变，类型 229 条、关注度 217 条；规则二次干跑 0 变化。主要类型迁移：稳健→缓慢 36、缓慢→稳健 35、快速→稳健 23、缓慢→周期 18（三窗波动）、快速→缓慢 18、稳健→快速 16、周期→缓慢 13、缓慢→困境反转 11。例：Meta 缓慢→稳健（近一年利润 −4%→+30%）、苹果 稳健→快速（两年年化 +15%→+21%，营收 +15%）、卡特彼勒与 IBM 缓慢→稳健、Spotify 稳健→快速（关注度低→高）、Arm 快速→稳健（+49%→+13%）、AT&T 稳健→周期（利润 −40%，三窗波动）、迪士尼 周期→缓慢、恒瑞医药 缓慢→稳健、三花智控 稳健→缓慢、中国平安 数据不足→缓慢。类型分布：缓慢 424→435、稳健 213→221、周期 412→420、快速 203→192、困境反转 197→200、资产 85→83、数据不足 4→5；关注度「待定」47→76（新增「待定」多为 PE 缺失）。
- **板块**：港股 `hk-hsics-sync.mjs` 逐家核对 140 家：138 家与站点板块一致、**差异 0**；00992 联想请求超时、00823 领展（REIT）无 HSICS，保留原值。11-27 补入的 13 家成分（商汤＝软件服务、宁德时代＝工业工程、老铺黄金＝纺织及服饰等）已按港交所 HSICS 确认。A 股中证一级、美股/ADR GICS 一级本轮无新数据源，未改；新增的信立泰为「医药卫生」。`sectorTaxonomy.ts` 不变。
- **派生文件**：港股 / ADR 估值初稿按新快照重算，评级不变（价格与 11-27 相同）。`rebuild-company-valuations.mjs --as-of 2026-11-29` 重建五个市场 1,556 条（新增 us 4、cn 1、hk 13）；`build-company-index.mjs` 写 `company-refs.json`（index 未变）。信号台账未写：同一周 11-27 已有一期，周日日期会覆盖它；周一定时任务会用新分类写下一期。
- **顺带修复（每日任务自 11-27 第二次刷新起其实一直失败）**：① `build-company-valuations-international.py` 的回归断言写死原研究日期 2026-10-07，11-27 补入的港股成分为「研究2026-11-27」，改成按各自原研究日期比对；② `verify-company-valuations.mjs` 的覆盖范围比对冻结的 10-22 清单，研究池扩容后必报 coverage mismatch、重建被还原，新增 `--universe-dir`，由 `rebuild-company-valuations.mjs` 传入它现导出的范围；`company-valuation/data.test.ts` 同步改为「冻结清单每个证券都在、可多于冻结清单」。③ `normalize-market-refresh.py` 每日会把林奇条目的 `v` 重写成「原研究、未按新报表重新认证」，并用供应商 mostRecentQuarter 覆盖 `financialPeriod`；抽成 `apply_lynch_quote`，带 `inputSource` 的条目保留财报期末并写「按新财报重算」，加了单测。④ `build-lynch-inputs.mjs --merge`：生成时 Yahoo 缺报价的证券（601059／601198）沿用原条目的行情字段，不清空 `peAsOf`。
- **未刷新**：未来趋势只随 normalize 更新了 625 家上市公司的报价与据此复算的赔率（原模型仍是 10-09，生成器未参数化），不算研究刷新；固态电池同理。`signal-ledger` 见上。
- **验收**：`node scripts/run-vitest.mjs run src/data src/features/company-valuation src/features/dcf` 251/251；`node --test` 林奇 / hkex / HSICS / 公司索引 / normalize / 新鲜度 / 财报前瞻共 87/87；`npx tsc -p tsconfig.json --noEmit` 通过；`data-freshness-check` 公司行情、快照、林奇 PE 全部 0 交易日滞后。
- **待人工**：34 条疑似拆股条目要等拆股折算修好，或换用已折算的数据源后再重算；95 条金融/REIT/20-F 仍是原输入（SEC 兜底一致率低）；FER、NBIS 的周期判定仍待复核（见 11-13）；`../.agents/mcp` 启动器需要补回（或把 `collect-market-mcp.py` 的路径改成可配置），否则下次全量刷新仍要临时接入。

## 2026-11-28 影子记录纳入数据巡检；A 股 ETF 影子快照不完整的根因

- **巡检覆盖影子记录**：`scripts/data-freshness-check.mjs` 新增「影子记录」组（`shadow.*`），读 VT3、防守倾斜、板块轮动、风格轮动、牛市后期、A 股 ETF 择时六个文件的观测日与冻结月。规则与策略监控面板共用 `src/features/strategy-lab/monitor/shadowChecks.ts`（阈值仍是本表 `dailyQuote` / `monthly`），面板的「滞后」「中断」在巡检里都算过期并告警；A 股 ETF 最新快照缺行情也告警，近 10 个交易日里缺快照或不完整只提示（已冻结的不回改）。
- **影子步骤失败不再只发 warning**：`macro-snapshot.yml` 里防守倾斜 / 板块轮动 / 风格轮动三步，退出码 2（冻结行被改写）仍立即失败、不提交；其他失败先记下，照常提交其余数据、触发 Pages，最后一步再让任务失败，巡检按工作流结论告警。`etf-timing-shadow.yml` 同理：快照不完整（退出码 3）先提交，最后一步失败。
- **ETF 快照根因**（11-16、11-23、11-26 三份不完整，冻结不回改）：① 11-16 当天没有任何运行，次日推送触发的运行因 510880 缺当天日线把 asOf 记成 11-16，但单只 ETF 用的是 11-17 的日线；11-23 那份被 11-24 早场同样改写（32 只是 11-24 的日线）。② 腾讯对连续请求返回拦截页，GitHub 运行器上东财主域名 fetch failed，11-23、11-26 各缺 25 只。③ 11-23 早场基准取不到直接退出；不完整时工作流仍显示成功。修复见 `scripts/research/etf-strategy-oos/shadow.mjs`：asOf 取三只基准最后日期中最早的一个、单只截到 asOf 且最后一根必须是 asOf；已完整的快照冻结不改；基准重试 3 次；补抓三轮；东财依次回退 33/91/7.push2his 同源域名；新增北京时间 20:30 的兜底排程。

## 2026-11-21 估值覆盖层改为每日重建

- **起因**：`company-refresh.yml` 每日只刷新行情，`public/data/company-valuations/*.json` 只在手动全量刷新时重建，1,538 条记录的价格日停在 2026-11-13，数据新鲜度巡检连续告警（台账 VALUATION-01）。
- **改动**：新增 `node scripts/rebuild-company-valuations.mjs --as-of YYYY-MM-DD`，在工作流「Rebuild company valuation overlays」步骤每日运行。研究范围用 `export-company-valuation-universe.mjs` 现导出，与 11-13 全量刷新同口径；`comprehensive-valuation-2026-10-22/universe-*.json` 冻结范围的研究倍数已落后于站内公司数据（例如 BNY 冻结范围为 16.0× PE 三情景，站内为单一基准 18.0×），**不要**用它重建。5 个市场全部生成并通过 `verify-company-valuations.mjs` 才替换正式文件，否则还原；该步骤 `continue-on-error`，不阻断行情发布。
- **本次结果**（asOf 2026-11-19）：研究倍数 0 处变化；数值变化来自供应商前瞻 EPS 更新（如中瓷电子 2.00→3.48、泰森食品 3.84→4.75）。驰宏锌锗供应商前瞻 EPS 缺失，按规则由 conditional 转为 insufficient。

## 2026-11-13 全量刷新与重新分类

执行日期：2026-11-13（Asia/Yerevan）。证据目录 `public/research/data-refresh-2026-11-13/`（手动全量，无 AUTO.txt）。

- **刷新**：本地复刻 `company-refresh.yml` 全流程，并加跑 MCP `collect` / `retry-info` / `retry-core` / `ak-financial` 与估值覆盖层重建（`build-company-valuations-*.py --as-of 2026-11-13`）。1,538 条公司记录行情日均为 2026-11-13；us/adr/ndx 为美股**盘中**供应商报价（带真实时间戳，非收盘），下一次定时任务会换成收盘价。138 条林奇 PE 供应商未返回、5 个代码公司资料重试失败，均保留原值与原日期。
- **板块口径**：板块在 `src/data/sectorTaxonomy.ts` 统一，经 `resolveMarket` 生效（JSON 同步写入，每日刷新不会回退）。A 股主题桶与「高盛增持」改为中证一级，原主题移到 `theme`；ADR 改为 GICS 一级，地域分组移到 `region`。两份估值脚本的 PB/SOTP 适用集合同步修正。GRMN→可选消费、SOFI→金融、02269/02359→药品及生物科技；BK 并入 BNY；QRVO（2026-10-06 被 Skyworks 并购）移出美股列表，详情存档保留。
- **林奇规则**（`scripts/lib/lynch-classify.mjs`、`lynch-industry.mjs`、`lynch-overrides.mjs`）：强周期优先于增速与困境反转，周期型不按 PEG 给关注度；困境反转 / 资产型在输入齐全时重判；PE 缺失时关注度为「待定」；重算只改变化条目，不再批量改写 `v` / `classificationAsOf` / `peg`。显式 `cyclical:false`：化学药 14 家、芯片设计 / IP / EDA 31 家；新和成保持周期。重算 147 条变化（类型 109、关注度 96），二次干跑 0 变化。`normalize-market-refresh.py` 不再清掉 `classificationAsOf` / `classificationNote`（已在隔离副本按 10-20 输入实跑验证）。
- **港股板块 HSICS 核对**（2026-11-13）：来源为港交所「證券價格 › 股本證券」报价页的「行業 …（恒生行業分類）」栏（恒生指数有限公司提供，`https://www.hkex.com.hk/Market-Data/Securities-Prices/Equities/Equities-Quote?sym=<代码>`），逐家读取 127 家：126 家业务类别与站点 sector 完全一致、**改动 0 处**（港铁＝非必需性消费 - 旅游及消闲设施 - 公共运输，京东物流＝工业 - 工用支援 - 采购及供应链管理，恒安＝必需性消费 - 消费者主要零售商 - 个人护理）；00823 领展为 REIT，港交所页不显示 HSICS，恒生官方「恒生综合行业指数－地产建筑业」前十大成份（2026-11-12）含领展，保留「房地产投资信托」。站点 hk 板块统一为 HSICS 第二层（业务类别），子业务类别存于证据 `data-raw/hk-hsics-2026-11-13/hsics.json`。板块未变，港股估值覆盖层无需重建。
- **林奇输入生成器**（同日补建，原生成脚本仍不在仓库）：`scripts/fetch-lynch-financials.py`（取原始表，见下表）→ `scripts/build-lynch-inputs.mjs`（公式在 `scripts/lib/lynch-inputs.mjs`、归一化在 `lynch-financials.mjs`，单测 `lynch-inputs.test.mjs`）重算 g / c / rg / ph / dy / pb / 六项护城河与证据文字 / w / f，再走 `rebuild-lynch-classification.mjs` 定 t / r。公式由现存证据文字反推：三窗＝三个 TTM（美股/ADR/A 股，滚动四季）或三个财年（港股、只有年报的发行人）；利润美股用稀释 EPS、其余用归母净利；g＝新/中−1，c＝(新/旧)^½−1，基数 ≤0 为空；定价权＝毛利率 ≥50% 或 ≥同行业中位+5pt 且 ≥25%（中位＝原数据 市场+板块 取值，<4 家退回全市场）；毛利稳定极差 ≤4pt；ROE 最新 ≥15% 且三期最低 ≥12%（美股为单季 ROE_AVG 四季合计，A 股/财年口径用年报 ROE）；盈利持续＝全正、新>旧、最小/最大 ≥0.7；财务稳健＝负债率 ≤60% 且流动比率 ≥1；宽护城河 s/n>0.8、窄 ≥0.6、可评 ≤3 项为数据不足。**校验**（`--validate --cutoff 2026-08-31`，与原数据同源的东方财富/新浪表，分层抽样 76 家可比 65 家）：g/c 98%、rg 100%、六项护城河各 100%、s/l 100%、原生成器类型 95%、f 可复现类别 95%；差异来自数据年份（BKNG 拆股后供应商部分重述 EPS、港股 3 家 PB 已变）与 1 家季度缺口；11 家金融/REIT 东方财富接口无数据未比（SEC 兜底与原数据一致率明显更低，只作兜底）。周期「波动」与「两年高增」标记原规则不可完全还原（全量回测误差约 2%）。
- **新增林奇条目（2026-11-13）**：us:BRK.B、hk:02269/02359/00823、adr:BHP/RIO/UL/DEO/BTI/ONC/SOFI、ndx:ALNY/ALAB/CCEP/CRWV/FER/HONA/MSTR/NBIS/RKLB/TRI 共 21 条（纳指页签按 `lynchKeysOf` 首选 `ndx:` 键，并与行情快照键一致），寒武纪按新财报重算（两年前 TTM 亏损，两年年化仍无定义，按原生成器口径以近一年增速归快速增长型）。每条带 `inputSource`（证据 `public/research/lynch-inputs-2026-11-13/`）、`inputRetrievedAt`、`inputWindows`、`financialPeriod`、`classificationAsOf`；BHP/RIO 加显式 `cyclical:true`（`lynch-overrides.mjs`）。HONA 只有 11 个连续单季（分拆前历史），判「数据不足」。干跑：新增条目类型/关注度 0 变化，仅 BHP/RIO 写入 `cyclical`；其余 1,516 条与 HEAD 逐字节一致。
- **遗留**：港铁、京东物流、恒安板块已于同日按港交所 HSICS 核实（见下条）；林奇原始生成脚本不在仓库内（现有 1,517 条输入未按生成器重写，只作校验）；FER、NBIS 因一次性处置收益触发「三窗波动」判周期型，属规则机械结果，待人工复核。

## 2026-10-23 刷新后状态

原盘点报告和1,299条价格明细保留为更新前证据。本轮在本地复刻 `company-refresh.yml` 的每日流水线跑完一整轮（采集 → 规范化 → 应用 → 覆盖层重算 → 信号台账 → 验收）：四市场1,540条页面记录均取得供应商报价，us/adr 294+67条更新至2026-10-22，cn/hk 811+127条更新至2026-10-23，无旧日期残留、无空值；601059／601198两条换股流程报价仍只作历史参考。未来趋势625家上市报价、固态68条有效上市报价、林奇1,517条PE、指数10项价格与5项PE汇总、宏观日频读数、国家队55只ETF报价同步更新（ETF价格10-23），26个未来趋势待核对象与固态旧占位代码继续不造报价。

每日分析新增2026-10-23（closed，情绪五项全ready），10-22已由远端任务归档，回补脚本新增0条确无缺口。港股127家与ADR66家估值初稿按新价重算评级（盈利输入仍冻结2026-10-20，评级规则未改），信号台账写入2026-10-23期。

宏观体检（2026-10-23）为美中 ok=31／stale=3／invalid=0／missing=0、港股5项全正常：储蓄率停在2026-08-01（83天）、制造业与非制造业PMI停在2026-09-01（52天，刚跨50天阈值）——统计月份未变，不等于10月读数已发布，不补造读数也不改观测日期。国家队ETF持有人报告期本轮采集失败（东方财富ETF清单HTTP 502后回退交易所ECONNRESET），实名榜单仍停2025-12-31。

新增待办：`public/data/company-valuations/*.json` 的 `asOf` 标2026-10-22但记录内置价格仍是10-19／10-20，页面已用行情快照新价覆盖、记录内 `comparison` 未重算（台账新增 VALUATION-01 行）。

**自动刷新链路观察**：远端 `origin/main` 的四市场报价自2026-10-20起停滞，而每日分析、DCF预填、周期复盘仍持续提交，即 `company-refresh.yml` 的行情步骤自当日起没有产出可提交的新值；`gh` 未登录，根因待查运行日志。工作流顺序为「应用行情 → 重算覆盖层 → 写信号台账 → `npx vitest run src/data` → 提交发布」，测试失败即不提交；本轮实测到4处与价格强耦合的断言（港股股息率法用现价反查冻结供应商股息率、ADR盈亏比用已四舍五入展示价复算、估值刷新用例硬编码评级样本、研究笔记用例硬编码样本公司）会在价格漂移后让该验证步骤失败，已改为按规则与当前数据自适应；是否即停滞根因仍需查运行日志。

PEP最新Q3、官方事件日历、8项ETF费用／规则及纳指QQQ持仓代理名单已核验。后续优先级以CSV的刷新后状态为准；以下顺序保留原盘点的工作分类，具体进展见更新报告。

## 优先处理顺序

1. **日历、价格及派生计算**：先核实已到期的 PEP 事件；刷新实际持有／候选／核心研究公司的价格，再重算涨跌空间、赔率、股息率、PE/PEG、阈值及相关文字。四份 JSON 的价格日期已在 2026-10-23 推进到各市场最近交易日，下一轮关注的是远端自动刷新链路能否自愈，以及价格漂移后与价格强耦合的断言是否仍然成立。
2. **宏观与指数**：宏观 4 项触发现有超期规则；日频／周频读数及指数最新价格应提高刷新频率。现有定时配置每月一次，不能持续覆盖这些指标。
3. **国家队 ETF 与无日期数据**：ETF 持有人最新期停在 2025-12-31，需核对基金原件／采集源；林奇分类 1,517 条记录缺日期，需先补来源与可复现生成入口。
4. **公司新财报与事件**：逐家查询新披露，更新盈利、现金、股本与情景；H1/Q2 旧期末不单独作为“已发布新报表”的证据。
5. **版本与慢变量**：未来趋势覆盖统计、名单、ETF 产品费率、政策／费用规则、Notion 导入和书籍 PDF 按各自周期维护。

## 例行维护节奏

以下是建议执行计划，**尚未修改或新增自动任务**。

| 周期 | 工作 | 完成条件 |
| --- | --- | --- |
| 每个开市日收盘后 | 每日分析归档；持仓／候选／核心研究报价；日频宏观与指数 | 校验实际行情日、收盘状态、缺失项；不能把抓取日期当行情日 |
| 每周一 | 全市场研究报价巡检、周频宏观、国家队、新公告、事件日历 | 输出超期／缺失清单；到期事件改为结果、延期或待确认 |
| 每月 8 日及其他指标实际发布后 | 宏观月度读数；林奇分类／护城河数值重算；指数名单差异 | 核对每项观测期与源；不能仅更新整文件日期 |
| 每次财报／重大公告后 | 正常化盈利、现金流、完全摊薄股本、共识、三情景、验证日历 | 数值与证据、情景、结论一致；不足保留 `[MISSING]` |
| 季度／指数调样时 | 研究池全量检查、产品成分、国家队成熟期切换 | 保留新旧比较；国家队覆盖满足项目成熟度条件 |
| 每半年及规则变更时 | ETF 费率／规则、交易费用、平台规则、税费说明 | 核对发行人／官方文件，记录核验日期；算例费率不冒充实际费率 |
| 每年 12 月 | 重新抽样计算三个市场的历史下跌比例 | 手动生成 `reach-odds.json`，按实际收盘日检查，超过 380 个自然日提示过期。[做法与重跑命令](research/reach-odds-2026-12-26/README.md) |
| 书稿正式发布时 | 网页正文、HTML、PDF、数据索引和版本号 | 出版物版本一致；历史回测保留原样 |

## 已有更新入口

| 任务 | 入口 | 注意事项 |
| --- | --- | --- |
| 宏观三市场快照 | `npm run macro:update` | 对比各 `series.*.latest.date/value` 和 warnings；失败时可能沿用旧值 |
| 指数价格、估值与外部参考序列 | `npm run index:update` | 某个指数／参考源失败会保留旧字段；长历史外部序列可能自身停更 |
| 手动补指数 Forward PE | `npm run index:fpe -- <key> <value> <YYYY-MM>`；批量用 `index:fpe-import` | 先取得有日期有口径的源；空序列不都属于过期，部分指数本来没有免费序列 |
| 导入指数 PE 历史 | `npm run index:ref-import -- <key> <csv> "<来源>" [trailing]` | 区分滚动 PE 与 Forward PE，不混成同一历史序列 |
| 每日分析 | `npm run daily-analysis:update` | 北京时间 15:15 后且实际行情日为当天才落盘；历史补档见 [说明](daily-analysis.md) |
| 大师 13F 季度持仓 | `node scripts/masters-holdings.mjs` | `public/data/master-holdings.json`，2/5/8/11 月每日 UTC 06:00 检查日历，只在 SEC 顺延后截止日的第 2、7 天抓取，手动触发可随时抓取，工作流 `masters-holdings.yml` |
| 国家队个股与 ETF | `npm run national-team:update` | 个股可 `--rebuild` 离线重建；ETF `--deep` 扩大历史扫描，不能保证源会返回更新报告 |
| 未来趋势旧排序输入 | `FT_WORK=/private/tmp/businessweb-ft-YYYYMMDD npm run future-trends:picks` | 用新的空工作目录，避免海外 `us.json` 被永久复用；这不是当前研究索引的完整更新入口 |
| 未来趋势当前研究 | `scripts/fetch-future-trends-review.py` → 公司取证／模型复核 → `scripts/generate-future-trends-review.py` | 目前目录、研究日期及部分输入写死 10-09；先建立新日期目录并调整采集／生成配置。不能直接重跑后宣称全量已更新 |
| 固态电池 | 新采集 → `scripts/normalize-solid-state-mcp.py` → 核对各 review／research 层 | 脚本绑定 10-09 原始目录；注释所指采集脚本当前仓库缺失。10-10 材料需按实际消费关系核对 |
| A／港／ADR 公司复核 | `scripts/fetch-*-2026-10-07.py`、`review-*-2026-10-07.py`、`render-*-2026-10-07.mjs` 及手工详情 | 多个脚本绑定旧目录、检索截止日或缓存，必须先参数化／建立新轮次；重新渲染不是重新取证。ADR 重生成后须合入 SOFI，见 `src/data/details/sofi.ts` |
| 港股板块（恒生行业分类 HSICS） | `node scripts/hk-hsics-sync.mjs [--as-of YYYY-MM-DD] [--apply]`；重放证据 `--input <hsics.json>`。底层模块 `scripts/lib/hkex.mjs`（港交所报价页令牌缓存、403 刷新重试、并发≤2 节流、JSONP 解析，映射 HSICS 行业/业务类别/子业务类别与现价、PE、EPS、股息率、52 周高低、市值等），单测 `node --test scripts/lib/hkex.test.mjs scripts/hk-hsics-sync.test.mjs` | 站点 sector 取 HSICS 第二层（如 旅游及消闲设施）；`--apply` 把差异写进 `sectorTaxonomy.ts` 的 `SECTOR_FIXES` 并同步 `hk.json`，每日行情流水线不改 sector；REIT 报价页无 HSICS，只列出不改。港交所页声明转发 HSICS 资料须与恒生指数公司签使用权协议，仅作内部核对。板块变动若涉及 PB 适用集合，需按估值覆盖层流程重建 `company-valuations/hk.json` |
| 林奇输入（增速/护城河/说明标记） | 取数 `uvx --python 3.12 --with akshare --with yfinance python scripts/fetch-lynch-financials.py --out DIR --keys us:X,cn:Y [--source em-us\|em-us-y\|sina-cn\|em-hk\|sec\|yf] --sleep 1.2`（默认东方财富美股单季/新浪 A 股摘要/东方财富港股，失败再用 SEC XBRL、东方财富年报、yfinance）→ 校验 `node scripts/build-lynch-inputs.mjs --raw DIR --keys-file F --cutoff YYYY-MM-DD --validate --report out.json` → 生成 `--emit new.json --quotes <yahoo-quote-batch.json> --evidence research/<目录>` → 并入 `--merge new.json [--replace key] [--dry-run]`（默认只新增，覆盖须逐个列出）→ `rebuild-lynch-classification.mjs --dry-run` 后再写 | 多来源时取三窗完整且最新的一个；窗口早于截止日 400 天视为停更；窗口不全时增速/护城河留空并写「上市不足」。PB 只给 A 股/港股（与原数据一致，港股财报币种≠报价币种时留空）。不要对现有条目批量 `--replace`：会改写人工复核过的输入。全量刷新用新财报重算已有条目时，`--emit` 加 `--keep-judgment`（沿用原行业强周期标记与资产型认定），只把新财报窗口晚于原数据的键列进 `--replace`，并排除疑似拆股未折算的美股；入库证据先过 `node scripts/slim-lynch-evidence.mjs --raw DIR --out DIR` 并对比精简前后 `--emit` 一致，做法见「2026-11-29 全量刷新与重新分类」 |
| 公司拆股、送转、分红、配股 | `node scripts/corporate-actions.mjs`（`company-refresh.yml` 每日运行）→ `public/data/corporate-actions.json`，同时写 `src/data/companySplits.json`（2026-09-01 起生效的拆股送转小表） | 公司页与名单把研究日之后、行情日之前生效的拆股自动折进情景价（`src/data/splitAdjust.ts`），并写「拆股折算」说明；美股、港股只认整数、整数分之一和半整数倍，分拆上市不算拆股。重做某家研究后按新股数写情景，研究日晚于拆股日就不会再折 |
| 公司行情、供应商摘要、林奇PE | 本轮新增 `collect-market-mcp.py`／`collect-market-refresh.mjs` → `normalize-market-refresh.py` → `apply-companies`，完整命令见下文 | 原分类／增速／护城河与估值仍需逐公司复核；不以新报价认证旧模型 |
| 数据新鲜度巡检（只读） | `node scripts/data-freshness-check.mjs [--md out.md] [--json out.json] [--now ISO] [--no-gh]`；单测 `node --test scripts/data-freshness-check.test.mjs`；每日 `data-freshness.yml` | 只读真实观测日期，不改数据；阈值与已知停更白名单（带原因、到期日、观测日锁定）写在脚本顶部 `THRESHOLDS`／`ALLOWLIST`。源恢复或白名单到期后会重新告警，不要靠延长到期日消警 |

#### 国家队个股

- 新一期运行 `node scripts/national-team-snapshot.mjs`。股数相同就沿用上期拆分。A 股价用原表市值除以原表股数，H 股用期末最后交易日的未复权收盘价，汇率取同一天。
- 股数变了，在 `data-raw/national-team/share-class-prices.json` 的本期填股东名、代码、`aShares`、`hShares` 和报告链接。首次出现的股票还要填港股行情链接。交行旧表漏列的股数按报告补齐，保留原表股数 `sourceShares` 和公司总股本 `totalShares`。
- 上期股东消失或本期只列 A 股，核实报告后在本期 `reviewedExits` 写下 `code`、`holder`、`report` 和原因。
- 缺行情会停止发布。按日志补 `quoteDate`、`aClose`、`hClose` 或 `hkdCny` 并写下来源，再用 `node scripts/national-team-snapshot.mjs --rebuild --offline` 核对。

已有 GitHub Actions：公司库行情与宏观快照工作日美股收盘后 **UTC 22:00**（`company-refresh.yml`／`macro-snapshot.yml`，由 Vercel Cron 准点触发，见下文「Vercel Cron 准点触发」）；DCF 预填库每日两次（`dcf-prefill.yml`）；每日分析工作日北京时间 **16 点、18 点**（Vercel Cron；GitHub 排程 15:35、17:10 兜底）；国家队每周一 **10:30**。配置见 [.github/workflows](../.github/workflows)。任务存在不等于已经成功运行。

**数据新鲜度巡检**（2026-11-14 新增，`data-freshness.yml`，每日 UTC 23:20＋手动）：起因是 2026-11-12 `company-refresh.yml` 因价格耦合测试失败、`daily-analysis-snapshot.yml` 因排程迟到约 8.5 小时没拿到当日收盘快照而空跑，均无人察觉。巡检读各文件内的观测日期（公司 `价格锚点`、行情快照 `date`、林奇 `peAsOf`、估值覆盖层记录 `price.date`、每日分析 `dataDate`、宏观逐指标（直接调用 `quality.ts`）、周期事实 `observationDate`、指数、股债利差、ETF 技术面、国家队报告期、DCF `pxDate`／无风险利率），按市场交易日（`scripts/lib/trading-calendar.mjs`：A 股含上交所 2026 + 国务院 2027 放假区间、美股含 NYSE 2026–2027、港股含港交所 2025–2027 全日休市；半日市仍算交易日）推算「应已落地」的最近交易日。每年 12 月若下一年假期未录入，巡检出 `calendar.coverage.*` 提示（warn，不告警），避免跨年后静默把公休当交易日。主要阈值：日频行情 >3 个交易日；每日分析落后 1 个交易日或近 10 个交易日有缺档；周期日频事实 >5 个交易日；周度 >10 天；月末 >45 天；国家队按披露截止日 +14 天。另用 `gh` 汇总各定时工作流最近结论与排程延迟（近 10 次中位／最大），工作流停用仍告警，末次运行失败按下述产物规则判定。有告警时创建／更新唯一的「数据新鲜度告警」issue（标签 `data-freshness`，告警项变化才追加评论），恢复后自动评论并关闭；不提交报告文件。

**2026-12-21 决策文件与工作流告警规则**

- `DECISION_PARTIAL` 逐文件登记宽限。`macro-posture.json`、`market-radar.json` 按美股交易日，`silver-physical.json`、`daily-analysis-latest.json`、`market-cycle-auto.json`、`cn.json` 按 A 股交易日，连续 partial 到第 3 个已到期交易日告警。`market-cycle-report.json` 是周报，连续到第 8 个自然日告警。正文列出文件内的 `failedSources`、`issues` 和每日分析的异常源。其余外壳沿用原规则。
- 连续时长按文件已发布版本回溯，提交时间只用于判断 partial 何时出现。遇到完整版本立即重新计时，同日内恢复也算。浅检出通过 GitHub 只读 API 查询已检出 SHA 的历史；历史不可用时报告无法确认。观测日过期仍按 `asOf` 及各文件阈值独立告警。
- 末次已完成运行失败时，巡检核对该工作流的关键产物。交易日行情要求最近应到的交易日，六组页签遵循各自收盘时点和 T+1 规则，混频或低频数据沿用发布宽限。产物落后、缺失或无法读取时告警；日期合格时只提示运行失败，正文列出 checkout、环境准备或脚本步骤，查不到步骤时注明原因未知。部署、保活等没有观测日产物的任务失败只提示。
- `macro-snapshot.yml` 在运行末尾把宏观攻守、市场雷达和实物白银与本次检出的版本比较。仍为 partial、观测日落后、未推进或无法读取的文件逐项写入 Actions warning 和 Job Summary。同日补跑时，只有观测日仍早于应到日期才提示未推进；已到期的 partial 只提示降级。该汇总不影响提交和任务结论，核心采集脚本与影子记录原有的失败判定继续生效。

2026-10-23 观察：`company-refresh.yml` 的行情步骤自 2026-10-20 起没有产出可提交的新值（远端四市场报价停滞于 10-19／10-20），而每日分析、DCF 预填、周期复盘仍持续提交。工作流的发布步骤排在 `npx vitest run src/data` 之后，验证失败即不提交；本轮修复的 4 处价格强耦合断言原先会在价格漂移后让该步骤失败。根因需 `gh` 登录后查运行日志；若确认为采集步骤失败，可先给工作流补 `SSL_CERT_FILE=$(uvx --python 3.12 --from yfinance-mcp-server==1.0.4 python -c "import certifi;print(certifi.where())")` 再重跑。

## 红利低波穿透估值（周更）

`dividend-lowvol` 工作流在北京时间每周六 09:30 刷新 `public/data/dividend-lowvol-lookthrough.json`，周日同一时间补跑。中证提供 H30269 收盘、PE、权重及 H20269 全收益点位，东方财富提供 512890 半年报和年报持仓、个股财务、分红、市值和十年期国债收益率。最新调样区间依次采用中证权重、区间内完整持仓、上交所 512890 申购赎回清单。清单有整手取整误差，实际来源及日期见 `checks.weightSource`。

采集失败先检查源站和出错代码，保留上一份产物。恢复后重跑 `node scripts/dividend-lowvol/fetch.mjs`，缺历史数据时加 `--full`。退市股蓝光发展、中南建设的历史市值用腾讯不复权收盘价和当时可用股本还原，分红用新浪，保留两份原始记录及来源。新行业先核对 `scripts/dividend-lowvol/classes.json`。用 `node scripts/dividend-lowvol/build.mjs` 离线重建，再跑 `node scripts/check-workflow-outputs.mjs dividend-lowvol`。有缺周时检查调样日期、持仓和市值覆盖率，缺同区间权重或覆盖不足 95% 的周不出数。PE 偏差中位数超过 5% 时逐周核对权重、财报披露日与 TTM，按[估值规格](requirements/2026-12-29-dividend-lowvol-lookthrough.md)记录原因，保留冻结参数。

5% 验收线适用于 `checks.peVsOfficial`，即总市值合计除以 TTM 利润合计后与官方 PE 对账。首轮核对（2018-12-28 至 2026-12-29）共 411 周，绝对偏差中位数为 2.47%，最大 10.78%（2019-08-30）。`checks.peWeightedVsOfficial` 另列持仓权重 PE 与官方 PE 的差异，中位数为 17.78%，只作参考。例如 2022-12-02 银行占持仓 22.77%、占总市值 71.47%，持仓权重 PE 为 8.17 倍，加总 PE 为 4.85 倍，官方为 4.97 倍。

每年 12 月第二个周五后的首个交易日调样。调样后首周人工核对以下三项。

- 对照中证新名单检查调入、调出股票，确认 `checks.weightSource.date` 不早于生效日。申赎清单不符但官方权重成分吻合时采集会警告并使用官方成分，两份均不符时整批不写，待源站更新后重跑。
- 检查新股的 `board` 和 `em2016`。采集报未登记行业时按规格补齐 `classes.json`，尤其核对航运与港口、银行与多元金融的区别。
- 检查 `checks.holdingsCount` 是否为 50，逐只核对 `checks.stale` 的最后市值日和停牌情况，按 `checks.dropped` 的原因补齐缺失数据。官方权重更新后复查来源切换和本调样区间的历史重算。

## 基本面量化月度刷新

用有完整 A 股因子数据包的本机运行。先看行情计划，再补到目标交易日，确认更新报告的覆盖区间和跳过明细。沿用下月第一个交易日收盘后的刷新流程时，首次冻结的名单只供回填复盘。若要完整跟踪下月，须在本月末收盘且行情齐全后、北京时间跨月前执行以下步骤。

```bash
cd research-py
uv run python -m factorlab.sources.cn_update --dry-run
uv run python -m factorlab.sources.cn_update --until YYYY-MM-DD --resume
uv run python -m factorlab.fq_site all
uv run pytest -q tests/test_fq_site.py tests/test_fq_forward.py tests/test_fq_publication.py
```

- 行情更新可能耗时数小时。中断后沿用同一截止日期和 `--resume` 可以复用请求缓存。保留已冻结的财报和股本数据，避免全量重抓。
- 若已在月末冻结，等 UTC 月份结束且核对行情完整后，在 `research-py/` 运行 `uv run python -m factorlab.fq_site forward` 补记上月结果。同一名单保留首次冻结时间。
- 导出后检查 `public/data/fundamental-quant/` 三个 JSON 的日期、更新提示和前推记录。首期允许使用行情回退日，以后前推只接收完整交易月末。行情不齐时可单独用 `screen` 输出带限制说明的截面。不要把回退日改成月末或回填冻结时间。
- 确认登记簿只追加本次截面读取事件。月度提交包含三个站点数据文件及相应的审计记录。正式预注册前推由既有流程独立维护，站点只转录已记账读数。

## 抓数脚本 HTTP 约定

- 新脚本一律用 `scripts/lib/http.mjs` 的 `fetchJson` / `fetchText` / `fetchWithRetry` / `sleep`，不再自写 fetch、重试、UA、sleep。用法与选项见该文件头注释。
- 默认：单次超时 30s、失败后重试 2 次（指数退避 + 抖动），只对网络错误、超时、408 / 429 / 5xx 重试；其余 4xx 与 JSON 解析失败直接抛，错误信息带 URL 与状态码。GBK 页面传 `encoding: 'gbk'`。
- 旧脚本动到时再迁移；迁移必须用参数（`retries`、`retryOn`、`retryDelayMs`、`timeoutMs`、`userAgent`、`headers`）还原原有行为，不顺手改请求头、超时与重试次数。已迁移：`memory-prices`、`kpl-lhb`、`qdii-funds`。
- 单测放 `scripts/lib/http.test.mjs`（已加入 `npm run test:scripts`），注入 `fetchImpl` / `sleepImpl`，不访问网络。

## 标普市盈率、CAPE、股息率的断更续接（2026-12-24）

- 平时取 multpl.com 月表。它连不上时，`scripts/us-market-data.mjs` 用 `scripts/lib/shiller-valuation.mjs` 接上断更后的月份：Shiller 数据（`datasets/s-and-p-500` 的公开 CSV，与 shillerdata.com 的 Excel 逐行一致）加 FRED 标普日收盘。序列的 `extendedFrom` 记从哪个月开始是推算，名称和来源随之换成「Shiller 数据推算」。multpl 恢复后自动换回。
- 走完的月份只留月均价那一行，当月留最新收盘的一行。原来断更那天（11-20 大跌）的临时读数会一直代表整个 11 月，已改掉。
- 接之前先和已有历史核对，差太多（市盈率 10%、CAPE 3%、股息率 5%）或盈利太旧（超过 8 个月）就不接，照旧标「来源连接失败」。
- Shiller 数据 12 月版与仓库里 11 月存档（`data-raw/sp500-backtest/shiller.csv`）对最近一年盈利的季度归属不同：同一个约 295.5 的数，存档记在 2026 年 6 月，新版记在 9 月。没有找到可定案的官方表，所以页面不写盈利截至哪一季；当前市盈率两版算出来一样。
- 市场雷达的每股盈利同比另有续接：只补 multpl 与存档都没有的季末月，分子分母都用新版数据。
- 「今天几星」全球表在 multpl 失败时直接读 `us-market-data.json` 里接好的序列。

## 部署预算（2026-12-01）

**约束**：Vercel Hobby 每天上限 100 次部署；超了以后后续提交显示「Deployment rate limited — retry in 24 hours」，站上数据与代码都停在最后一次成功部署。2026-11-24、11-29、11-30 至 12-01 都撞过（当时每次推 `main` 都建一次部署）。**被 Ignored Build Step（`scripts/vercel-ignore-build.sh`）取消的部署照样计数**（[Vercel 文档](https://vercel.com/docs/project-configuration/project-settings#ignored-build-step)：canceled builds … still count towards your deployment quotas），所以 11-25 加的「只改数据且距上次部署不到 60 分钟就跳过」规则从来没省过额度；12-01 起默认关闭（`VERCEL_SKIP_WINDOW_SECONDS` 默认 0），只保留「只改未被页面引用的 docs → 跳过」（省构建时间）。**现行节流**：生产跟 `deploy` 分支，由 GitHub Actions 把检查通过的 `main` 提交快进推上去（见下「生产部署改跟 deploy 分支」）；`main` 本身不再触发 Vercel 部署。

**实测**（GitHub Deployments API 的 Production 部署数，UTC 日）：11-27 79（机器人 38／人 41）、11-28 54（10／44）、11-29 70（13／57）、11-30 96（50／46）、12-01 截至 13:00 40（27／13，另有 20 次被限流）。人手推送约占一半（每天 41–57 次，一次推送多个提交只算一次）。机器人数据提交按「北京收盘后到次日收盘前」的 24 小时窗口统计：

| 工作流（提交前缀） | 触发 | 周五 11-27 窗口 | 周一 11-30 窗口 | 页面可见？时效 |
| --- | --- | --- | --- | --- |
| `jixing-tabs`（`data(jixing)`） | 每日分析完成后 ×2（准点）＋迟到兜底 ×2＋排程 4 次＋改脚本 push | 10 | 13 | 是；收盘后数据，估值 T+1 |
| `ths-tabs`（`data(ths)`） | 同上 | 9 | 12 | 是；收盘后，龙虎榜 18 点后、ETF 份额晚间 |
| `cn-market`（`data(cn-market)`） | 短线情绪完成后（任何触发）＋排程＋push | 10 | 9 | 是；收盘后 |
| `kpl-tabs`（`data(kpl)`） | 每日分析完成后＋排程＋push | 6 | 3 | 是；收盘后 |
| `market-mood` / `ths-mood` | 每日分析完成后＋排程＋push | 4 / 4 | 2 / 2 | 是；东财股池只能当天取 |
| `daily-analysis-snapshot` | Vercel Cron 08:00、10:00 UTC＋GitHub 兜底 2 次 | 1 | 2 | 是；收盘后 |
| `market-cycle`（`data(cycle)`） | 07:15、19:15 UTC＋push（路径较宽） | 5 | 9 | 是；日频 |
| `dcf-prefill`（`data(dcf)`） | 22:30、09:30 UTC＋push | 2 | 7 | 是；日频 |
| `screener-us`（`data(screener-us)`） | Vercel Cron 09:00、13:00 UTC＋GitHub 同两档；13:00 水位未落后则跳过 | 至多 1 | 至多 1 | 是；SEC 营业日，滞后 4 个日历日 |
| `etf-technical` / `etf-timing-shadow` | 各 2 次排程＋Vercel Cron | 3 / 3 | 3 / 1 | 是；日频 |
| 其余约 25 个（宏观、公司行情、财报、息差、前推记录、美股扫描等） | 多为每天 1 次 | 合计 10 | 合计 11 | 是；日频或更低 |
| **合计** | | **67** | **74** | 周末 11-28 窗口 13 |

- `turbulence-mf-forward`（`data(turbulence-mf-forward)`，L-138）：每月 1–15 日 UTC 23:45、2–16 日 UTC 14:00；只在上月收完且上月末正式定档后写一次（通常每月 1 次提交），其余运行没有变化不提交。
- `l077k2-forward`（`data(l077k2-forward)`，L-141）：每月 1–15 日 UTC 23:50、2–16 日 UTC 14:05（排在 L-138 之后、同并发组）；只在上月收完且上月末正式定档后写一次（通常每月 1 次提交），其余运行没有变化不提交。
- `finance-news`（`data(finance-news)`，2026-12-18 起，「财经热点」`/invest/news`；同一次运行还更新「宏观数据日历」`/invest/macro-calendar` 的 `macro-calendar.json`，日历失败不挡新闻）：Vercel Cron 北京 07:30、19:30 各一次准点派发（`cron-dispatch` 30 分钟去重），GitHub 排程晚 40 分钟兜底；每档至多 1 次提交与 1 次 Pages 派发，Vercel 按至多 2 个独立数据批次预算。见闻接口全失败时不写文件、工作流失败；单接口失败保留上一版（`carried`）。改分类规则后用 `node scripts/finance-news.mjs --reclassify` 离线重算，不请求源站；首抓或断档用 `--backfill`（快讯最多 45 页）。
- `screener-us`（`data(screener-us)`，「全市场选股」`/invest/screener`）：Vercel Cron UTC 09:00 主跑、13:00 兜底；GitHub 同两档排程。兜底先跑 `node scripts/screener-us.mjs --check-behind`，水位已跟上最近已落地营业日就结束。提交白名单只有 `public/data/screener/us-fundamentals.json`、`us-securities.json` 和 `data-raw/screener-us/edgar-state.json`。失败不改这三份文件。每日 form 索引缺文件时 SEC 回 403 而不是 404：季度目录读得到且没有这份文件时按未落地，目录读不到或目录里有这份文件仍按 403 停止。`asOf` 是 `edgarCutoff`，允许滞后 4 个日历日。估值行情列等 LIC-USQ，本作业不取报价。Actions 需要密钥 `SEC_USER_AGENT`。封面 `R1.htm` 404 的发行人记在状态 `coverPending`，之后每个 UTC 日独立补取；`companyfacts` 暂缺时名单不丢；仍在名单里的发行人即使后来出现 DEI 股数也要取回封面。当天封面取数记在 `coverAttempt`，只留当前 UTC 日并压缩落盘，口径整库重算不得把状态文件顶过 512 KB。口径版本 `rulesVersion` 缺失或变化时无新申报的旧行也重算；重算时上游暂缺的记入 `rulesPending`，恢复后再算。当前快照（水位 2026-12-30）：`us-fundamentals.json` 2,582,080 字节（gzip 770,655），`us-securities.json` 1,003,903 字节（gzip 148,658），状态文件 198,512 字节。2026-12-31T16:07:58Z 的手动增量运行约 8 分钟。
- `erp-rsrs-forward`（`data(erp-rsrs-forward)`）：工作日北京 19:50、23:30 与次日 07:30 各一次，只在有新收盘行时提交（每个交易日约 1 次）；月末那天等 L-057 写入当月 ERP。
- L-139 转债「模型价 + 双低」前推（`cbond-bsdl-forward.yml`，比 L-093 晚 5 分钟、同并发组）：月末排序要取 121 天的数据中心逐日转债、个股估值表正股收盘与 Shibor 3M，单次约 3–5 分钟；个股估值表当天没更新到 90% 正股就不排序、等下一次（成交日 13:35 是最后一次），证据留档在 `data-raw/cbond-bsdl-forward/raw/`。

**浪费从哪来**：①只改了时间戳的提交 25 / 198（11-27 至 12-01，`cn-market` 7、`jixing` 7、`market-mood`/`ths-mood` 6）；②GitHub 排程实际迟到 10–13 小时（如 `daily-analysis` 07:35 的兜底在 20:28 UTC 才跑），迟到的每日分析兜底完成后又把 5 个页签工作流连带跑一遍，各提交一次（隔夜行情、时间戳）；③今天几星、同花顺各 4 次晚间兜底全挤到次日上午，几乎每次都提交；④开发日改脚本触发的 push 重跑（11-30 约 20 次）。

**规则（2026-12-01 起）**：
1. **时间戳闸门** `scripts/data-commit-gate.mjs`：12 个高频数据工作流（`daily-analysis-snapshot`、`jixing-tabs`、`ths-tabs`、`kpl-tabs`、`market-mood`、`ths-mood`、`cn-market`、`dcf-prefill`、`etf-technical`、`etf-timing-shadow`、`market-cycle`、`screener-us`）在 `git add` 之后、`git commit` 之前调用：暂存区里只有 `generatedAt`／`updatedAt`／`fetchedAt`／`checkedAt`／`capturedAt` 字符串变化、且旧时间戳不到 20 小时 → 退出码 10，`git reset` 后不提交、不派发 Pages（工作区文件保留，末尾的产物检查照常读）。旧时间戳满 20 小时仍提交一次（心跳），页面「N 天未更新」与巡检不会误报；新增/删除文件、非 JSON、解析失败、任何实质变化一律提交。巡检（`data-freshness-check.mjs`）与产物检查只看观测日期，阈值不变。
2. **只接准点链路**：五个页签/情绪工作流的 `workflow_run` 只接 `workflow_dispatch`（Vercel Cron 准点派发，北京约 16:45、18:10）或手动触发的每日分析，不接它迟到的 GitHub 兜底排程（job `if:`）；`cn-market` 只接由准点链路或手动触发的短线情绪，短线情绪的兜底排程、push 运行、被跳过的运行都不再连带。各工作流自己的兜底排程不变；Vercel Cron 失灵时退化为只靠这些兜底（与此前迟到兜底的效果相同）。
3. **兜底排程减半**：今天几星、同花顺页签删掉北京 20:30、22:30 两次，均保留北京 18:30 的兜底。同花顺末次为 23:30，今天几星末次为 23:55，各自与产物检查 `readyAfter` 对齐。按实际迟到，保留的两次多在次日早上与中午跑，仍能接国证凌晨后发布的估值。

**预计**（用上面两个工作日窗口逐条回放：闸门按提交内容判定，链路按触发它的运行与上游事件判定，排程按当天第 2、3 次兜底判定）：周五 67 → 43（闸门 −14、链路 −8、排程 −2），周一 74 → 56（闸门 −9、链路 −6、排程 −3）；周一剩下的约 20 次来自开发中的 push 重跑（`market-cycle`、`dcf-prefill`、页签脚本）。即**普通工作日机器人 ≈ 45 次、开发密集日 ≈ 55 次、周末 ≈ 13 次**，加人手推送（批量推则约 20–30 次）后低于 100。

**要盯的**：一周后（约 12-08）按 `gh api 'repos/TurboSnails/BusinessWeb/deployments?environment=Production&per_page=100'` 数每天的 Production 部署；切换到 `deploy` 分支机制后应远低于 100（数据节流默认 ≥60 分钟一次）。`data(...)` 提交里不应再有只改时间戳的；页签数据的到达时间与产物检查结论不应变差。若仍超：①人手推送攒批；②收窄 `market-cycle` 的 push 路径；③调大 `DATA_MIN_INTERVAL_MINUTES`。

**生产部署改跟 `deploy` 分支（已采用）**：
- **Vercel**：Production Branch = `deploy`；`vercel.json` 设 `"git": {"deploymentEnabled": {"*": false, "deploy": true}}`，`main` 及其他分支都不建部署（含 Preview），只有推到 `deploy` 才建。
- **谁推 `deploy`**：只有 `.github/workflows/deploy-branch.yml`。触发为：Pages 工作流跑完（`workflow_run`，约在推送 6–10 分钟后）、每 30 分钟 `schedule`（补推数据、兜底；GitHub 实际常迟到 4–6 小时）、`workflow_dispatch`（输入 `force=true` 为人工应急）。不再监听 `push`：推送那一刻检查还没跑，必然没有结论。
- **发布门禁（2026-12-22 起）**：推的是「`main` 上最近一个检查通过的提交」，不一定是 `main` 头。依据是 `pages.yml` 里 `test` 各分片、`check`、`build` 全部成功；它自己的 `deploy` 任务（发布到 GitHub Pages）失败不挡 Vercel。机器人用 `GITHUB_TOKEN` 推的提交不触发 `push`，由数据工作流派发 Pages；Pages 并发组会取消排队中的运行，那些提交就没有检查结果，等后面某个提交通过后一起推。以后在 `pages.yml` 新增的任务自动算进门禁；改工作流名称或 `test`/`check`/`build` 任务名要同步改 `deploy-branch.yml` 与 `scripts/deploy-branch-sync.mjs`（测试会报错）。
- **GitHub 接口不可用**：当场重试两次，仍失败就不推，运行页显示警告与原因，下次触发再试。
- **规则**（`scripts/deploy-branch-sync.mjs`）：`main` 不领先，或 `deploy` 之后还没有提交通过检查 → 不推；`deploy` 到要推的提交之间有任何非数据文件 → 立即推；只有数据（`public/data/**`、`public/research/**`、`data-raw/**`、`src/data/companyMarketSnapshot.json`、未被 `src` 引用的 `docs/**` / `*.md`；除 `public/research/**` 外口径同 `vercel-ignore-build.sh`，那边研究页文件照常构建，只影响构建时间、不影响额度）→ 距 `deploy` 上次被推送的时刻（GitHub activity 接口，不是提交时间）≥ `DATA_MIN_INTERVAL_MINUTES`（默认 60，可用仓库 Variables 或环境变量改）才推，否则跳过并打印下次最早时间。机器人数据提交的 Pages 跑完时只推代码，只有数据仍留给排程，所以不会比原来多部署（用 12-18 至 12-22 的真实记录回放：门禁后 59 次，实际 71 次）。只允许快进：`deploy` 不是 `main` 祖先则失败退出、不强推。
- **两站差距**：GitHub Pages 跟 `main` 上检查通过的提交；Vercel 跟 `deploy`。代码/配置改动在检查通过后即同步；纯数据更新等排程，间隔至少 60 分钟，实际常要几小时。检查一直不通过时，两站都停在最后一个通过的版本。
- **强制推（人工应急）**：Actions →「Sync deploy branch for Vercel」→ Run workflow →勾选 force，或 `gh workflow run deploy-branch.yml -f force=true`。会**跳过发布检查**与数据间隔，直接推 `main` 头，日志与运行页会写明；仍只允许快进。平时要尽快发布，先让检查通过，不要用它绕过失败的检查。
- **巡检**：`scripts/data-freshness-check.mjs` 每天查两项：Pages 连续失败满 3 次（`release.pages`）、最早一个未进 `deploy` 的提交等待超过 12 小时（`release.deploy`），阈值依据写在脚本 `RELEASE_THRESHOLDS`。
- **`deploy` 尚不存在**：工作流打印提示后退出 0；首次由维护者 `git branch deploy <main头> && git push -u origin deploy`，再在 Vercel 改 Production Branch。
- **回退**：Vercel Production Branch 改回 `main`，并删掉 `vercel.json` 里的 `git.deploymentEnabled`；可停用或删除 `deploy-branch.yml`。`GITHUB_TOKEN` 推 `deploy` 不会触发其他 Actions，但 Vercel GitHub App 仍收 webhook（预期行为）。

### 四宽基停在上一交易日时

按北京时间 15:30 判定最近应到的收盘日。核对 `public/data/etf-timing-broad.json` 的 `asOf`、四只 ETF 各自的 `date`、`status` 和 `missing`。大名单的存档完整也可能缺四宽基。若只有四宽基缺失，重跑 `gh workflow run etf-timing-shadow.yml --ref main` 会只补这部分。本机可以用 `BROAD_ONLY=1 node scripts/research/etf-strategy-oos/shadow.mjs` 单独核对。

腾讯前复权日线指定结束日有时少最后一根。末段保留开始日期，结束日留空，过滤未收盘日。如当天末根只给两位小数，用同代码同日的收盘报价核对开高低收，不能用报价补造缺失的 K 线。基准 510300、510880、159915 日期落后或四只未齐时保留旧文件，任务以退出码 3 告警。检查工作流日志与两站实际数据日，不能只看运行时间。

## Vercel Cron 准点触发（2026-11-14 新增）

**为什么**：GitHub 的 `schedule` 实测迟到 6–10 小时（2026-11-14 统计近 10 次中位 5h44m–8h04m，最大 10h36m）。每日分析跑到北京时间次日凌晨，当天收盘快照已取不到；公司行情 cron 10:40 UTC 实际约 18:00 UTC 才跑，正值美股盘中，存进去的美股价是盘中价。

**怎么做**：`vercel.json` 的 `crons` 按 UTC 时刻调用 `/api/market-data/cron-dispatch?workflow=<file>.yml`（与行情接口共用 `api/market-data/[marketRoute].js`，不新增函数——Hobby 函数数量已近上限）。处理代码在 `server/functions/cron-dispatch.js`：校验 `Authorization: Bearer $CRON_SECRET`（Vercel 自动带）→ 只接受白名单工作流 → 用 `GITHUB_DISPATCH_TOKEN` 调 GitHub `POST /repos/TurboSnails/BusinessWeb/actions/workflows/{file}/dispatches`（`{"ref":"main"}`）。环境变量缺失时返回 503 并在 Vercel 日志打印 `[cron-dispatch] … 未配置`。单测 `node --test server/functions/cron-dispatch.test.mjs`（已并入 `npm run test:scripts`）。

| Vercel Cron（UTC） | 工作流 | 对应北京／纽约时间 | 理由 |
| --- | --- | --- | --- |
| `0 8 * * 1-5` | `daily-analysis-snapshot.yml` | 北京 16:00–16:59 | A 股 15:00 收盘后；脚本 15:15 后才落盘，所以不用 07 点档（Hobby 可能 07:00 就触发） |
| `0 10 * * 1-5` | `daily-analysis-snapshot.yml` | 北京 18:00–18:59 | 第二次核验，补晚发布的源；与第一档至少隔 1 小时 |
| `0 8 * * 1-5` | `etf-technical.yml` | 北京 16:00–16:59 | 收盘后技术面；晚间补净值仍由 GitHub 排程 13:30 负责 |
| `0 10 * * 1-5` | `spread-snapshot.yml` | 北京 18:00–18:59 | A 股收盘、中债收益率发布之后（需晚于 09:30 UTC） |
| `0 22 * * 1-5` | `company-refresh.yml` | 纽约 17:00（冬令时）／18:00（夏令时） | 美股 16:00 收盘后，三地市场当天都已收盘；冬令时收盘是 21:00 UTC，所以不用 21 点档 |
| `0 22 * * 1-5` | `macro-snapshot.yml` | 同上 | 宏观温度日频指标（VIX/利率/HY/Put/Call 等）阈值约 7 天；周更会过期。开头先跑 `us-market-slices.mjs` 取当天标普收盘，档位读数才不会晚一天（2026-12-24 起）。与行情刷新同窗，GitHub 兜底 `30 22 * * 1-5`，周六 `0 6 * * 6` 再补一轮 |
| `0 22 * * 1-5` | `us-activity-scan.yml` | 同上 | 成交量激增与期权异常榜（2026-12-24 起）：期权链只有收盘后到次日开盘前取得到当天的数据，GitHub 兜底（`30 22 * * 1-5`、`30 11 * * 2-6`）常迟到到次日盘中，那次必然失败 |
| `0 22 * * 1-5` | `us-market-breadth.yml` | 同上 | 美股成分股宽度（2026-12-24 起）：首页和每日页的「站上 200 日线」读它；GitHub 兜底（美东 16:40、次日 03:15）常迟到到次日盘中，收盘读数会晚一天 |
| `0 23 * * 1-5` | `portfolio-prices.yml` | 纽约 18:00（冬令时）／19:00（夏令时） | 个股与 ETF 日线（2026-12-24 起）：仪表盘的标普、纳指走势和组合回测读它；GitHub 兜底（`45 22 * * 1-5`、`0 10 * * 2-6`）常迟到到次日北京中午，收盘价会晚一天 |
| `0 23 * * 1-5` | `dcf-prefill.yml` | 北京次日 07:00–07:59 | 自动 DCF 现价（2026-12-24 起）：排在 22 点档公司行情之后（同一并发组），当天三地收盘价当晚就进买入参考价比较；GitHub 兜底（`30 22 * * *`）常迟到 3–5 小时 |
| `0 8 * * 1-5`、`0 10 * * 1-5` | `etf-timing-shadow.yml` | 北京 16 点采集、18 点补跑 | 同步择时快照和四宽基。GitHub 另在北京 16:45 和 20:30 排程兜底。两份完整才跳过，数据有变更时派发 Pages 检查。 |
| `0 2 * * 1-5` | `fx-rates.yml` | 北京 10:00–10:59 | 人民币汇率中间价 9:15 公布之后刷新统一汇率表 `public/data/fx.json`（唯一生产者，2026-12-01 从 `company-refresh` 移出）；当天北京 15:35 起的同花顺 AH 溢价与 UTC 09:30 的 DCF 预填按行情日读它，汇率落后会把产物标 partial（GitHub 兜底 `40 1 * * 1-5`） |

**去重与 `ignoreScheduledRuns`**：`cron-dispatch` 在派发前查最近的运行，有排队 / 运行中的就跳过；`skipIfSucceededWithinMinutes` 内有成功运行也跳过。`company-refresh`、`macro-snapshot`、`earnings-calendar` 另设 `ignoreScheduledRuns`：GitHub schedule 触发的运行不算。原因：迟到的兜底排程见到已有提交会 `exit 0`，也记为 success；2026-12-02 财报前瞻的兜底排程迟到约 19 小时、18:30 空跑，23:00 的准点派发被它挡掉，当天盘后财报没更新。代价是兜底排程真跑过的日子准点会再跑一次。

未纳入：`dcf-prefill`（基本面按周、价格不要求当日）、`market-cycle`（每日两次增量采集，美股成分股宽度另有盘后排程）、`national-team`（每周）、`data-freshness`（按实际运行时刻推算，迟到不误报）。

**Hobby 计划限制**（[官方](https://vercel.com/docs/cron-jobs/usage-and-pricing)）：每个 cron 每天最多一次（更频繁的表达式会让部署失败）；只保证在指定的**那个小时内**触发（`0 8` 可能是 08:00–08:59 任一时刻），所以上表按「整小时窗口都可接受」选档、分钟一律写 0。Pro 计划精确到分钟。每项目 100 个 cron，实际排程见 `vercel.json`。Vercel 不重试失败的调用，也可能偶尔重复调用；cron 只在 Production 部署上运行。

**重复运行的处理**（GitHub `schedule` 保留为兜底，未删除）：

- 派发前查该工作流最近 10 次运行：已有排队／运行中的 → 跳过；其余工作流 30 分钟内已有成功运行 → 跳过（2026-12-24 前是 6 小时，盘中手动跑一次就会挡掉收盘后的准点更新）；`daily-analysis` 只看排队／运行中（一天两次核验，第二次不能因第一次成功跳过）。查询失败时照常派发（宁可重复不漏跑），响应里 `duplicateCheck` 写明原因。
- `daily-analysis-snapshot.yml`：幂等（只追加缺失日期、无变化不提交），迟到的兜底排程再跑一次也无害，还顺带回补。
- `spread-snapshot.yml`、`etf-technical.yml`：生成最新快照，无变化不提交；重复运行无害。
- `company-refresh.yml`：兜底排程改为与 Vercel 相同的 `0 22 * * 1-5`，并且 **schedule 事件下 20 小时内已有 `data(companies): 行情刷新` 提交就跳过**——否则迟到 6–10 小时的兜底会落在亚洲盘中。2026-12-01 起 `normalize-market-refresh.py` 会把常规收盘前的报价单独放进 `companyMarketSnapshot.json` 的 `live`，不覆盖收盘价；公司库、估值覆盖层与林奇只按收盘价更新。Vercel 未配置时兜底照常运行，盘中运行因此也不会把盘中价写成 close。手动全量刷新目录（无 `AUTO.txt`）仍保护不被覆盖。
- `company-refresh.yml` 的日期变量 `D` 由 `TZ=Asia/Yerevan` 改为 `TZ=America/New_York`：22:00 UTC 时埃里温已是次日 02:00，周五收盘会被记成周六的目录／快照日期，手动目录检查也会对错日子；纽约日期在 22:00 UTC 正好等于刚收盘的交易日（也是 A/H 股当天）。`AUTO.txt` 标记与 14 天清理逻辑不变。

**巡检**：`scripts/data-freshness-check.mjs` 从 `vercel.json` 读出这些 cron，报告多一列「Vercel Cron 派发 · 近 10 次延迟」（`workflow_dispatch` 运行配对到它之前 2 小时内的触发时刻；Hobby 下含小时内抖动）；准点派发的运行也算「排程已执行」；最近一个触发前 30 分钟到后 2 小时内没有任何运行时提示「Vercel Cron … 前后没有运行」。环境变量配好之前，这条提示会一直出现（只是提示，不开告警 issue）。

### 需要人工完成的一次性设置

1. **建 PAT**：GitHub → 右上头像 → Settings → Developer settings → Personal access tokens → **Fine-grained tokens** → Generate new token。
   - Token name：`businessweb-vercel-cron`；Expiration：自选（到期前记得轮换，过期后派发返回 401，Vercel 日志可见）。
   - Resource owner：`TurboSnails`；Repository access：**Only select repositories** → `TurboSnails/BusinessWeb`。
   - Repository permissions：**Actions: Read and write**（Metadata: Read-only 会自动带上）。**不需要 Contents** 或其他权限。
   - 生成后复制 `github_pat_…`。
2. **生成 CRON_SECRET**：`openssl rand -hex 32`（只含字母数字，粘贴时别带空格或换行）。
3. **配置 Vercel 环境变量（Production）**，二选一：
   - 网页：Vercel → 项目 business-web → **Settings → Environment Variables** → Add：Key `CRON_SECRET`、Value 上一步的随机串、Environment 只勾 **Production**，建议勾 Sensitive → Save；再加 `GITHUB_DISPATCH_TOKEN` = PAT，同样只勾 Production。
   - 命令行（已 `vercel link` 的仓库目录）：
     ```bash
     vercel env add CRON_SECRET production          # 粘贴随机串
     vercel env add GITHUB_DISPATCH_TOKEN production # 粘贴 PAT
     ```
4. **重新部署 Production**：环境变量只对之后的部署生效。推送含本改动的提交到 `main`，或 Vercel → Deployments → 最新 Production → ⋯ → Redeploy。
5. **验证**：
   - Vercel → 项目 → **Schedules → Cron Jobs**（旧界面为 Settings → Cron Jobs）应列出 9 个 `/api/market-data/cron-dispatch?workflow=…`（含 2026-12 新增的 `fx-rates.yml`）；对 `company-refresh.yml` 那条点 **Run**（盘中手动运行会取到盘中价，可以改选 `spread-snapshot.yml` 验证），再点 **View Logs**，应看到 200 和 `[cron-dispatch] … 已派发`，或 `跳过：…`。
   - GitHub → Actions → 对应工作流应出现一条 Event 为 **workflow_dispatch** 的运行（`gh run list --workflow spread-snapshot.yml --limit 3` 的 EVENT 列）。
   - 命令行自测：`curl -s -H "Authorization: Bearer $CRON_SECRET" "https://business-web-black.vercel.app/api/market-data/cron-dispatch?workflow=spread-snapshot.yml"`；不带头应返回 401。
   - 排错：401 = `CRON_SECRET` 不一致或部署早于设置（重新部署）；503 = 变量没配到 Production；502 + `HTTP 401/403/404` = PAT 过期、权限不足或没选中本仓库。

## 候选池每日提醒邮件（2026-11-14 新增）

**做什么**：每个工作日早上给本人发一封汇总邮件，列出候选池里**新出现**的事项：触及条件价（收盘价、行情日期、来源、条件价及其锚点来源）、到期复查、评级变化。措辞是「到了你设的价位，该复核一眼」，页脚「观察提醒，不是买卖指令；行情为收盘价，数据日期见各条」。没有新事项不发；每天最多一封；同一事项（价位提醒按「交易日 + 条件」，复查按检查日，评级按档位变化）只发一次。「进入买入区」「DCF 过期」依赖本机保存的 DCF，服务端看不到，只在站内显示。暂停（`snoozedUntil`）、关闭（`enabled`）、「已看过」（`lastSeenAt`）与站内同一口径。

**入口**：`vercel.json` 的 cron `/api/market-data/candidate-alerts-digest`，`0 23 * * 1-5`（UTC 23:00–23:59 = 北京周二至周六 07:00–07:59，排在 22:00 `company-refresh` 之后）。路由挂在 `api/market-data/[marketRoute].js`（不新增函数），代码 `server/candidate-alerts-digest.ts`；判断规则与站内共用 `src/features/candidates/alertRules.ts`、`priceAlert.ts`。数据：Supabase 候选池快照（与云同步同一张表，只读）＋站点自己的静态文件 `/data/dcf-auto.json`（自动 DCF 收盘价与日期）和 `/data/company-refs.json`（构建时由 `scripts/build-company-index.mjs` 生成：公司名称、研究评级、公司页价格锚点）。去重记录在 Supabase 表 `businessweb_candidate_alert_log`。

**环境变量（Vercel Production）**：`CRON_SECRET`（与派发共用）、`SUPABASE_URL`、`SUPABASE_SECRET_KEY`（与候选池云同步共用）、`GMAIL_USER`、`GMAIL_APP_PASSWORD`（Google 账号 → 安全性 → 两步验证 → 应用专用密码）、`ALERT_EMAIL_TO`。缺任一邮件变量时返回 503 并在 Vercel 日志打印缺哪个变量名；邮箱地址和密码不写进日志、响应或仓库。

**可选 Telegram 通道（择时观察邮件同步推送）**：Vercel 环境变量加 `TELEGRAM_BOT_TOKEN`（@BotFather 创建机器人）与 `TELEGRAM_CHAT_ID`（给机器人发一句话后访问 `https://api.telegram.org/bot<token>/getUpdates` 取 `chat.id`）。两者都配才发；只在邮件发送成功后附加推送，推送失败只记 warn，不影响邮件和去重。内容与邮件一致，同样不是买卖指令。

**一次性设置**：

1. Supabase SQL Editor 执行 `supabase/migrations/202611140001_candidate_alert_log.sql`（幂等）。没执行时函数退回「当日保护」：只发最新收盘日触发的价位提醒和刚到期的复查、不发评级变化，日志提示执行迁移。
2. 补齐上面的环境变量，重新部署 Production。

**试运行**（不发信、不写去重表，同样需要 `CRON_SECRET`）：

```bash
curl -s -H "Authorization: Bearer $CRON_SECRET" "https://business-web-black.vercel.app/api/market-data/candidate-alerts-digest?dryRun=1"
```

返回 `items`（每条的类别、文案、数据日期、去重键、是否新）、`subject`、`text`（邮件正文）、`sentLog`（`ok` / `missing` = 表未建 / `error`）、`mailConfigured`、`wouldSend`、`warnings`（行情文件读不到等）。去掉 `?dryRun=1` 即真实发送；同一天重复调用会返回 `skipped: "nothing-new"` 或 `"already-sent-today"`。Vercel → Schedules → Cron Jobs 里对这条点 Run 也可以。

**排错**：401 = `CRON_SECRET` 不一致；503 = 环境变量没配到 Production 或部署早于设置；502 + `Gmail 登录失败` = 应用专用密码错误或两步验证未开；502 + `读取候选池失败` = Supabase 配置或候选池迁移问题；`sentLog: "error"` 时为避免重复，本次不发。

**关闭**：删掉 `vercel.json` 里这条 cron 并部署；或临时删除 Production 的 `GMAIL_APP_PASSWORD`（函数返回 503，不发信）。重新开启按相反步骤。单测：`npx vitest run src/features/candidates/digest.test.ts`。

## 每周变化摘要（站内「本周变化」+ 周邮件，2026-11-14 新增）

**做什么**：把上一个完整自然周（北京时间周一至周日）与再前一周相比的**可复核事实**列出来，不含 AI、不做预测；每条写明数据日期与来源，没有变化时写「本周没有需要复核的变化」。规则只有一份：`src/features/weekly/weeklySummary.ts`（纯函数，站内与服务端共用，单测 `weeklySummary.test.ts`）。

| 一节 | 内容 | 数据来源 |
| --- | --- | --- |
| 候选池 | 评级档位变化；本周触及条件价；本周新写的决策记录；下周到期的复查 | 信号台账两期快照；候选池记录（本机 / 云端快照）；收盘价观测与「今日待处理」同源（`dcf-auto.json` 收盘价 + 公司页价格锚点），邮件另并入本周每日提醒已发过的 `price-hit` 记录 |
| 公司库 | 评级档位变化总数；新进 / 跌出「优先关注」「条件关注」各最多 8 家 | `public/data/signal-ledger-YYYY.json`（本周一期 vs 本周之前最近一期；跨年读两个文件） |
| 牛熊周期 | 各市场总体状态、趋势、风险闸门、估值区域的变化 | `public/data/market-cycle-report.json`（weekEnding 落在本周 / 上周的记录） |
| 宏观温度 | 宏观阶段变化（六项风险信号按 `stages.ts` 规则，取各周日及之前最近的观测） | `public/data/macro-us.json` 的 history / latest；两周末可用信号项不同时不比较 |
| 下周财报（背景） | 摘要周下一周有财报的公司，只限候选池或站内评级「条件关注 / 优先关注」；候选池在前，最多 12 家，其余写「另有 N 家」 | `public/data/earnings-calendar.json`；**不计入标题项数，也不决定是否发信**（只有财报、没有变化时照样 `no-changes` 不发） |

未纳入：`lynch.json` 只有当前分类没有历史，`dcf-auto.json` 不留历史，无法做周比较。

**站内**：候选池「我的候选」页签，「今日待处理」上方的折叠区「本周变化 · N 项」（`src/components/WeeklyChanges.tsx`）。只读站点静态 JSON 与本机候选池，不需要服务端；某个文件读不到时，那一部分不比较并写明。

**周邮件**：同一路由加参数 `/api/market-data/candidate-alerts-digest?weekly=1`（代码 `server/weekly-digest.ts`，挂在每日提醒的处理函数里，不新增函数），复用 `CRON_SECRET` 鉴权、Gmail 环境变量和去重表。`vercel.json` cron `0 0 * * 1`：UTC 周一 00:00–00:59 = 北京周一 08:00–08:59。每日提醒是 `0 23 * * 1-5`（北京周二至周六早上），所以周一早上只有周邮件，两者不会在同一天早上都发。没有变化时不发信（`skipped: "no-changes"`）。

**去重**：每周一封，去重键 `weekly|YYYY-Www`（ISO 周，如 `weekly|2026-W46`）写入现有表 `businessweb_candidate_alert_log`，`kind = 'digest'`。表的检查约束本来就允许 `digest`，**不需要新迁移**；每日提醒的键是 `digest|YYYY-MM-DD`，逐项键是 `price-hit|…` 等，前缀不同互不影响。先认领再发信，发信失败删除认领、下次再发；同一周重复调用或周中补跑返回 `skipped: "already-sent-this-week"`。表不存在时退回「本实例同周只发一次」并在日志提示执行迁移；表读取出错时不发。

**试运行**（不发信、不写去重表）：

```bash
curl -s -H "Authorization: Bearer $CRON_SECRET" "https://business-web-black.vercel.app/api/market-data/candidate-alerts-digest?weekly=1&dryRun=1"
```

返回 `week`（周编号与起止日）、`sections`（各节条数）、`summary`（全部条目，含日期、来源、链接）、`notes`（数据缺口）、`subject` / `text`、`alreadySent`、`wouldSend`、`sentLog`。

**关闭**：删掉 `vercel.json` 里 `?weekly=1` 那条 cron 并部署。单测：`npx vitest run src/features/weekly src/components/WeeklyChanges.test.tsx`。


## 同日补齐 ETF 择时记录

当最新快照仍有 `missing`，且三只基准共同交易日仍是该日，可在临时目录补抓缺失代码。日期使用待修复快照的交易日。

```sh
day=2026-12-16
work=$(mktemp -d)
cp "data-raw/etf-timing-shadow/$day.json" "$work/"
SHADOW_DIR="$work" PATCH_SHADOW_ASOF="$day" node scripts/research/etf-strategy-oos/shadow.mjs
```

脚本核对冻结名单、复权标记和择时状态，拒绝修改完整快照。只在临时副本中合并成功补取的记录。确认原有记录不变、补抓收盘价与独立来源一致后，才可用复核过的结果替换同日不完整快照，并运行 `node scripts/research/etf-strategy-oos/publish.mjs` 更新站内汇总。平行实验保持原样。

## 恒指市盈率历史降级

实时五年序列请求失败时，采集器会核对研究存档的校验和，再用恒指官方日报续接。至少需有 10 个重叠观测日，市盈率最大差异不能超过 0.1 倍，且必须存在更新的日报。若验证失败，保留失败状态。降级时说明中会标记存档日期和样本口径差别。

## ETF 择时观察邮件（2026-11-17 新增）

**做什么**：每个工作日收盘后记录「沪深300择时＋只认金叉」在冻结名单（76 只）上的状态；次日开盘前，如果出现新的买入/卖出信号或择时状态翻转，发一封观察邮件给本人。规则仍在验证（[TODO](TODO-投资工具优化.md) ①②），邮件写明不是买卖指令，也不推送盘中预估。

**链路**：Vercel cron `0 8 * * 1-5` → `cron-dispatch` → `etf-timing-shadow.yml` 运行 `scripts/research/etf-strategy-oos/shadow.mjs`（腾讯前复权日线；腾讯拦截时逐只回落东财前复权 `fqt=1`，解析在 `sources.mjs`）→ 写 `data-raw/etf-timing-shadow/<数据日期>.json` 并刷新 `public/data/etf-timing.json` → 提交后随站点部署。Vercel cron `0 23 * * 1-5`（北京周二至周六 07:00–07:59）调用 `/api/market-data/candidate-alerts-digest?timing=1`（代码 `server/timing-digest.ts`，判断与正文 `src/features/etf-timing/digest.ts`），复用 `CRON_SECRET`、Gmail 环境变量和去重表（`timing|<数据日期>`，kind `digest`，无需迁移）。

**什么时候不发**：没有新信号且择时没翻转（`skipped: "no-changes"`）；快照早于前一个工作日——节假日或采集失败（`skipped: "stale"`）；同一数据日期已发过。

**断更提醒**：快照之后连续漏掉 2 个以上工作日（单日失败或单日休市不提醒），同一个 cron 改发一封「影子运行已 N 个工作日没有更新」，去重键 `timing-stale|<快照日期>`，每次断更只提醒一次。长假休市也会触发一次，正文已说明可忽略。恢复后的第一封观察邮件会补列断更期间的信号（新信号按「上一份快照之后」判断）。

**数据来源**：每只 ETF 在快照里记 `src`（`tencent` / `em`），快照 `sources` 汇总基准（510300、510880、159915）与各来源只数。腾讯连续失败 5 次后，本轮剩余的先走东财。2026-11-17 本机对比 23 只两源都取到的 ETF：持仓、待执行、最近信号完全一致；择时比值只在 2022 年及以前的 35 天有边界分歧。新浪日线不复权（分红日跳空会造成假死叉），不作备用。

```sh
# 试运行：返回将要发出的标题与正文，不发信、不写去重表
curl -s -H "Authorization: Bearer $CRON_SECRET" "https://business-web-black.vercel.app/api/market-data/candidate-alerts-digest?timing=1&dryRun=1"
```

## 策略失效预警邮件

Vercel 每天 UTC 00 点时段（北京时间 08:00–08:59）调用 `/api/market-data/candidate-alerts-digest?strategy=1`。浏览器关闭时照常运行。仅发给站长配置的邮箱，静态镜像不重复调度。只读已发布的策略账本，不读取候选池、私人持仓、本机已读标记或页面自选基准。

- 构建时，`vite-plugins/strategyHealth.mjs` 从同一批数据生成仪表盘摘要和 `/data/strategy-health-alerts.json`。后者保留全部有效事件。快照达到 24 小时、来自未来、结构异常或全部来源待核时停止投递，先检查数据更新和 Vercel 发布。单项过期只暂停该项，缺数据不推断解除。
- 一次检查合并为一封邮件。未通知的当前预警按策略、原因和触发日去重。已通知的预警在账本明确追平或收复前高后才报解除，最多回看 14 个自然日。两次检查间已经自行解除、从未通知的事件仅留在站内复盘。再次触发独立计数。正式“前推不成立”按策略和研究分项独立提醒一次。无变化时静默。
- 复用候选池提醒的 `CRON_SECRET`、`SUPABASE_URL`、`SUPABASE_SECRET_KEY`、`GMAIL_USER`、`GMAIL_APP_PASSWORD` 和 `ALERT_EMAIL_TO`。去重表为 `businessweb_candidate_alert_log`，使用 `strategy|` 前缀和 `digest` 类型，无需新增表。去重失败时停发。邮件明确失败后释放本次认领，下次检查重试。若进程中断、投递结果不确定或释放失败，先核对 Gmail 已发送和对应记录，避免重复投递。
- 单独停用时设置 `STRATEGY_ALERTS_DISABLED=1` 并重新部署。若还需要 Telegram，设置 `STRATEGY_ALERTS_TELEGRAM=1`、`TELEGRAM_BOT_TOKEN`、`TELEGRAM_CHAT_ID` 并重新部署。只在邮件成功后附送，长消息截断，失败只记警告。所有变量仅放在服务端。

部署后用以下命令预览。鉴权和去重查询照常执行，预览不写库、不发送。无新事件时不会返回邮件正文。不要同时传入其他邮件模式。

```sh
curl -fsS -H "Authorization: Bearer $CRON_SECRET" "https://business-web-black.vercel.app/api/market-data/candidate-alerts-digest?strategy=1&dryRun=1"
```

## 财报前瞻 earnings-calendar.json（2026-11-14 新增）

**做什么**：`/earnings` 页（`src/pages/Earnings.tsx`）、公司页「下次财报」徽章、候选池「财报临近」（未来 14 天）和每周摘要「下周财报」共用的数据。收**公司库内**的公司，外加公司库外、Yahoo 财报日历里市值 ≥ 500 亿美元的美股（2026-12-03 起，当天先用 100 亿、同日按用户要求提到 500 亿以免小公司刷屏；5 字母以 F / Y 结尾的场外外国股代码不收，如 XIACY 与港股小米重复；条目带 `inLibrary: false`，名称为 Yahoo 英文名，没有站内研究，页面标「库外」并可用「只看公司库」筛掉；按市值最多 120 家做逐只采集，其余只有日历行的 EPS 预期 / 实际。起因：12-02 的 SNOW 不在任何指数里，被过滤掉）。Yahoo 财报日历常在公布当天漏掉刚公布的公司（12-03 TD、CM 盘前公布后从日历消失）：上一份文件里有、这次日历里没有的美股条目，若逐只数据（历史记录或 calendarEvents）的财报日在 ±3 天内就保留原日期，否则丢弃（视为改期）。美股没有交易所发布的官方财报日历（日期由公司自行公告；SEC 8-K Item 2.02 只在公布后出现），所以美股日期仍以 Yahoo 为准。窗口为**今天 −14 天到 +42 天**；只整理事实（日期、时段、是否确认、一致预期、历史超预期、已公布结果）与站内研究摘要，不做预测。

**生成**：`node scripts/earnings-calendar.mjs`（约 12 分钟；需要 `uv`，yfinance 固定 `1.8.0`，由 `scripts/earnings-calendar-yf.py` 采集，可用 `EARNINGS_YF_CMD` 覆盖命令）。`--refresh-research` 只按当前公司库离线重建各条目的研究摘要（评级、情景带、验证事项），不重新抓取。单测：`node --test scripts/earnings-calendar.test.mjs`（fixtures 在 `scripts/fixtures/earnings/`）。

**节奏**：工作流 `.github/workflows/earnings-calendar.yml`，同步提交日历与 `public/data/earnings-track.json`（`data(earnings): …`）。准点触发是 Vercel Cron 每天 **23:00 UTC**（北京 07:00，美股盘后财报已公布、A 股 / 港股开盘前）经 `cron-dispatch` 调 `workflow_dispatch`；GitHub schedule **23:40 UTC** 只作兜底，20 小时内已有 `data(earnings)` 提交就跳过（`cron-dispatch` 见到 30 分钟内由 `workflow_dispatch` 成功跑完的运行也不再派发；兜底排程的运行不算，见「Vercel Cron 准点触发」的 `ignoreScheduledRuns`）。数据新鲜度检查 `scripts/data-freshness-check.mjs` 的 `earnings.*` 按 `sources.yahoo / hkex / cnAppoint` 的 `fetchedAt` 日期判断，超过 3 个自然日算过期。

| 源（`sources` 键） | 提供什么 |
| --- | --- |
| Yahoo Finance（`yahoo`，yfinance） | 美股（标普 / 纳指 100 / ADR）与港股财报日、盘前 / 盘后（BMO / AMC）、是否确认、EPS 与营收一致预期、近 4 季超预期幅度、季度营收 |
| 港交所披露易董事会会议通告（`hkex`） | 港股官方董事会会议日期；与 Yahoo 冲突时**优先用港交所** |
| 东方财富（`cnAppoint` 预约披露、`cnForecast` 业绩预告、`cnExpress` 业绩快报、`cnReport` 业绩报表、`cnConsensus` 机构盈利预测） | A 股预约披露日与变更、业绩预告 / 快报 / 报表；盈利预测只有年度口径，**没有 A 股季度一致预期** |

**失败与空表**：每个源独立；某源失败时保留上次文件里该源的条目和**原来的日期**（条目标 `carried`，`sources[id].ok = false`、`fetchedAt` 保持上次成功时间，连续失败会在新鲜度检查里变成过期）。A 股非披露季（如 11–12 月）预约披露表为空属正常，不是故障。

**持仓公司的窗口外披露（`disclosed`，2026-12-22）**：窗口只到今天前 14 天，披露更早、下次财报又在 42 天之外的公司，以及披露后才入库的公司，在日历条目和财报追踪里都没有记录，公司页只能写「最近财报日未知」（GOOG、GOOGL、NTRA、CBRS）。每天采集时按 `ownerAllocation.json` 的持仓名单（同一发行人的另一类股份一起算）取 Yahoo 历史里最近一次有实际值的披露日，单独写进 `disclosed`；日历或追踪已有同样新的记录时不重复，取数失败时沿用上次且日期不倒退。只存日期，只供公司页和公司库判断研究是否早于财报，不进 `items` 与 `earnings-track.json`，所以不会出现在财报日程、每日决策页或预期对比里。换仓后想立刻补：`node scripts/earnings-calendar.mjs --refresh-disclosed`（只改这一段，不到一分钟）。

**全部入库公司的最近业绩公布日（`officialReports`，2026-12-24）**：`{ hk, cn, us }`，每个是 `代码 → 日期`，只用来判断研究是不是写在最近一次财报以前，不进 `items` 和 `earnings-track.json`。港股取披露易「业绩公告」三个分类（全市场一次查完，平时看最近 35 天，第一次补 210 天；取不全就报错，不用半截名单）；A 股取东方财富预约披露表里最近两个报告期的实际披露日；美股只补日历和追踪都不知道、或知道的那次已过 100 天的公司，取证监会 8-K 第 2.02 项，对准最近一份 10-Q / 10-K，避开每月经营数据。外国公司交 6-K、没有分项，仍写「日期未知」。三个源各自独立，失败沿用上次，日期不倒退。`--refresh-disclosed` 也会更新这一段。代码：`scripts/lib/hkex-results.mjs`、`scripts/lib/sec-results.mjs`；测试：`scripts/official-reports.test.mjs`。

### 财报预期存档 earnings-track.json

日历采集完成后运行 `node scripts/earnings-track.mjs` 追加记录，再运行 `node scripts/verify-earnings-track.mjs`。校验需要完整 Git 历史和 Node 24，逐条对照原始日历与上一版存档。采集或核验失败时不提交这批改动。

事件按市场、证券代码和披露日匹配。预期必须在披露日之前的日历版本出现，观察日按北京时间核对。排除沿用条目、披露日当天新收的预测、实际结果自带的估计值和历史回列。连续未变的预期只存首尾，已观察到的变化和首次有效结果保持不变。改期记录分开保留，不跨日补配。EPS 按同币种比较，营收还要求有明确且相同的报告期末。披露日相同不能证明调整后利润、普通股和 ADS 的口径相同。

需要独立重建时，执行 `node scripts/earnings-track.mjs --backfill --out /tmp/earnings-replay.json`，输出路径应为新文件。再用 `node scripts/verify-earnings-track.mjs /tmp/earnings-replay.json` 和 `cmp /tmp/earnings-replay.json public/data/earnings-track.json` 检查。出现差异时先查财期、币种和改期记录，保留原存档。

## 一次更新如何验收与留痕

1. 从 CSV 选本轮条目，记录执行日期、操作者、数据源和计划覆盖范围；保留本轮开始前的原始证据或 Git 版本。
2. 先获取真实新输入，检查报价时间、报告期、披露日、币种、单位、复权、普通股／ADS、股本及合并／归母口径。没有新数据写“源无新披露”或“采集失败”，不算已完成刷新。
3. 按依赖顺序重算并同步：**源／输入 → 结构化索引与 JSON → 手工详情覆盖层 → 情景和赔率 → 报告网页／导出／统计元数据**。`loadCompanies` 的覆盖顺序见 [companyCore.ts](../src/data/companyCore.ts)，未来趋势实际消费见 [FutureTrends.tsx](../src/pages/FutureTrends.tsx)。
4. 对比更新前后字段和缺失数量；抽查最终页面、来源链接及研究结论。按修改范围运行已有检查，不因为只是例行取数而机械扩大测试范围。
5. 在 CSV 更新状态、`last_checked`、`next_review`；新增日期报告，附变更文件、源日期、采集失败项及验证结果。发布另按项目流程处理，未部署不能记录为线上已更新。

建议留痕模板：

```text
执行日期 / 操作者：
台账 ID / 覆盖对象：
原数据日期 → 新数据日期（价格、财报、披露日分别填写）：
源 / 原始证据位置：
派生字段与页面同步情况：
缺失 / 失败 / 仍待披露：
验证结果 / 提交或发布版本：
下次检查日：
```

现有 [书稿数字核对表](../public/first-book/数字核对表.md) 也规定行情随用随算、财务披露后复核、规则定期核对、教学假设无需例行更新，可与本台账配合。

## 本轮新增可复用工具

日期参数表示本轮存档目录；每一项内部仍保留真实报价日／观测期／披露日，不能用目录日期替代。

```bash
# 先生成当轮公司范围与证券列表，再采集；把日期换成实际执行日。
node scripts/collect-market-refresh.mjs universe YYYY-MM-DD
node scripts/collect-market-refresh.mjs macro YYYY-MM-DD
node scripts/collect-market-refresh.mjs indexes YYYY-MM-DD
node scripts/collect-market-refresh.mjs yahoo-quotes YYYY-MM-DD

# 用具备mcp/yfinance依赖的Python环境运行；共享启动器位于../.agents/mcp。
uvx --python 3.12 --from yfinance-mcp-server==1.0.4 python scripts/collect-market-mcp.py --date YYYY-MM-DD --mode probe
uvx --python 3.12 --from yfinance-mcp-server==1.0.4 python scripts/collect-market-mcp.py --date YYYY-MM-DD --mode retry-core
uvx --python 3.12 --from yfinance-mcp-server==1.0.4 python scripts/collect-market-mcp.py --date YYYY-MM-DD --mode collect
uvx --python 3.12 --from yfinance-mcp-server==1.0.4 python scripts/collect-market-mcp.py --date YYYY-MM-DD --mode quotes
uvx --python 3.12 --from yfinance-mcp-server==1.0.4 python scripts/collect-market-mcp.py --date YYYY-MM-DD --mode ak-financial
uvx --python 3.12 --from yfinance-mcp-server==1.0.4 python scripts/collect-market-mcp.py --date YYYY-MM-DD --mode quotes-etf

# 有限流时先冷却，再低频补采失败的完整公司资料。
uvx --python 3.12 --from yfinance-mcp-server==1.0.4 python scripts/collect-market-mcp.py --date YYYY-MM-DD --mode retry-info

# 检查原始证据后应用。生成companyMarketSnapshot并在最终覆盖层生效。
python3 scripts/normalize-market-refresh.py --date YYYY-MM-DD --dry-run
python3 scripts/normalize-market-refresh.py --date YYYY-MM-DD
node scripts/collect-market-refresh.mjs apply-companies YYYY-MM-DD
node scripts/collect-market-refresh.mjs universe-after YYYY-MM-DD
```

2026-10-20 刷新经验：`../.agents/mcp` 启动器目前缺失，`probe/collect/retry-*` 无法运行；`quotes`、`quotes-etf` 不依赖启动器，可单独运行。uvx 下载的 Python 没有系统根证书，腾讯行情会全部报 `CERTIFICATE_VERIFY_FAILED`、返回 0 条，需要先设置 `SSL_CERT_FILE=$(uvx --python 3.12 --from yfinance-mcp-server==1.0.4 python -c "import certifi;print(certifi.where())")`。刷新后 `adrResearch／hkResearch／solidState` 测试里锁定的价格锚点日期与样例价格需同步改为本轮值。

2026-10-23 刷新经验：`../.agents/mcp` 启动器已存在，`probe／quotes／quotes-etf` 三种模式全部可运行（本轮探针两服务 initialize／list_tools／call_tool 均成功，quotes 1824/1824、quotes-etf 55/55）；本机实测 uvx 环境不设 `SSL_CERT_FILE` 也能取到腾讯行情，该变量只作为兜底而非必需。`universe` 提取时 `public/data/company-valuations/*.json` 的网络请求被本地 fetch 桩拦下并只记警告，不影响公司范围（1540 条）与后续应用，但估值覆盖层 JSON 的内置价格不会因此刷新（见台账 VALUATION-01）。手动全量刷新的目录**不要**留 `AUTO.txt`：留了会被远端 bot 当成自动目录继续覆盖当天数据。`npm run daily-analysis:backfill` 在无缺口时新增 0 条（`added: []`），不代表回补失效。

MCP入口会实际initialize／list_tools／call_tool，不直接冒充MCP调用。当前注册配置有迁移前旧绝对路径，本轮使用工作区父目录中已存在的启动器，未改外部配置。独立迁移项目时需要一并配置可用启动器和其依赖；缺失时先修正环境，不把空返回当数据。

`normalize-market-refresh.py`只应用已保留的有效输入：行情不能倒退，旧北交所代码占位报价不能成为现价，空报表不能覆盖原件。旧研究／模型日期独立保留，已撤回的PEP盈利模型不会因新价格恢复赔率。它不会代替公司一手取证、完整估值、私人记录同步或PDF重新出版，也没有新增定时任务。

## 估值初稿覆盖层与信号台账

**港股 / ADR 估值初稿覆盖层（2026-10-20）**：10-07 事实复核撤回了未经验证的估值，评级几乎全为「观察」。覆盖层在事实复核之上补估值初稿与评级分档，合并顺序在 `src/data/companyDetails.ts`：港股 `extra → manual → hk → hkValuation`，ADR `extra → manual → adr → sofi → adrValuation`（SOFI 保留完整研究，不在覆盖层内）。

```bash
python3 scripts/review-hk-valuation-2026-10-20.py    # → src/data/details/hkValuation.ts、public/research/hk-valuation-2026-10-20/
python3 scripts/review-adr-valuation-2026-10-20.py   # → src/data/details/adrValuation.ts、public/research/adr-valuation-2026-10-20/
npx vitest run src/data                              # hkValuation／adrValuation 逐家重算 ratio 与评级
```

- 脚本可复现：连续运行两次输出字节一致；价格取 `companyMarketSnapshot.json`，盈利来自 10-07 的 `input.json`／`models.json` 与 Yahoo 快照（供应商口径，非公司指引）。倍数是行业类别研究假设，未校准历史分位；概率不赋值。
- 评级沿用 A 股 `review-cn-itucd-2026-10-07.py` 的规则：单一估值方法最高「条件关注」；ratio>8、周期行业、经营现金流为负封顶「观察」；「回避」只给 10-07 复核为「等待证据」的公司，供应商 EPS 为负而原件复核为观察者保持观察并标待核读。
- 刷新价格后**不会**自动重算覆盖层：价格进入情景价的 ratio，需要重新运行脚本并提交；`companyMarketSnapshot.json` 更新后若只改价格不重跑，页面显示的「相对现价」会与现价脱节。
- 独立审查与返工记录见 `.dev-team/runs/hk-adr-valuation/`（`reports/review.md`）。审查留下、尚未处理的项：ADR 封顶原因统计写法有重复计数隐患（不影响评级）。

**已知限制：评级对价格有阈值跳变**（2026-10-20 差距分析，`.dev-team/runs/hk-adr-valuation/reports/framework-gap.md`）。盈利冻结、价格每天变，评级由「ratio 阶梯 + ratio>8／悲观价失效封顶」决定，封顶是分段跳变的：把全部价格上下波动 5% 做模拟，港股 17/127（13.4%）、ADR 6/66（9.1%）会变档，且方向可能反直觉（价格上涨反而升到条件关注、下跌反而降档）。这是价格贴近悲观价时 ratio 飙升触发封顶造成的阈值噪声，不是基本面信号。含义：信号台账里评级的变化有一部分是噪声；今日待办的「评级变化」只比较你写过决策记录的公司，范围小。**不要据此改规则**：模拟是上限情形，真实每日波动多数小于 5%，且无回测前不宜引入缓冲带。

观察期做法：每日重算会让 `src/data/details/hkValuation.ts`／`adrValuation.ts` 的 `rt:` 行逐日提交，git 历史就是真实翻转记录。积累约两周后量化真实频率：

```bash
# 近 N 次提交中，每家公司评级改变了几次（港股；ADR 把文件名换成 adrValuation.ts、前缀换成 @adr:）
python3 - <<'PY'
import subprocess, re, collections
f = 'src/data/details/hkValuation.ts'
shas = subprocess.check_output(['git', 'log', '--format=%h', '-30', '--', f]).decode().split()[::-1]
prev, flips = {}, collections.Counter()
for sha in shas:
    t = subprocess.check_output(['git', 'show', f'{sha}:{f}']).decode()
    cur = {m.group(1): m.group(2) for m in re.finditer(r'^@hk:(\S+)\nrt: (.+)$', t, re.M)}
    for k, v in cur.items():
        if prev.get(k) not in (None, v): flips[k] += 1
    prev = cur
print(len(shas), '期；有翻转的公司', len(flips), '；翻转≥2 次的', sum(1 for n in flips.values() if n >= 2))
PY
```

注意：2026-10-20 当天的几次提交是手动改方法（倍数映射、金融股股息率法等）造成的变档，不是价格波动，统计时应从每日自动刷新开始的提交算起，否则会把方法改动误当作价格噪声。

若多数翻转来自少数几家贴近阈值的公司，再考虑对这几类（ratio>8、悲观价≥现价）加「连续确认」缓冲；先做回测再改规则，不要凭模拟直接改。

**信号台账**：`scripts/signal-ledger.mjs` 在工作日行情刷新后（`company-refresh.yml` 的 `Record signal ledger` 步骤）写入 `public/data/signal-ledger-YYYY.json`，每周保留一期：当时的研究评级、价格、自动 DCF 与机会雷达信号。机会雷达页「信号复盘」在积累满 28 天后按市场比较各信号组的事后收益；只看价格变动，不含分红与汇率，样本少于 5 家的组不下结论。手动补一期：`node scripts/signal-ledger.mjs YYYY-MM-DD`（同一周以后写入的覆盖先前的）。台账行的最后一列是雷达信号，含义随雷达规则版本变化，版本记在台账顶层的 `radarRule`（快照日期 → 版本，没有记录的快照按第 1 版）：第 1 版为加分信号数 0–2，第 2 版为所在主线（1 价值回归、2 快速增长），−1 都表示不在雷达。复盘按起始快照的版本拆分组，两版不混比。

**机会雷达（`/radar`，规则第 2 版，2026-11-14 起）**：`src/features/dcf/radar.ts` 的 `buildRadar` 在浏览器里用 `public/data/dcf-prefill.json`（价格、自动 DCF、近 5 年 FCF 收益率分位 `fyh`）与 `public/data/lynch.json`（林奇类型、增速、PE、盈利位置、护城河六项检查）现算，不另存数据文件；范围是预填库（沪深300、恒指、恒生科技、纳指100、研究公司）。方法按《正念投资》第19—24章：先分类，再按类型检查。
- 价值回归线（第20章，稳健型/缓慢增长型）：必要条件依次为非强周期（`cyclical` 布尔优先，否则看「行业属强周期」「所属行业有周期属性」标记）、盈利位置不是「盈利高位/盈利下行」、利润未大起大落、护城河检查「盈利持续」通过（三个 TTM 窗口利润全正、未萎缩、回撤 ≤30%）、自动 DCF 可用且可信度不为低、现价 ≤ 买入参考价。计分：FCF 收益率高于近 5 年 60% 的月份 +1。
- 快速增长线（第21章，快速增长型）：近一年与两年年化增速都有且有效增速 ≥20%、营收 ≥10%（与 `scripts/lib/lynch-classify.mjs` 同门槛），非金融业、非强周期、近一年未「明显放缓」，PE ≤ (1+g)³ ÷ 1.10³ × 15（第21章 21.7 压力算式：增速维持 3 年、PE 回到 15 倍时年化仍有 10%；g 按 50% 封顶）。计分：营收增速 ≥ 有效增速一半 +1、有效增速 ≤50% +1（>80% 标低基数待核）、股本 5 季变动 >25% −1。
- 巴菲特加减分（两条线都有）：宽护城河迹象 +1、窄 +0.5；财务稳健通过 +0.5、未通过 −1。能力圈因人而异，书和站内没有统一行业清单，雷达不评。同分按数据可信度（DCF 可信度高 / 增速按新财报重算）再按价格余量排序。
- 周期型、困境反转型、资产型与未分类不进主线，页面折叠列出数量与原因；周期型中「盈利低位」的公司列为选读观察、不排名。
- 门槛改动要同时改 `RADAR_RULES`、`radar.test.ts` 与页面说明；规则含义变了要升 `RADAR_VERSION`，信号台账靠它区分历史快照。

## 方法复盘：评级复盘与趋势规则回测（2026-11-14 新增）

两份输出都由每周工作流 `rating-review.yml`（Weekly method review）生成：周六 UTC 09:30 运行、周日同一时间兜底，并发组 `market-data-publish`（与行情、周期工作流串行），只提交 `public/data/rating-review.json` 与 `public/data/market-cycle-backtest.json`，有变化才触发 Pages 部署。两个脚本只由输入决定、不读当前时间，输入没变就不会产生提交。数据新鲜度巡检把信号台账最新一期、评级复盘 `asOf`、回测最后完整周都按周度（>10 天）检查，评级复盘落后于台账时提示。

| 输出 | 入口 | 输入 | 页面 |
| --- | --- | --- | --- |
| 评级复盘 | `node scripts/rating-review.mjs [--out FILE]`；单测 `node --test scripts/rating-review.test.mjs` | 全部 `signal-ledger-YYYY.json` + `market-cycle.json` 指数周K | 公司研究 → 研究方法 →「评级复盘」 |
| 趋势规则回测 | `node scripts/cycle-backtest.mjs [--in FILE] [--out FILE]`；单测 `node --test scripts/cycle-backtest.test.mjs` | `market-cycle.json` 周K（复用 `engine.ts` 的 `completedBars`／`technicalSeries`／`trendBroken`） | 监控 → 牛熊周期 →「规则回测」 |

**评级复盘口径**：以每期快照的起点评级（优先关注／条件关注／观察／回避；未估值不参与）分组，取约 1／2／4／13／26 周后的那一期快照（相差 ≤3 天）算个股涨跌，减去同市场指数同期涨跌（A 股沪深300、港股恒指、美股含 ADR 对标普500，指数取快照所在周的周收盘）得超额收益；统计均值、中位数、超额均值／中位数、胜率（超额>0 占比）、样本数与起始期数，以及档位差（高档超额均值 − 低档）。可比样本 <30 标「样本不足」不给数值；持有期未走完标「待积累」；样本够但起始期 <8 标「早期读数」（同一周几百只股票受同一风格影响，不是独立样本）。只看价格，不含分红与汇率；起始期重叠会放大表面样本量。选 Node 而非 Python + alphalens：评级是 4 档分类、周频快照，alphalens 的分位分组与日频远期收益用不上，统计只需几十行纯函数，且不引入新依赖。台账自 2026-10-23 起记录，至少数月后才可能说明问题；评级是观察状态，不是交易信号。

**趋势规则回测口径**：规则 = 连续两根完整周K收于20周线下 → 趋势防守，任一周收回即解除；从第 52 根完整周K起给信号（与面板门槛一致），月 RSI／MACD 不影响防守、回测不用。主口径信号周六确认、下一周收盘成交（滞后一周）；敏感性为周一开盘成交（用信号周收盘近似）。防守期持现金按 0% 计，不加杠杆、不做空；切换成本 0／0.1%／0.3% 每次。统计年化、最大回撤、波动（周收益 ×√52）、空仓时间、切换次数、打脸（买回价不低于卖出价）、短防守（≤4 周），以及进入防守后 4／13／26 周的指数涨跌分布与样本内全部周对照。局限：样本内、单一规则（另五维与组合状态未回测）、指数不可直接投资、价格指数不含分红、样本期仅约 6–15 年。

2026-11-14 首次结果（数据至 2026-11-13，0 成本、滞后一周；以 JSON 为准，每周会随新数据变化）：五个指数的防守变体最大回撤都更小（沪深300 −46%→−40%、恒指 −55%→−46%、恒科 −58%→−27%、标普500 −32%→−25%、纳指100 −35%→−31%）；年化收益只有恒生科技（样本期整体下跌，−10.3%→−1.9%）高于买入持有，沪深300 基本持平（3.1%→3.0%），恒指（1.3%→0.6%）、标普500（12.7%→6.5%）、纳指100（18.0%→13.1%）落后，计入每次 0.1% 成本后再降。打脸比例高（沪深300 19/31、恒指 22/38、美股 11/12 与 10/11）；进入防守后 4／13／26 周的指数涨跌分布与样本内全部周差别不大，美股甚至更好（防守后常是反弹）。结论：这条规则在样本内主要是「用收益换回撤」，在长期上涨的美股代价明显，不能当作择时增益的证据；它适合作为复核风险预算的提示，而不是自动减仓指令。

## 电脑粗算的便宜价 src/data/roughPrice.json（2026-12-25 新增）

公司库里一千多家还没按最新财报细看，用同一把尺子先量一遍：最近十二个月每股盈利 × 它自己 2022–2025 年底的市盈率，再按「坏年份」打折，得出大概多少钱才算便宜。

- 用在哪：公司页的一句话结论（`src/data/plainLead.ts`）、机会雷达最下面「看着离便宜最近的」（`company-refs.json` 的 `x` 字段）。细看过的公司不用它；12 月 17–23 日看过、只有三档价的四十来家（`research/coverage-2026-12-17`、`research/cn-valuation-2026-12-*`）由 `src/data/recentReview.ts` 用它们自己的三档价说话。
- 口径：A 股用去掉一次性的主业利润、年底总市值；美股用财报账面摊薄每股盈利、Yahoo 月线年底价（只按拆股复权）；港股用东财 F10 的基本每股盈利（东财统一折成人民币，页面币种栏写「港元」是错的），按当年年底汇率和港元股价比。SEC 接口缺最近几季的美股（一份财报合并报好几家的电力公司等）改用东财 F10，和 SEC 口径对过 25 家，几乎一样。
- 不算的：房东类公司（REIT）、港股地产商（账面利润混着楼价重估）、亏损、利润突然翻番、利润塌掉（不到前三年平均的四成，或不到前五年中间值的一半）、往年倍数不够三年的，页面写明原因。外国公司（ADR）不给便宜价：只有 11 家能对照，误差中位 23%、只有一半在三成内，不够准；`--market adr` 只存每股盈利 `e`。
- 准不准（2026-12-25 拿细看过的对过）：A 股 97 家、美股 105 家、港股 52 家，一半误差在两成内，七到八成在三成内；没有明显偏高或偏低。挑出来「看着最便宜」的，细看后多半没那么便宜（一次性的钱、利润正在掉），所以只当筛子，不当买点。
- 更新：每季财报出齐后手动跑一次（A 股 5 月初、9 月初、11 月初；美股 2、5、8、11 月中；港股 4 月初、9 月初），约 40 分钟。先改脚本顶部的 `CN_LATEST`、`CN_PRIOR`；跨年后再改 `YEARS`、`FINANCE_YEARS`、`YEAR_END`。

  ```bash
  SEC_USER_AGENT="<客户端名 联系方式>" node scripts/build-rough-price.mjs --cache /tmp/rough-price-cache
  node scripts/build-company-index.mjs
  ```

  `--market cn|us|hk|adr` 只更新一边；中断后带同一个 `--cache` 目录重跑会接着来，换季时要换新目录。
- `e` 字段：最近十二个月每股盈利，已折成报价币种。公司页「股价约是过去一年利润的几倍」先用它算（`pastYearPeOf`），没有才用雅虎的市盈率；亏损的不写倍数。
- 核对雅虎市盈率：`normalize-market-refresh.py` 的 `trusted_pe` 拿外国公司的雅虎市盈率和按财报 `e` 算的比，差到 0.6–1.6 倍以外就置空（雅虎常把当地货币的盈利和美元股价相除）。2026-12-25 查出富途（写 26.6 倍，实际约 9 倍）、华住（写 35.4 倍，实际约 21 倍）两家。
- 粗算以后又送股、拆股的，页面按 `companySplits.json` 自动折算；用到的财报超过二百天就自动停用。

## 下次盘点的可复用任务

> 按 `docs/data-maintenance.md` 和 `docs/data-maintenance.csv` 做本轮数据新鲜度盘点。以当天 Asia/Yerevan 日期和各市场实际交易日为基准，逐字段检查数据日期，不用生成日替代。先输出超期、待刷新、缺失、等待披露及历史归档清单，保存新的日期报告和公司价格明细；若本轮同时授权更新，再按台账入口取新输入、更新派生结果并验收。旧原件、回测和书籍案例保留。无法访问的私有／远端数据单列，不能声称已经全部检查。

> 2026-10-23 轮次的延续项：一是 `gh` 登录后核查 `company-refresh.yml` 自 10-21 起的运行日志，确认行情步骤停滞的根因（采集失败或验证失败），必要时补 `SSL_CERT_FILE` 后重跑；二是核对 `public/data/company-valuations/*.json` 的内置价格与 `comparison` 是否已随行情重算（台账 VALUATION-01）；三是国家队 ETF 持有人报告期源恢复后补采。

## 深交所数据本机刷新（2026-11-14）

深交所（szse.cn）拒绝境外机房 IP，GitHub Actions 取不到两市融资占比（cn-funding）、A 股 52 周成交额基准（cn-turnover）、沪深融资买入额（margin）与深市 ETF 份额（szse-etf）的深市部分；本机家用网络可以。margin / szse-etf 于 2026-12-06 加入本机刷新（巡检发现云端分别停在 11-26 / 11-30）；同日修正 margin：上交所比深交所早一天公布时（如周五数据），退到两所都已公布的最近一日，不再整项失败。另：腾讯日 K 在本机偶发 WAF 501，交易日历已加雅虎日线兜底（仍做沪深双日历交叉核验）。

2026-12-21 起同一脚本补跑 `scripts/silver-physical.mjs`（白银实物市场）：东财白银T+D（`secid=118.AGTD`）对 GitHub 运行器连不上（4 个 push2his 备用域名都 `UND_ERR_SOCKET`），云端 `macro-snapshot` 只能更新期货隐含租赁利率、上海溢价保留旧值并标 partial；本机补跑后两部分一起更新。脚本只覆盖最近 10 个交易日、旧行永不删除，本机与云端交替写不会丢历史。

- 采集：`node scripts/market-cycle-local-szse.mjs`（只跑上述四个源，合并进 `market-cycle-auto.json` 并重算周报）；同一任务另跑 `node scripts/ths-etf.mjs`（同花顺 ETF 资金的深交所份额）与 `node scripts/us-analyst-ratings.mjs`（Yahoo 对云端 IP 返回空评级历史），三类数据各自提交，任一失败不影响其他。
- 定时：`scripts/szse-local-refresh.sh` 复制为 `~/.businessweb-szse/run.sh`，由 launchd `~/Library/LaunchAgents/com.businessweb.szse-refresh.plist` 在工作日本地 14:30（UTC+4，即北京 18:30）运行；独立仓库副本 `~/.businessweb-szse/repo`，从 origin/main 创建临时工作树，四个任务按各自的文件清单独立提交；日志 `~/Library/Logs/businessweb-szse.log`。电脑睡眠错过时唤醒后补跑；北京时间周末自动跳过（`SZSE_FORCE=1` 可强制）。2026-12-21 起 run.sh 每次对齐 origin/main 后与仓库里的 `scripts/szse-local-refresh.sh` 比对，有差异就覆盖自身再重跑一次（此前旧副本不随仓库更新：12-06 加的同花顺、美股评级本机补跑一直没生效）。启用这一机制需要在那台机器上手动复制一次：`cp ~/.businessweb-szse/repo/scripts/szse-local-refresh.sh ~/.businessweb-szse/run.sh`。
- 用 `bash scripts/szse-local-refresh.sh --status` 只读查看本机最近一次退出时间与逐源状态。脚本更新后首次执行才有记录。`last-run` 覆盖准备阶段失败，`status.json` 只在进入采集阶段后更新，应核对两者时间。两份文件都在独立副本的上一级，不随网站公开。
- 单个任务失败或降级时重试一次。成功的任务仍会发布。降级时只提交采集器已验证并正常退出的结果，失败时保留原数据。连续两次异常在日志标出，`failures` 在恢复后归零。退出码 2 表示至少一项未完全恢复，1 表示准备或发布失败，0 表示正常或周末跳过。推送冲突不覆盖远端。

- 手动触发：`launchctl kickstart gui/$(id -u)/com.businessweb.szse-refresh`
- 卸载：`launchctl bootout gui/$(id -u)/com.businessweb.szse-refresh && rm ~/Library/LaunchAgents/com.businessweb.szse-refresh.plist && rm -rf ~/.businessweb-szse`
- 两融数据 T+1 早上公布，周五数据下周一才有；成交额基准只认已完整结束的一周（周日之后）。
- 2026-12-24 起，沪深融资买入额（margin）连不上交易所官网时改用东财分交易所报表 `RPTA_RZRQ_LSDB`，云端也能更新；只在网络失败时启用，上交所官方值拿得到就必须对得上，否则报缺。融资占比、成交额基准和深市 ETF 份额没有同口径备用源，仍只靠本机。


## Cboe Put/Call（2026-11-17 新增）

- 页面：`/monitor?tab=us` 与温度总览的「杠杆与资金」。指标是 Cboe 全产品期权成交量 **Put÷Call**，不是账户盈亏比、持仓比或独立交易信号；只作背景，不打阶段分。
- 来源：2006-11 至 2019-10 使用官方 `totalpc.csv`；2019-10 起由官方每日统计页 `?dt=YYYY-MM-DD` 取每月最后可得交易日，属于月度抽样而非月均。最新日值与全产品 Call/Put 成交量交叉核对。
- 日常更新：`npm run macro:update`；自动为工作日 UTC 22:00 Vercel Cron 派发 `macro-snapshot.yml`（GitHub `30 22` 兜底）+ 周六 UTC 06:00。失败沿用快照原值及原日期。
- 历史补建／修复：`npm run macro:putcall-history`。任一月份无有效交易日、档案覆盖不足或最新值未发布都会停止，不写半截历史。前端实时刷新若返回较短 `long`，保留原快照长历史。
- 校验：日期合法、Call>0、Put≥0、Total=Call+Put、官方比率与 Put÷Call 的四舍五入值一致。数据源仍受 Cboe 网站条款约束，公开可取不等于开放许可证。


## OFR 对冲基金股票多空比（2026-11-17 新增）

- 页面：同上「杠杆与资金」，键名 `hfEquityLs`。公式为 Qualifying Hedge Funds 的股票多头名义敞口 ÷ 空头名义敞口（Form PF / OFR Hedge Fund Monitor）。
- **不是**高盛/摩根 Prime 客户科技行业多空比，也不是 Cboe Put/Call；只作背景，不打阶段分。
- 来源：`https://data.financialresearch.gov/hf/v1/series/multifull`，mnemonic `FPF-ASSETCLASS_EQUITIES_LGNE_SUM` 与 `FPF-ASSETCLASS_EQUITIES_SGNE_SUM`；无 API key。
- 日常更新：随 `npm run macro:update` / `macro-snapshot.yml` 全量重拉；失败则沿用快照旧值。季频且滞后数月属正常。
- 校验：日期合法、多空两侧同日对齐、两侧名义敞口 > 0。


## 股债息差对照序列（2026-11-17 补充）

- 在沪深300主序列之外，新增沪深300中位数 PE 与上证50两条对照；不纳入科创50价格趋势，因为它不是股债息差。
- 更新入口仍为 `npm run spread:update`。使用 AkShare `stock_ebs_lg`、`stock_index_pe_lg`、`index_zh_daily_sina`、`bond_zh_us_yield_em`；后两者是 1.20.x 的新接口名。
- 补充序列只有月度 PE：以最近月末的指数÷PE 得到盈利水平并向后沿用，再按每日指数收盘和10年期国债收益率推算日度息差。不是实际每日 PE，也不保证触轨日精确。
- 页面按指数/口径切换后，当前位置、通道、指数图、事件表和说明同步更新；月度推算限制显示在当前口径下。主序列仍使用上游直接提供的日度股债利差。
- 写盘前每条序列至少500行，先写临时文件再替换；失败不写入半截数据。

## 短线题材页读数 short-term-theme.json（2026-12-23 新增）

**做什么**：`/invest/short-term-theme`（`src/pages/ShortTermTheme.tsx`）里「今天的读数」：情绪综合分与是否冰点、上一个 / 上上个 / 上上上个龙头、最近 10 天新启动的行业、有异动但还没启动的行业。它是投资里的独立分类「短线题材」，分类首屏（`src/features/short-term-theme/ShortTermDesk.tsx`）用同一份数据。结论部分另读 `docs/research/short-term-theme-2026-12-23/ui.json`（构建时打进页面，文件不存在时显示「待算」）。

**怎么更新**：`scripts/short-term-theme.mjs`（纯函数在 `short-term-theme-lib.mjs`）不联网，只读 `data-raw/kpl-review/closes/`、`data-raw/kpl-review/meta.json`，并用 `public/data/market-mood.json` 核对涨停家数（相差中位数超过 15% 就报错）。在 `kpl-tabs.yml` 里排在复盘脚本之后，随开盘啦页签一起提交，不另占部署次数；产物检查见 `workflow-outputs.mjs`。

**短线情绪分**（`composite`，纯函数在 `short-term-mood-lib.mjs`）：把「每日分析」的读数合成 0–100 分。涨停、炸板、跌停、连板、最高板、晋级率由日线快照重算（与每日分析相差不多，炸板口径略宽，会多几只），成交额取 `market-mood.json`，成交额 / 换手率前五取 `daily-analysis.json`（剔除上市初期与 ST）。每天的原始读数存进 `data-raw/short-term-mood/readings.json`（最多 400 天），日线快照滚动删旧后历史仍在；这个文件不要手删。成交额或前五晚到时，分数停在最近一个算得全的日子，`composite.asOf` 会早于 `asOf`，下一次跑会补上。公式与研究版 `docs/research/mood-composite-2026-12-23/features.py` 相同（2026-12-23 用同一份读数对过 60 天，分数与阶段全部一致），只是最少天数放宽：日线类 60 天、前五名单 30 天。改公式要两边一起改。页面里的回测结论读同目录的 `ui.json`。

**口径与局限**：信号对齐研究目录的 `signals.py`。日线快照最多 130 天（不到 250 天），分位实际用的天数写在数据与页面里；行业是东财当前分类（回测用时点申万二级）；「异动」只看涨超 5% 的股票占比，没有成交额；龙头并列时回测取成交额大的，这里取断板晚的。

## 开盘啦 · 市场情绪 market-mood.json（2026-11-17 新增）

**做什么**：投资页「三方平台」分组里的「开盘啦」入口（`/market-mood`，`src/pages/MarketMood.tsx`）。功能逐项对照开盘啦 App 6.3.20.2 的「市场情绪」页（布局 `fragment_markets_mood`）：顶部总览（沪深京实际量能、市场情绪、连板强度、大幅回撤数）、综合强度与盘面点评、涨跌统计（实际涨跌停过滤 ST）、涨停表现（一至四板、高度板、连板率、破板率、昨日涨停 / 连板 / 破板今表现）、涨停 / 封板率 / 跌停今昨对比、市场量能（分板块）、活跃股走势、连板强度（含晋级率与连板天梯）、涨停家数与连板高度走势、大幅回撤、风向标、权重表现、融资余额。北向资金因交易所不再披露每日数据，只放说明。与「A股每日复盘」相互独立，不改动它。

**口径**：开盘啦的综合强度、连板强度、活跃股是服务器下发的数值，安装包里没有算法；本站公式写在 `scripts/market-mood-lib.mjs` 与页面说明里（阈值沿用开盘啦页面注释：活跃股 ≥2% 活跃、≤−1% 冰点；连板强度 >75 偏热、<25 偏冷）。大幅回撤口径照开盘啦原话：只统计昨日涨停/大涨和今天有过涨停/大涨的股票（回落 ≥7 个百分点，不含新股）。风向标在开盘啦里是板块强度组件，这里用涨停最集中的两个行业。只做盘后统计，不做盘中预测量能与分时曲线。

**生成**：`node scripts/market-mood.mjs`（约 30 秒；北京 15:10 前与周末直接退出，`FORCE=1` 跳过时间检查）。来源：东财涨停 / 炸板 / 跌停 / 昨日涨停股池（**只能查当天**，跨过北京午夜就取不到）、新浪全市场分页行情（不完整整次放弃）、腾讯指数报价、东财融资余额（`RPTA_RZRQ_LSHJ`，`NEW` 字段是沪深300）与指数成交额（上证综指＋深证综指）。输出 `public/data/market-mood.json`、`data-raw/market-mood/days/<日期>.json`（每日完整记录）、`data-raw/market-mood/state.json`（最近 5 天的炸板与大涨代码，供次日「昨日破板今表现」与大幅回撤使用；同日重跑不会覆盖前一天）。首次运行用每日复盘归档补出早期涨停与连板历史（`seeded: true`，页面虚线显示并注明）。单测：`node --test scripts/market-mood.test.mjs`。

**节奏**：`.github/workflows/market-mood.yml`，「Update daily analysis」跑完后接着跑（北京 15:35 / 17:10 各一次），兜底排程北京 16:20；有变化才提交（`data(market-mood): …`）并触发 Pages 部署。

## 同花顺 · 市场情绪 ths-mood.json（2026-11-18 新增）

**做什么**：投资页「三方平台」分组里的「同花顺」入口（`/ths-mood`，`src/pages/ThsMood.tsx`）。功能参照同花顺 App V11.65.03（apktool 解包后静态分析布局与字符串，未安装运行）里与市场情绪、涨停相关的模块：市场概况与涨跌停对比（`component_market_state_layout`、`layout_market_distribution` + `hangqing_amount_layout`）、投资者情绪 / 情绪指数（`ifund_manage_market_module_v2`，字符串 `ifund_manage_market_investor_sentiment*`、`*_emotional_*`）、涨跌分布（`component_feedflow_hs_zdfb_node`）、盘面评分与强弱指数（字符串 `pmzj_panmian_score_l1–l4`，入口「盘面分析 · 大盘情绪」）、短线市场风向标（`dp_bid_yesterday_*`）、涨停封成比（`dp_bid_potential_guide_ztfcb`、`dby_bankuai_title_zrztfcb`）、涨停聚焦（首页宫格「涨停聚焦 · 涨停概念分布」，`home_page_card_layout_limit_up_focus_card`）、涨停分析（`page_zt_analysis`、`item_zt_analysis`、`view_zt_analysis_item`）、近 10 日涨停数（`gnbk_tab_ltg_ten_zt_num`）、每日市场复盘（`dp_review_*`、`layout_market_review`）。与「开盘啦」页、「A股每日复盘」相互独立，不改动它们。

**口径**：同花顺的情绪指数、盘面评分、强弱指数是服务器下发的数值，安装包里没有算法；本站公式写在 `scripts/ths-mood-lib.mjs` 与页面说明里。情绪指数五项平均（上涨占比、涨停占涨跌停比、封板率、昨日涨停溢价、量能比），必须有全市场涨跌才计算，区间名称沿用同花顺（≥70 贪婪风险区、≤30 恐慌机会区）；情绪状态借用同花顺港美股「卖空状态」的 90 个交易日三分位口径；盘面评分为上证指数 5 项均线条件计分，强弱指数为 14 日 RSI；风向标「最热」改为昨日连板最高、封板最早的 10 只（同花顺用自家人气，无公开来源），竞价表现取今日开盘价；封成比用封板资金 ÷ 成交额近似。**没做**：竞价涨停潜力 / 竞价异动 / 大盘竞价走势（盘中竞价数据与 AI 模型）、涨停原因文字、人气热度、股性、龙虎榜机构买入、基金仓位、抄底指数、估值百分位、卖空状态（港美股）、大盘晴雨表、主力资金——均无公开来源或不属 A 股，页面「口径与来源」里逐条列明。**不调用同花顺任何接口**（页面测试会检查脚本里没有 10jqka / thsi / hexin 域名）。

**生成**：`node scripts/ths-mood.mjs`（约 30 秒；北京 15:10 前与周末直接退出，`FORCE=1` 跳过时间检查只用于排查；`DATE=YYYY-MM-DD` 只允许在该日收盘后、下一交易日 9:15 前补跑，且要求东财指数日 K 最后一根正是该日）。来源：东财涨停 / 炸板 / 跌停 / 昨日涨停股池（**只能查当天**）、新浪全市场分页行情（含开盘价，不完整整次放弃）、东财指数日 K（上证综指收盘与成交额、深证综指成交额，失败时沿用上一份）。输出 `public/data/ths-mood.json`、`data-raw/ths-mood/days/<日期>.json`（每日完整记录）、`data-raw/ths-mood/state.json`（最近 5 天涨停股封成比，供次日分组）、`data-raw/ths-mood/zt-codes.json`（最近 15 天涨停代码，供近 10 日涨停数）。首次运行用每日复盘归档补早期历史与涨停代码（`seeded: true`）。单测：`node --test scripts/ths-mood.test.mjs`。

**节奏**：`.github/workflows/ths-mood.yml`，「Update daily analysis」跑完后接着跑，兜底排程北京 16:25；有变化才提交（`data(ths-mood): …`）并触发 Pages 部署。

## 美股市场的流动性与纳斯达克综合指数

美股流动性在 `/monitor?tab=us-market&view=liquidity`。仓库的 market-cycle 工作流运行 `node scripts/us-market-data.mjs` 更新各序列，单个来源取数失败时保留其已有观察及日期。

| 指标 | 观察口径 |
| --- | --- |
| WALCL、WRESBAL、WTREGEN | FRED 的原始单位为百万美元，页面统一换算为十亿美元。联储总资产为周三余额，准备金与 TGA 为截至周三的周均余额。准备金变化使用恰好相隔 28 天的观察。 |
| RRPONTSYD | 纽约联储隔夜逆回购成交金额，FRED 已使用十亿美元。 |
| SOFR、IORB | 日频百分比，仅用同日读数计算利差，乘 100 得 bp。IORB 按纽约日历日生效，忽略未来值，并保留历史日历日。这样较早的 SOFR 周末前最后交易日仍能找到同日政策利率。 |
| SPY、SPSM 买卖价差 | State Street 的 Fund Market Price 区块披露 30 日中位数，使用该区块日期。百分比乘 100 得 bp，发行人的两位小数百分比允许舍入为零。这两只 ETF 分别代表大盘和小盘 ETF 的交易成本样本。 |
| copperDaily、goldDaily、copperGold | Yahoo Finance chart API（`HG=F` / `GC=F`，`range=10y&interval=1d`）的 COMEX 铜、黄金期货连续合约日收盘；单位分别为美元/磅、美元/盎司。铜金比为同日铜价 ÷ 金价，仅保留两者都有收盘的日期。只写入已收盘交易日：最后一根若是当天且尚未收盘（以 Yahoo `meta.currentTradingPeriod.regular` 为准；拿不准则丢弃当天），不写入。连续合约换月会有小跳空。**关税扭曲**：2025 年起美国对铜加征关税的预期使 COMEX 相对伦敦（LME）出现过明显溢价（2025-07 最高超过每吨 2,500 美元，7 月 30 日宣布精炼铜豁免后单日跌约 22%），COMEX 铜价不完全代表全球需求。页面「铜价与铜金比（背景）」只作背景参考，不参与攻守判定。单源失败时保留该序列旧数据。 |

纳斯达克综合指数在 `/monitor?tab=us-market&index=ixic`，收盘数据来自 Nasdaq 在 FRED 发布的 NASDAQCOM。既有纳斯达克 100 继续使用 ndx。两者分别计算区间价格表现；缺少综合指数对应的成分宽度、估值或成交量时显示缺数。日常运行 `node scripts/us-market-slices.mjs` 更新，与其余指数共用近期日线、较早周线的存储规则。

### 美股成分股涨跌家数

标普 500、标普 500 等权和纳斯达克 100 的涨跌家数按成分证券逐只计数。比较当日与前一交易日的 Yahoo 复权收盘价，得到上涨、下跌和平盘家数，三者之和为覆盖数，缺任一日价格的证券不计入。净上涨家数为上涨家数减去下跌家数。标普 500 等权沿用标普 500 的成分名单和家数。最近约 250 个交易日按最新成分名单回算，历史上已被剔除的证券未纳入，存在幸存者偏差。

工作日纽约时间 16:40 启动盘后更新，夏令时为 UTC 20:40，冬令时为 UTC 21:40。纽约时间 16:00 前只使用此前交易日，纳入当天还须行情源确认收盘并留足 15 分钟缓冲。行情源延迟或覆盖不足时可沿用上次数据，原有每日两次的市场周期采集也会补跑。页面更新时间还取决于采集和站点构建用时。

## 组合再平衡回测价格 portfolio-prices

- 数据文件位于 `public/data/portfolio-prices/`，按代码保存日线，并由 `index.json` 提供可用代码、日期范围和状态。价格历史来自 Yahoo Finance（yfinance 1.8.0）；回测使用含分红与拆股的复权收盘价，腾讯不复权收盘价只用于最近两年的交叉核对。
- 每个美股交易日 UTC 22:45 定时运行，也可在 GitHub Actions 手动触发。Yahoo 收集失败、腾讯核对日期或收盘价差超过 0.5%、或出现未列入已知事件的单日复权波动超过 ±50% 时，该代码保留上次文件，在索引中标为过期并写明原因；其他代码继续更新。分红历史存在但本次 Yahoo 未返回分红时，标记为缺失并由页面提示。
- **雅虎漏掉某天收盘**（2026-12-22 全部美股为空值）：近 10 个交易日缺 1–3 天时，依次用腾讯批量行情的昨收、腾讯日线补上，写进该文件 `sourceDetail.filled`（日期、不复权原价）；下次雅虎补回后自动改用雅虎。缺 4 天以上按来源故障处理，不逐日补。当天没收盘的价一律不写入（纽约 16:30 后才算）。策略监测的逐日收益（`strategy-health-prices.mjs`）不补价：那天涨跌幅已冻结的，用前一天复权价乘回来接着算。
- **雅虎漏记分红**（同一天的后遗症）：2026-12-22 除息的 BIL（0.31876 美元）、KMLM（1.4495 美元）没有进复权价，KMLM 会凭空「跌」4.5%。`scripts/lib/yahoo-dividend-gaps.mjs` 登记漏掉的分红，`parseCloses`（L-069、L-086、L-138、L-141 与策略监测共用）读价时补上；来源自己补回后自动不再起作用。监测档里已冻结的 12-22 那行不改，改正值记在 `data-raw/strategy-health/us.json` 的 `corrections`。遇到来源整天空值时，对照第二来源查当天有没有除息。
- 新增代码时编辑 `scripts/portfolio-prices/universe.json`，提供股票代码、类型、分组和腾讯行情代码；IPO 或借壳历史从有效日期开始时填写 `validFrom`。确认腾讯代码与市场后，手动触发工作流生成首份数据。
- **大跌切换的信号指数**：页面可选纳指 100（QQQ）或标普 500（SPY），都用基准组里对应 ETF 的复权收盘价计算回撤，所以与指数点位的跌幅略有差异。两只 ETF 必须保留在 `universe.json` 的基准组；某一只缺数据时，表单只列出有数据的那只。标普信号的长期研究用的是 `^GSPC` 价格指数，见 `docs/research/portfolio-rebalance-explore-2026-11-21/spx-signal.md`。
- **holders（大师长期持仓）**：`universe.json` 可选字段，元素为 `{ who, weight, asOf }`，采集后写入 `index.json` 对应条目。口径：最新一期 13F 中占组合 5% 以上，且五年前同季度的 13F 已持有。来源为 SEC EDGAR 13F-HR 原始信息表。每季 13F 披露后（通常 2/5/8/11 月中旬）由人工更新；更新时同时改 `universe.json` 与本节日期。最近更新：2026-11-22（13F 期末多为 2026-09-30；QSR 为 2026-03-31）。
