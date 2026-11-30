# L-089 文献：「金丝雀」战术资产配置（2026-11-30）

先读原文与最可靠的学术工作，再定确认候选。Keller 一系的五篇都是 **SSRN 工作论文（未经同行评审）**，作者本人既是研究者也是实践者；规则参数在作者自己的样本上选过，这是本研究最大的折扣来源。下面按「发表日期 → 发表后到 2026 年就是真正的样本外」组织。

## 1. 原文（规则来源）

| 文献 | 首次公开 | 规则要点（核对过的） | 作者报告的样本 / 结果 | 发表后（真正样本外） |
|---|---|---|---|---|
| **Faber, M. (2007)** "A Quantitative Approach to Tactical Asset Allocation", *Journal of Wealth Management* 9(4)（SSRN 962461，2013 年更新） | 2006–2007 | 美股、EAFE、10 年期国债、商品（GSCI）、REIT 各 20%；月末总收益价高于 10 个月均线则持有，否则放国库券 | 1973–2005：收益接近等权买入持有，波动与回撤大幅降低 | 约 19 年。公开讨论普遍认为 2009 年后跑输 60/40 与持有标普 |
| **Antonacci, G. (2012)** "Risk Premia Harvesting Through Dual Momentum"（SSRN 2042750）；**(2014)** *Dual Momentum Investing*, McGraw-Hill | 2012（SSRN），2014-11（书） | GEM：月末，若标普过去 12 个月总收益 > 国库券 12 个月收益，则持有美股 / 海外（ACWI ex US）中 12 个月收益更高者，否则持有美国综合债（Barclays Aggregate） | 1974–2013：年化约 17%，回撤约 −23%（书中数字，作者自报） | 约 12–14 年。相对强弱那一半在本站 L-034 已不通过 |
| **Keller, W. & Keuning, J.W. (2017)** "Breadth Momentum and Vigilant Asset Allocation (VAA): Winning More by Losing Less"（SSRN 3002624） | 2017-07 | 13612W 动量 = 12·r1 + 4·r3 + 2·r6 + r12（除以 4）；**广度**：投资宇宙里「坏」资产（13612W < 0）个数 b，现金比例 b/B。VAA-G4：进攻 SPY、EFA、EEM、AGG，防守 LQD、IEF、SHY，B = 1（任一坏就 100% 去最好的防守资产，否则 100% 最好的进攻资产） | 1971–2017（指数代理），作者自报 VAA-G4 年化约 17–18%、回撤约 −16% | 约 9 年 |
| **Keller, W. & Keuning, J.W. (2018)** "Breadth Momentum and the Canary Universe: Defensive Asset Allocation (DAA)"（SSRN 3212862） | 2018-07 | **金丝雀宇宙**与投资宇宙分开：VWO + BND 两只；B = 2；b 个坏 → 现金比例 b/2（0、50%、100%）；进攻部分取 13612W 前 round((1 − b/2)·T) 名、每名 1/T（DAA-G12：T = 6，宇宙 SPY、IWM、QQQ、VGK、EWJ、VWO、VNQ、GSG、GLD、TLT、HYG、LQD）；现金部分放 SHY / IEF / LQD 中 13612W 最好的一只 | 金丝雀在 1926–1970 选，T 在 1971–1993 选，1994–2018-03 为作者的样本外；平均现金比例常低于 30%（VAA 近 60%）；DAA 比 VAA 回撤普遍更深 | **约 8 年（2018-08 至 2026-09）**——本研究的主读数 |
| **Keller, W. (2022)** "Relative and Absolute Momentum in Times of Rising/Low Yields: Bold Asset Allocation (BAA)"（SSRN 4166845，v0.981 2022-07-18） | 2022-07 | 金丝雀 SPY、VWO、VEA、BND，13612W，**B = 1**（任一坏 → 全部防守）；进攻 / 防守选择用 SMA(12) 相对动量 = p_t / mean(p_t … p_{t−12}) − 1；BAA-G12：进攻 12 只取前 6；BAA-G4：QQQ、VWO、VEA、BND 取前 1；防守 TIP、DBC、BIL、IEF、TLT、LQD、BND 取前 3，动量低于 BIL 的换成 BIL；月末收盘交易，单边成本 0.1% | 1970-12 至 2022-06：BAA-G12 年化 14.6%、月度回撤 8.7%（防守月份占 57%）；BAA-G4 21.0% / 14.6%；同期 60/40 9.5% / 29.5%。作者承认 2012–2022 年（IS2）BAA-G12 只有 7.8%，低于 SPY 12.6% | 约 4 年 |
| **Keller, W. & Keuning, J.W. (2023)** "Dual and Canary Momentum with Rising Yields/Inflation: Hybrid Asset Allocation (HAA)"（SSRN 4346906） | 2023-02 | 金丝雀只有 **TIP**；动量 13612U = (r1 + r3 + r6 + r12)/4；TIP 动量 ≤ 0 → 100% 放 IEF / BIL 中较好者；否则 HAA-Balanced 从 SPY、IWM、VEA、VWO、VNQ、DBC、IEF、TLT 取前 4、各 25%，入选者动量 ≤ 0 时换成 IEF / BIL 中较好者；HAA-Simple 进攻只有 SPY | 作者自报 50 多年只有一个（小）亏损年；指标在图片中 | 约 3.6 年 |

