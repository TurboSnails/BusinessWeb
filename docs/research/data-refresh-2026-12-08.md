# 数据盘点与刷新 · 2026-12-08

执行日期：2026-12-08（周二，Asia/Yerevan）。起点 `84bb4c68f`。方法：先跑只读巡检 `node scripts/data-freshness-check.mjs`（含 `gh` 工作流结论），逐项查根因，能修的修源头、补数据，修不了的写明原因；再按真实观测日期更新 [台账 CSV](../data-maintenance.csv)。不重估基本面模型，不改研究结论与评级规则。

## 盘点结果（修复前）

巡检 539 项：ok 514、warn 13、已登记 8、**过期 4**，另 1 个工作流最近一次失败。

| 项 | 观测日 | 根因 | 处理 |
| --- | --- | --- | --- |
| A 股股债利差 `equity-bond-spread.json`（同时让 `macro-posture` 标 partial） | 2026-12-01 | 乐咕乐股接口删了 `peSpreadAverage` 列，AkShare `stock_ebs_lg` 仍按四列取值抛 `KeyError`；工作流该步 `continue-on-error`，所以每天都显示成功 | `scripts/equity-bond-spread-snapshot.py` 改为直连接口，只取 date / close / peSpread（均线本站不用）。补到 **2026-12-07**；原有 5,255 行逐值一致，两条对照序列只有 12-01 一行因当日国债收益率修订变化 ≤0.006 |
| 港元汇率 `market-cycle-auto` hkd（宏观 `macro.hk.hkd` 已登记） | 2026-11-23 | FRED 的 H.10 各币种（DEXHKUS、DEXJPUS 等）都停在 11-23；美联储官网 H.10 已发布到 **12-04**（11-30、12-07 两期）。是 FRED 没同步，不是汇率停了 | 新增 `scripts/lib/fed-h10.mjs`：FRED 最后一天之后的日子从美联储 H.10 周报原页补（同一序列、同一口径）。接到 `market-cycle-auto.mjs` 与 `server/macro.mjs`，原页失败时照旧只用 FRED。核对：日元 11-23 原页值 159.28 与 FRED 相同。本地试跑 hkd 取到 12-04 的 7.8342；正式数据由下一次 `market-cycle` / `macro-snapshot` 运行写入 |
| L-139 转债前推工作流（`cbond-bsdl-forward.yml`） | 12-08 两次失败 | 第一步取交易日历（东财 `push2his` 000832 日线）在运行器上 `fetch failed`；3 分钟前 L-093 用同一个地址成功，属于偶发不通。第一个排序日是 12-31，目前没有漏记 | L-093、L-139 的日历请求都改为依次试同源备用域名 33/91/7.push2his（与 ETF 影子记录同一做法），错误信息写明各域名的失败原因 |
| 林奇 `us:TECH` PE | 2026-12-01 | **Bio-Techne 已于 2026-12-02 被 Merck KGaA 以每股 $73.00 现金收购并退市**，Yahoo 报价停在 12-01（$72.99） | 按 QRVO 先例移出研究池，详见下节 |

另外几项告警的结论：

- **港股 MA200 宽度**（`market-cycle-breadth.json`，HSI 停 11-27、HSTECH 停 11-30）：仍在脚本自带的 14 天容忍期内，但运行器上东财主域名连续失败、每轮熔断，再拖几天就会过期。`fetchEastmoneyBars` 改为网络错误时依次换备用域名，新增单测。
- **标普 500 Forward PE 自算值**：11-20 那周三个指数先跌 10% 以上、次周又回升，按既有规则判为源异常并跳过，不是缺数。
- **A 股 ETF 影子记录**：11-26、12-02 两份快照不完整，已冻结、不回改（规则见 2026-11-28 记录）。
- **已登记的源端滞后**（未改白名单）：美国 Z.1 三项（equityShare / buffett / debtService，停 2026-04-01，等 12 月中旬 2026Q3 版）；国家队 ETF 实名持有人（2025-12-31，2026H1 原件只披露匿名结构）；开盘啦主力资金排行（东财 push2 境外 502，有意降级）。

## 研究池变更：TECH、AES 退市

排查 TECH 时发现标普 500 公开名单也已更新（datasets/s-and-p-500-companies，12-07 提交）：**AES、TECH 移出，RKT、SN 纳入**。本地名单停在 11-07。

