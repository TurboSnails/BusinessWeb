# E1 · B、D 两份报告的引用核对

2026-12-23。没有参与第一轮写作。每篇的原句和网址在 `E1-citations-BD.json`。

## 1. 结论

- **50 篇论文：36 篇没问题，14 篇要改，0 篇要删，0 篇整篇无法核实。**B 是 17 对 8，D 是 19 对 6。
- **没有找到编造的论文，也没有看到撤稿。**作者、年份、题名都对得上。撤稿只查了 OpenAlex 的标记和 Crossref 的更新记录；没有 DOI 的几篇查不了。
- **主要数字基本都对。**问题多在解释：把话说过头、把范围写宽、漏掉反方证据。
- **最严重的一条**：自动止损止盈的实验 [fischbacher-2017] 只让人更愿意认亏，没有改掉「赚了急着卖」。D 报告在总结、阶段 7、阶段 8 和建议 4 都用到了它。
- 正文另有 3 处小改。B 的 12 条补充来源都打开过，引用没有问题。

## 2. 要改的地方

按严重程度排。「改成」里的文字可以直接替换。

### 必须改：会让读者得出错误结论

**1. fischbacher-2017**（D-papers.json）

- 问题：正文说自动止损止盈让「赚了急着卖、亏了死扛」都减轻，说过头。论文摘要写明：改善全部来自更愿意认亏，卖出赚钱股的比例两组差不多。所以它支持自动止损，不支持「挂止盈能治卖早了」。另外，提醒无效的结果写在工作论文摘要里，期刊版摘要没有。
- 改成：finding 改为：「能预设自动卖出单的一组更愿意认亏，处置效应因此明显减轻；赚钱股卖得早不早，两组差不多。工作论文版还说，只在触价时提醒没有显著改善。」advice 改为：「波段仓下单当天就挂好止损单，不靠提醒；止盈价可以写，但这项实验没有证明它能治卖早了。」D-behavior.md 总结第 2 条末句改为：「实验里，提前设好自动卖出单的人更愿意认亏；只提醒没有显著改善 [fischbacher-2017]。」阶段 7「管住自己」改为：「实验里，能自动止损止盈的人更愿意认亏，但赚钱股卖得早的毛病没有变。」阶段 8 表格改为：「让人更愿意认亏，没有改变赚了急卖」。建议 4 标明实验只支持止损那一半。
- 原文：https://api.openalex.org/works/doi:10.1093/rfs/hhx016（摘要）与 https://api.crossref.org/works/10.1093/rfs/hhx016（作者、年份、卷期页）：“The reduction was driven by a significant increase in realized losses. The proportion of winners realized was similar in both treatments.”；工作论文 https://ideas.repec.org/p/lmu/muenar/49926.html ：“the automatic selling device treatment significantly reduces the DEs, but the reminder treatment does not”

**2. Anarkulova-2024**（B-papers.json）

- 问题：把 55% 回撤写成全股票配置的「代价」，会误导。同一张表里股债平衡组合是 54%，目标日期基金 52%，只拿本国股票 67%，全拿短期国库券也有 42%。论文的意思是各种方案都会大跌，全股票没有明显更糟。caveat 也没提 AQR 的 Asness 公开反对。
- 改成：finding 末句改为：「工作期间最大实际回撤平均 55%，和股债平衡组合（54%）、目标日期基金（52%）差不多，低于只拿本国股票（67%）。」caveat 加：「AQR 创始人 Asness 2024 年公开批评它只是照着历史涨幅买。」advice 改为：「不要让单一国家决定全部结果；换成股债平衡也躲不开五成左右的实际回撤，先问自己能不能承受。」
- 原文：https://www.aeaweb.org/conference/2025/program/paper/EFddaa8b ：“average maximal drawdowns of 42% for bills, 67% for domestic stocks, 54% for the balanced strategy, 52% for the TDF, and 55% for the optimal strategy”；https://fortune.com/2024/02/16/billionaire-cliff-asness-aqr-paper-only-buy-stocks-not-financial-analysis-finger-painting/ ：“is not financial analysis, it is finger painting”

**3. HutchinsonOBrien-2014**（B-papers.json）

