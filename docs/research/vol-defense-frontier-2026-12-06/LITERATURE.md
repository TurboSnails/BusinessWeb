# L-132 文献：波动管理、综合策略结构与防守资产（2026-12-06）

**读到什么程度**：本轮在 2026-12-06 用 WebSearch / WebFetch 检索。期刊全文 PDF 在本机无法解析（没有 pdftotext / pdftoppm，SSRN、出版社页面多数 403），所以下表除特别注明外都是 **「只读摘要」**：读的是期刊或作者主页的摘要、RePEc / CFA Institute 书目页，以及 Alpha Architect、Man Institute、Portfolio Optimizer、Allocate Smartly 的公开转述。数字只写摘要里明确给出的；没给的不写。旧研究已经全文核对过的文献（Kaminski-Lo 2014、Keller-Keuning 2018、Molenaar 等 2024、Neville 等 2021、Hurst-Ooi-Pedersen 2017 等）沿用各自目录的 `LITERATURE.md`，这里不重复。

## 1. 与两个确认候选直接相关

| # | 文献 | 出处 | 核心结论（摘要层面） | 发表后 / 样本外 | 已知问题 | 读到 |
|---|---|---|---|---|---|---|
| 1 | Frazzini, A. & Pedersen, L. H., "Betting Against Beta" | *JFE* 111(1): 1–25, 2014（NBER WP 16601，2010） | 不能借钱或受保证金约束的投资者会去追高贝塔资产，把它们的价格抬高；低贝塔资产经风险调整后收益更高。美股、20 个海外股市、国债、公司债、期货里都成立；融资变紧时 BAB 收益低 | 2010 年工作论文之后多篇独立复现；Jensen-Kelly-Pedersen 2023 认为多数因子主题在 93 国样本外可复现（低风险主题是其中之一，摘要没单独给数字） | BAB 是多空、加杠杆的版本；只做多、不加杠杆时，好处变成「同样收益、更低波动」，而不是更高收益 | 只读摘要 |
| 2 | Blitz, D. & van Vliet, P., "The Volatility Effect: Lower Risk Without Lower Return" | *JPM* 34(1), 2007（SSRN 980865） | 全球低波十分位对高波十分位每年阿尔法差约 12%（1986–2006）；美国、欧洲、日本分别成立 | — | 等权十分位，含小盘 | 只读摘要 |
| 3 | Blitz, D., van Vliet, P. & Baltussen, G., "The Volatility Effect Revisited" | *JPM* 46(2), 2020（SSRN 3442749，2019） | 波动本身是低风险异象的主要来源，跨市场持续存在，不能被价值、盈利、利率敞口解释；换手低；没有证据显示正在被套利掉 | 这篇本身就是 2007 年之后约 12 年的发表后复查 | 作者来自做低波产品的 Robeco，利益相关 | 只读摘要 |
| 4 | Novy-Marx, R., "Understanding Defensive Equity" | NBER WP 20591，2014 / 2016 修订 | 防守（低波、低贝塔）策略的表现大部分可被规模、盈利能力、估值三个敞口解释；反过来不成立。高波股票偏小、不赚钱、成长 | — | 是对 #2、#3 的主要反驳：低波的超额是不是「独立的」有争议；但对我们只关心「组合能不能少跌」影响不大 | 只读摘要 |
| 5 | Kritzman, M. & Li, Y., "Skulls, Financial Turbulence, and Risk Management" | *FAJ* 66(5): 30–41, 2010 | 「金融湍流」= 一组资产收益相对历史均值、协方差的马氏距离（同时捕捉幅度异常和相关性异常）。湍流期风险溢价的回报明显更低，且湍流有持续性（会延续几周）；可用来压力测试、构造抗湍流组合、按湍流缩放风险敞口 | 原文样本 1980-01 至 2009-04（Portfolio Optimizer 转述）。Portfolio Optimizer 用 2009-04 至 2022-03 周度 SPY / SHY 自测「湍流高就降仓」，平均仓位约一半时周度最大回撤约 6% 对持有约 32%，但缩放方法没公开、没扣成本，只是博客 | 原文的缩放应用是 G10 套息交易，不是股票择时；学术上没有找到直接的「湍流择时股票」同行评审样本外检验 | 只读摘要 + 博客转述 |
| 6 | Kinlaw, W. & Turkington, D., "Correlation Surprise" | *J. Asset Management* 14, 2013 / 2014 | 把湍流拆成「幅度惊奇」和「相关性惊奇」；控制波动后，相关性惊奇期风险更高、风险溢价回报更低 | — | — | 只读摘要（Springer 书目） |
| 7 | Kritzman, M., Page, S. & Turkington, D., "Regime Shifts: Implications for Dynamic Strategies" | *FAJ* 68(3): 22–39, 2012 | 用马尔可夫状态（含湍流状态）预测去缩放风险溢价敞口，样本外胜过恒定敞口，对「怕大亏」的投资者好处最大 | 文章本身报告样本外 | 状态模型参数多 | 只读摘要 |

