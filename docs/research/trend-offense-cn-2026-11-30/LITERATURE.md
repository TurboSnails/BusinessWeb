# L-088 文献：趋势规则装在高波动 / 高弹性资产上，能不能变成「进攻」

2026-11-30 写定，在任何候选收益计算之前。按与本题的相关度和可靠度排序；每篇记作者、年份、期刊、核心结论、样本外 / 发表后表现、已知失效。标「已核对原文」的读过全文对应段落，其余只读过摘要 / 正式摘要转述，已注明。

## A. 「趋势过滤在高波动资产上增益更大」——用户假设的直接文献

### A1. Han, Yang & Zhou (2013), "A New Anomaly: The Cross-Sectional Profitability of Technical Analysis", *Journal of Financial and Quantitative Analysis* 48(5): 1433–1461

- **结论**：把 NYSE/Amex 股票按上一年日波动分成 10 组（1963-07 至 2009-12），对每组组合用 10 日均线择时（站上持有、跌破换国库券），择时减去持有的收益差为正，**并且从低波动组到高波动组基本单调增加**（年化 8.42% 至 18.70%，CAPM α 9.31% 至 21.76%；最高波动组略低于次高组，打破单调）。20、50、100、200 日均线结论相同但幅度随回看变长而变小，200 日仍多在年化 5% 以上。按信息不确定性的其他代理变量分组也有同样结果。
- **核对程度**：摘要（Cambridge Core）+ CFA Institute Digest 2014-08 的正式摘要；全文付费，未读到表格。
- **已知问题 / 与本题的距离**：
  1. 组合是按波动分组的**等权小盘股组合**，短期自相关（非同步交易）会让 10 日均线的好处被高估，CFA 摘要者也质疑高频切换的成本；流动性很好的宽基指数 / ETF 上不应期待同样幅度。
  2. 研究的是「择时 − 持有」的差，不是「高波动资产择时」对「低波动资产持有」——后者才是本研究的门槛比较（对沪深 300 全收益持有）。
  3. 2009 年以后、发表以后的表现论文没有覆盖；McLean & Pontiff (2016) 的平均衰减约三成应计入。
- **对本研究的含义**：这是「同一条趋势规则在越颠簸的资产上越值钱」最直接的学术出处，支持把确认候选写成进攻型，但幅度预期应明显打折。

### A2. Clare, Seaton, Smith & Thomas (2015), "Size Matters: Tail Risk, Momentum and Trend Following in International Equity Portfolios", University of York Discussion Paper 15/06（后刊于 *Journal of Investing*）

- **结论**（已核对原文第 3.4、3.6 节与表 3）：MSCI 20 个发达、20 个新兴市场的大 / 中 / 小盘指数（1995-06 至 2013-05，小盘 2002 起），月末高于 10 个月均线持有、否则国库券。趋势过滤让各规模组的**最大回撤都从约 60% 降到约 20%**，波动下降约 8 个百分点，年化在发达市场高约 2 个百分点；2002–2013 年发达市场择时后年化从大盘 9.36% → 中盘 12.16% → 小盘 15.05%，**四因子 α 从大盘到小盘单调上升**（每月 0.58% → 0.91%，新兴市场中盘最高 1.38%）。叠加相对动量后收益更高但波动同比上升、夏普基本不变。
- **已知问题**：是**跨国等权组合**（本身已高度分散），单一市场单一指数上的效果会更差；样本止于 2013 年，没有覆盖 2015–2026 年的假破位；作者团队相同的几篇（Clare et al. 2013 *JAM*「Breaking into the Blackbox」、2014「When Growth Beats Value」）结论方向一致，不算独立证据。
- **对本研究的含义**：支持「回撤被砍到相近水平、但小盘 / 高弹性资产的趋势版收益更高」这一机制；但「年化高 2 个百分点」是对**同一资产持有**，本研究要的是对沪深 300 持有高 2 个百分点，二者不同。

### A3. Faber (2007), "A Quantitative Approach to Tactical Asset Allocation", *Journal of Wealth Management* 9(4)（2013 更新版）

- **结论**：月末收盘高于 10 个月简单均线就持有、否则现金；美股 1901 年以来与 5 类资产 1973 年以来，收益与持有相近、波动与最大回撤大幅降低。本研究 C2 的「趋势确认」直接沿用这一写法，不调参。
- **样本外 / 发表后**：2008 年躲过大部分下跌；2010 年代多次假破位。站内 L-027（美国 1872–1934）、L-031（14 国 1975–2025）、L-083（港股 1988–2026）都检验过：时机信息真实但幅度小，**晚一个月执行后好处明显缩水**。
- **已知问题**：非顶刊；规则被大量使用后可能拥挤。

### A4. Moskowitz, Ooi & Pedersen (2012), "Time Series Momentum", *Journal of Financial Economics* 104(2): 228–250；Hurst, Ooi & Pedersen (2017), "A Century of Evidence on Trend-Following Investing", *Journal of Portfolio Management* 44(1)

- **结论**（HOP 2017 已核对原文）：58 / 67 个期货市场，1、3、12 个月趋势信号在 1880–2016 年每个十年都为正；在美股极端涨跌年份表现最好（「微笑」）；信号晚一个月仍多数十年为正，但变弱，短回看变弱更多。
- **与本题的距离**：多空、按波动率缩放、跨 60 多个市场分散；按波动缩放恰恰意味着**高波动资产拿到更小的仓位**，文献并没有说「把趋势规则装在高波动资产上满仓」更好。股指名单不含 A 股（L-083 已核对 HOP 附录 A）。
- **已知问题**：2009 年以后收益明显变低（论文自己讨论了 2008 年后的弱势）。

