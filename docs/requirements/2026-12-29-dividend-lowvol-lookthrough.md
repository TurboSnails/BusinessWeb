# 红利低波穿透估值（2026-12-29）

来源：Alpha茶水间《红利低波的估值陷阱：PE，股息率，风险溢价》（B 站 BV1UrWE68EDf，2026-11-08）。用户要求照文章的方式评估红利低波，做进项目对应位置。

文章的主张：PE、股息率、股息率减国债的历史分位都证明不了便宜。要把指数拆成一家家企业，银行看可持续 ROE、资产质量、合理 PB，煤炭看跨周期的正常利润，公用事业看现金流、资本开支、分红能力，再按权重汇总；用戈登公式把增长算进去（合理股息率 = 无风险利率 + 风险溢价 − 长期增长）。文章展示了 0–100 分的曲线（80 以上便宜，20 以下贵），**没有公开公式**。下面的公式和参数是本站自己定的，页面必须写明这一点。

位置：`/invest/index-valuation?tab=lookthrough`，页签「红利低波穿透」。

## 1. 冻结规则

第 3 节的参数在看到任何计算结果之前写定。看到结果后不得为了让曲线好看、让高低点更准而改参数。发现公式写错或数据口径错可以改，改动连同原因记在第 7 节。

## 2. 原始数据（`data-raw/dividend-lowvol/`）

| 文件 | 内容 | 来源 |
|---|---|---|
| `holdings.json` | `{asOf, reports:[{date, rows:[{code,name,weight}]}]}`，只收 6-30、12-31 两期，weight 为占净值百分数 | 东财 `fundf10.eastmoney.com/FundArchivesDatas.aspx?type=jjcc&code=512890&topline=100&year=YYYY&month=6,12`（带 Referer，超时重试） |
| `index-weights.json` | `{date, rows:[{code,name,weight}]}` 官方最新权重 | 中证 `closeweight/H30269closeweight.xls`（解析见 `scripts/ths-industry-lib.mjs`） |
| `basket.json` | `{date, rows:[{code,name,quantity,weight}]}`，date 取 PreTradingDay，weight = SubstitutionCashAmount 占合计的百分数（为 0 时用 quantity × 当日收盘） | 上交所 512890 申购赎回清单 `query.sse.com.cn/etfDownload/downloadETF2Bulletin.do?fundCode=512890`（带 Referer `https://www.sse.com.cn/`，XML） |
| `index-daily.json` | `{rows:[[date, close, pe, trClose]]}`，2018-12-01 起 | 中证 `index-perf`，H30269（`peg` 字段是 PE）与 H20269（全收益） |
| `cgb10y.json` | `{rows:[[date, yieldPct]]}`，2017-06-01 起 | 东财 `RPTA_WEB_TREASURYYIELD` 的 `EMM00166466`，分页 |
| `stocks/<code>.json` | 见下 | 东财 datacenter |

`stocks/<code>.json`：

```
{ code, name, orgType, board, em2016,
  fin:  [{ period, notice, epsBasic, bps, shares, profit, roe, grossLoans, npl, coverage, cet1, nim }],   // 2009 年起每个报告期，升序；非银行的后五项为 null
  cash: [{ period, notice, cfo, capex, distPaid }],   // 只收年报；capex=CONSTRUCT_LONG_ASSET，distPaid=ASSIGN_DIVIDEND_PORFIT（分红加付息的现金）
  div:  [{ period, planNotice, exDate, per10, shares }],   // per10=PRETAX_BONUS_RMB
  mv:   [[date, totalMv, close]] }   // 每周最后一个交易日，2018-12 起，totalMv 为元（RPT_VALUEANALYSIS_DET.TOTAL_MARKET_CAP）
```

`fin` 来自 `RPT_F10_FINANCE_MAINFINADATA`（PARENTNETPROFIT、ROEJQ、BPS、TOTAL_SHARE、EPSJB、GROSSLOANS、NONPERLOAN、BLDKBBL、HXYJBCZL、NET_INTEREST_MARGIN），`cash` 来自 `RPT_F10_FINANCE_GCASHFLOW`，`div` 来自 `RPT_SHAREBONUS_DET`。金额一律为元，比率一律为百分数，原样保存不改单位。

**可用日**：`avail = min(notice, 法定披露截止日)`，截止日为一季报 4-30、半年报 8-31、三季报 10-31、年报次年 4-30。东财老报告期的 notice 有时是后来重述的日期，所以取较早者。计算某一天只能用 `avail ≤ 当天` 的数据。

