# L-137 文献：A 股选股、可转债与另类防守资产（前沿复查轮 2026-12-06）

**标注约定**：「已读全文」= 本轮或前序研究实际打开全文；「只读摘要」= 只读到摘要 / 检索摘要 / 书目页；未能打开的不引用数字。本轮 WebFetch 对 SSRN、ScienceDirect、AUT 等多数站点返回 403，所以多数新来源只读摘要。前序研究（L-093 / L-101 / L-103）已核的来源注明出处，不重复核对。

## 1. 可转债：模型定价偏离（确认候选 C1 的依据）

**A1. 郑振龙、竺添晟、陈蓉（2025）《中国可转债定价模型比较研究》，《经济学》（季刊）2025 年第 1 期。**（L-093 LITERATURE A3 已读网络附录全文）
- 做法：每月按「模型价 vs 市场价」偏离把转债分五组，等权「低估 − 高估」多空。
- 结果：全样本多空 0.47%–1.02% / 月（BS、TF、LYW、LW、ZL 五个模型）；**2018 年后更强**（BS 1.68% / 月、ZL 1.66%，t 约 2.4–3.1）；2020 年后约 2.1–2.4% / 月；多因子调整后 alpha 约 1.4–1.9% / 月。最简单的 BS 模型在 2018 年后就有显著价差。
- 局限：多空含做空高估组（转债不能融券），未见交易成本；只做多只能拿「低估组 − 市场」那一半。2025 年发表 → 2025-01 起是发表后段（只有 23 个月，只报告）。

**A2. Liu, Y.（2024）"Valuation Model of Chinese Convertible Bonds Based on Monte Carlo Simulation"，arXiv:2409.06496。** 只读摘要（本轮 WebFetch 打开 arXiv 摘要页）。
- 做法：蒙特卡洛 + 动态规划（最小二乘回归续值），把下修条款建成触发回售的概率事件；持有最被低估的 10 只、每日调仓。
- 结果：摘要只说「显著优于双低基准」，**没有收益、夏普、样本期数字**，不能引用幅度；成本与流动性处理未核实。

**A3. Ammann, Kind & Wilde（2003）"Are convertible bonds underpriced? An analysis of the French market"，*Journal of Banking & Finance* 27(4): 635–653。**（L-093 A1 已读摘要；本轮再读 RePEc 摘要）法国 18 个月日度数据，理论价平均比市价高 3% 以上，价外、长期限券偏离更大。说明「市价低于模型价」在别的市场也普遍存在，但没有检验能否据此选债赚钱。

**A4. Li, Wang & Yu（2023）*Economics Letters* 233: 111362；Li, Wang, Qiao & Yu（SSRN 4890507，据检索刊于 *Journal of Financial Markets*）。**（L-093 C1 / C2，只读摘要）中国转债截面上价格、转股溢价率、正股收益是最主要的预测变量——支持「便宜程度」类信号，但没有单独检验模型偏离。

**A5. Huang & Xu（2021）"Negative conversion premium"，*Journal of Finance and Data Science*。** 只读检索摘要：负溢价事件频繁且有异常收益，幅度未见。**Martin, Qiu & Zhang（2015）*Journal of Economic Asymmetries* 12(2)**（L-093 A4）：转股价重置（下修）公告传递负面信息、公告效应为负。→ 下修博弈只能作描述，没有可靠的正向证据。

**方法警示**：McLean & Pontiff（2016, JF）样本外收益约低 26%、发表后约低 58%；Harvey-Liu-Zhu（2016, RFS）新信号 t 应 > 3。BS 偏离在 2018 年后的中国数据上**不是发表前样本**（券商「定价偏离度」报告 2019 年前后已流行），按五折先验看待。

## 2. 国内商品期货截面：期限结构 / carry（确认候选 C2 的依据）

**B1. Szymanowska, de Roon, Nijman & van den Goorbergh（2014）"An Anatomy of Commodity Futures Risk Premia"，*Journal of Finance* 69(1): 453–482。** 只读摘要 + CFA 文摘。21 个美国商品期货 1986-03 至 2010-12：按基差（期限结构斜率）分组的现货溢价约 5–14% / 年，期限溢价约 1–3% / 年；一个基差 HML 因子就能解释现货溢价。

**B2. Koijen, Moskowitz, Pedersen & Vrugt（2018）"Carry"，*Journal of Financial Economics* 127(2): 197–225。**（书目，未在本轮打开全文）商品 carry = 近远月价差年化；跨资产 carry 组合有正溢价，回撤集中在全球衰退期。只作定义来源。