### A5. 反方：Huang, Li, Wang & Zhou (2020), "Time Series Momentum: Is It There?", *JFE* 135(3)；Zakamulin (2014), "The Real-Life Performance of Market Timing with Moving Average and Time-Series Momentum Rules", *Journal of Asset Management* 15(4)

- **结论**：逐个资产几乎看不到时间序列可预测性；趋势策略利润大多可以用「按历史平均收益决定多空」解释（Huang 等）。扣除数据挖掘与成本后，均线 / 动量择时的真实表现被严重高估，主要好处是波动低约三成（Zakamulin）。（两篇的摘要与结论此前已为 L-083 核对。）
- **对本研究的含义**：单一指数上趋势规则的价值主要在**少跌（防守）**，不是**多赚（进攻）**。用户的假设等于说：「把少跌的本事装在一个本身涨得多也跌得多的资产上，少跌那部分换来的空间，被资产自身的高收益填满」。这要求高弹性资产的**长期收益本身就高于沪深 300**，而不是靠规则创造收益——所以必须同时报告「一直持有高弹性指数」和「同平均仓位恒定持有」两个对照。

## B. 行业 / 主题动量与「大主线」——只放探索的依据

### B1. Moskowitz & Grinblatt (1999), "Do Industries Explain Momentum?", *Journal of Finance* 54(4): 1249–1290

- **结论**：美股行业动量很强，控制规模、价值、个股动量后仍显著；个股动量的大部分可以由行业动量解释（12 个月个股动量除外）。
- **发表后 / A 股**：站内 L-012（Ken French 49 行业）「统计通过、不可直接执行」；L-052（A 股申万一级主线 + 成交额集中）两个候选都不通过、随机行业安慰剂 p 0.65 / 0.87；因子实验室第 11 轮 A 股行业动量也不通过。A 股中期动量偏弱、反转常见（Wu 2004 HKIMR 工作论文；Shi & Zhou 2017 *Physica A* 指数层面短期动量、长期反转，且强烈依赖回看与持有期——**非金融顶刊**）。
- **对本研究的含义**：「按动量挑最强主题再套规则」即使加了择时，选品那一步仍是 A 股证据弱的行业动量，**只能放探索（E11）**。科创 50、半导体、券商这些主题是**看过近几年行情后点名的**（Train 优选名单里就有 588000、512480），属于事后挑出，只放探索。

## C. A 股市场特征

### C1. Liu, Stambaugh & Yuan (2019), "Size and Value in China", *Journal of Financial Economics* 134(1): 48–69

- **结论**：由于 IPO 管制，最小的 30% 股票有大量「壳价值」（典型股票市值约三成来自壳价值），构造中国规模因子时要剔除；规模、价值（E/P）在 A 股是重要因子。
- **对本研究的含义**：中证 1000、中证 500 在 2010–2016 年的强势有相当一部分可能来自壳价值；2017 年后 IPO 提速、注册制推行后壳价值被压缩，**小盘弹性的历史收益不一定能延续**。创业板（成长、高波动）与中证 1000（小盘）都受这一影响。所以门槛之外必须报告「一直持有该指数」，并逐段（2015、2018、2021–2024、2024-09 以后）看规则的增量从哪里来。

## D. 衰减与多重检验

- **McLean & Pontiff (2016), *Journal of Finance* 71(1)**：97 个异象发表后收益平均下降约 32%。A1、A2 的结果都在发表前样本里。
- **Harvey, Liu & Zhu (2016), *Review of Financial Studies* 29(1)**：新因子应要求 t > 3。本研究只有 2 个事先写定的候选，用循环平移安慰剂 + Holm 校正，不靠 t 值；而且朋友规则本身是 2026-11 看着 2019 年后的 ETF 行情定的，2019 年后都不算检验（L-063 第四节第 6 条）。

## 来源

- Han, Yang & Zhou 2013：https://ideas.repec.org/a/cup/jfinqa/v48y2013i05p1433-1461_00.html ；CFA Digest 摘要：https://rpc.cfainstitute.org/research/cfa-digest/2014/08/a-new-anomaly-the-cross-sectional-profitability-of-technical-analysis-digest-summary
- Clare, Seaton, Smith & Thomas 2015：https://www.york.ac.uk/media/economics/documents/discussionpapers/2015/1506.pdf
- Hurst, Ooi & Pedersen 2017：https://fairmodel.econ.yale.edu/ec439/hurst.pdf ；https://www.aqr.com/Insights/Research/Journal-Article/A-Century-of-Evidence-on-Trend-Following-Investing
- Moskowitz, Ooi & Pedersen 2012：https://econpapers.repec.org/RePEc:eee:jfinec:v:104:y:2012:i:2:p:228-250
- Huang, Li, Wang & Zhou 2020：https://econpapers.repec.org/RePEc:eee:jfinec:v:135:y:2020:i:3:p:774-794
- Zakamulin 2014：https://link.springer.com/article/10.1057/jam.2014.25
- Moskowitz & Grinblatt 1999：https://ideas.repec.org/a/bla/jfinan/v54y1999i4p1249-1290.html
- Shi & Zhou 2017：https://ideas.repec.org/a/eee/phsmap/v483y2017icp309-318.html
- Liu, Stambaugh & Yuan 2019：https://www.nber.org/papers/w24458.pdf （JFE 134(1)，DOI 10.1016/j.jfineco.2019.03.008）
- Faber 2007、McLean & Pontiff 2016、Harvey-Liu-Zhu 2016：见 `docs/research/hk-timing-2026-11-30/LITERATURE.md` 的核对记录。
