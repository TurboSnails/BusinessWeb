# L-087 CLARIFY-3：第二读数（新浪），只核对、不记账（2026-12-02）

依据 `docs/research/THIRD-PARTY-SOURCE-RISK-2026-12-01.md` 第三节建议 2：L-087 的跌停占比全部来自东财一家（快照与旁证跌停池都是东财），接口事后改口径或某天数据有误时没有独立参照。这里加一个只用于质量检查的第二读数。

1. **怎么算**：当天读数写入后，取新浪全市场行情 `vip.stock.finance.sina.com.cn … Market_Center.getHQNodeData?node=hs_a`（沪深京 A 股，每页 100 行，字段 `trade` 现价、`settlement` 昨收），只在东财算出的**同一批样本股**里，按 SPEC 2.3 的同一条规则（`round2(昨收)` 作基准价、按代码判板块比例、`|收盘 ÷ 基准价 − 1| > 比例 + 0.6%` 不判）再数一遍跌停家数。样本（非 ST、有成交、上市满 60 个交易日）仍由东财快照决定，新浪只提供价格。
2. **告警阈值**：新浪覆盖的样本不足 95%，或两边跌停家数差超过 max(3 只, 东财家数的 10%)，Actions 日志发 warning，并列出只在一边算跌停的代码。阈值只决定是否提醒人工核对，不触发任何改动。
3. **放哪**：`data-raw/limitdown-forward/crosscheck.jsonl` 逐日追加一行 `{ date, checkedAt, em: {down, eligible}, sina: {down, covered}, coverage, diff, onlyEm, onlySina, alert }`，由 `limitdown-forward.yml` 与记录一起提交。新浪原始响应不留档（不参与计算；有差异时代码清单已足够复查）。
4. **只核对，不是输入**：读数、触发、仓位、净值都不读它；即使差异很大也不改、不替换东财读数，不补录漏记日。取不到新浪数据只发 warning，退出码含义不变。是否因差异人工复核、如何处理，按 LEDGER 规则另写 CLARIFY。
5. **不改的**：SPEC 的规则、数据源、口径、门槛与判定全部不变。`computeDay` 额外返回样本股代码 `eligibleCodes`，已写入记录的字段（日期、LD、跌停家数、样本家数、是否触发、旁证家数）不变。
