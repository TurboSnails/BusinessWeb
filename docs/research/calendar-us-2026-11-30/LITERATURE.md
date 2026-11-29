# L-079 文献：日历效应作仓位规则（美股）

读于 2026-11-30。全文多在付费墙后，下面的数字来自摘要、出版方页面和可信的二手摘要（CFA Institute、IDEAS/RePEc、CXO Advisory），出处写在每条后面；没能核实到原文的写明「未核实原文」。

## 1. 万圣节 / 五月卖出（本研究的确认候选只用这一条）

| # | 文献 | 样本 | 核心结论 | 样本外 / 发表后 | 已知问题 |
|---|---|---|---|---|---|
| 1 | Bouman & Jacobsen（2002），*American Economic Review* 92(5): 1618–1635，"The Halloween Indicator, 'Sell in May and Go Away': Another Puzzle" | 37 国，1970-01 至 1998-08 月度；英国另有更长的历史 | 11–4 月收益高于 5–10 月：36/37 国方向一致，20 国显著；5–10 月收益接近 0、常低于现金；不是某个行业专有 | —（原始发现） | 美国一国的显著性不强（Maberly & Pierce 批评的正是美国部分） |
| 2 | Andrade, Chhaochharia & Fuerst（2013），*Financial Analysts Journal* 69(4): 94–105，"'Sell in May and Go Away' Just Won't Go Away" | 同 37 国，1998-11 至 2012-04（原文样本之后） | 发表后仍在，11–4 月平均比 5–10 月高约 10 个百分点（半年），大小与原文相近；择时信息比率约 0.34 | **是**：这是对原文的真正样本外检验 | 未核实原文细节（CFA 会员内容）；没有扣税 |
| 3 | Zhang & Jacobsen（2013），*Review of Finance* 17(5): 1743–1785，"Are Monthly Seasonals Real? A Three Century Perspective" | 英国 1693–2009 月度（早期成分股极少） | 多数「单月效应」只在某段时期出现（一月效应 1830 年代才出现），「每个月都有过 50 年的风光」；**冬夏差是少数在每个 50 年、100 年子样本都为正的**，11–4 月比 5–10 月每月高约 0.56%；**5–10 月一般跑不赢现金，只有 1930 年代至 1950 年代例外** | 300 年长样本本身就是对短样本挑选偏差的检验 | 早期数据质量差；二手摘要（CXO Advisory）转述 |
| 4 | Zhang & Jacobsen（2021），*Journal of International Money and Finance* 110: 102268，"The Halloween indicator, 'Sell in May and Go Away': Everywhere and all the time" | 全部可得股指，62,962 个月度观测（工作论文版：108 国、最长 319 年） | 11–4 月平均比 5–10 月高约 4 个百分点；全球 5–10 月超额收益约 −1%，常显著为负；工作论文版：31 个十年段中 24 段为正，近 50 年平均 6.3 个百分点，1991–2000 年最强；英国 10 个 30 年段中 9 段策略胜过持有，例外是 1941–1970 | 1998-10 至 2011-04 的 37 国：毛收益 31/37 胜过持有，风险调整后 36/37 | 价格指数不含股息（偏向策略）；不可直接交易；忽略换仓成本 |
| 5 | Maberly & Pierce（2004），*Econ Journal Watch* 1(1): 29–46；Witte（2010）回应，*Econ Journal Watch* 7(1): 91–98 | 美国 | Maberly & Pierce：美国的效应主要由两个负的极端月份（1987-10、1998-08）造成，去掉就不显著；Witte 用稳健回归反驳，认为美国效应仍显著、大小与原文相近 | — | **对美国这一点有争议**；本研究的 v2.2 回撤点若落在 1987-10 / 2008-09～10，就会被「去掉最好一段」检验到 |
| 6 | Dichtl & Drobetz（2014），*Finance Research Letters* 11(2): 112–121；同作者 2015，*International Review of Financial Analysis* 38: 29–43 | 美欧 5 个指数 | 用抗数据挖掘的 SPA 检验与自助法，**不能确认**万圣节策略胜过持有或其他按月季节策略；2015 年文认为效应近年明显减弱甚至消失 | 与 #2、#4 结论相反 | 他们比较的是「全进全出」对持有，不是降一档的叠加 |

**对本研究的含义**：
- 证据最强、最一致的是「5–10 月的股票超额收益低」这一面，而不是「11–4 月特别高」。所以「夏季降仓」（防守型）的文献依据比「冬季加仓」（进攻型）强；后者只是同一个冬夏差的另一种用法。
- 美国一国、近几十年的证据有争议（#5、#6），而 1987-10、2008-09～10 这类月份对美国结果影响很大。**1930–1950 年代夏季溢价为正**（#3、#4 的英国例外段）提示 Ken French 1926–1972 这一段可能对规则不利——这是事前写下的预期，结论不通过时不得事后归因为「特殊时期」。
- 学术界已在含美国的长样本上看过冬夏差（#4 用了全部可得指数），所以本研究的 1871–1972 独立段**对本项目是首次评估季节性，对学术界不是样本外**。通过只是弱证据，不通过才是强证据（同 L-027 的说法）。

## 2. 月末月初效应（只进探索）