## 3. 参数（冻结）

| 参数 | 值 | 依据 |
|---|---|---|
| 真实风险溢价 ERP | 5% | 文章举例用的值；页面给 4%–7% 敏感性 |
| 无风险利率 rf | 10 年期国债收益率近 250 个交易日均值 | 长期价值不该跟着单日利率跳 |
| 长期增长 g 的上限 | rf | 永续增长不高于无风险利率（Damodaran 的稳定增长约束） |
| 没分掉的利润算多少价值 λ | 保守 0、中性 0.5、乐观 1 | 留存收益的边际价值折价（Dittmar & Mahrt-Smith 2007 的 0.42–0.88 美元区间的低端附近） |
| 银行真实坏账 | 账面不良的 1.5 倍，拨备要覆盖其 150% | 监管底线 150%，关注类贷款有一部分会变坏 |
| 银行 ROE 顺延 | 近三年平均年降幅再延两年，年降幅封顶 1 个百分点 | 净息差仍在收窄 |
| 周期股利润 | 近 8 个年度 ROE 均值 × 当前净资产 | 覆盖一轮以上行业周期 |
| 评分 | V/P = 1 记 50 分；现价是价值的七折记 80 分；1/0.7 倍记 20 分，对数线性，截断到 0–100 | 三成安全边际；**不是历史分位** |

## 4. 单只股票

下标 t 为计算日；FY 为 `avail ≤ t` 的最近年报。`TTM = 本期累计 + 上年年报 − 上年同期累计`（本期就是年报时取年报）。`B = bps × shares`，取最近一期。

**分类**（`scripts/dividend-lowvol/classes.json`，按 board 映射，逐个可查）：
- `bank`：orgType 为银行且 board 为银行Ⅱ。
- `cyclical`：煤炭、钢铁、有色、石油石化、化工、化纤、建材水泥、航运、造纸、养殖、工程机械、证券、保险、多元金融。
- `infra`：电力、燃气、水务、环保、高速公路、铁路、公交、港口、机场、电信运营。
- `general`：其余，包括房地产、建筑、家电、食品饮料、服装、出版传媒、汽车、医药、物流、商贸。

**可持续利润 E 和可持续 ROE（s）**
- `bank`：普通股系数 `c = min(1, FY epsBasic × FY shares / FY profit)`；`TTM' = TTM × c`；`roeT = TTM' / mean(B_t, B_去年同期)`；`d = clamp((三年前年报 ROE − roeT)/3, 0, 1pp)`；`s = max(roeT − 2d, 0.5·roeT)`。拨备缺口 `gap = grossLoans × npl × max(0, 2.25 − coverage)`（npl、coverage 化为小数），`B' = B − 0.75·gap`。`E = B' × s`。贷款三项缺数时用最近一期有值的报告期，仍缺则 gap=0 并记 `flags`。
- `cyclical`：`s = 近 8 个 FY 的 roe 均值`（少于 5 个记 flags）；`E = min(B × s, 1.3 × max(TTM, 近 3 个 FY 平均利润))`；若被截断，`s = E/B`。
- `infra`、`general`：`avg = (TTM + 近 3 个 FY 平均利润)/2`；`E = min(TTM, avg)`；`s = E/B`。
- `E ≤ 0` 时价值记 0。

**分红率 p**：近 3 个 FY 的（该财年各期 `per10/10 × shares` 之和 ÷ 该财年利润）均值，截到 [0,1]。只收 `planNotice ≤ t` 的方案；没有方案的年份记 0。

**现金检验 k**（银行、证券、保险、多元金融不做，k=1）：近 3 个 FY 的 `Σ(cfo − capex) / Σ distPaid`，截到 [0.5, 1]。`p' = p × k`。

**增长**：`g = clamp(s × (1 − p'), 0, rf)`；`r = rf + ERP`。

**价值**：`excess = max(0, 1 − g/s − p')`；`V = E × (p' + λ·k·excess) / (r − g)`。
这是戈登公式：分掉的部分全算，超过增长所需、没分掉的部分按 λ 打折。银行的合理 PB = V/B。

`V/P = V / totalMv`，截到 [0.2, 3]。

## 5. 汇总到指数

