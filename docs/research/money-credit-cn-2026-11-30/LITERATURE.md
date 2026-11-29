# L-082 文献：货币、信用、两融与股市

日期：2026-11-30。检索用 WebSearch / WebFetch（NBER、RePEc、OpenAlex 摘要页、CEPR VoxEU、MPRA），只读摘要与公开摘要页；SSRN 与部分 PDF 未能取到全文，凡未读到全文的数字都注明「据摘要」。

## 一、可靠度排序后的结论（先说结论）

| 读数 | 最可靠的证据 | 方向 | 能否进确认候选 |
|---|---|---|---|
| 信用扩张过快（信贷 / GDP 三年变化、BIS 信贷缺口） | Baron & Xiong 2017 QJE；Greenwood, Hanson, Shleifer & Sørensen 2022 JF；Davis & Taylor 2019 NBER；Basel / BIS 信贷缺口预警 | **反向**：信用越热，之后股票收益越低、崩盘概率越高 | 能（防守型） |
| 货币环境（央行在放松还是收紧） | Jensen, Mercer & Johnson 1996 JFE；Conover, Jensen & Johnson 1999 / 2005 FAJ（国际、1963–2001 复核）；中国以 M2 增速为政策中介目标：Chen, Ren & Zha 2018 AER | **同向**：宽松环境里股票收益更高；中国的「松紧」最好用 M2 增速的方向度量 | 能（防守型，作为中国翻译） |
| 投资者杠杆（两融） | Bian, He, Shue & Zhou 2018 NBER（2015 股灾机制）；Hansman, Hong, Jiang, Liu, Meng 2025 RFS（两融扩容推高股价）；Deuskar, Kumar & Poland 2020 RF（美国保证金能力预测收益） | 反向（加杠杆过快 → 之后下跌） | 文献可靠，但**中国数据 2010–2014 被扩容污染**，计数后发现预设写法从不触发，降为探索（见 SPEC 第 8 节） |
| M1−M2 剪刀差、信贷脉冲、社融增速「领先 A 股」 | 只有工作论文与券商报告；有反向因果证据 | 混杂 | **不能**，只放探索 |
| 过去货币增长预测股价（美国） | Rozeff 1974 JFE；Cooper 1974 | 无预测力（有效市场） | 作为反证 |

## 二、逐篇

### 1. Baron, M. & Xiong, W. (2017). Credit Expansion and Neglected Crash Risk. *Quarterly Journal of Economics* 132(2): 713–764（NBER w22695, 2016）

- 样本：20 个发达经济体，1920–2012。
- 核心结论（据摘要）：银行信贷扩张（三年信贷 / GDP 变化）预测银行股崩盘风险上升，但**同时预测之后 1–3 年的银行股平均收益更低**；扩张超过 95% 分位时预测超额收益为负；股息率低时预测力更强。作者解释为「被忽视的崩盘风险」，不是风险溢价。
- 对本研究：支持「信用过热 → 降仓」。注意它的主结果是**银行股**，对大盘的结果较弱；样本是发达国家。

### 2. Greenwood, R., Hanson, S. G., Shleifer, A. & Sørensen, J. A. (2022). Predictable Financial Crises. *Journal of Finance* 77(2): 863–921（NBER w27396, 2020）

- 样本：战后各国金融危机。
- 核心结论（据摘要与 NBER 摘要页）：过去三年信贷和资产价格**同时**快速增长时，未来三年进入金融危机的概率约 40%，平常约 7%。支持明斯基 / 金德尔伯格式可预测的信贷周期。
- 对本研究：支持信用过热读数；它要求「信贷 + 资产价格」同时热，单看信贷的力度弱一些。

### 3. Davis, J. S. & Taylor, A. M. (2019). The Leverage Factor: Credit Cycles and Asset Returns. NBER Working Paper 26435

- 样本：14 个发达经济体，1870–2015。
- 核心结论（据 NBER Digest 2020-01）：用滞后的三年「银行贷款 / GDP」变化做预测；战后股票年均收益 8.9%，信贷增长低于中位数之后 11.6%，高信贷增长之后 6.8%；债券也略低但小得多。
- 对本研究：给出了「中位数切分」这一无参数写法（探索 E6）。仍是工作论文。

### 4. Basel Committee (2010) 逆周期资本缓冲指引；Drehmann, M., Borio, C. & Tsatsaronis, K. (2011, BIS WP 355 / *IJCB*)；Drehmann, M. & Juselius, M. (2014). Evaluating early warning indicators of banking crises. *International Journal of Forecasting* 30(3)

- 信贷 / GDP 缺口 = 信贷 / GDP 比率减去单边 HP 趋势（λ = 400,000）；**缺口超过 10 个百分点**被 Basel III 用作逆周期资本缓冲达到上限的参考点。Drehmann & Juselius 评估后认为缺口是长期预警银行危机最好的单一指标之一。
- BIS 公开发布中国的缺口序列（1995Q4 起），阈值 10 是外部写死的，不需要我们选参数——这是 C2 选用它的原因。
- 已知问题：缺口针对**银行危机**，不是股市；中国信贷 / GDP 自 2008 年起长期上行，单边 HP 趋势会滞后跟上；BIS 序列是现值（随统计口径回溯修订），不是点时。

