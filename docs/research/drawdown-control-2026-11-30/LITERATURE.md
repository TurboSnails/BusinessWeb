# L-105 文献：按自己账户回撤减仓（组合保险 / CPPI / 回撤控制 / 止损）

读法：先看每篇的核心结论，再看「对本研究的含义」。标「二手」的条目没有读到全文，只读了摘要、出版社页面或引用它的论文，结论按二手处理。

## 1. Black & Jones（1987）——CPPI 的出处

- Fischer Black, Robert W. Jones, "Simplifying Portfolio Insurance", *Journal of Portfolio Management* 14(1), 48–51, 1987 秋季号（DOI 10.3905/jpm.1987.409131）。**二手**（维基百科、Perold–Sharpe 及多篇后续文献的转述）。
- 核心：不用期权复制，只用一条规则——**风险资产 = 乘数 m × 缓冲（账户值 − 保护线）**，其余放安全资产。账户越接近保护线，股票越少；涨了就加。Perold（1986）先在固定收益上提出，Black–Jones 推广到股票。
- 已知弱点：模型假设可以连续调仓；**一次跳空跌幅超过 1/m，保护线就会被击穿**（缺口风险，gap risk）。
- **对本研究**：C2 用的就是这条规则，保护线照 Estep–Kritzman（1988）TIPP 随历史高点上移。m 的上限由缺口风险决定，不由回测挑。

## 2. Perold & Sharpe（1988）——三种动态策略的取舍

- André F. Perold, William F. Sharpe, "Dynamic Strategies for Asset Allocation", *Financial Analysts Journal* 44(1), 16–27, 1988（1995 年重印于第 51 卷）。**二手**（CFA Institute 摘要页、Howe–Pope 2014 复检的摘要）。
- 核心：比较买入持有、恒定比例（每期调回）、CPPI、期权式组合保险。**CPPI（凸策略）跌了卖、涨了买，在单边趋势里好，在来回震荡里差；恒定比例（凹策略）正好相反。**没有一种策略在所有市场都更好，选择取决于投资者对下跌的厌恶程度和对未来走势的判断。
- 后续：Howe & Pope（2014，*Advances in Business Research*）用 1926 年起美国长样本复检，风险大体随股票比例上升，CPPI 是主要例外（同样的平均股票比例下风险结构不同）。
- **对本研究**：(1) 必须和「同平均仓位的恒定组合」比——否则回撤小可能只是股票少（D3）；(2) 来回震荡（比如 2015–2016、2018 年底）是 CPPI 的已知弱点，R6 近期段要看。

## 3. Grossman & Zhou（1993）——最大回撤约束下的最优仓位

- Sanford J. Grossman, Zhongquan Zhou, "Optimal Investment Strategies for Controlling Drawdowns", *Mathematical Finance* 3(3), 241–276, 1993（DOI 10.1111/j.1467-9965.1993.tb00044.x）。读了 IDEAS/RePEc 摘要与引用它的综述（Goldberg & Mahmoud 2014 arXiv 1404.7493）。
- 核心：投资者要求账户永远不低于「历史最高值 × α」（0 < α < 1，即最大回撤不超过 1 − α）。在常相对风险厌恶效用下，**最优风险资产金额与「账户值 − α × 历史最高值」成正比**——就是保护线随高点上移的 CPPI。新高时保护线涨得比账户快，预期仓位下降。
- 已知失效：结论建立在连续时间、连续调仓上；Klass & Nowicki（2005，*Statistics & Probability Letters* 74(3)）指出离散时间下不再保持最优长期增长性质。月度调仓就是离散时间。
- **对本研究**：C2 的保护线 F = 0.80 × 历史高点（α = 0.80，最大回撤 20%），这是理论给的形状；α 取 0.80 是因为用户目标是「回撤比大盘小」，而现行 v2.2 公开的月末最大回撤约 20%（L-074 / L-077 已公布），保护线定在「不比现行更深」。

## 4. Kaminski & Lo（2014）——止损什么时候有用

