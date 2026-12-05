# L-133 文献（期权、情绪、日历效应与恐慌事件族）

只列本轮实际打开过的页面（多数只能读到摘要 / 期刊索引页 / 作者机构的摘要页，逐条标注）。旧研究已经读过并写进各自 LITERATURE 的（Bouman & Jacobsen 2002、McConnell & Xu 2008、Lucca & Moench 2015、Bollerslev-Tauchen-Zhou 2009、Baker & Wurgler 2006/2007、Huang 等 2015、Whaley / Cboe PUT 白皮书等）这里只引用、不重复，见 `calendar-us-2026-11-30/LITERATURE.md`、`option-sentiment-us-2026-11-30/LITERATURE.md`、`option-income-us-2026-11-30/LITERATURE.md`、`sentiment-us-2026-11-30/LITERATURE.md`、`sell-in-may-intl-2026-11-30/LITERATURE.md`。

注意发表后衰减（McLean & Pontiff 2016，JF）与数据挖掘（Harvey, Liu & Zhu 2016，RFS）：下面每条都写了「发表后 / 样本外」证据；没有可靠文献的点子只进探索。

## 1. 确认候选依据：万圣节效应（五月卖出）在更多市场

| # | 文献 | 读到的程度 | 样本 | 核心结论 | 样本外 / 发表后 | 已知问题 |
|---|---|---|---|---|---|---|
| 1 | Zhang, C. Y. & Jacobsen, B. (2021). "The Halloween indicator, 'Sell in May and Go Away': Everywhere and all the time." *Journal of International Money and Finance* 110: 102268. <https://ideas.repec.org/a/eee/jimfin/v110y2021ics0261560620302242.html> | 摘要（IDEAS） | 全球全部可得股票指数，62,962 个月度观测 | 11–4 月平均比 5–10 月高约 4 个百分点；夏季超额收益常为负（约 −1%） | 2012 年工作论文版（CXO Advisory 摘要 <https://cxoadvisory.com/?p=22076>，二手）：108 个指数（24 发达 / 21 新兴 / 31 前沿 / 32 少见市场），81 个为正、35 个显著；B&J 2002 发表后 1998-10 至 2011-04 的 37 国里，策略毛收益 31 / 37 胜过持有 | 指数不含股息（偏向策略）；**效应在发达与新兴最强、前沿较弱**；不计成本 |
| 2 | Bouman, S. & Jacobsen, B. (2002). *American Economic Review* 92(5) | 见 L-104 LITERATURE | 37 国 1970–1998 | 36 / 37 国冬季收益高 | L-104：本站 20 个新市场 2001–2026 19 / 20 达标 | — |
| 3 | Quantpedia「Market Seasonality Effect in World Equity Indexes」<https://quantpedia.com/strategies/market-seasonality-effect-in-world-equity-indexes/> | 页面全文（免费部分） | 来源 Doeswijk（SSRN 643583）1970–2003 | 冬季持有、夏季现金 | **Quantpedia 自己把可信度评为弱，称一次样本外回测表现显著为负、原结果可能是数据挖掘** | 不报成本 |
| 4 | Jacobsen, B. & Visaltanachoti, N. (2009). "The Halloween Effect in US Sectors." *Financial Review* 44(3) | 只读二手摘要（子 agent 检索） | 美国行业 1926–2006 | 三分之二以上行业显著，生产类行业强、消费类弱 → 夏季换防守行业 | 未见独立复查 | 美国行业数据已用掉，只记录 |

**对本研究的含义**：B&J / Z&J 都说效应遍布全球，但 Z&J 的 2012 版摘要明确说前沿市场较弱、Quantpedia 也记录过样本外失败。L-104 在 20 个新兴 / 发达市场 2001–2026 得到「逐市场普遍成立」。下一步真正有信息的问题是：**在本站从未计算过的另一批国家（中东欧、拉美、南亚、中东 / 北非、海湾等，多为新兴与前沿），同一写法是否还成立**——这是 Z&J 说的「较弱」的那一部分，也是 McLean-Pontiff 意义上最可能失效的地方。

## 2. 期权保护与期权收入

