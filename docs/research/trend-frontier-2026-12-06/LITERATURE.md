# L-131 文献（趋势防下跌与执行速度族，2026-12-06）

只列真正打开过的来源；「全文」= 读到正文与表格，「只读摘要」= 只读到摘要 / 出版信息 / 二手转述。

## 1. Goulding, Harvey & Mazzoleni (2023)「Momentum turning points」，JFE 149(3): 378–406 —— 全文（2020-12 工作论文版，AEA 2021 会议稿）

- 做法：慢信号 = 过去 12 个月平均月超额收益的正负，快信号 = 上个月的正负。两者组合出四种状态：牛（都正）、修正（慢正快负）、熊（都负）、反弹（慢负快正）。权重 w = (1 − a)·慢 + a·快，a 是「速度」。静态中速 MED（a = 0.5）在两者分歧的月份空仓。
- 美国 1969–2018（Ken French 市场超额收益）各状态之后下个月的年化平均超额收益：牛 9.5%、修正 6.5%、熊 −7.7%、反弹 9.6%；年化波动 11.3 / 17.8 / 20.8 / 17.3%；出现频率 48.3 / 24.5 / 16.7 / 10.5%。修正和反弹合起来占三分之一以上的月份。
- 静态速度（表 2，多空、毛收益）：夏普 SLOW 0.41、a = 0.25 为 0.48、MED 0.51、a = 0.75 为 0.44、FAST 0.34；持有市场 0.38。
- **动态速度 DYN**（命题 5）：只在修正 / 反弹之后另定速度，用估计窗口里各状态的一、二阶矩按闭式公式算 âCo、âRe，截到 [0, 1]。用 1926-07 至 1968-12 估计、1969–2018 评估：DYN 夏普 0.524（âCo 0.00，âRe 0.58），为事后最优的 92%；各种起点的效率 92%–98.8%。结论「修正之后放慢（继续信慢信号）、反弹之后加快（信快信号）」。
- **样本外 / 跨市场**（表 9，2004–2018，用 1980-02 以前估计）：11 国里 9 国 DYN 夏普高于全部静态速度，意大利、日本例外；各国中位数 (âCo, âRe) = (0.00, 0.81)，统一用这对参数的「DYN Common」与各国自估几乎一样。
- 已知局限：多空、不计成本（作者估计成本远小于 alpha）；样本到 2018；估计窗口早于评估窗口，但状态定义本身是作者选的（12 个月 / 1 个月）。**本站相关性**：它正对着本站趋势研究的老问题——十个月均线「全周期一半赚一半亏、晚一个月就亏」（L-031），毛病就出在转折点。

## 2. Goulding, Harvey & Mazzoleni (2023)「Breaking Bad Trends」，FAJ（2023-11-20 在线，DOI 10.1080/0015198X.2023.2270084）—— 全文

- 43 个期货市场（11 个股指、8 个债券、24 个商品），1990–2022。一年里转折点（12 个月与 1 个月信号方向不同的月份）每多一个标准差（+0.47 个 / 年），10% 波动的多资产 12 个月趋势组合年收益少约 8.9 个百分点。
- 2009–2019 年扩张期转折点变多，静态 12 个月趋势年化只有 0.3%（全期 6.4%），动态趋势（12 个月慢、2 个月快）同期 3.4%，近一半来自转折点之后。
- 成本：动态策略换手更高，单边成本低于 29 个基点时仍胜过静态策略。
- 注 8：均线交叉与静态混合的时序动量本质等价（Levine-Pedersen 2016），动态速度和均线交叉不同。**这是本轮确认候选「换写法而不是换参数」的依据。**

## 3. Huang, Li, Wang & Zhou (2020)「Time series momentum: Is it there?」，JFE 135(3): 774–794 —— 只读摘要（含 Alpha Architect / SMU 库条目）

- 55 个资产逐个回归，样本内外都几乎看不到时序动量；合并回归的大 t 值过不了自助法临界值。时序动量策略能赚钱，但和「按历史平均收益持仓」的策略差不多，不需要可预测性。
- 含义：单一资产的趋势择时证据本来就弱，单个指数上的好结果要按偶然看待——与本站 L-027 / L-031「作用真实但很小」一致。

## 4. Levine & Pedersen (2016)「Which Trend Is Your Friend?」，FAJ 72(3): 51–66 —— 只读摘要

- 均线交叉和时序动量都是对过去收益的线性滤波，可以互相表示（「趋势签名图」）。含义：把十个月均线换成别的窗口、别的均线，都只是换参数（LEDGER 规则 3 意义上的同义改法）。

