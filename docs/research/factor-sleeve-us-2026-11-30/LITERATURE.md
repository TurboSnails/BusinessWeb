# L-081 文献：只做多的大市值因子组合能否替代宽基（2026-11-30）

检索方式：WebSearch / WebFetch 读出版社、NBER、RePEc、AQR 页面的摘要与工作论文版本（期刊全文多在付费墙后，个别数字来自工作论文或二手综述，已注明）。只记与本研究相关的结论。

## 1. 核心文献

| 文献 | 期刊 | 核心结论 | 样本外 / 发表后 | 已知失效与风险 |
|---|---|---|---|---|
| Jegadeesh & Titman (1993) "Returns to Buying Winners and Selling Losers" | *Journal of Finance* 48(1) | 1965–1989 美股，过去 3–12 个月赢家在之后 3–12 个月跑赢输家，约每月 1% | 作者 2001 年 JF 续篇用 1990–1998 样本外复现，溢价仍在；Asness 等 2013 在 8 个市场 / 资产类别复现 | 主要风险是崩溃（见 Daniel & Moskowitz）；多空收益中一部分来自空头端 |
| Asness, Moskowitz & Pedersen (2013) "Value and Momentum Everywhere" | *Journal of Finance* 68(3) | 价值与动量在个股（美、英、欧、日）、国家指数、债券、外汇、商品八个市场都有正溢价，且两者负相关、存在共同因子结构 | 跨市场一致即是样本外证据；但 Polk 等指出负相关是短期现象，一年以上转正 | 价值腿在本研究里不能用（L-044 锁箱，见 SPEC），所以只能取动量这一半 |
| Daniel & Moskowitz (2016) "Momentum Crashes" | *Journal of Financial Economics* 122(2) | 动量偶发持续大亏，集中在「恐慌状态」：大跌之后、波动高、市场急速反弹时；工作论文：2009-03 至 05 过去输家十分位涨 163%，赢家只涨 8%；另一次是 1932-07/08。崩溃部分可预测，动态版本夏普约翻倍 | 多时期、多国、多资产类别复现 | 本研究是只做多赢家：崩溃时的伤害是「赢家大幅跑输大盘」，而不是空头爆仓，幅度应小于多空，但方向相同。**必须单独报告 2009 年** |
| Barroso & Santa-Clara (2015) "Momentum Has Its Moments" | *JFE* 116(1) | 动量风险可预测，按过去波动缩放仓位基本消除崩溃；二手综述引 1927–2011 夏普 0.53 → 0.97 | 后续多篇复现；只做多版本只能把超配降下来，不能加杠杆 | 只作探索（缩放写法要事先定，且本项目默认不借钱） |
| Novy-Marx (2013) "The Other Side of Value: The Gross Profitability Premium" | *JFE* 108(1)（NBER WP 15940, 2010） | 毛利 / 总资产对截面收益的解释力与账面市值比相当；高盈利公司估值更高、收益仍更高；控制盈利能力后多数盈利类异象消失 | 发表于 2013 年，发表后约 10 年（2013-05 至 2023-10）可看；Fama-French 2015 用经营利润率独立复现 | 换手低（年度排序），成本小；与价值负相关，与动量相关不高 |
| Fama & French (2015) "A Five-Factor Asset Pricing Model" | *JFE* 116(1) | 加入盈利（RMW）与投资（CMA）后，HML 在其样本中变得多余；本研究用的 Size × Operating Profitability 组合即来自此框架 | Hou-Xue-Zhang q 因子独立复现盈利、投资效应 | 作者自己提醒结果可能依赖样本；对小盘解释差（本研究只用大盘） |
| Asness, Frazzini & Pedersen (2019) "Quality Minus Junk" | *Review of Accounting Studies* 24(1) | 质量（盈利、成长、安全、派息）高的股票风险调整后收益高；QMJ 在大盘与小盘内各做 30/30；质量的「价格」随时间变化 | 24 国复现 | QMJ 含「安全 / 低贝塔」成分，接近 L-044 的低波；本研究只取盈利一维（Big-Robust），不碰低波 |
| Israel & Moskowitz (2013) "The Role of Shorting, Firm Size, and Time on Market Anomalies" | *JFE* 108(2) | 多头贡献几乎全部规模溢价、60% 价值溢价、**约一半动量溢价**；动量收益与市值**没有可靠关系**（大盘里同样存在），价值溢价在最大市值里很弱；86 年美股 + 4 个海外市场 + 5 类资产，交易成本与机构持股变化未明显削弱 | 跨时间稳健 | 支持「大盘、只做多的动量」仍有溢价；但只做多拿到的是一半左右 |
| McLean & Pontiff (2016) "Does Academic Research Destroy Stock Return Predictability?" | *JF* 71(1) | 97 个预测变量：样本外收益平均低 26%，发表后低 58%（26% 视为数据挖掘上限，其余归因于投资者学习后的套利） | — | 本研究**必须报告发表后分段**：动量 1993-04 起、盈利 2013-05 起；并按「历史数字打五折」理解 |
| Novy-Marx & Velikov (2016) "A Taxonomy of Anomalies and Their Trading Costs" | *Review of Financial Studies* 29(1) | 月换手 < 50% 的异象在降低成本的设计下多数仍有净收益，高换手的很少；买入 / 持有缓冲是最有效的降成本方法 | — | KF 组合不扣成本：SPEC 给动量腿每年 1.0%、盈利腿每年 0.35% 的固定拖累，成本翻倍为 R5 |
| Harvey, Liu & Zhu (2016) "…and the Cross-Section of Expected Returns" | *RFS* 29(1) | 新因子 t 值门槛应约 3.0 | — | 动量、盈利都是 t 远高于 3 的老因子，但本研究的增量检验仍要报告 p 值 |

