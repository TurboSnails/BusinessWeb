# 周报数据地图（2026-12-21 首次整理，按实际核对过的文件）

所有文件在 `public/data/`，统一外壳：`asOf`、`generatedAt`、`status`（complete/partial）+ 载荷。**先看 `asOf` 和 `status`**；`partial` 时看 `failedSources` / `issues` 再决定能不能用。`cn.json`、`company-valuations/cn.json` 约 8 MB，不要整份读，用 python 取需要的字段。

## 1. 美股与美国宏观（us.md）

| 要什么 | 文件 | 字段 / 备注 |
|---|---|---|
| 指数日收盘与周涨跌（标普、纳指 100、板块 ETF） | `us-market-slices.json` | `slices[id=spx/ndx/xlk…].history`；周涨跌用上周五对本周五 |
| 标普长序列 + 宏观攻守日档位 | `macro-posture-daily.json` | `rows[]=[日期,收盘,regime,final,official,recession]`，`changes[]` 带白话原因 |
| 宏观攻守（现行美股仓位规则 v2.2） | `macro-posture.json` | `current.final`、`current.regime`（综合分 R）、`current.confidence`、`current.warnings`、`current.distance`、`current.breakers`、`current.tactical.mtd`（月底战术门槛：`threshold`、`remaining`、`average`）、`failedSources` |
| 档位 → 股票比例 | 源码 | `src/features/macro-posture/composite/types.ts` 的 `TierDef.equityShare`；五档 100/85/70/50/30% |
| 市场雷达 | `market-radar.json`、`market-radar-summary.json` | 五维分、综合分、冷热分 |
| 宏观指标 | `macro-us.json` | 利率、曲线、信用利差、失业、通胀、`dd`（标普回撤） |
| 情绪与期权 | `us-market-data.json` | VIX、恐惧贪婪、Put/Call、SKEW；`us-options-activity.json`、`us-volume-surge.json` |
| 宽度 | `us-market-breadth.json` | |
| 估值 | `us-cape-history.json`（月度，可能停更）、`us-equity-bond-spread.json`（股债利差，与雷达分项口径不同） | |
| 预测市场 | `polymarket-sentiment.json` | 议息、降息次数、衰退概率与一周变化 |
| 日程 | `macro-calendar.json`、`earnings-calendar.json` | 字段偶有错位，要核对 |
| 注意 | `etf-flow.json` 是 **A 股** ETF，不是美股 | 站内无道指、罗素 2000 日度序列 |

## 2. A 股与港股（cn-hk.md）

| 要什么 | 文件 | 字段 / 备注 |
|---|---|---|
| 指数周涨跌（沪深 300、中证 500/1000、创业板、科创 50、恒指、恒生科技） | `cn-market-slices.json`、`index-history.json`、`macro-cn.json`、`macro-hk.json` | 恒生高股息无价格序列 |
| 成交额、涨跌停、情绪 | `market-mood.json`、`market-mood-margin.json`、`daily-analysis.json`、`kpl-review.json`、`kpl-plates.json`、`ths-tab-market.json` | |
| 牛熊周期 | `market-cycle-auto.json`、`market-cycle-report.json`、`market-cycle.json` | 融资占比、52 周成交额比依赖深交所，常 partial（本机刷新） |
| ETF 资金与份额 | `ths-tab-etf.json`、`etf-technical-latest.json`、`etf-watch-pool.json` | 深交所份额常缺 |
| 南向 / 两融 | `ths-tab-hk.json`、`market-mood-margin.json` | 站内无北向日度 |
| 估值 | `jixing-global.json`、`jixing-table.json`、`jixing-star.json`、`jixing-daily-<日期>.json` | 科创 50 PE 会因口径跳变 |
| 板块 / 风格轮动 | `sector-rotation-shadow.json`、`style-rotation-shadow.json` | 无行业周涨跌文件，可用中证行业指数自算 |
| A 股 ETF 择时（规则④） | `etf-timing-broad.json`、`etf-hs300-timing.json` | `hs300Bull`、`items[]` |
| 前推 | `limitdown-forward/l087.json`、`lv-timing-forward/l110.json`、`refill-shadow/l086.json` | |

## 3. 跨资产与主题（cross.md）