- 问题：① 论文统计的是六次全球性危机（1929、1973、1981、1987、2000、2007）的平均，报告写「全球金融危机开始后」，中文读者会当成只有 2008 年那一次。② 已正式发表，仍写成工作论文。
- 改成：finding 改为：「1929、1973、1981、1987、2000、2007 六次全球性危机，平均来看，开始后四年里趋势跟踪的收益只有平时的一半，头两年只有三分之一。」venue 改为：「The Journal of Alternative Investments 17(2)，82–102（数字核对自 2014 年 2 月工作论文）」，url 可改为 https://doi.org/10.3905/jai.2014.17.2.082 。B-allocation.md 改为：「但六次全球性危机平均来看，开始后四年趋势策略的收益只有平时的一半 [HutchinsonOBrien-2014]。」
- 原文：https://www.ucc.ie/en/media/research/centreforinvestmentresearch/wp/TrendFollowingFeb2014.pdf ：“the Great Depression in 1929, the 1973 Oil Crisis, the Third World Debt crisis of 1981, the Crash of October 1987, the bursting of the Dotcom bubble in 2000, and the Sub-Prime/Euro crisis beginning in 2007”；“twenty four months… one third… forty eight months… half that of no-crisis periods”；期刊信息：https://api.crossref.org/works/10.3905/jai.2014.17.2.082

**4. BaurMcDermott-2010**（B-papers.json）

- 问题：advice 和正文把结论用到港股，论文没有支持：摘要没提香港，2009 年 12 月工作论文全文里也搜不到 Hong Kong。中国内地部分正确。
- 改成：advice 改为：「持有 A 股的人不把黄金当成股灾保险；港股这篇论文没有测，不能套用。不因近年涨得多而追加。」B-allocation.md「要不要加黄金」一行改为：「防 A 股大跌：证据不支持；港股没有查到证据。想要另一种资产：另立规则，不挪用现有比例」。
- 原文：https://ideas.repec.org/a/eee/jbfina/v34y2010i8p1886-1898.html ：“not for Australia, Canada, Japan and large emerging markets such as the BRIC countries”；工作论文 https://www.tcd.ie/triss/assets/PDFs/iiis/iiisdp310.pdf ，全文检索 “Hong Kong” 0 处，表中单列 China

**5. an-2022**（D-papers.json）

- 问题：样本写成「A 股全体家庭账户」，实际数据只来自上海证券交易所，不含深市。「亏约 2500 亿元」是和买入后不动相比的差额，不是账面总亏损，也没写清。
- 改成：sample 改为：「上海证券交易所全部投资者账户的行政数据（约 4000 万户），2012–2015；不含深市」。finding 改为：「2014 年 7 月至 2015 年 12 月，资金最少的 85% 家庭因为主动买卖，比拿着不动少赚约 2500 亿元，最大的 0.5% 多赚约 2540 亿元；2012–2014 年两组只差 1–3%。」D-behavior.md「少动」对应一条改为：「上海市场 2014 年 7 月至 2015 年 12 月：资金最少的 85% 家庭因主动买卖，比拿着不动少赚约 2500 亿元，最大的 0.5% 多赚差不多的钱。」
- 原文：https://researchonline.lse.ac.uk/id/eprint/113766/1/AnLouShi.pdf ：“daily administrative data from the Shanghai Stock Exchange (SSE) that cover the entire investor population of roughly 40M accounts”；“lose 250B RMB due to active trading (i.e., relative to a buy-and-hold strategy)… the top 0.5% gain 254B RMB”

**6. Anarkulova-2022**（B-papers.json）

- 问题：没写清 12% 指拿本国股票的投资者。读者会当成全球分散持股，与总结第 4 条「分散是为了防某一个国家长期低迷」混在一起。
- 改成：finding 改为：「只拿本国股票（分散在很多公司）30 年，估计有 12% 的概率跑不赢通胀；股票拿得久不等于安全。」B-allocation.md 总结第 3 条改为：「39 个发达国家的历史估算，把钱分散在本国股票里拿 30 年，仍有 12% 的概率跑不赢通胀 [Anarkulova-2022]。」
- 原文：https://ideas.repec.org/a/eee/jfinec/v143y2022i1p409-433.html ：“we estimate a 12% chance that a diversified investor with a 30-year investment horizon will lose relative to inflation”；作者说明 https://corpgov.law.harvard.edu/2021/12/13/stocks-for-the-long-run-evidence-from-a-broad-sample-of-developed-markets ：“a follow-up project that extends our evidence on domestic stocks to a broader set of asset classes (i.e., international stocks…)”

### 应该改：限制或反方证据没写

**7. bian-2026**（D-papers.json）