- **日期**：每周最后一个交易日，从 2018-12-28 到最新。
- **权重**：半年报、年报持仓中去掉 weight < 0.2 的（打新零碎），归一。某周用所在调样区间内最近一期持仓，按总市值变化漂移（可向前也可向后）。指数每年 12 月第二个周五之后的下一交易日调样，区间不跨调样日。最新区间的权重按次序取：官方权重 `index-weights.json`（日期不早于最近一次调样生效日才能用）→ 该区间内的半年报、年报持仓 → 申购赎回清单 `basket.json`（日期不早于生效日）；都没有就不出该区间的周，不拿调样前的权重顶替。
- **穿透价值比** `vp = Σ w × V/P`，保守、中性、乐观各一条；覆盖不足 95% 权重的周不出数。
- **估出的点位** = 指数收盘 × vp。
- **评分** = `clamp(50 + 30·ln(vp)/ln(1/0.7), 0, 100)`，用中性 vp；保守和乐观给范围。
- **隐含风险溢价**：令 `Σ w × V(ERP)/P = 1` 的 ERP，二分法，g 不随 ERP 变；三种 λ 各一个。
- **软件上的三个数**：PE = 1/Σ(w × TTM/totalMv)；股息率 = Σ w × 近 12 个月除息的分红 / totalMv；利差 = 股息率 − 当日 10 年期国债。各自给 2018-12-28 以来的历史分位（便宜方向：PE 越低越便宜，股息率和利差越高越便宜）。
- **正常化 PE** = 1/Σ(w × E/totalMv)。

## 6. 产物 `public/data/dividend-lowvol-lookthrough.json`

外壳字段照 `scripts/lib/dataset-specs*.mjs` 的约定。载荷：

```
{ asOf, params:{erp, lambda:[0,0.5,1], rf, ...},
  current:{ date, close, vp:[低,中,高], score:[低,中,高], fair:[低,中,高], impliedErp:[低,中,高],
            pe, peNormalized, peOfficial, dy, cgb10y, spread, rf, g, payout,
            pct:{pe, dy, spread, vp} },          // 0–100，数值 = 历史上比现在更便宜的周占比（越高越贵）
  weekly:[[date, close, scoreMid, vpLow, vpMid, vpHigh, pe, dyPct, spreadPct, peNorm]],
  sectors:[{ board, cls, weight, vp, ttmPe, normPe }],
  constituents:[{ code, name, board, cls, weight, mv, pe, pb, dy, ttm, normProfit, sustainRoe, payout, cashCover, growth, vp:[低,中,高], fairPb, bank:{npl,coverage,cet1,nim}|null, flags:[] }],
  drift:{ snapshots:[{date, sectors:[{board, weight}], fairPe}], turnover:[{date, weightReplaced, namesReplaced}] },
  sensitivity:{ erp:[4,5,6,7], lambda:[0,0.5,1], vp:[[...]] },
  afterwards:{ horizonWeeks:52, buckets:[{label, weeks, medianTr, worstTr, bestTr}] },
  checks:{ peVsOfficial:{medianAbsPct, maxAbsPct}, coverage:{min}, holdingsCount } }
```

单位：比率一律小数（vp、股息率、ROE、权重），只有带 `Pct` 后缀的列、评分、`pct.*` 和 `sensitivity.erp` 是百分数。金额为元。

`drift.snapshots` 取 2019-06、2022-06、最近一次调样前、最新四个时点。`afterwards` 按评分 ≥80、50–80、20–50、<20 四档统计此后 52 周全收益；样本重叠，只作描述，不作交易依据。

### 口径补充（2026-12-29，T2 提问后、出任何结果之前写定）