| 要什么 | 文件 | 字段 / 备注 |
|---|---|---|
| 金银铜、美元、汇率 | `us-market-data.json`、`fx.json`、`portfolio-prices/{GLD,SLV,BTC-USD}.json`、`quotes-<日期>.json` | 美元指数与 WTI 常只有月度点 |
| 白银实物市场 | `silver-physical.json` | `premium`（含税/扣税、5 日中位）、`lease`（自算租赁利率）；上海溢价靠本机刷新 |
| 金银比＋VIX 换白银 L-069 | `gsr-silver-forward/l069.json` | |
| 比特币 L-039 | `crypto-forward/l039.jsonl` | 逐日一行：close、ma200、k1Signal |
| 可转债 | `cbond-forward/l093.json`、`cbond-bsdl-forward/l139.json`、`cbond-guide/market.json` | 溢价率中位数与分位 |
| AI 产业链 | `gpu-rent/latest.json`、`memory-prices.json`、`src/features/ai-token-economics/openrouter-weekly.json` | |
| 题材与新闻线索 | `theme-monitor/latest.json` | 只有当日价点，无周强弱 |
| 压力与前推汇总 | `stress-signal.json`、`forward-digest/<YYYY-MM>.json`（月初快照，可能旧）、`erp-forward/l057.jsonl` | |

## 4. 新闻与日程（news.md）

| 要什么 | 文件 / 做法 |
|---|---|
| 本周要闻（已归并事件、热榜） | `finance-news/week.json` |
| 快讯 | `us-market-news.json`（可能 partial） |
| 核实 | WebSearch standard，核 3–5 个宏观事件，附 URL；官方原文优先，聚合站要注明 |
| 下周日程 | `macro-calendar.json`、`earnings-calendar.json`；休市安排要单独核 |
| 博主观点 | `src/content/blogger-views/` |

## 5. 现行规则（rules.md）

| 要什么 | 位置 |
|---|---|
| 综合策略（宏观定仓位、雷达定做法） | `combined-strategy.json`（`current.*`、`official`、`nextReview`；顶层 asOf 取最旧输入，可能显示很早的日期）、`src/features/strategy-spec/specs/` 最新版本 |
| 首页四条月度规则 | `src/features/investment-plan/components/OwnerRulesCard.tsx`（RULES、useRuleReadings；③④ verifying=验证中） |
| 作者模拟组合（只写比例） | `src/features/investment-plan/ownerAllocation.json`、`ownerPortfolio.ts`、`ownerKelly.ts` |
| 策略排名与前推 | `src/features/strategy-lab/data/strategy-ranking.ts`（tier A/B/C/D，减号见 `grade.ts`）；各前推文件见上 |
| 策略失效监测 | `src/pages/StrategyHealth.tsx` 用的 `buildHealth`（可用 npx tsx 现算） |
| 日历规则 | `src/features/strategy-lab/data/strategy-summary.ts`（五月卖出、春节换仓等）、`plan2026Data.ts` MONTHLY_TASKS |

## 已知口径坑

- 美股周数据：本周五收盘到站要等到周六；周末写稿时确认 `asOf` 是否已到周五。
- 美股指数与板块周涨跌、距 52 周最高收盘、年初至今：`us-market-slices.json` 的 `slices[id].history`（spx、ndx、sector-xlk…）；A 股：`cn-market-slices.json`（000300、000905、000852、399006、000688、000922 中证红利、930653 食品饮料…）；恒指 `index-history.json indexes.hsi.daily`；恒生科技 `market-cycle.json markets.hstech.week[]`。
- 月底战术门槛：`macro-posture.json current.tactical.mtd` 的 `prior9`（全月均价门槛）与 `threshold`（剩余交易日所需均价）；实现见 `scripts/lib/macro-posture/panel.mjs`，严格低于才触发（`TacticalBreakers.tsx`）。
- 短线预警：`macro-posture.json current.warnings`（如「标普日线与 200 日均线」），`market-radar.json indicators[id=trend200]`。
- 宏观攻守 `status=partial` 时，缺失的分项（如股债利差）不参与打分，正文要写。
- 月底定档的战术门槛是「剩余交易日均价」，不是收盘价。
- 预测市场概率是押注，不是事实；写「市场押注……概率」。
- 前推只有几周时，只报数字不下结论。