- 问题：23.1% 正确。「2015 年前后」太含糊：样本只有 2015 年 5 月 1 日到 7 月 31 日，正好是股灾那三个月，不能当常态。另外漏了和本用户更相关的数字：普通券商两融账户接近平仓线时多卖 11.8%。
- 改成：sample 改为：「中国，2015 年 5–7 月（股灾期间）；清洗后券商两融账户约 7.8 万个、场外配资账户约 5.4 万个」。finding 后半改为：「最接近强平线时，场外配资账户当天比不借钱的账户多卖掉 23.1% 的持仓，普通券商两融账户多卖 11.8%。」D-behavior.md 建议 1 改为：「2015 年股灾那三个月，接近强平线的账户当天比不借钱的账户多卖掉：场外配资 23.1%，普通两融 11.8% [bian-2026]。」
- 原文：https://researchonline.lse.ac.uk/id/eprint/126110/1/China_Leverage.pdf ：“when Z ∈ (0, 1], the additional selling pressure is 23.1% if the stock appears in a shadow account, compared to 11.8% when it appears in a brokerage account”；“our sample period covers the episode between May 1st to July 31st, 2015”；表 1：N = 77,891 / 53,972

**8. odean-1998**（D-papers.json）

- 问题：14.8% 和 9.8% 的分母写错。论文只统计有卖出的日子：当天可卖的赚钱仓位里实际卖掉多少。现在的写法像是六年里只有 14.8% 的赚钱股被卖掉。另外，D 报告说没查到补仓的证据，其实这篇就有补仓频率的数据。
- 改成：finding 改为：「在有卖出的日子里，账上赚钱的仓位有 14.8% 被卖掉，亏钱的只有 9.8%；卖掉的赢家之后一年比留着的输家平均多涨 3.4 个百分点。」D-behavior.md「获利了结」第一条同样改。§5「补仓摊平」加：「[odean-1998] 有行为数据：在有买入的日子里，亏钱仓位被加买的比例是 13.5%，赚钱仓位 9.4%。它说明人们爱补仓，没有测补仓之后赚不赚。」
- 原文：https://faculty.haas.berkeley.edu/odean/papers%20current%20versions/areinvestorsreluctant.pdf ：“PLR 0.098… PGR 0.148”；“On days when no sales take place in an account, no gains or losses, realized or paper, are counted”；“3.4 percent more than it is for losers that are not sold”；“For the entire sample PLPA = 0.135 and PGPA = 0.094”

**9. mclean-pontiff-2016**（D-papers.json）

- 问题：数字正确。caveat 漏了重要的后续研究：Jacobs 和 Müller 2020 年查了 39 个市场，只有美国在论文发表后出现可靠的收益下降。所以「发表后打对折」不能当成 A 股、港股的证据。
- 改成：caveat 加：「只看美国。Jacobs、Müller 2020（Journal of Financial Economics 135(1)，doi.org/10.1016/j.jfineco.2019.06.004）查了 39 个市场，只有美国在发表后出现可靠的下降。」D-behavior.md「策略什么时候停」第一条改为：「美国 97 个选股信号的多空组合，在原样本之外收益低 26%，论文发表后低 58% [mclean-pontiff-2016]。另一项研究查了 39 个市场，只有美国有可靠的发表后下降。看到历史超额仍先打对折，这是保守做法（经验值，未检验），不是 A 股、港股的实测。」
- 原文：https://api.openalex.org/works/doi:10.1111/jofi.12365（摘要）与 https://api.crossref.org/works/10.1111/jofi.12365（作者、年份、卷期页）：“Portfolio returns are 26% lower out-of-sample and 58% lower post-publication”；https://ideas.repec.org/a/eee/jfinec/v135y2020i1p213-230.html ：“the United States is the only country with a reliable post-publication decline in long-short returns”

**10. anton-2021**（D-papers.json）

- 问题：2.8–4.5 个百分点正确，但漏了作者自己写的三个限制：扣费用和交易成本之前；经济衰退期不显著；有迹象显示效果随时间变弱。正文把它当「支持集中的证据」，需要写出来。
- 改成：finding 改为：「基金经理最看好的股票，按不同基准算，每年比市场和自己其他持仓多赚约 2.8–4.5 个百分点（未扣费用和交易成本）；其余多数持仓没有显著超额。」sample 改为：「美国主动股票基金持仓，1983–2018；另有对冲基金样本」。caveat 加：「经济衰退期不显著；扩张期里有随时间变弱的迹象。」D-behavior.md「支持集中的证据」句末加：「（未扣费用；衰退期不显著，近年有变弱迹象）」。
- 原文：https://personal.lse.ac.uk/polk/research/bestideas.pdf ：“2.8-4.5% per year, easily enough to deliver substantial alpha after fees and trading costs”；“statistically significant during NBER expansions but not during NBER recessions”；“some evidence of the deterioration of the performance of best ideas over time”；“January 1983 to December 2018”