### 5. 货币环境：Jensen, Mercer & Johnson (1996, *Journal of Financial Economics* 40(2)，卷期待核对)；Conover, Jensen & Johnson (1999). Monetary Conditions and International Investing. *Financial Analysts Journal* 55(4): 38–48（同年另有 "Monetary environments and international stock returns"，期刊卷期未核实）；Conover, Jensen, Johnson & Mercer (2005). Is Fed Policy Still Relevant for Investors? *Financial Analysts Journal* 61(1): 70–79

- 按央行贴现率最近一次变动的方向把月份分成「宽松 / 紧缩」环境；美国样本里宽松环境的股票收益更高，1999 年的文章发现非美市场相对本地与美国货币环境都有同样形态；2005 年的文章用 1963–2001 年 21 个贴现率政策环境复核，结论仍成立（据 CFA Institute 摘要页）。
- 已知衰减与争议：有后续研究认为 1990 年代以后美国的效应明显减弱（发表后衰减，McLean & Pontiff 2016）；2005 年的复核是同一作者组。JMJ 1996 的 JFE 原文本次未检索到摘要页，结论按通行引用转述。
- 对本研究：给「货币松紧决定仓位」提供了较可靠的依据（多国、长期、作者组自己复核过），但不是顶刊级的独立复现。中国的翻译见第 6 条。

### 6. Chen, K., Ren, J. & Zha, T. (2018). The Nexus of Monetary Policy and Shadow Banking in China. *American Economic Review* 108(12): 3891–3936

- 据 AER 摘要页：1999 年人民银行从控制信贷转向控制 M2 增速，2000 年起 M2 增速是中央政府按季使用的唯一中介目标；作者用内生切换的政策规则得到外生的 M2 增速冲击，发现 2009–2015 年的紧缩政策促使影子银行贷款上升。
- 人民银行长期以 **M2 增速**作为中介目标，货币政策的松紧主要体现在 M2 增速相对目标的偏离；作者据此识别中国的货币政策冲击。
- 对本研究：把 Jensen 等人的「货币环境」翻译到中国时，用 M2 增速的**方向**（近 6 个月是加速还是减速）作为松紧状态——这是 C1。利率与准备金率在 2015 年后不再是主要工具（基准利率 2015-10 至 2019 冻结），所以不用它们。

### 7. Bian, J., He, Z., Shue, K. & Zhou, H. (2018). Leverage-Induced Fire Sales and Stock Market Crashes. NBER Working Paper 25040

- 用 2015 年股灾期间券商与场外配资账户的逐户数据：账户接近杠杆上限时大量卖出；被这类账户重仓的股票出现异常下跌、之后反转；场外配资比券商两融贡献更大。
- 对本研究：说明两融 / 配资杠杆是 2015 年崩盘的放大器。但这是**截面**与单一事件的证据，不是择时规则；且场外配资不在两融余额里。仍为工作论文。

### 8. Hansman, C., Hong, H., Jiang, W., Liu, Y.-J., Meng, J. & Goldstein, I. (2025). Effects of Credit Expansions on Stock Market Booms and Busts. *Review of Financial Studies* 38(5): 1502–1544（NBER w24586）

- 利用 2010–2015 年两融标的分批扩容作自然实验：扩容推高了相关股票价格，未受约束的机构投资者大多提前预期到了。
- 对本研究：**两融余额的增长有很大一部分来自标的扩容**（2010、2011-12、2013-01、2013-09、2014-09 等），不是投机情绪——这正是本研究在计数阶段遇到的问题（2012–2013 年扩容期的「加杠杆速度」比 2014–2015 年牛市还高）。

### 9. Deuskar, P., Kumar, N. & Poland, J. A. (2020). Signal on the Margin: Behavior of Levered Investors and Future Economic Conditions. *Review of Finance* 24(5): 1039–1077

- 美国保证金账户的「剩余借款能力」强烈预测之后标普 500 收益更低（工作论文版报告月度样本外 R² 约 7.5%，正式版数字未核对）。
- 对本研究：支持杠杆读数，但中国没有对应的「剩余借款能力」数据。

### 10. Biggs, M., Mayer, T. & Pick, A. (2009/2010). Credit and Economic Recovery: Demystifying Phoenix Miracles. DNB Working Paper 218

- 「信贷脉冲」= 新增信贷流量的变化；GDP 的复苏与信贷**流量**的复苏同步，所谓「无信贷复苏」是拿存量比流量造成的错觉。
- 对本研究：信贷脉冲解释的是 **GDP**，不是股票收益；没有找到检验「中国信贷脉冲预测 A 股」的期刊论文（只有 ANZ、BCA 等券商评论，Fed IFDP 1360 用中国信贷脉冲研究对全球市场的外溢）。→ 探索 E7 / E8。