| # | 文献 | 样本 | 核心结论 | 样本外 / 已知问题 |
|---|---|---|---|---|
| 7 | Lakonishok & Smidt（1988），*Review of Financial Studies* 1(4): 403–425，"Are Seasonal Anomalies Real? A Ninety-Year Perspective" | 道琼斯工业指数日线 1897–1986 | 周末、月末月初、年末、节前都有持续的异常收益；月度季节性集中在月末最后一个与月初头几个交易日 | 有后续文献称 1980 年代后多数日历异象消失（只见二手摘要，未核实） |
| 8 | McConnell & Xu（2008），*Financial Analysts Journal* 64(2): 49–64，"Equity Returns at the Turn of the Month" | CRSP 日线 1926–2005；35 国 | 月末最后一天 + 月初前三天（共 4 天）市值加权日均 0.15%，其余 16 天日均 −0.001%：**1926–2005 年美国股票溢价几乎全部出在这 4 天**；各子期（含最近 20 年）都在，35 国中 31 国有 | 不是小盘、季末、年末或更高波动造成的；成交量与基金资金流也不更高——原因未解 |

**对本研究的含义**：v2.2 是按月调档的规则，月末月初需要按日进出（每月两次），在不借钱的叠加里只能「非月末月初日降仓」，换手是万圣节规则的十几倍；而且只有在冬夏差之外另有信息时才有用。只作探索（日度 Ken French 市场因子 1926 起），不进确认。

## 3. 美联储议息前漂移（不回测）

| # | 文献 | 核心结论 | 已知失效 |
|---|---|---|---|
| 9 | Lucca & Moench（2015），*Journal of Finance* 70(1): 329–371，"The Pre-FOMC Announcement Drift" | 1994–2011 年，计划内议息公告前 24 小时标普 500 平均上涨约 49 个基点，占同期股票溢价的很大部分；其他日子小一个数量级 | Kurov, Wolfe & Gilbert（2021），*Finance Research Letters* 40: 101781，"The Disappearing Pre-FOMC Announcement Drift"：不带记者会的议息前漂移已经消失，2016-01 起带记者会的也大幅减弱 |

**对本研究的含义**：发表后已被同行记录为消失；且需要盘中 / 日内的议息日期表（仓库里没有冻结的版本），按月的 v2.2 也用不上。**不回测**，只在这里记录为什么不做。

## 4. 方法上的提醒（共用任务书指定）

- McLean & Pontiff（2016，*Journal of Finance* 71(1)）：学术异象发表后收益平均下降约 58%（其中约 26% 可归因于统计偏差）。万圣节效应是少数发表后仍被报告存在的（#2、#4），但美国一国的证据有争议（#5、#6）。本研究另报 1999 年起（Bouman & Jacobsen 样本结束后）的分段。
- Harvey, Liu & Zhu（2016，*Review of Financial Studies* 29(1)）：多重检验下 t 值门槛应提高到约 3。日历效应是数据挖掘的高发区（12 个月份、任何连续 6 个月都可以讲故事）。本研究的安慰剂检验因此不用平移（日历是 12 个月周期，平移只有 11 个替代），而是**枚举全部 924 种「12 个月里选 6 个月」的组合**，问「5–10 月」在所有 6 个月组合中排第几。

## 来源

- Bouman & Jacobsen 2002：<https://pure.eur.nl/en/publications/the-halloween-indicator-sell-in-may-and-go-away-another-puzzle/>；<https://en.wikipedia.org/wiki/Sell_in_May>
- Andrade et al. 2013：<https://rpc.cfainstitute.org/research/financial-analysts-journal/2013/sell-in-may-and-go-away-just-wont-go-away>；<https://ideas.repec.org/a/taf/ufajxx/v69y2013i4p94-105.html>
- Zhang & Jacobsen 2013：<https://ideas.repec.org/a/oup/revfin/v17y2013i5p1743-1785.html>；<https://www.cxoadvisory.com/calendar-effects/three-centuries-of-calendar-effects>
- Zhang & Jacobsen 2021：<https://ideas.repec.org/a/eee/jimfin/v110y2021ics0261560620302242.html>；<https://cxoadvisory.com/calendar-effects/halloween-effect-pervasiveness>
- Maberly & Pierce 2004 / Witte 2010：<https://ideas.repec.org/a/ejw/journl/v1y2004i1p29-46.html>；<https://ideas.repec.org:443/a/ejw/journl/v7y2010i1p91-98.html>
- Dichtl & Drobetz 2014：<https://ideas.repec.org/a/eee/finlet/v11y2014i2p112-121.html>；2015：<https://econpapers.repec.org/RePEc:eee:finana:v:38:y:2015:i:c:p:29-43>
- Lakonishok & Smidt 1988：<https://econbiz.de/Record/are-seasonal-anomalies-real-a-ninety-year-perspective-lakonishok-josef/10005564131>
- McConnell & Xu 2008：<https://rpc.cfainstitute.org/research/financial-analysts-journal/2008/equity-returns-at-the-turn-of-the-month>；<https://ideas.repec.org/a/taf/ufajxx/v64y2008i2p49-64.html>
- Lucca & Moench 2015 / Kurov et al. 2021：<https://ideas.repec.org/a/eee/finlet/v40y2021ics1544612320315956.html>；<https://www.skidmore.edu/economics/documents/KurovWolfeGilbert-TheDisappearingPre-FOMC-Announce-Drift-200914.pdf>