## 2. 对本研究的含义

1. **两条腿都有一手、跨市场、发表后证据**：动量（JT 1993 → JT 2001 样本外 → AMP 2013 八个市场）与盈利（Novy-Marx 2013 → FF 2015 → AFP 2019 24 国）。Israel & Moskowitz 2013 说明动量溢价在大盘、只做多端仍有约一半。所以两个确认候选都有文献支撑。
2. **主要风险**：动量崩溃（1932、2009），以及发表后衰减（预期历史超额打五折左右）。盈利因子与动量相关较低、在 2009 年这类垃圾股反弹中也吃亏，但幅度小；二者等权是文献里常见的降低崩溃风险的组合方式（AMP 2013 用价值 + 动量；价值在本研究不能用，改用盈利）。
3. **ETF 落地**：MTUM（MSCI USA Momentum，2013-04 上市，每年 5 月、11 月半年调仓，按风险调整的 6 / 12 个月动量）与 QUAL（MSCI USA Sector Neutral Quality，2013-07 上市，ROE、负债、盈利波动）。二者与 KF 组合构造不同（调仓频率、加权、行业中性），历史回测数字不能直接当成 ETF 的预期，只能用上市后的实际收益作描述性对照。
4. **不选的文献方向**：低波 / 低特质波动（L-044 锁箱）、价值与盈利收益率（L-044 锁箱、且大盘价值溢价弱）、净回购 / 净发行（L-044 锁箱）、小盘（规模溢价在 1980 年后弱、且本研究要求大盘可落地）。

## 来源

- Daniel & Moskowitz：[NBER w20439](https://www.nber.org/papers/w20439)、[RePEc JFE 122(2)](https://econpapers.repec.org/RePEc:eee:jfinec:v:122:y:2016:i:2:p:221-247)
- Israel & Moskowitz：[RePEc JFE 108(2)](https://ideas.repec.org/a/eee/jfinec/v108y2013i2p275-301.html)、[AQR](https://www.aqr.com/Insights/Research/Journal-Article/The-Role-of-Shorting-Firm-Size-and-Time-on-Market-Anomalies)
- Novy-Marx：[RePEc JFE 108(1)](https://econpapers.repec.org/RePEc:eee:jfinec:v:108:y:2013:i:1:p:1-28)、[NBER w15940](https://www.nber.org/papers/W15940)
- McLean & Pontiff：[RePEc JF 71(1)](https://econpapers.repec.org/RePEc:bla:jfinan:v:71:y:2016:i:1:p:5-32)、[CFA Digest](https://rpc.cfainstitute.org/research/cfa-digest/2016/06/does-academic-research-destroy-stock-return-predictability-digest-summary)
- Asness, Frazzini & Pedersen：[Springer RAS 24(1)](https://link.springer.com/10.1007/s11142-018-9470-2)、[SSRN 2312432](https://papers.ssrn.com/abstract=2312432)
- Barroso & Santa-Clara：[RePEc JFE 116(1)](https://econpapers.repec.org/RePEc:eee:jfinec:v:116:y:2015:i:1:p:111-120)
- Asness, Moskowitz & Pedersen：[AQR](https://www.aqr.com/insights/research/journal-article/value-and-momentum-everywhere)、[NYU PDF](https://pages.stern.nyu.edu/~lpederse/papers/ValMomEverywhere.pdf)
- Fama & French：[RePEc JFE 116(1)](https://econpapers.repec.org/RePEc:eee:jfinec:v:116:y:2015:i:1:p:1-22)
- Novy-Marx & Velikov：[RePEc RFS 29(1)](https://econpapers.repec.org/RePEc:oup:rfinst:v:29:y:2016:i:1:p:104-147.)、[NBER w20721](https://www.nber.org/papers/w20721)
- MSCI Momentum 指数方法：[MSCI](https://www.msci.com/eqb/methodology/meth_docs/MSCI_Momentum_Indexes_Methodology_Aug2021.pdf)
- Jegadeesh & Titman (1993, 2001)、Harvey, Liu & Zhu (2016) 为已知经典文献，未再检索全文。