## 2. 波动管理（vol-confirm / vol-target / divergent-vol 的背景）

| # | 文献 | 出处 | 核心结论 | 发表后 / 样本外 | 读到 |
|---|---|---|---|---|---|
| 8 | Moreira, A. & Muir, T., "Volatility-Managed Portfolios" | *JF* 72(4): 1611–1644, 2017 | 按上月已实现方差的倒数缩放月度敞口，市场组合阿尔法约 4.9%/年；价值、动量、盈利、投资、套息都有 | 见 #9–#12 | 只读摘要 |
| 9 | Cederburg, S., O'Doherty, M., Wang, F. & Yan, X., "On the Performance of Volatility-Managed Portfolios" | *JFE* 138(1): 95–117, 2020 | 103 个股票策略：直接比较时波动管理**不系统性**胜过不管理；回归阿尔法为正（与 #8 一致），但实时可执行的版本确定性等价收益与夏普通常更低，原因是张成回归系数不稳定 | 这就是样本外检验 | 只读摘要 |
| 10 | Barroso, P. & Detzel, A., "Do Limits to Arbitrage Explain the Benefits of Volatility-Managed Portfolios?" | *JFE* 140(3): 744–767, 2021 | 扣交易成本后，除市场以外的因子做波动管理阿尔法为零、夏普显著更低；**市场组合是例外**，但只在投资者情绪高的时期有效 | — | 只读摘要 |
| 11 | Wang, F. & Yan, X., "Downside Risk and the Performance of Volatility-Managed Portfolios" | *JBF* 131: 106198, 2021 | 用下行波动（只算负收益）缩放，比用总波动显著更好，实时版本也成立 | 摘要强调样本外实时交易 | 只读摘要 |
| 12 | DeMiguel, V., Martín-Utrera, A. & Uppal, R., "A Multifactor Perspective on Volatility-Managed Portfolios" | *JF* 79(6): 3859–3891, 2024 | 单因子波动管理样本外失效、扣成本后不成立（引用 #9、#10）；多因子条件组合样本外、扣成本后仍胜过无条件组合；市场波动上升时因子风险价格普遍下降 | 文章报告样本外与扣成本 | 只读摘要（LBS 仓库页） |
| 13 | Bongaerts, D., Kang, X. & van Dijk, M., "Conditional Volatility Targeting" | *FAJ* 76(4): 54–71, 2020 | 常规波动目标在全球股市并不稳定改善表现，回撤可能更大；只在波动处于高、低极端时调整敞口（条件波动目标）跨市场改善夏普、减小回撤、换手与杠杆低。原因：高波动期波动聚集更强 | — | 只读摘要 |
| 14 | Harvey, C. R., Hoyle, E., Korgaonkar, R., Rattray, S., Sargaison, M. & Van Hemert, O., "The Impact of Volatility Targeting" | *JPM* 45(1): 14–33, 2018 | 60 多种资产：波动目标降低极端收益概率；对风险资产（股票、信用）及含大量风险资产的平衡 / 风险平价组合提高夏普，对债券、汇率、商品几乎无影响；机理是杠杆效应（收益与波动变化负相关），等于叠加了短期趋势 | — | 只读摘要 + Man Institute 转述 |
| 15 | Liu, F., Tang, X. & Zhou, G., "Volatility-Managed Portfolio: Does It Really Work?" | *JPM* 46(1): 38–51, 2019 | 股票市场上典型的波动择时应用有前视偏差（全样本定缩放常数） | — | 只读摘要 |
| 16 | Daniel, K. & Moskowitz, T., "Momentum Crashes" | *JFE* 122(2): 221–247, 2016 | 动量崩溃发生在「恐慌」状态（下跌之后、波动高），与市场反弹同时，部分可预测 | — | 只读摘要 |

## 3. 防守资产与综合策略结构