| # | 文献 | 读到的程度 | 核心结论 | 样本外 / 发表后 |
|---|---|---|---|---|
| 5 | Israelov, R. (2019). "Pathetic Protection: The Elusive Benefits of Protective Puts." *Journal of Alternative Investments* 21(3)（AQR 摘要页 <https://www.aqr.com/insights/research/white-papers/pathetic-protection-the-elusive-benefits-of-protective-puts>；Alpha Architect 摘要 <https://alphaarchitect.com/pathetic-protection/>） | 摘要 + 二手摘要 | 用模拟与 CBOE PPUT 指数：只要期权含波动风险溢价（指数期权几乎总是），保护性看跌在「每单位预期收益的回撤」上**不如直接静态降低股票仓位**；只有下跌恰好落在期权持有期内时才有用 | L-029 在本站 1986–2026 得出同样结论（同等急跌损失下直接降到约 46% 仓位代价几乎相同） |
| 6 | Harvey, C., Hoyle, E., Rattray, S., Sargaison, M., Taylor, D. & Van Hemert, O. (2019). "The Best of Strategies for the Worst of Times: Can Portfolios Be Crisis Proofed?" *Journal of Portfolio Management* 45(5): 7–28（Man Institute / Alpha Architect / Quantpedia 摘要） | 二手摘要（PDF 未能解析） | 1985–2018 最差回撤与衰退期：买看跌最有效但平时很贵；期货时序动量（1 / 3 个月）与质量多空是更划算的危机对冲；国债、黄金较差 | 作者为 Man 员工；本站管理期货卫星 L-055 / L-077 / L-078 已测 |
| 7 | Israelov, R. & Nielsen, L. N. (2015). "Covered Calls Uncovered." *Financial Analysts Journal* 71(6): 44–57（AQR / IDEAS 摘要 <https://www.aqr.com/insights/research/journal-article/covered-calls-uncovered>） | 摘要 | 备兑 = 股票多头 + 卖波动 + 一个**不获补偿**的「天真股票反转」暴露；历史上风险收益主要来自股票部分，卖波动部分夏普近 1 但只贡献约 10% 风险；对冲反转暴露可提高夏普 | 作者为 AQR 员工；L-091 发现 PUT 在 2007 年指数发布后每年落后股票 4 个多百分点 |
| 8 | GitHub：goldspanlabs/optopsy（期权链回测库，AGPL-3.0）、lambdaclass/options_backtester（含深度价外看跌尾部对冲示例） | 只看了检索结果与仓库描述 | 需要逐笔期权链数据（本站没有免费历史期权链） | 回测质量取决于用户自备数据；没有现成的成本 / 成交假设 |

## 3. 期权读数择时（VRP、期限结构、SKEW）与情绪

| # | 文献 | 读到的程度 | 结论 / 发表后 |
|---|---|---|---|
| 9 | Bollerslev, Tauchen & Zhou (2009) RFS | 见 L-080 | L-080 本站复现：1990–2007 t = 3.19，2008–2026 t = 0.43（发表后消失） |
| 10 | Johnson, T. L. (2017). "Risk Premia and the VIX Term Structure." *JFQA* 52(6)（子 agent 检索摘要） | 只读摘要（二手） | 期限结构斜率预测的是方差类资产（方差互换、VIX 期货、跨式）的收益，**不预测股票指数收益** → 不宜拿来给股票定仓位 |
| 11 | Jiang, F., Lee, J., Martin, X. & Zhou, G. (2019). "Manager sentiment and stock returns." *JFE* 132(1)。数据：作者站 <https://guofuzhou.github.io/zpublications.html> 列出 `JLMZ_MS_Index2017.xlsx`、`PLS_Sentiment_indices.xlsx` | 只看了数据目录 | 管理层情绪指数只到 2017 年，拿不到 2015 年以后的完整近期段；PLS 对齐情绪即 L-097 C2 的同类写法（冷却期内） |

## 4. 议息前漂移与月末月初

| # | 文献 | 读到的程度 | 结论 |
|---|---|---|---|
| 12 | Kurov, A., Wolfe, M. H. & Gilbert, T. (2021). "The disappearing pre-FOMC announcement drift." *Finance Research Letters* 40: 101781. <https://ideas.repec.org/a/eee/finlet/v40y2021ics1544612320315956.html> | 摘要 | 把 Lucca-Moench（1994-09 至 2011-03）延长到 2019-12：漂移先在有新闻发布会的会议上出现，**2015 年以后两类会议上都基本消失** |
| 13 | Han, L., Han, Y. & Tian, S. (2025). "The disappearing turn-of-month effect." *Finance Research Letters* 71. <https://ideas.repec.org/a/eee/finlet/v71y2025ics1544612324014909.html> | 摘要 | 月末月初效应 **2001 年以后消失**，归因于 2001 年后交易成本大降（套利更容易、交易在月内更均匀） |

## 5. 恐慌后反弹（死猫跳 / 底部信号）

| # | 文献 | 读到的程度 | 结论 |
|---|---|---|---|
| 14 | Goetzmann, W. N. & Kim, D. (2018). "Negative Bubbles: What Happens After a Crash." *European Financial Management*（NBER w23830 <https://www.nber.org/papers/w23830>） | 摘要 | 101 个市场 1692–2015：**极端**年度暴跌之后通常是正收益，较小的下跌没有这个规律；不能归因于幸存者偏差或制度摩擦 |
| 15 | Savor, P. (2012). "Stock Returns After Major Price Shocks: The Impact of Information." *JFE* 106(3)（子 agent 检索摘要） | 只读摘要（二手） | 个股层面：有分析师信息伴随的大跌会延续，无信息的大跌会反转 → 「笼统回避反弹股」本身就混了两种相反的效应 |
| 16 | 金融压力指数对股票收益的预测：Aramonte, Rosen & Schindler（2013 FEDS / 2017 IJCB）（子 agent 检索摘要） | 只读摘要（二手） | 金融条件指数只有在样本含 2008 年时才能可靠预测短期标普收益 → 压力「见顶后买入」类信号缺乏独立可靠文献 |
| 17 | 金银比 | 子 agent 检索 | **没有找到可靠的同行评审文献**，只有交易所 / 券商的从业者文章 → L-069 只能作为用户选定的前推记录，不能当成有文献支撑的规则 |
