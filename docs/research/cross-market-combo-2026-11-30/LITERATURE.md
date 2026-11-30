# L-106 文献：跨市场组合（等权 / 风险平价 / 危机中的分散）

检索日期 2026-11-30（WebSearch 核对出处与摘要；全文未逐页核对的地方标明）。只记与本题直接相关的结论、样本外表现与已知失效。

## 1. 等权（1/N）为什么是合理的默认合成规则

**DeMiguel, Garlappi & Uppal (2009)**, "Optimal Versus Naive Diversification: How Inefficient is the 1/N Portfolio Strategy?", *Review of Financial Studies* 22(5): 1915–1953。
- 14 种均值-方差及其改良模型、7 个实证数据集，样本外没有一种在夏普、确定性等价收益、换手上稳定胜过 1/N；估计误差抵消了优化的好处。
- 校准到美国股票参数，25 个资产的样本均值-方差要胜过 1/N 需要约 3,000 个月估计窗口（50 个资产约 6,000 个月；摘要数字，正文表格未逐页核对）。
- **对本题的意义**：我们只有 3 个组件、共同样本约 12 年（143 个月），任何「求解最优权重」都只是在拟合噪音。按任务书不做优化，主候选用 1/N。
- 已知异议：Kirby & Ostdiek 2012（JFQA）等指出 DGU 的对手设定偏高换手；但这些改良都需要估计预期收益，本题不做。

**Chaves, Hsu, Li & Shakernia (2011)**, "Risk Parity Portfolio vs. Other Asset Allocation Heuristic Portfolios", *Journal of Investing* 20(1)。
- 9 个资产类别、约 30 年的「赛马」：等权与风险平价表现相当，风险平价的风险分配更均衡；均值-方差（5 年滚动）最差（据 CXO Advisory 摘要，正文表格未核对）。

## 2. 风险平价（不加杠杆版本）

**Maillard, Roncalli & Teiletche (2010)**, "The Properties of Equally Weighted Risk Contribution Portfolios", *Journal of Portfolio Management* 36(4): 60–71。
- 等风险贡献（ERC）组合的波动介于最小方差与等权之间；资产相关相同时 ERC 退化为「波动倒数加权」。
- **对本题的意义**：3 个组件之间相关不高且相近，用不需要求解的「波动倒数加权」（naive risk parity）作为第二个候选，属固定规则，不是优化。

**Asness, Frazzini & Pedersen (2012)**, "Leverage Aversion and Risk Parity", *Financial Analysts Journal* 68(1): 47–59。
- 风险平价的超额来自「厌恶杠杆 → 低风险资产风险调整后收益更高」，1926–2010 年同风险的风险平价组合每年胜过市场组合约 4 个百分点、11 国都胜过 60/40——**但那是加杠杆到市场波动后的结果**。
- **对本题的意义**：用户默认不借钱，本题的风险平价只在三个股票类组件之间调权重、不加杠杆，结果就是偏向波动低的组件（降回撤、可能少赚），这是防守型，不是 AFP 意义上的「同风险多赚」。

## 3. 跨市场分散在大跌时会不会失效

**Longin & Solnik (2001)**, "Extreme Correlation of International Equity Markets", *Journal of Finance* 56(2): 649–676。
- 用极值理论分条件看相关：五大市场 1959–1996 月度数据中，**大跌时相关明显上升，大涨时不升**；相关与市场方向有关，而不是与波动本身有关。
- **对本题的意义**：组合在「最需要分散的时候」分散效果最弱；必须单独报告大跌月的组件相关，而不是只看全期相关。

**Forbes & Rigobon (2002)**, "No Contagion, Only Interdependence: Measuring Stock Market Co-movements", *Journal of Finance* 57(5): 2223–2261。
- 按高波动时期切分的条件相关有机械性上偏（异方差偏差）；校正后 1987、1994、1997 危机期间相关并未显著上升。Bartram & Wang (2005, FRL) 认为校正不总是需要。
- **对本题的意义**：我们报告的「大跌月相关」有这个上偏，只作描述，不据此下结论；同时报告按「组合自身大跌月」与「平稳月」切分两种口径。

**Christoffersen, Errunza, Jacobs & Langlois (2012)**, "Is the Potential for International Diversification Disappearing? A Dynamic Copula Approach", *Review of Financial Studies* 25(12): 3711–3751。
- 发达市场之间的相关与尾部相依性都在上升，分散好处大幅下降；新兴市场相关仍低得多，**在大跌时仍有明显分散好处**。
- **对本题的意义**：A 股（与港股）对标普的低相关是本题能否成立的关键；但 A 股的低相关部分来自资本管制，开放后可能下降。

**Asness, Israelov & Liew (2011)**, "International Diversification Works (Eventually)", *Financial Analysts Journal* 67(3): 24–38；后续 Asness, Ilmanen & Villalon (2023, JPM)。
- 22 国 1950–2008：短期危机里各国一起跌（相关上升），但**长期（多年）各国不会一起崩**——长期收益主要由各国经济表现决定，跨国分散的价值在长期而不是在急跌月。
- **对本题的意义**：判定用 12 年最大回撤，结果主要由少数几段长熊（A 股 2015–2016、2021–2024，港股 2018–2022）决定；这正是长期分散应起作用的情形。

## 4. 跨资产 / 跨市场的策略分散

**Asness, Moskowitz & Pedersen (2013)**, "Value and Momentum Everywhere", *Journal of Finance* 68(3): 929–985。
- 价值与动量在 8 个市场 / 资产类别都有溢价，且跨资产之间同一风格的收益相关为正、不同风格为负；把跨市场的策略合起来，夏普明显高于单一市场。
- **对本题的意义**：理论上「各市场的策略」合起来比「各市场的指数」合起来更分散；但我们的三个组件（宏观攻守、日历、高股息）不是同一风格，相关结构需要实算。

**Carpenter, Lu & Whitelaw (2021)**, "The Real Value of China's Stock Market", *Journal of Financial Economics* 139(3): 679–696（L-102 已读）。
- A 股与全球市场相关低，定价效率已接近美国；对全球投资者有分散价值。

## 5. 开源 / 社区实现（复核用）

- Allocate Smartly、Portfolio Visualizer 等公开的「全球等权 / 风险平价」组合多用美元计价的美股、发达、新兴 ETF，2010 年后普遍跑输标普（与 L-034、L-094 一致：美股一枝独秀）。它们没有人民币投资者口径、没有 QDII 溢价与额度问题。
- 国内「全球资产配置」类 FOF / 公募组合（如股债金 + QDII）公开回测多从 2010 年后起、常忽略 QDII 暂停申购与溢价（L-092 / L-102 已记录 513100 / 513500 溢价 2025 年后最高 7%–25%）。

## 6. 衰减与数据挖掘

- **McLean & Pontiff (2016, JF)**：发表后溢价平均衰减约三成以上；本题三个组件的规则都来自已发表 / 公开常识（五月卖出 2002、高股息、宏观攻守自研），且都在看过的数据上通过——**组件本身最高只能「历史未证伪」**。
- **Harvey, Liu & Zhu (2016, RFS)**：多次检验需要更高门槛；本题只合成、不调参，确认候选 2 个、Holm 校正。
- 本题新的地方只有「合成」与「人民币计」：组合层面的收益从未在站内算过，但组件都是已看过的，所以组合也最高「历史未证伪」。