| # | 文献 | 出处 | 核心结论 | 读到 |
|---|---|---|---|---|
| 17 | Brixton, A., Brooks, J., Hecht, P., Ilmanen, A., Maloney, T. & McQuinn, N., "A Changing Stock–Bond Correlation: Drivers and Implications" | *JPM* 49(4), 2023（AQR） | 股债相关主要取决于增长与通胀波动的相对大小及两者的相关，不是通胀水平；简单模型解释美国长期股债相关变化约 70%；通胀不确定性持续偏高时，应增加动态另类（趋势等）和商品来补分散 | 只读摘要 |
| 18 | Rattray, S., Granger, N., Harvey, C. R. & Van Hemert, O., "Strategic Rebalancing" | *JPM* 46(6): 10–31, 2020 | 按月再平衡的 60/40 在持续行情里回撤比买入持有深约 5 个百分点；拿 10% 放趋势跟踪能把平均回撤改善约 5 个百分点；按趋势推迟再平衡也有 2–3 个百分点 | 只读摘要 + Man Institute 转述 |
| 19 | Levine, A. & Pedersen, L. H., "Which Trend Is Your Friend?" | *FAJ* 72(3): 51–66, 2016 | 时间序列动量与均线交叉的一般形式等价；重要的是执行（成本、仓位、风控），不是挑哪种趋势滤波 | 只读摘要 |
| 20 | López de Prado, M., "Building Diversified Portfolios that Outperform Out of Sample" | *JPM* 42(4), 2016 | 层次风险平价（HRP）：先按相关性聚类，再递归二分配权，避免协方差求逆。模拟里样本外方差低于最小方差和逆方差 | 只读摘要；后续公开复查（硕士论文、博客）结论不一：有的发现 HRP 对协方差误设更不稳健、等风险贡献方差更低 |
| 21 | Keller, W. & Keuning, J. W., "Dual and Canary Momentum with Rising Yields/Inflation: Hybrid Asset Allocation (HAA)" | SSRN 4346906，2023 | TIP 动量作金丝雀，转负时全部转 IEF / 现金；是 BAA（SSRN 4166845，2022）的简化版 | Allocate Smartly 2023-03-03 复查页（已读）：1971 年起回测，1997 年前 TIPS 为模拟；用 IEF 代替 TIP 的好处大多出现在 1990 年代中期以前；TIP 信号在最近十年较弱；页面没有发表后实盘数字 |
| 22 | Jensen, T. I., Kelly, B. & Pedersen, L. H., "Is There a Replication Crisis in Finance?" | *JF* 78(5): 2465–2518, 2023 | 多数因子可复现、可归为 13 个主题，并在 93 国新样本外成立（对照 Hou-Xue-Zhang 2020 的 35% 复现率） | 只读摘要 |
| 23 | Pástor, Ľ. & Sikorskaya, T. 等，"The Hidden Cost of Stock Market Concentration" | Chicago Booth BFI 工作论文，2026-05 | 被分散化规定强制减持集中大盘成长股的基金事后风险调整收益约低 28 个基点；集中度本身不可靠地预测未来收益（另见 State Street、S&P DJI 的实务研究） | 只读摘要（检索摘要转述） |

## 4. 怎么用这些文献

1. **波动目标这条路已经被反复证伪到「只剩市场组合、只在部分时期」**（#9、#10、#12）。本站 L-019 / L-020 的 VT3 结论（回撤明显更浅、收益少约 1 个百分点、训练期夏普差 0.002）与 #9 的「实时版本不稳定」一致。条件波动目标（#13）、下行波动（#11）是最有文献支撑的两个改法，但它们都是「换缩放函数 / 换风险估计」的波动目标参数变体，L-019 的冷却期到 2027-02-23，本轮按补充任务书只写进 FRONTIER.md，不计算。
2. **「不借钱」正是 #1 的前提**：不能加杠杆的人追高贝塔，低波 / 低贝塔资产因此长期性价比更高。对综合策略来说，这指向「股票部分换成低波资产」而不是「降仓位」——这是旧研究没测过的方向（L-026 只做 30% 倾斜、1934–1972 主窗口；L-081 测的是动量 / 盈利）。#4 提醒低波的超额可能来自盈利与估值敞口，#3 说它发表后仍在。→ 确认候选 C1。
3. **湍流（#5–#7）是和「波动」不同的信号**：它看的是一组板块收益「幅度 + 相关结构」是否异常，危机时板块间相关性突变会被捕捉，而单一指数的波动看不到。文献的直接证据是「湍流期风险溢价低、湍流持续」，但股票择时的样本外证据只有博客级别。→ 确认候选 C2，按文献写死 120 个月窗口、80% 分位（Kritzman-Li 的五分位做法）、湍流时股票减半。
4. 防守资产（#17–#19）：股债相关的新研究强化了「通胀不确定期需要趋势 / 商品」，和 L-085 的事后发现（一直一半管理期货一半黄金更好）同向；但「按状态选防守资产」在冷却期内（至 2027-02-28），本轮只把「湍流时减下来的仓位放管理期货」作为探索。
