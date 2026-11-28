# 文献核实：港股卖空与南向持股（L-058 调研附件）

核对日期 2026-11-28。核对方法：Crossref 元数据检索（题名、作者、期刊、卷期页、DOI）；摘要能取到的用 OpenAlex / Semantic Scholar 公开接口读原文摘要；SSRN 与 ScienceDirect 对脚本返回 403，读不到摘要的，「要点」一栏注明来源等级：

- **摘要**：本次读到了作者摘要原文；
- **熟知**：经典文献，要点是领域内公认内容，本次只核对了元数据（DOI、卷期页），没有重新读摘要；
- **检索摘要**：只有搜索引擎给的二手摘要，没读到原文或作者摘要，**数字不能直接引用**。

## 一、卖空的信息含量（个股）

| 文献 | DOI / SSRN | 等级 | 要点 | 对本题的含义 |
|---|---|---|---|---|
| Boehmer, Jones & Zhang (2008). Which Shorts Are Informed? *JF* 63(2), 491–527 | [10.1111/j.1540-6261.2008.01324.x](https://doi.org/10.1111/j.1540-6261.2008.01324.x)；SSRN 855044 | 熟知 | 纽交所 2000–2004 年逐笔卖空（系统内订单数据）：卖空最多的股票此后显著跑输卖空最少的股票；机构大额、非程序化卖空最有信息 | 卖空**成交**（流量）有信息，但用的是逐笔、按账户类型分开的数据；港交所日报只有每股合计卖空成交额，分不出账户类型 |
| Diether, Lee & Werner (2009). Short-Sale Strategies and Return Predictability. *RFS* 22(2), 575–607 | [10.1093/rfs/hhn047](https://doi.org/10.1093/rfs/hhn047) | 熟知 | 2005 年美国 Reg SHO 逐日卖空：卖空者在价格上涨后增加卖空（逆向），卖空多的股票随后跑输；可预测性**很短期**（日到周） | 卖空流量信号衰减快，月度调仓的只做多组合可能拿不到 |
| Boehmer & Wu (2013). Short Selling and the Price Discovery Process. *RFS* 26(2), 287–322 | [10.1093/rfs/hhs097](https://doi.org/10.1093/rfs/hhs097) | 熟知 | 卖空使价格更快反映信息，盈余公告后漂移更小 | 机制支持「卖空含信息」 |
| Desai, Ramesh, Thiagarajan & Balachandran (2002). An Investigation of the Informational Role of Short Interest in the Nasdaq Market. *JF* 57(5), 2263–2287 | [10.1111/0022-1082.00495](https://doi.org/10.1111/0022-1082.00495) | 熟知 | 纳斯达克高卖空持仓（short interest）股票此后显著负超额，持仓越高越差 | 卖空**持仓**（存量）信号，月度可用——与 SFC 每周淡仓数据对应 |
| Asquith, Pathak & Ritter (2005). Short interest, institutional ownership, and stock returns. *JFE* 78(2), 243–276 | [10.1016/j.jfineco.2005.01.001](https://doi.org/10.1016/j.jfineco.2005.01.001) | 熟知 | 高卖空持仓 + 低机构持股（卖空受限）的股票等权显著跑输；市值加权下效应小很多 | 只做多版本应做成「剔除高卖空股」，效应在小盘更大 → 等级 B（港股无退市股）下要小心 |
| Dechow, Hutton, Meulbroek & Sloan (2001). Short-sellers, fundamental analysis, and stock returns. *JFE* 61(1), 77–106 | [10.1016/S0304-405X(01)00056-3](https://doi.org/10.1016/S0304-405X(01)00056-3) | 熟知 | 卖空者集中在基本面指标（盈利 / 市价、账面 / 市价）偏贵的股票上 | 卖空信号与价值因子相关；hk_vqs52（L-045）里已有盈利收益率，需要报告两者相关 |
| Engelberg, Reed & Ringgenberg (2012). How are shorts informed? *JFE* 105(2), 260–278 | [10.1016/j.jfineco.2012.03.001](https://doi.org/10.1016/j.jfineco.2012.03.001) | 熟知 | 卖空者的优势主要在**处理公开新闻**的能力，新闻日附近的卖空最有信息 | — |
| Jones, Reed & Waller (2016). Revealing Shorts: An Examination of Large Short Position Disclosures. *RFS* 29(12), 3278–3320 | [10.1093/rfs/hhw064](https://doi.org/10.1093/rfs/hhw064) | 熟知 | 欧盟 2012 年起公开大额淡仓：公开后卖空减少、价格效率略降；披露的大额淡仓股票随后跑输 | 与香港 SFC 2012 年起汇总披露同期，但香港只公布**汇总**、不公布持有人 |
| Boehmer, Huszár, Wang & Zhang (2022). Can Shorts Predict Returns? A Global Perspective. *RFS* 35(5), 2428–2463 | [10.1093/rfs/hhab079](https://doi.org/10.1093/rfs/hhab079)；SSRN 2668357 | 摘要 | 38 国 2006-07 至 2014-12（借券数据）：**回补天数（days-to-cover）**与**借券利用率**的预测力最稳健；在卖空规则不禁止、流动性差、借券费高、价格效率低的股票里更强 | 唯一的跨国大样本，香港在样本里；回补天数 = 卖空持仓 ÷ 日均成交量，可用 SFC 淡仓 + 成交量构造 |
| Chang, Cheng & Yu (2007). Short-Sales Constraints and Price Discovery: Evidence from the Hong Kong Market. *JF* 62(5), 2097–2121 | [10.1111/j.1540-6261.2007.01270.x](https://doi.org/10.1111/j.1540-6261.2007.01270.x)；SSRN 565330 | 摘要 | 港股只有「指定证券」名单内的股票可卖空；股票被加入名单后价格下跌（卖空限制导致高估，意见分歧大的更明显）；允许卖空后波动更高、正偏度更小 | 香港本地证据，但研究的是「能不能卖空」，不是卖空数量的预测力 |
| Bai & Qin (2014). Short-sales constraints and liquidity change: Cross-sectional evidence from the Hong Kong Market. *PBFJ* 26, 98–122 | [10.1016/j.pacfin.2013.11.004](https://doi.org/10.1016/j.pacfin.2013.11.004) | 检索摘要（只核对元数据） | 港股加入可卖空名单后的流动性变化 | 同上，制度研究 |
| Leung, Rui & Wang (2009). Short Interest, Insider Trading, and Stock Returns. SSRN WP | [10.2139/ssrn.1341511](https://doi.org/10.2139/ssrn.1341511) | 检索摘要 | 港股卖空交易预示股价下跌；内部人买入可抵消部分负面影响 | 工作论文，未见期刊版；与 L-054（A 股增持）思路相通 |
| Yang, Vagnani, Dong & Ji (2024). Short selling and firms' long-term stock return volatility: Evidence from Chinese concept stocks in Hong Kong. *FRL* 70, 106339 | [10.1016/j.frl.2024.106339](https://doi.org/10.1016/j.frl.2024.106339) | 检索摘要 | 2015–2023 年在港中概股：卖空**提高**长期波动（噪音卖空） | 与「卖空少的股票更稳」方向一致，但不是选股检验 |

## 二、卖空与大盘（市场级）

| 文献 | DOI | 等级 | 要点 | 含义 |
|---|---|---|---|---|
| Lamont & Stein (2004). Aggregate Short Interest and Market Valuations. *AER P&P* 94(2), 29–32 | [10.1257/0002828041301759](https://doi.org/10.1257/0002828041301759) | 熟知 | 美国全市场卖空持仓在市场上涨时**下降**、下跌后上升（顺周期反向），卖空者没有在泡沫期托住价格 | 全市场卖空占比上升可能是「跌了之后才升」，即滞后指标——事件计数要看触发时点相对下跌的先后 |
| Rapach, Ringgenberg & Zhou (2016). Short interest and aggregate stock returns. *JFE* 121(1), 46–65 | [10.1016/j.jfineco.2016.03.004](https://doi.org/10.1016/j.jfineco.2016.03.004)；SSRN 2474930 | 熟知 | 美国 1973–2014 年：**去趋势后的全市场平均卖空持仓（SII）**是已知最强的大盘收益预测变量之一，样本内外都显著；信息主要通过现金流渠道 | 本题市场级候选的直接依据；注意原文去趋势用的是全样本线性趋势（前视），实时版本必须改成只用过去 |
| Gorbenko (2023). Short Interest and Aggregate Stock Returns: International Evidence. *RAPS* 13(4), 691–733 | [10.1093/rapstu/raad007](https://doi.org/10.1093/rapstu/raad007)；SSRN 3923111 | 摘要 | 32 国里 24 国卖空持仓显著**负向**预测大盘收益，样本外仍成立，不被其他预测变量吸收；预测力随时间、地区变化，在经济下行、保证金收紧时和卖空受限地区更强 | 唯一的跨国市场级证据；摘要没说香港是否在 24 国里。正文为开放获取（CC BY，Semantic Scholar / OpenAlex 记录 `academic.oup.com/raps/advance-article-pdf/doi/10.1093/rapstu/raad007/…`），但出版社对脚本返回 403，2026-11-28 仍未读到——**待用浏览器读正文表格**（不阻塞 L-058 冻结；若香港不显著，写进 PREREG 已知信息并下调事前概率） |
| Chen, Joslin & Ni (2019). Demand for Crash Insurance, Intermediary Constraints, and Risk Premia in Financial Markets. *RFS* 32(1), 228–265 | [10.1093/rfs/hhy004](https://doi.org/10.1093/rfs/hhy004) | 熟知 | 深度价外看跌期权的成交（崩盘保险需求）预测风险溢价 | 旁证：对冲需求类信号预示的是**更高**的未来溢价（逆向），与「卖空升 → 降仓」方向可能相反，要事先承认 |

## 三、港股通南向资金

| 文献 | DOI / SSRN | 等级 | 要点 | 含义 |
|---|---|---|---|---|
| Bian, Chan, Han & Shi (2023). Cross-border equity flows and information transmission: Evidence from Chinese stock markets. *JIFMIM* 84, 101755 | [10.1016/j.intfin.2023.101755](https://doi.org/10.1016/j.intfin.2023.101755)；SSRN 3562001 | 摘要 | 南向（北向）净买入**正向**预测港股（沪股）收益；南向滞后成交量与港股波动正相关（北向相反）；AH 溢价高时南向净买入多，并缩小溢价 | 南向**流量**有信息，但同时伴随更高波动 → 与「降波动」目标不一定同向 |
| Ding, Song, Bian & Zhang (2025). Southbound capital flows and stock return predictability. *PBFJ* 93, 102887 | [10.1016/j.pacfin.2025.102887](https://doi.org/10.1016/j.pacfin.2025.102887)；SSRN 5128472 | 检索摘要 | 港股 2017-06 至 2024-06：**南向持股变化**在控制常见因子后预测收益，作者解释为需求冲击；日、周、月度都有；周度多空组合五因子调整后年化最高约 25.84%（二手摘要数字，未核） | 本题个股候选的直接依据。**样本止于 2024-06**，本研究能免费拿到的南向持股历史（2024-11-28 起）全部在其样本之后 → 天然的「发表后样本」 |
| Chen, Wang & Zhu (2024). The value of information in China's connected market. *Journal of Empirical Finance* 78, 101526 | [10.1016/j.jempfin.2024.101526](https://doi.org/10.1016/j.jempfin.2024.101526)；SSRN 4186272（OpenAlex 记录的工作论文题名为 *Information Glitters: Follow Northbound Investors on China's Interconnected Market*） | 检索摘要 | 二手摘要称：2015–2020 年 612 只股票的持股数据，北向资金有持续的截面预测力，也考察了南向 | **主题以北向为主**，南向部分的结论没读到原文，不引用具体结论 |
| Huo & Ahmed (2017) 等沪港通波动溢出、市场一体化研究 | 未逐条核对 | — | 多研究开通对波动、溢价、流动性的影响，不是选股或择时检验 | 不作依据 |

**没有找到**（列出以免误引）：同行评审期刊上「全市场南向净流出 → 港股大盘随后下跌」的择时研究；用港交所日报个股卖空成交额占比做选股的期刊研究（只有工作论文与 FRL 短文）。卖空成交占比的个股证据主要来自美国逐笔数据（BJZ 2008、DLW 2009），信号以日、周为周期，月度只做多是否可用没有直接证据。

## 四、发表后衰减与数据挖掘

| 文献 | DOI | 等级 | 含义 |
|---|---|---|---|
| McLean & Pontiff (2016). Does Academic Research Destroy Stock Return Predictability? *JF* 71(1), 5–32 | [10.1111/jofi.12365](https://doi.org/10.1111/jofi.12365) | 熟知 | 样本外收益低 26%、发表后低 58%：Ding 等（2025）的南向持股效应在 2024-07 以后应预期明显变小 |
| Bris, Goetzmann & Zhu (2007). Efficiency and the Bear: Short Sales and Markets Around the World. *JF* 62(3), 1029–1079 | [10.1111/j.1540-6261.2007.01230.x](https://doi.org/10.1111/j.1540-6261.2007.01230.x) | 熟知 | 允许卖空的市场价格效率更高、负偏度更明显；不是预测力检验 |

## 五、对本题的总体预期

1. **卖空持仓（存量）**比卖空成交（流量）更适合月度、只做多：持仓信号在美国、跨国都有稳健证据（Desai 等 2002；Asquith 等 2005；BHWZ 2022 的回补天数），衰减慢；卖空成交的预测期以日、周为主。
2. **市场级**：Rapach 等（2016）、Gorbenko（2023）支持「全市场卖空持仓高 → 大盘之后收益低」，但 Lamont & Stein（2004）提醒卖空持仓常在下跌后才上升；实时去趋势后效应会弱于原文。
3. **南向**：流量与持股变化都正向预测个股收益（Bian 等 2023；Ding 等 2025），但同时伴随更高的波动（Bian 等 2023），与用户「降波动」目标不一定一致；发表后应预期衰减。
4. **可靠性**：港股个股回测没有退市股（等级 B）；南向持股能免费拿到的历史只有 2 年且全部落在 factorlab hk 锁箱时段内。