**11. Asness-2011**（B-papers.json）

- 问题：JSON 数字正确，但没说全球组合是 22 国等权，不是市面上按市值加权的全球基金（论文里美国平均占一半）。正文「一个月的急跌里，分散帮助很小」说过头：各国最差单月平均跌 27.0%，同月全球组合平均跌 17.2%；只有美国几乎没帮助（21.4% 对 21.0%）。
- 改成：finding 改为：「全球分散挡不住短期急跌，但能缓解长期低迷：最差五年里，单一国家平均实际亏 57%，22 国等权的全球组合平均亏 39%。」caveat 加：「全球组合是等权的，不等于市值加权的全球基金。」B-allocation.md 改为：「一个月的急跌里仍会一起跌：各国最差单月平均跌 27%，同月全球组合平均跌 17%；美国投资者几乎没得到保护（21.4% 对 21.0%）。」
- 原文：https://www.aqr.com/-/media/AQR/Documents/Insights/Journal-Article/International-Diversification-Works-Eventually.pdf ：“the average worst five-year return for the local portfolios was –57 percent… for the global portfolios was –39 percent”；“average worst monthly local return was –27.0 percent, whereas the global portfolios produced average monthly returns of –17.2 percent”；“We used an equal-weighted portfolio of all stock market indices”

**12. Cederburg-2020**（B-papers.json）

- 问题：数字正确。caveat 漏了后续的反方论文：DeMiguel、Martín-Utrera、Uppal 2024（Journal of Finance）认为，多因子写法在样本外、扣成本后仍有效。
- 改成：caveat 末尾加：「后续有不同结论：DeMiguel 等 2024 年（Journal of Finance 79(6)，doi.org/10.1111/jofi.13395）把多个因子合在一起、按市场波动调权重，样本外扣成本后仍胜过不调的组合；那是多因子组合，个人只拿指数用不上。」B-allocation.md 信号表「波动率调仓」反面证据格末尾加：「DeMiguel 等 2024 的多因子写法扣成本后仍有效，但个人难以照做」。
- 原文：https://www.lehigh.edu/~xuy219/research/COWY.pdf ：“the volatility-managed versions outperform in 53 cases… only eight strategies”，“lower CER relative to the original portfolio in 72 of 103 cases”；https://ideas.repec.org/a/bla/jfinan/v79y2024i6p3859-3891.html ：“outperforms its unconditional counterpart even out-of-sample and net of costs”

**13. EngstromSharpe-2019**（B-papers.json）

- 问题：两处。① 「10 年减 2 年利差没有预测力」没有限定对象：论文说的是对股票超额收益没有预测力；对经济增速，它的倒挂仍有解释力，只是较弱。② 论文已正式发表，仍写成工作论文。22 个百分点、1972–2018、五段离场期都正确。
- 改成：finding 末句改为：「常用的 10 年减 2 年利差对股票超额收益没有预测力（对经济仍有一些，只是弱于近端利差）。」venue 改为：「Financial Analysts Journal 75(4)，37–49（数字核对自美联储工作论文 2018-055 修订版）」，url 改为 https://doi.org/10.1080/0015198X.2019.1625617 。B-allocation.md 信号表改为：「同一篇：10 年减 2 年利差对股票回报没有预测力。五段离场期太少」。
- 原文：https://www.federalreserve.gov/econres/feds/files/2018055r1pap.pdf ：“a 22 percent lower average excess return when inverted… neither the level of the 10-year/2-year yield spread nor its inversion dummy has any predictive power”；同文 GDP 回归：“only the dummy, with a coefficient of -2.6, contributes”；期刊信息：https://api.crossref.org/works/10.1080/0015198x.2019.1625617

**14. Allen-2024**（B-papers.json）

- 问题：finding 正确。advice「优先选现金分红和估值有约束的方式」不是论文结论：论文只说大公司落后、小公司没有落后，没有检验红利策略。正文「A 股为什么配、配多少」一行也这样引用。
- 改成：advice 改为：「不把 A 股宽基当长期主仓。偏向红利的做法来自本站 L-149，不是这篇论文的结论。」B-allocation.md 该行依据改为：「宽基不作主仓：[Allen-2024]；不因增长加仓：[Ritter-2005]；优先分红：本站 L-149」。
- 原文：https://ideas.repec.org/a/bla/jfinan/v79y2024i2p993-1054.html ：“lower stock returns than externally listed Chinese, developed, and emerging country firms during 2000 to 2018… small firms show no underperformance”，摘要未涉及分红策略