### 11. 中国 M1−M2 剪刀差

- Cai Yifei (2016, MPRA 73369)：滚动 bootstrap 格兰杰检验，整体看剪刀差扩大对股市为正，**但 2015 年牛市期间方向相反、2015-10 以后不显著**（工作论文，未经同行评审）。
- 刘超（2015，转引）：上证指数变化是剪刀差的格兰杰原因，反过来不成立——**反向因果**。
- 夏杰长、董建宾（2006）：M0、M1、M2 与股价没有稳定的长期均衡关系。
- 盛松成等人民银行人士的文章：M1 主要是企业活期存款，反映企业支付与投资需求，也随房地产与股市交易活跃而上升（央行 2016Q3 货币政策执行报告）——即 M1 有一部分是**股市本身**的结果。
- 结论：剪刀差领先 A 股的说法主要来自券商与媒体，学术证据弱且有反向因果；L-057 的调研（SCOPE 3.4 节）也没有找到高水平检验。→ 只放探索 E1–E4。

### 12. 反证：Rozeff, M. S. (1974). Money and stock prices: Market efficiency and the lag in effect of monetary policy. *Journal of Financial Economics* 1(3): 245–302

- 美国数据：过去的货币增长不含股价的预测信息，只有**未预期**的货币变化与同期股价相关（与 Cooper 1974 一致）。
- 对本研究：提醒「公开发布的货币数据被市场即时消化」，晚一个月使用后可能已无信息。

## 三、发表后衰减与数据挖掘

- McLean & Pontiff (2016, JF)：学术发表的异象样本外平均衰减约 26%、发表后约 58%。货币环境效应（第 5 条）在 1990 年代后美国已明显减弱。
- Harvey, Liu & Zhu (2016, RFS)：多次检验后 t 值门槛应提高到 3 左右。本研究只有 2 个确认候选，并用 Holm 校正安慰剂 p 值；探索网格不能采用。
- 本研究用到的 A 股数据（沪深 300 全收益 2005–2023）已被 L-004、L-018、L-047、L-056、L-057、L-075 等用过多次；M1、M2 被 L-057（E2′）用过；BIS 信贷缺口、两融余额在本仓库首次用于收益检验。因此结论最高只能是「历史未证伪」。

## 来源

- [NBER w25040 Bian, He, Shue & Zhou](https://www.nber.org/papers/w25040)；[NBER Digest 2018-11](https://www.nber.org/digest/nov18/leverage-fire-sales-and-2015-chinese-stock-market-crash)
- [NBER w22695 Baron & Xiong](https://www.nber.org/papers/w22695)；[RePEc QJE 132(2)](https://econpapers.repec.org/RePEc:oup:qjecon:v:132:y:2017:i:2:p:713-764.)
- [NBER w27396 Greenwood et al.](https://www.nber.org/papers/w27396)；[RePEc JF 77(2)](https://econpapers.repec.org/RePEc:bla:jfinan:v:77:y:2022:i:2:p:863-921)
- [NBER Digest 2020-01 Davis & Taylor](https://www.nber.org/digest/jan20/credit-booms-forecast-sub-par-performance-equities)
- [NBER w24586 Hansman et al.](https://www.nber.org/papers/w24586)
- [RePEc Review of Finance 24(5) Deuskar, Kumar & Poland](https://econpapers.repec.org/RePEc:oup:revfin:v:24:y:2020:i:5:p:1039-1077.)
- [VoxEU: The myth of the phoenix miracle（Biggs, Mayer & Pick）](https://cepr.org/voxeu/columns/myth-phoenix-miracle)
- [MPRA 73369（剪刀差与股市收益，含中文文献综述）](https://mpra.ub.uni-muenchen.de/73369/)
- [St. Louis Fed Review 1982（Rozeff 模型综述）](https://files.stlouisfed.org/files/htdocs/publications/review/82/03/Monetary_Mar1982.pdf)
- [Fed IFDP 1360（中国信贷脉冲）](https://www.federalreserve.gov/econres/ifdp/files/ifdp1360.pdf)
- [BIS 信贷缺口数据](https://data.bis.org/static/bulk/WS_CREDIT_GAP_csv_flat.zip)
- [AER 10.1257/aer.20170133 Chen, Ren & Zha](https://www.aeaweb.org/doi/10.1257/aer.20170133)（摘要：2000 年起 M2 增速是中央政府按季使用的唯一中介目标）
- [RePEc FAJ 55(4) Conover, Jensen & Johnson](https://econpapers.repec.org/RePEc:taf:ufajxx:v:55:y:1999:i:4:p:38-48)；[IDEAS FAJ 61(1) Conover et al. 2005](https://ideas.repec.org/a/taf/ufajxx/v61y2005i1p70-79.html)
- Jensen, Mercer & Johnson 1996 JFE、Drehmann & Juselius 2014 IJF：本次未取到摘要页，卷期按通行引用记录，结论按已知摘要转述（待核对卷期页码）。