**原文核对来源**：BAA 原文全文（SSRN 4166845，经公开转载 PDF 逐段读取，规则与表格数字见上）；DAA 规则见作者合作者 TrendXplorer 的发布文章（indexswingtrader.blogspot.com，2018-07）、CXO Advisory 对 DAA 的复述（CF = b/B、取前 (1 − b/B)·T、SHY/IEF/LQD）以及 BAA 原文第 1–2 节对 DAA / VAA 的复述；HAA 规则见 TrendXplorer 2023-02 发布文章；VAA-G4 见 BAA 原文与 TradingView 公开实现（开源实现与原文一致处才采用）。DAA 原 PDF 无法从 SSRN 直接下载，DAA-G6 / G4 的 T、B 未能核实，因此只用 DAA-G12。

## 2. 学术证据（为什么值得测、为什么要打折）

| 文献 | 期刊 | 核心结论 | 与本研究的关系 |
|---|---|---|---|
| Moskowitz, Ooi & Pedersen (2012) "Time Series Momentum" | *Journal of Financial Economics* 104 | 58 个期货品种，过去 12 个月收益为正的资产下个月继续上涨，跨资产普遍成立 | 金丝雀的「绝对动量」是它的快速版本；时序动量的证据是本方向唯一顶刊级支撑 |
| Hurst, Ooi & Pedersen (2017) "A Century of Evidence on Trend-Following Investing" | *Journal of Portfolio Management* 44(1) | 1880–2016 年趋势跟踪在每个十年都为正，危机期表现最好 | 支持「危机时有用」；但它是多空、分散、带波动目标的期货组合，不是单只 ETF 的开关 |
| Asness, Moskowitz & Pedersen (2013) "Value and Momentum Everywhere" | *Journal of Finance* 68(3) | 横截面动量在各类资产中都存在 | 支持 DAA / BAA 的「选最强几只」相对动量部分 |
| Zakamulin (2014) "The real-life performance of market timing with moving average and time-series momentum rules" | *Journal of Asset Management* 15(4) | 加入真实交易成本、做样本外检验后，均线与时序动量择时的优势被「严重高估」，长期只比买入持有略好（风险调整后） | 最直接的反面证据：单资产择时规则的发表结果有数据挖掘偏差 |
| McLean & Pontiff (2016) "Does Academic Research Destroy Stock Return Predictability?" | *Journal of Finance* 71(1) | 97 个异象发表后收益平均下降约 58%（样本外 −26%，发表后再 −32%） | 金丝雀规则发表日期明确，正好拿发表后一段检验衰减 |
| Harvey, Liu & Zhu (2016) "…and the Cross-Section of Expected Returns" | *Review of Financial Studies* 29(1) | 多重检验下 t 值门槛应提到 3 左右 | Keller 系列在同一批数据上试过大量宇宙、B、T、滤波（BAA 原文图 13–14 就是 36 种滤波组合），自报结果要打折 |

## 3. 已知失效与读法

- **作者自己承认的近期弱点**：BAA 原文 IS2（2012-06 至 2022-06）BAA-G12 年化 7.8%，SPY 12.6%；DAA 发布文章称「最近几年更好」只指 2008–2018。
- **防守月份太多**：BAA 约 60% 月份在防守，DAA 现金比例平均近 30%。牛市中金丝雀频繁误报（新兴市场或债券短期走弱），这是对「低回撤」的代价。
- **2022 年**：债券（BND、TIP）动量转负，DAA / BAA 金丝雀都报警，避开了股债双杀——这是发表后最有利的一段；HAA 用 TIP 作金丝雀正是为这种利率上行环境设计的（发表时 2022 年已经发生，属于事后设计）。
- **数据**：作者用「校准后的指数」把 ETF 往前接到 1970 年，未公开；本研究只用 Yahoo 上的 ETF 与指数型共同基金（1994 年起才有新兴市场），拿不到 1970–1993 年。
- **月度执行**：所有规则都在月末收盘读数并在同一收盘交易（原文如此），实盘最快是下一个交易日；本研究用「信号月 t−1 → 收益月 t」并做晚一个月检验。

## 4. 对本研究的含义

1. 金丝雀的新点是**「广度」触发**：不看要买的资产本身，而看一小组对危机敏感的资产（新兴市场股票 + 综合债）是否同时走弱。这在本站没有被检验过（L-021 / 030 / 034 / 036 / 071 都只看资产自身的趋势或相对强弱）。
2. 文献支撑的是「时序动量在危机中有用」，**不支撑**「金丝雀能提高长期收益」；所以最自然的用法是防守型。进攻型（全绿补满）只有间接支撑（金丝雀全绿的月份大盘表现更好），放第二个候选。
3. 主读数按原文的发表日期切分：DAA 2018-07 之前（作者已看过 1994–2018-03 的样本外）与之后（真正样本外，约 8 年）。