- Kathryn M. Kaminski, Andrew W. Lo, "When Do Stop-Loss Rules Stop Losses?", *Journal of Financial Markets* 18, 234–254, 2014。读了期刊摘要（RePEc）与 2013 年工作论文全文（42 页）。
- 定义（工作论文 Definition 1）：简单止损 S(γ, δ, J)——过去 J 期累计收益 < −γ 时全部转入安全资产；之后**上一期收益 ≥ δ 时重新入场**。出场看累计、入场只看一期，是有意设计的不对称（对应损失厌恶与「被蛇咬」效应）。
- 理论：**收益是随机游走时，止损的「止损溢价」一定为负**（Proposition 1：Δμ = −p₀·π ≤ 0）；收益有动量（正自相关）或存在高低两种状态时可以为正，大小与持续性成正比。止损切换到低波动资产时，无条件方差一定下降。
- 实证：期刊版用 1950–2004 年美国股票月度收益、长期国债作止损资产，**部分规则在止损期间每月多赚 50–100 个基点**。工作论文版用 1993–2011 年标普与 10 年期国债日度期货：**短窗口（日度 3–10 天）的止损溢价在大范围参数下为负；月度及更长频率（窗口 ≥ 60 个交易日）才可能为正**，夏普改善、波动下降；**出场阈值比入场阈值对结果影响更大**。阈值以各频率标准差的 −0.5 至 −1.5 倍测试，没有给出唯一最优值（作者特意报告整片参数以避免挑选）。
- **对本研究**：(1) 月度、长窗口这一边才有希望，正是本研究的口径；(2) 止损有用需要动量 / 状态切换——而 v2.2 的十个月均线已经在吃这份动量（L-027 / L-031：作用真实但很小），所以**增量很可能不大**，必须做重合率与归因（SPEC 第 5 节）；(3) X = 10% 约等于标普 6 个月收益的 1 个标准差（15% × √0.5 ≈ 10.6%），也约等于 v2.2 年化波动的 1 倍，落在作者测试的 −0.5 至 −1.5 倍区间中间；(4) 作者的「一期收益 ≥ δ 就回来」入场法放探索（X1），确认候选按任务书用「回到 Y 以内恢复」。

## 5. Lo & Remorov（2017）——交易成本可以吃掉止损的好处

- Andrew W. Lo, Alexander Remorov, "Stop-Loss Strategies with Serial Correlation, Regime Switching, and Transaction Costs", *Journal of Financial Markets* 24, 1–15, 2017。**二手**（Arratia & Dorador 2019 的转述与 ScienceDirect 摘要）。
- 核心：止损优于买入持有需要足够的收益自相关，并且能降低下行风险；但**止损—再入场的频繁进出带来的交易成本可能推翻这个结论**。
- **对本研究**：R5 成本翻倍必须过；同时报告每年平均进出次数。

## 6. Annaert, Van Osselaer & Verstraete（2009）——组合保险在随机占优意义上不占优

- Jan Annaert, Sofieke Van Osselaer, Bert Verstraete, "Performance Evaluation of Portfolio Insurance Strategies Using Stochastic Dominance Criteria", *Journal of Banking & Finance* 33(2), 272–280, 2009。读了摘要（RePEc）与 Dichtl & Drobetz（2010）的转述。
- 核心：块自助法模拟比较止损、合成看跌、CPPI 与买入持有。**买入持有在任何阶的随机占优下都不占优于组合保险，组合保险也不占优于买入持有**：保险策略收益更低、风险更低。CPPI 与合成看跌偏好**日度**调仓（尽管成本更高）。
- **对本研究**：(1) 预期是「少赚换少跌」而不是白捡，D2（年化不低于现行 − 0.5 个百分点）可能是难点；(2) 月度调仓对 CPPI 是不利口径——本研究按任务要求用月末，这一点在保留里写明。

## 7. 1987 年组合保险的教训