- 银行「三年前年报 ROE」= 最新可用报告期所在年份减 3 的年报（2025 三季报 → 2022 年报）。
- 软件 PE 用原始 TTM 归母利润，不做普通股调整。财年利润 ≤ 0 时该年分红率记 0。E ≤ 0 时价值为 0，V/P 照样截到 0.2。
- 现金检验：缺数的财年跳过，用有数的；全缺或分母 ≤ 0 时 k=1 并记 flags。
- 持仓选择：同一调样区间内日历距离最近的一期，距离相同取较早的。漂移锚点 = 不晚于持仓日的最后一个周点（须在区间内，否则取区间内第一个周点）；停牌用区间内最近已知市值。覆盖 ≥ 95% 时重新归一。
- 调样生效日 = 12 月第二个周五之后的下一个交易日（2026 年为 12-14）。
- 隐含 ERP：二分区间 0.1%–30%，每一步的 V/P 仍截到 [0.2, 3]；区间内无解记 null。
- 官方权重或申购赎回清单被选用时，覆盖整个最新区间，不做 0.2 过滤。
- 分红率先逐年算（亏损年记 0）、再取三年均值、最后截到 [0,1]。
- 分类映射：`classes.json` = `{boards:{board: cls}, em2016:{完整 em2016: cls}}`，先查 em2016，没有再查 board，两处都没有就报错退出，不默认归 general。东财「航运港口」一个板块混了港口（infra）和航运（cyclical），靠 em2016 区分。命中 em2016 时，产物里的 board 用 em2016 最后一段（「港口」「航运」）；原始 board 与 em2016 在 `stocks/` 里原样保留。
- 退市股不许剔除（剔掉后来出事的公司会让历史偏乐观）。600466 蓝光发展、000961 中南建设在东财市值、分红表里没有数据：总市值 = 腾讯不复权周收盘 × 当周可用最近报告期的总股本（报告期后有送转且已除权的按比例调整），分红取新浪「分红送配」；`stocks/` 里用 `sources` 写明替代来源。
- `current.payout` 与 `current.g` 为按权重平均的 p（现金检验之前）和 g。
- `drift.snapshots[].fairPe` = 中性 vp × 正常化 PE（只反映这批股票本身值几倍，不受利润高低点影响）。
- `drift.turnover` 逐次调样列出：调样前最后一周的权重里，退出股票的权重合计与只数。
- `sensitivity.vp` 行为 ERP、列为 λ。`afterwards` 的终点取不晚于起点加 364 天的最后一个周点，起点加 364 天超过最新日的不计。
- `checks.holdingsCount` 为最新一周的成分股只数；`checks.weightSource` 为最新权重来源（official / report / basket）及日期。

## 7. 验收

1. 用成分股「总市值合计 ÷ TTM 利润合计」复原中证官方 PE，周度绝对偏差中位数 ≤ 5%。做不到要查出原因并写明。
2. 另一名执行者只看本文件和 `data-raw/`，用 Python 独立重算；每周中性 vp 与产物相差 ≤ 0.1%。
3. 所有计算只用 `avail ≤ t` 的数据，有测试证明（往数据里塞一条未来公告，结果不变）。
4. 页面先给结论，再给依据；电脑上不折叠核心内容。写明公式是本站定的、文章没有公开公式、这不改变买入计划。

## 改动记录

- 2026-12-29（出结果之前）：中证公开的权重文件停在 11-30，早于 12-14 调样，10 只成分股已换。加入申购赎回清单作最新区间的权重来源；清单 50 只与中证 12-29 成分名单完全一致。清单按 100 股取整，单只权重有取整误差，等官方 12 月末权重或年报持仓出来自动换用。
- 2026-12-29（出结果之后，只改对账口径和展示，不改估值公式与参数）：原验收第 1 条拿按指数权重汇总的穿透 PE 去比官方 PE，中位偏差 17.8%。查明官方 PE 是总市值合计除以利润合计，大银行占比高，两者本来就不是一个数；按官方的加总方式复原，中位偏差 2.5%、最大 10.8%，说明原始数据没有问题。验收第 1 条改为同口径比较。页面「软件上的 PE」改用官方 PE 及其分位（`current.peOfficial`、`current.pct.peOfficial`），穿透 PE 只用来和正常化 PE 对照。
- 2026-12-29（出结果之后）：分类以 board 为准，em2016 只用来拆「同一 board 混了规格里列明的两类」的情况，目前只有航运港口。采集时曾按 em2016 把梅花生物从化学制品（周期）改成饲料（一般），现恢复为出结果之前的周期归类：规格写明化工属周期，它做氨基酸，利润随价格大起大落（2020 年 10 亿、2022 年 44 亿）。对最新中性评分的影响约 1.5 分。江苏金租 orgType 标为银行但 board 是多元金融，按规格列明的多元金融归周期，`bank` 限 board 为银行Ⅱ 的公司。
- 2026-12-29（出结果之后，修数据）：批量接口翻页时排序键不唯一，部分公司的现金流年报漏一条或重复一条（补回 7 条、去重 6 条）。独立重算用的是同一份原始数据，所以没有发现，是把日常更新实跑一遍、逐文件比对才查出来的。改为多列唯一排序，并核对条数与重复键。最新中性评分 64.06 不变；历史 105 周有变化，评分最大差 0.78 分。
