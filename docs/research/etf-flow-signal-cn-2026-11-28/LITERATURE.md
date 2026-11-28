# 文献核对：ETF / 基金资金流与未来收益（L-059 调研附件）

核对方法：DOI 逐条用 Crossref API（`api.crossref.org/works/{doi}`）核对作者、题名、期刊、卷期页；摘要用 OpenAlex 或 Semantic Scholar 取，取不到的标「摘要未取到」，要点据二手资料，只作背景。2026-11-28 核对。

## 一、ETF 资金流（申赎）与收益、波动

| 文献 | 链接 | 要点 | 与本题的关系 |
|---|---|---|---|
| Ben-David, Franzoni, Moussawi (2018). Do ETFs Increase Volatility? *JF* 73(6), 2471–2535 | [doi:10.1111/jofi.12727](https://doi.org/10.1111/jofi.12727) | （据摘要）ETF 交易成本低，会吸引短线流动性交易者；冲击经套利传到成分股。ETF 持股比例高的股票波动更大、价格负自相关更强，即价格先偏离、后回归 | 申赎带来的是**非基本面**冲击，方向上预期「大额申购之后部分回吐」，而不是「申购 = 聪明钱」 |
| Ben-David, Franzoni, Moussawi (2017). Exchange-Traded Funds. *Annual Review of Financial Economics* 9, 169–189 | [doi:10.1146/annurev-financial-110716-032538](https://doi.org/10.1146/annurev-financial-110716-032538) | 综述：一级市场申赎机制、套利、对成分股流动性与波动的影响 | 口径背景：份额变化 = 授权参与商（AP）申赎的结果 |
| Brown, Davies, Ringgenberg (2021). ETF Arbitrage, Non-Fundamental Demand, and Return Predictability. *Review of Finance* 25(4), 937–972（在线 2020） | [doi:10.1093/rof/rfaa027](https://doi.org/10.1093/rof/rfaa027)；SSRN 2872414 | （据摘要）ETF 申赎（即 ETF 资金流）是非基本面需求冲击的信号；**做空高流入 ETF、做多低流入 ETF 每月超额 1.1%–2.0%**；非基本面需求让投资者付出成本 | 最直接的依据：**截面上高流入 → 之后跑输（反转）**。对应本题 C2「回避份额暴增的行业」；美国样本，只做多版本与 A 股是否成立都未知 |
| Ben-David, Franzoni, Kim, Moussawi (2023). Competition for Attention in the ETF Space. *RFS* 36(3), 987–1042（在线 2022） | [doi:10.1093/rfs/hhac048](https://doi.org/10.1093/rfs/hhac048) | （据摘要）专业 / 主题 ETF 上市后 5 年风险调整后约亏 30%，原因是上市时成分股已被高估；发行商迎合外推型投资者 | 行业 / 主题 ETF 的份额暴增与新发集中出现在热门主题顶部；也提醒：**新发 ETF 的首发份额不能算作申购**（本调研已剔除上市首日） |
| Dannhauser & Pontiff (2026, 在线). Flow. *RFS*（卷期未出）；SSRN 3428702（2019） | [doi:10.1093/rfs/hhag080](https://doi.org/10.1093/rfs/hhag080) | （据摘要）追涨普遍存在于主动基金、指数基金与 ETF，**ETF 的资金流对过去业绩最敏感**，机构持有越多越敏感，机构交易 ETF 更像动量策略 | 资金流在很大程度上是**过去收益的结果**；任何流量信号都要先排除「只是过去收益的代理」 |
| Clifford, Fulkerson, Jordan (2014). What Drives ETF Flows? *Financial Review* 49(3), 619–642 | [doi:10.1111/fire.12049](https://doi.org/10.1111/fire.12049) | （据摘要）2001–2010 年 500 多只美国 ETF：投资者像买主动基金一样追涨；**几乎没有择时能力** | 反方证据：流量本身没有择时能力 |
| Wang & Xu (2019). Do exchange-traded fund flows increase the volatility of the underlying index? Evidence from the emerging market in China. *Accounting & Finance* 58(5), 1525–1548（卷为 2018 年，Crossref 记出版 2019） | [doi:10.1111/acfi.12437](https://doi.org/10.1111/acfi.12437) | （据摘要）70 只中国股票 ETF：日度资金流显著提高**次日**标的指数的总波动与基本面波动；起作用的是 AP 申赎中「前瞻性」的部分 | **A 股证据**：大额申赎日之后波动更高，与「降波动」目标方向相反——大额申购日本身是高波动时点，不能把「之后波动更低」当作先验 |
| Chen, Xu, Zhao (2020). Do ETF flows increase market efficiency? Evidence from China. *Accounting & Finance* 60(5), 4795–4819 | [doi:10.1111/acfi.12667](https://doi.org/10.1111/acfi.12667) | （据摘要）前瞻性 ETF 资金流提高次日指数的信息效率 | A 股证据：流量含有信息，但讲的是次日、效率，不是中长期收益 |
| Tian, Shin, Naka (2025). ETF flows on volatility of NAV returns: Evidence from Chinese markets. *Applied Finance Letters* 14, 21–32 | [doi:10.24135/afl.v14i.942](https://doi.org/10.24135/afl.v14i.942) | （据摘要）中国 ETF 资金流与净值收益波动正相关，需求型与套利型流量是主因 | 同上，期刊层次低，只作旁证 |

## 二、加总资金流与大盘收益（基金层面，非 ETF）

| 文献 | 链接 | 要点 | 与本题的关系 |
|---|---|---|---|
| Warther (1995). Aggregate mutual fund flows and security returns. *JFE* 39(2–3), 209–235 | [doi:10.1016/0304-405X(95)00827-2](https://doi.org/10.1016/0304-405X(95)00827-2) | 摘要未取到；二手资料：加总资金流与**同期**市场收益正相关，对未来收益没有预测力 | 大盘层面「资金流预测收益」的经典反方证据 |
| Edelen & Warner (2001). Aggregate price effects of institutional trading: a study of mutual fund flow and market returns. *JFE* 59(2), 195–220 | [doi:10.1016/S0304-405X(00)00085-4](https://doi.org/10.1016/S0304-405X(00)00085-4) | 摘要未取到；二手资料：日度数据下资金流与同日收益正相关，资金流也跟随前一日收益 | 日度流量与收益互为因果，事件定义必须用 t 日收盘后才知道的数据、t+1 执行 |
| Ben-Rephael, Kandel, Wohl (2012). Measuring investor sentiment with mutual fund flows. *JFE* 104(2), 363–382 | [doi:10.1016/j.jfineco.2010.08.018](https://doi.org/10.1016/j.jfineco.2010.08.018) | 摘要未取到；二手资料：债券基金转入股票基金的净转换与同期市场收益正相关，其中大部分在数月内反转，被解读为情绪 | 加总流量 = 情绪，预期**反转**而不是延续 |
| Frazzini & Lamont (2008). Dumb money: Mutual fund flows and the cross-section of stock returns. *JFE* 88(2), 299–322 | [doi:10.1016/j.jfineco.2007.07.001](https://doi.org/10.1016/j.jfineco.2007.07.001) | 资金流入多的股票之后跑输（「笨钱」） | 截面反转的另一来源，支持 C2 方向 |
| Coval & Stafford (2007). Asset fire sales (and purchases) in equity markets. *JFE* 86(2), 479–512 | [doi:10.1016/j.jfineco.2006.09.007](https://doi.org/10.1016/j.jfineco.2006.09.007) | 极端资金流迫使基金买卖，带来可预测的价格压力及其回归 | 同上 |
| Lou (2012). A Flow-Based Explanation for Return Predictability. *RFS* 25(12), 3457–3489 | [doi:10.1093/rfs/hhs103](https://doi.org/10.1093/rfs/hhs103) | 资金流引起的买卖压力短期推高价格、长期反转 | 同上 |
| Moreira & Muir (2017). Volatility-Managed Portfolios. *JF* 72(4), 1611–1644 | [doi:10.1111/jofi.12513](https://doi.org/10.1111/jofi.12513) | （据摘要）高波动时少承担风险的组合有显著 alpha、提高夏普；波动变化没有被预期收益同比例抵消 | C1 在急跌（高波动）后加仓，正好是波动管理的反面：同平均仓位下夏普与波动预期吃亏（REVIEW-1 必改 14 补入，2026-11-28 Crossref 核对） |

## 三、「国家队」托底

| 文献 / 资料 | 链接 | 要点 | 与本题的关系 |
|---|---|---|---|
| Huang, Miao, Wang (2019). Saving China's Stock Market? *IMF Economic Review* 67(2), 349–394；SSRN 2821664（2016） | [doi:10.1057/s41308-019-00079-z](https://doi.org/10.1057/s41308-019-00079-z) | 摘要未取到；二手资料：2015 年救市中国家队买入的股票价格上升，但流动性变差、价格信息含量下降 | 学术上唯一较系统的 A 股国家队研究，但讲的是 2015 年**直接买股票**，不是 ETF |
| 新闻与发行商资料（Bloomberg 2024-03-14、2024-04-23；SCMP 2024；CGTN 2025-04-11；Morningstar 2026Q1；KraneShares） | 见 SCOPE 第三节 | 2024 年 1–2 月汇金经 ETF 大额买入（约 500 亿美元级），2025-04-07 后再次增持；**2026 年一季度汇金大额赎回宽基 ETF**（Morningstar 称 A 股 ETF 单季净流出 8,053 亿元，主要来自宽基） | 不是同行评审；只用于确认事件时间。说明国家队既托底也会撤出，**赎回同样是信号来源** |

## 四、A 股 ETF 申赎择时研究

用 Crossref 与网页搜索查「ETF 份额 净申购 择时 / 反转 A 股」，**没有找到同行评审的 A 股 ETF 申赎择时研究**（2026-11-28）。找到的只有：上面三篇讲 A 股 ETF 流量与波动、效率的论文；券商研报与财经媒体的「越跌越买」「宽基 ETF 逆势净申购」报道（例如 2026-07-17 单日股票 ETF 净申购 759.53 亿元、单周 2,036 亿元的报道），**都不是检验**。中文期刊（知网、万方）本次没有检索，列为**未能核实**。

## 文献对本题的总体预期

1. **截面（行业 / 单只 ETF）**：高流入之后跑输是美国的稳健结论（BDR 2021、Frazzini & Lamont 2008、Ben-David 等 2023），支持「回避份额暴增的行业」。A 股行业 ETF 只做多、月度、行业层面的版本没人做过。
2. **大盘（加总）**：资金流大体是**同期与过去收益**的结果（Warther 1995、Edelen & Warner 2001、Dannhauser & Pontiff），没有可靠的择时能力（Clifford 等 2014）；情绪型流量预期反转（Ben-Rephael 等 2012）。「国家队托底」是例外假设，但学术证据只覆盖 2015 年直接买股。
3. **波动**：A 股证据（Wang & Xu 2019）是大额申赎日之后的**次日**波动更高——不能先验假设「托底之后波动更低」。在高波动期加仓与波动管理（Moreira & Muir 2017）相反，同平均仓位下夏普预期更低。