**B3. Bakshi, Gao & Rossi（2019）"Understanding the Sources of Risk Underlying the Cross Section of Commodity Returns"，*Management Science* 65(2): 619–641。** 只读摘要。平均商品 + carry + 动量三因子；carry 收益与股市波动创新负相关（坏时候亏）。→ carry 腿在股灾时不一定能对冲。

**B4. Boons & Prado（2019）"Basis-Momentum"，*Journal of Finance* 74(1): 239–279。** 只读摘要。基差动量 = 近月合约过去 12 个月收益 − 次近月合约过去 12 个月收益，时序与截面都优于 carry / 动量；没有中国数字 → 本研究只放探索。

**B5. Fan & Zhang（2020）"The untold story of commodity futures in China"，*Journal of Futures Markets* 40(4): 671–706。**（L-101 已读摘要）中国**期限结构与动量溢价持续存在**；套保压力、偏度、流动性等溢价被时变保证金与持仓限制扭曲。

**B6. Li, Liu & Zhao（2023）"The fortune and crash of common risk factors in Chinese commodity markets"，*Journal of Commodity Markets* 32: 100362。**（L-101 与本轮均读摘要）2005–2020 中国九个异象，期限结构与动量因子解释截面收益并产生有利可图的排序组合；**两者在高压力期显著崩盘**；波动管理后样本外夏普期限结构约 0.75→1.08、动量约 0.66→0.77。

**B7. He, Jiang & Molyboga（2019）"Risk premia in Chinese commodity markets"，*Journal of Commodity Markets* 15。** 只读检索摘要：等权市场 + carry + 时序动量三因子解释中国现货溢价，期限溢价弱。

**B8. Fuertes, Miffre & Rallis（2010）"Tactical allocation in commodity futures markets: Combining momentum and term structure signals"，*Journal of Banking & Finance* 34(10)。** 只读检索摘要：动量与期限结构双排序优于单一信号 → 组合打分放探索。

**B9. Ham 等（2019, JFM）、Li-Zhang-Zhou（2017, JFM）、Zheng 等（2025, JFM）**（L-101 已读摘要）：中国时序动量有效、最优回看较短；L-101 已在南华综合指数上测过时序趋势、不通过 → 本研究不再测时序趋势。

**对本研究的含义**：carry 是中国商品截面里证据最一致（B5–B7 三篇独立工作）、机制最清楚（现货溢价 / 库存）的信号，且和 L-101 测的「指数时序趋势」是不同方法；风险是压力期崩盘（B3、B6），所以 C2 定为**进攻型**（多赚为主、回撤差不多），不是防守型。

## 3. 黄金（L-103 后续）

**C1. Baur & Lucey（2010）*Financial Review* 45(2)；Baur & McDermott（2010）JBF 34(8)**（L-103 已核）：黄金平均是对冲、极端下跌时是短暂避险（约 15 个交易日）。
**C2. Ming, Zhang, Liu & Yang（2020）*Journal of Futures Markets* 40(9): 1442–1456**（L-103 已核、本轮再读摘要）：上期所黄金期货 vs 沪深 300（2008–2017）平均**不是**对冲，只在极端分位与两次崩盘时是避险；政策改革改变黄金角色。
**C3. 黄金趋势择时**：没找到同行评审的中国证据；arXiv 2511.08571（黄金期货趋势 + 动量，样本外夏普 2.88，2015–2025）只读摘要，非同行评审、短样本，不作依据。Hurst-Ooi-Pedersen（2017）跨资产趋势只作通用背景。→ 黄金趋势只放探索。

## 4. A 股低波 / 红利

- **Frazzini & Pedersen（2014）"Betting against beta"，JFE 111(1)**：书目，未读全文。
- **Liu, Stambaugh & Yuan（2019）"Size and value in China"，JFE 134(1): 48–69**：只读摘要；CH-3 能解释包括波动率在内的多数中国异象。
- **Jensen, Kelly & Pedersen（2023）"Is There a Replication Crisis in Finance?"，JF 78(5)**：只读摘要；153 个因子 93 国，贝叶斯复制率约 82%；低风险类在多数市场复现。
- 本站已有：factorlab cn 探索记录（2005-01 至 2023-09，锁箱前）idio_vol_60d 秩 IC −0.085（NW t −10.6）、vol_60d −0.071（t −7.2）、beta_252d −0.022（t −2.0）——**低特质波动比低 β 强，和 Robeco / 文献「驱动是波动不是 β」一致**。