- **AES**：GIP / EQT 财团按每股 $15.00 现金完成私有化（最后成交 2026-12-04，$15.04）。AES 是按标普名单程序化补入的研究池条目，也在 9-30 圆桌复核名单里。
- 两只都移出研究池：`companyCore.ts`（TECH 行）、`us.json`（AES）、`companyMarketSnapshot.json`、`lynch.json`、DCF 预填库与 `dcf-auto.json`（TECH 被记成 pxDate 12-07、价格 72.99，实为停牌前价格）；研究页保留存档，TECH 加「交割结果」一行，AES 圆桌条目注明已私有化；`security-master.mjs` 的 `RETIRED` 登记两只，重建后都是 `status: inactive`。
- `refresh-sp500-membership.mjs` 刷新标普名单（503 只）。顺手修了两处：① 证据原来写进 `public/research/data-refresh-<当天>/`，没有 AUTO.txt，工作日跑会让当晚的 `company-refresh.yml` 误以为「当天已手动全量刷新」而**跳过行情**，现改为 `research/sp500-membership-<日期>/`；② 新建的圆桌报价快照没套统一外壳，现在用 `writeDatasetFile` 写。新纳入的 RKT、SN 用 `fetch-sec-tickers.mjs` 补了交易所。
- 派生文件按新研究池重建：`rebuild-company-valuations.mjs --as-of 2026-12-07`（5 个市场校验通过；cn/us 的其余差异来自今天 12-08 更新的 DCF 预填库 β 与 FCF 中位数，与当晚定时任务结果相同）、`build-company-index.mjs`、`build-security-master.mjs`（1,726 条，研究池 1,560）。

## 研究内容的过期状态（只记录，本轮未改写）

用只读排查数 `src/data/details/*.ts` 里 `c:`（下一验证节点）行，日期早于 2026-12-08 的约 **82 条**，结果都没回填：

| 文件 | 过期 `c:` 行 | 例 |
| --- | --- | --- |
| `itCore.ts` | 44 / 51 | MSFT「10 月底 FY27Q1」、NVDA「FY27Q3（预计 11 月底）」、AAPL / AMD / ANET / TXN「通常 10–11 月，日期待公告」 |
| `health.ts` | 14 / 59 | LLY Q3 10-29、JNJ Q3 10-13、DHR 10-27、ILMN 10-29、MTD 11-05、VRTX povetacicept PDUFA 11-30 |
| `ndx.ts` | 9 / 18 | ALNY、MSTR「2026Q3 财报待公告」 |
| `extra.ts` | 8 / 9 | ADR「2026Q3 经营更新，约 10 下旬至 11 月」 |
| `finance.ts` | 5 / 48 | JPM / WFC / GS 10-13、BAC / MS 10-14 的 Q3 |
| 其他 | 2 | `ndxToSp500.ts`、SOFI |

`hk.ts` 另有 139 条写的是「研究期限 2026-10-07 至 2027 年底」，属研究窗口，不算过期事件。投资计划页的事件日历按当天日期动态把过去的事件置灰，没有问题；PEP 详情没有过期节点（Q3 原件 10-13 已复核）。

这些要逐家对照财报原件回填结果、必要时重估情景，不能只改日期。台账 COMPANY-05、EVENT-01、FINANCIAL-01 标为待办，建议下一轮按持仓与核心研究优先（MSFT、NVDA、五大银行、LLY、JNJ、VRTX 等）。

## 台账更新

[data-maintenance.csv](../data-maintenance.csv) 34 行：

- 按 2026-12-08 实际观测日期重写 26 行的状态、最新数据日、下次检查日（宏观、指数、四市场公司、估值覆盖层、林奇、每日分析、国家队、未来趋势、固态、成员名单、两条股债利差）。
- 本轮没有复核、下次检查日已过的 6 行（PRODUCT-01、RULE-01、NOTION-01、BOOK-01、LIVE-01、PRIVATE-01）状态前加「超期待核（2026-12-08 盘点未复核）」，不改核验日期。
- ARCHIVE-01、SAMPLE-01（历史归档 / 教学样例）不变。

## 验收

- `npx vitest run src/data src/features/dcf src/features/company-valuation`：48 个文件 358/358。
- `npm run test:scripts`：1,839/1,839（第一次跑出 1 项失败——DCF 预填库里还留着 TECH，删掉后全量重跑通过）。新增 `scripts/lib/fed-h10.test.mjs` 5 项，`market-cycle-breadth.test.mjs` 新增备用域名用例。
- 本地复跑巡检（`--no-gh`）：只剩 `cycle.fact.all.hkd` 一项过期，等 CI 用新代码重跑写入。
- `npm run lint`：0 错误（27 条 warning，均为原有）。`node scripts/migrate-dataset-envelope.mjs --check`：284 个文件一致（顺手补了 `cbond-guide/market.json` 规则缺的来源，原来 `--check` 会直接报错退出）。

## 发布后待确认

推送后手动触发 `market-cycle`、`macro-snapshot`、`cbond-bsdl-forward`，确认港元汇率写到 12-04、转债前推恢复成功；`spread-snapshot` 下一次运行在 CI 上用新写法成功。