## 5. Hurst, Ooi & Pedersen (2017)「A Century of Evidence on Trend-Following Investing」，JPM —— 只读摘要（AQR 页面）

- 1880 年起模拟的多资产时序动量在 110 年里持续赚钱；金融危机后跨市场相关上升、表现变弱。论文本身是多资产组合（1/3/12 个月平均、按波动定仓），**不是**单个股指择时，不能直接搬到「标普持有 / 现金」上。

## 6. Zakamulin 均线择时系列 —— 只读摘要

- 「Revisiting the Profitability of Market Timing with Moving Averages」：去掉前视后，均线策略最多只比持有略好。
- 「A Comprehensive Look at the Empirical Performance of Moving Average Trading Strategies」（155 年数据）：样本后半段没有统计显著的超额；择时规则主要在熊市里胜出（1870 / 1900 / 1930 / 1970 / 2000 年代）。
- JAM (2014)「The real-life performance of market timing with moving average and time-series momentum rules」：加成本、做样本外后，表现「被严重高估」。
- 含义：单指数均线择时能做的主要是**防守**（少跌），不是多赚；本轮候选都按防守型写。

## 7. Liu & Tsyvinski (2021)「Risks and Returns of Cryptocurrency」，RFS 34(6): 2689–2727 —— 只读摘要（NBER w24877）

- 比特币、瑞波、以太坊有很强的时序动量效应（工作论文：日度与周度频率都显著），对股票与宏观因子暴露很小。这是「趋势规则搬到加密」的主要学术依据。

## 8. Detzel, Liu, Strauss, Zhou & Zhu (2021)「Learning and predictability via technical analysis: Evidence from bitcoin and stocks with hard-to-value fundamentals」，Financial Management 50(1): 107–137 —— 只读摘要

- 理论上，基本面难估值的资产，理性学习会让均线规则有预测力；用比特币做实证。为 L-039 的 MA200 提供机制解释；具体数字未读到全文，不引用。

## 9. Zarattini, Pagani & Barbon (2025)「Catching Crypto Trends: A Tactical Approach for Bitcoin and Altcoins」，Swiss Finance Institute RP 25-80 —— 只读摘要

- 多个不同回看期的唐奇安通道趋势模型等权合成，按波动定仓；在无幸存者偏差的 2015 年起全部币种上，前 20 流动性币轮动组合扣费夏普 > 1.5、相对比特币年化 alpha 10.8%。只有摘要，比特币单币数字未核实；发表时间短，没有发表后样本。

## 10. Hoffstein, Sibears & Faber「Rebalance Timing Luck: The Difference between Hired and Fired」（Journal of Index Investing 10(1)）与 Hoffstein, Faber & Braun「The (Dumb) Luck of Smart Beta」（SSRN）—— 只读摘要（Newfound 页面）

- 同一规则只因调仓日期不同带来的业绩差（「调仓时点运气」）常超过每年 100 个基点；把资金分成 N 份、在不同日期调仓（分批 / tranching），时点运气降为 1/N 量级，且不回归均值。
- 含义：对本站「按周还是按月」（L-050）和「缓冲带」（L-115）的问题，文献给的第三条路是**分批**，而不是更快或更慢。

## 11. 发表后衰减与多重检验

- McLean & Pontiff (2016, JF)：公开发表后的异象收益平均下降约三成到五成以上；Harvey, Liu & Zhu (2016, RFS)：新因子 t 值门槛应在 3 左右。本轮的美国数据已被用过上百次（LEDGER 合计），结论最高「历史未证伪」；加密只有 2012 年起约 14 年，且 MA200 广为人知。

## 开源实现（详见 FRONTIER.md）

- `kieranjwood/slow-momentum-fast-reversion`（GitHub，约 280 星）：Wood-Roberts-Zohren「Slow Momentum with Fast Reversion」（深度学习 + 变点检测）的代码，思路与 GHM 相同（慢趋势里识别快速反转），但要训练神经网络、期货数据，不适合本站的透明规则。
- `hugo2046/QuantsPlaybook`（约 7,000 星）「C-择时类」：广发证券 2017「低延迟趋势线（LLT）与交易择时」复现、ICU 均线、RSRS 等；LLT 是二阶低通滤波，减少均线滞后。只核实了目录与报告存在，notebook 过大没读全文。
- 没找到 GHM 四状态的公开实现；本轮按论文公式自写。