### 小改：只涉及正文一句

**15. 正文-Chuang-2024**（B-allocation.md）

- 问题：正文只写「没有一条跑赢创业板指」，漏掉同一句里的反面结果：上证综指上有少数规则跑赢。
- 改成：「2010–2021 年检验 38,456 条规则：没有一条跑赢创业板指，只有少数复杂规则跑赢上证综指，扣成本后多数在样本外亏钱 [Chuang-2024]。」
- 原文：同 Chuang-2024 条

**16. 正文-Molenaar-2024**（B-allocation.md）

- 问题：「通胀和实际利率会改变股债相关性」把相关写成因果，论文说的是解释变量。
- 改成：「股债相关性会突然转变，通胀和实际利率是重要的解释因素 [Molenaar-2024]。」
- 原文：同 Molenaar-2024 条

**17. 正文-Haynes-2009**（D-behavior.md）

- 问题：1.5% 降到 0.8% 正确，但没有给链接。
- 改成：在正文「Haynes 2009」加链接 https://doi.org/10.1056/NEJMsa0810119
- 原文：https://api.openalex.org/works/doi:10.1056/NEJMsa0810119（摘要）与 https://api.crossref.org/works/10.1056/NEJMsa0810119（作者、年份、卷期页）：“The rate of death was 1.5% before the checklist was introduced and declined to 0.8% afterward (P=0.003)”

## 3. 特别检查的几类错误

| 类型 | 结果 |
|---|---|
| 把多空收益说成只做多能拿到 | 没有发现。[Blitz-2021]、[mclean-pontiff-2016] 都写明了对照；后者正文没写「多空」，替换文字已补 |
| 把相关说成因果 | 1 处：正文 [Molenaar-2024] |
| 工作论文数字当期刊版 | 没有冒充。反过来有 2 篇已发表却还写成工作论文：[EngstromSharpe-2019]、[HutchinsonOBrien-2014] |
| 月度说成年度 | 没有发现。[kakhbod-2025] 的 2.6% 和 −2.3% 是每月，JSON 写对了 |
| 国家、年份写错 | 3 处：[an-2022] 只有沪市；[bian-2026] 只有 2015 年 5–7 月；[BaurMcDermott-2010] 没有测香港 |
| 漏写后续反驳 | 3 处：[Cederburg-2020]、[mclean-pontiff-2016]、[Anarkulova-2024] |
| 建议超出论文 | 3 处：[Allen-2024]、[BaurMcDermott-2010]、[fischbacher-2017] |

## 4. 可以顺手补的书目信息

不影响结论，这几篇仍判 ok。

- [chen-gan-2023]：SSRN 登记为 2023 年，DOI 10.2139/ssrn.4406637，不用再写「按上传路径推定」。
- [ivkovic-2008]：43(3)，613–655，DOI 10.1017/S0022109000004233。
- [linnainmaa-2010]：65(4)，1473–1506。[baker-mchale-2013]：10(3)，189–199。[bailey-2014]：61(5)，458 页起。
- Ayres 与 Nalebuff：已发表于 The Journal of Portfolio Management 39(2)，73–86，2013。

## 5. 没有核实到的部分

- **多数只核对到摘要。**B、D 里标「全文」的 16 篇，我都打开了全文，用关键词找到引用的段落核对，没有逐页读完。其余 34 篇核对的是摘要，正文细节和稳健性没有看。
- **不少摘要读自 RePEc、NBER 或 OpenAlex，不是期刊页**；作者、年份、卷期用 Crossref 核对。[WangLiLiu-2017] 报告给的页面拒绝脚本访问（403），改用 OpenAlex。
- **[fischbacher-2017] 期刊版全文**没有打开，不知道它是否保留了「提醒」那一组。所以替换文字写明来自工作论文版。
- **样本年份**：[Blitz-2021]、[kaminski-lo-2014]、[barber-2022]、[jones-2025] 仍没有核到，保留原来的「未核对」说明。
- **Asness 对 [Anarkulova-2024] 的批评**读自《财富》杂志报道，没有看他的原文。
- 本站登记编号（L-xxx）的数字不在这次核对范围内。