- Presidential Task Force on Market Mechanisms（Brady Report），1988 年 1 月；Robert J. Shiller, "Portfolio Insurance and Other Investor Fashions as Factors in the 1987 Stock Market Crash", *NBER Macroeconomics Annual* 3, 1988（读了 NBER 章节摘录与芝加哥大学出版社页面）；Hayne Leland 与 Mark Rubinstein 1976 年提出期权复制式组合保险（维基百科；Shiller 称这一术语首见于 Leland 1980 年文章，两处日期不一，按二手处理）。
- 事实：Brady 报告把组合保险列为主要因素之一——**初始下跌触发「机械、不看价格」的卖出**；10 月 19 日纽交所约 210 亿美元卖单中，三家组合保险机构的程序卖单接近 20 亿美元（NBER 章节转引）。期货持续低于现货，进一步压低价格（波士顿联储论文）。股灾后大量组合保险**被终止**，没有参与随后的反弹（NBER 章节作者认为这是理解 10 月 19 日最重要的事实之一）。
- 机制教训：(1) **缺口风险**——单日 −20% 远超任何合理的 1/m，保护线被击穿，「保险」没保住；(2) **羊群与反馈**——所有人用同一条规则同时卖，规则自己放大了下跌；(3) **跌后锁死**——被击穿后要么空仓等待、要么放弃规则，错过反弹。Arratia & Dorador（2019，*Quantitative Finance* 19(11)）在个股上也发现隔夜跳空会显著削弱止损效果。
- **对本研究**：(1) 月末口径下 1987 年 10 月整月 −22% 左右一次性发生，**月度规则在 10 月月末之前什么都做不了**，所以现行 v2.2 的最大回撤（L-077 已公布：1987 年）很可能动不了——这一点在看结果之前就写进 IDEAS；(2) C2 写明「击穿后保护线重置到当时账户值」，避免永久空仓，并报告击穿次数；(3) 1987、2009、2020 三段反弹的代价必报。

## 8. 与已有研究直接相关的旁证

- Moreira & Muir（2017，*Journal of Finance* 72(4)）波动率择时：在本站已检验为 L-019 VT1–VT3（不通过，VT3 训练期只差 0.002）与 L-020（确认部分成立，不纳入）。VT3 的同等仓位对照显示「减仓时点确实更好」（回撤浅 9–14 个百分点，主要来自 2020 年）。本研究把 VT3 的月末写法作为增量对照。
- Estep & Kritzman（1988，*Journal of Portfolio Management* 14(4)）TIPP：保护线取「历史最高账户值的固定比例」，即 C2 的棘轮保护线。**二手**。
- 发表后衰减（McLean & Pontiff 2016，*JF*）：CPPI / 止损从 1987 年起就是公开、广泛使用的规则，1987 年以后的美国数据都是「发表后」样本；本研究主窗口 1973 年起，1973–1986 年是发表前。

## 9. 开源与社区实现（只作复核参考）

- 各类 CPPI 教学实现（如 Python `cppi` 示例、EDHEC 课程笔记本）几乎都在**日度**、**单一风险资产**上演示，常用 m = 3–5、保护线 80%–90%，且通常不处理击穿后的重置与交易成本——直接比较会高估效果。
- Quantpedia / Allocate Smartly 的回撤控制、止损类公开描述多数叠加在趋势信号上，难以单独评估增量，正是本研究要拆开的东西。
- 本研究不引用任何社区回测数字作证据。

## 来源链接

- Kaminski & Lo 2014：https://ideas.repec.org/p/hhs/sifrwp/0063.html ；工作论文 https://www.smallake.kr/wp-content/uploads/2017/02/When_Do_Stop-Loss_Rules_Stop_Losses.pdf ；MIT 开放获取 https://dspace.mit.edu/handle/1721.1/114876
- Grossman & Zhou 1993：https://ideas.repec.org/a/bla/mathfi/v3y1993i3p241-276.html ；Goldberg & Mahmoud 2014 https://arxiv.org/pdf/1404.7493
- Perold & Sharpe 1988：https://rpc.cfainstitute.org/research/financial-analysts-journal/1988/dynamic-strategies-for-asset-allocation ；Howe & Pope 2014 https://abr.journals.publicknowledgeproject.org/index.php/abr/article/view/6
- Black & Jones 1987 / CPPI：https://en.wikipedia.org/wiki/Constant_proportion_portfolio_insurance
- Annaert 等 2009：https://ideas.repec.org/a/eee/jbfina/v33y2009i2p272-280.html
- 1987：https://www.nber.org/chapters/c10958.pdf ；https://www.journals.uchicago.edu/doi/10.1086/654091 ；https://www.bostonfed.org/-/media/Documents/neer/neer293a.pdf
- Arratia & Dorador 2019（含 Lo & Remorov 2017 的转述）：https://upcommons.upc.edu/handle/2117/169672