## 5. 内部人交易与回购

- **Cohen, Malloy & Pomorski（2012）"Decoding Inside Information"，JF 67(3)**：只读摘要；按交易时点规律剔除「常规交易者」后，机会型交易价值加权月异常收益约 82bp；常规交易无预测力。（美国 1986–2007）
- **Seyhun（1992）QJE 107(4)**、**Huang & Lin（2019）**（只读摘要）：总量内部人净买入能预测市场，剔除常规交易后更强（约 4 个月）。**Malliouris 等（2022）IJFE 27(1)**：含中国的多国样本里总量内部人交易与未来市场收益正相关，但 32 国中不能一致拒绝零假设。
- 中国顶刊级的「机会型 / 常规」分类研究：未找到。

## 6. 短期反转 / 暴跌反弹

- **Jegadeesh, Luo, Subrahmanyam & Titman（RFS）**（只读摘要）：噪音交易越多反转越强；零售主导市场（中国）动量弱、反转强。
- **Liu-Stambaugh-Yuan（2019）**：月度反转是中国显著异象之一（只读摘要）。
- 本站已有：factorlab cn 探索 rev_1m 秩 IC 0.060（NW t 6.7，月度，2005-01 至 2023-09），验证集 0.058（t 6.2）。
- 专门的「暴跌后死猫跳 / 崩盘后漂移」中国文献：未找到。

## 7. 行业动量 + 估值

- **Moskowitz & Grinblatt（1999, JF）**：原文未取得。**Boubaker, Du & Liu（2022, *J. Asset Management*）**只读摘要：A 股 2007–2020 按收益相关合并行业后，行业动量收益与夏普提升。
- 本站已有：factorlab cn_ind_mom 秩 IC −0.002（t −0.2），**A 股行业动量在月度截面上基本为零**。估值价差过滤：未找到专门文献。

## 8. 开源项目与公开策略（逐项复核）

| 项目 | 做什么 | 问题 |
|---|---|---|
| Rockyzsu/convertible_bond（GitHub，只看 README） | 双低、集思录双低、周跌幅等筛选脚本 | 无回测方法与成本说明，含付费引流；只含当时存续券（幸存者偏差） |
| 中金《转债「低估」策略优化与 Python 实现》（2021，L-093 P5） | BS / 二叉树偏离选债 | 券商报告，样本与成本口径未核 |
| Quantpedia #22 Term Structure Effect in Commodities（已读页面摘要） | 按展期收益前 20% 做多、后 20% 做空，月度 | 美国数据；无中国成本；收益数字未核 |
| QuantConnect research 15359「动量 + 期限结构」 | 双排序 | 展期与成本处理未核 |
| hugo2046/QuantsPlaybook（GitHub） | 券商研报复现（含择时、因子） | 多用聚宽数据、未说明退市样本；本轮未找到其中的转债定价偏离或商品 carry 专章 |
| hashhashgo/NanHua-DataService（L-101 用过） | 南华指数取数 | 本轮南华行情站从本机网络连不上（连接超时），所以单品种南华指数取不到 |

## 链接

- arXiv 2409.06496：https://arxiv.org/abs/2409.06496
- 郑振龙等 2025 网络附录：https://www.nsd.pku.edu.cn/docs/20250227142513335689.pdf
- Ammann-Kind-Wilde 2003：https://ideas.repec.org/a/eee/jbfina/v27y2003i4p635-653.html
- Szymanowska 等 2014：https://ideas.repec.org/a/bla/jfinan/v69y2014i1p453-482.html
- Boons-Prado 2019：https://ideas.repec.org/a/bla/jfinan/v74y2019i1p239-279.html
- Bakshi-Gao-Rossi 2019：https://ideas.repec.org/a/inm/ormnsc/v65y2019i2p619-641.html
- Li-Liu-Zhao 2023：https://ideas.repec.org/a/eee/jocoma/v32y2023ics2405851323000521.html
- He-Jiang-Molyboga 2019：https://econpapers.repec.org/RePEc:eee:jocoma:v:15:y:2019:i:c:5
- Quantpedia #22：https://quantpedia.com/strategies/term-structure-effect-in-commodities
- Jensen-Kelly-Pedersen 代码：https://github.com/bkelly-lab/ReplicationCrisis
