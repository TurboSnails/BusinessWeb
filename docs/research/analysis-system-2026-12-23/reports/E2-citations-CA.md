# E2 独立核对：C（公司研究论文）与 A（站内策略）

2026-12-23。没有参与第一轮写作，没有做新回测，没有改第一轮报告。逐条结果见 `E2-citations-CA.json`。

## 1. 结论

| 范围 | ok | fix | drop | 无法核实 |
|---|---:|---:|---:|---:|
| C-papers.json，25 篇 | 11 | 14 | 0 | 0 |
| A-strategies，use / small / watch，37 条 | 20 | 17 | 0 | 0 |
| 合计 62 | 31 | 31 | 0 | 0 |

- **没有编造的论文，也没有把站内「不通过」写成能用。** 要改的多是口径、对照和转述，不是整条作废。
- **最严重的一条是 LopezLira-2025。** 98.0% 和 40% 说的是「GDP 增速是否高于 2.5%」，不是方向；40% 只有 6 个季度，同一行的方向准确率是 100%。
- 31 条 fix 里，15 条必须在上网站前改，16 条次要。
- `src/features/playbook/data/` 下的 papers.json 和 strategies.json 用的是同一批数据，改报告时要一起改。

有几篇论文只读到摘要：Altman-2017、Bradshaw-2013、BenDavid-2013、Cooper-2008、FamaFrench-2000、Green-2016、HuangGuoZhang-2020、Liu-2019、LiuNissimThomas-2002、McLeanPontiffWatanabe-2009、Moskowitz-1999、NovyMarx-2013、Bessembinder-2023。它们的 ok 只表示引用的话与摘要相符。

## 2. 必须改

### 1. LopezLira-2025（C-papers.json）

- **问题**：98.0% 和 40% 量的是「GDP 增速是否高于 2.5%」，不是涨跌方向。40% 只有 6 个季度，同一行的方向准确率是 100%。98.0% 也只是「仅在系统提示里写限制」的结果。论文正文自己也用了 growth direction 的说法，但脚注写明了口径。C-company.md 第 117 行同错。另外两条（芝加哥论文、46.8%）无误，但芝加哥论文作者写的是「暂时撤回、复核中」。
- **改成**：finding 改为：「GPT-4o 能背出训练期内的指数点位。只在系统提示里要求它忽略 2010 年以后的信息，它判断 GDP 增速是否高于 2.5%，在 2011 年以后仍有 98.0% 准确。训练截止后只有 6 个季度可测，准确 40%，样本太少，只能当提示。隐去公司名，它仍能认出苹果、Meta、微软全部的电话会。」caveat 补：「系统提示和用户提示都写限制时，51 个季度里有 38 个拒答，答了的准确 69%；作者说这也不能证明它没用到记忆。」C-company.md 第 117 行改为：「GPT-4o 被要求忽略 2010 年以后的信息，判断 GDP 增速是否高于 2.5%，之后的年份仍有 98.0% 准确；训练截止后的 6 个季度只有 40%，样本很少。」芝加哥一条改为「作者因数据不一致已暂时撤回，正在复核」。
- **依据**：https://arxiv.org/pdf/2504.14765 ；p3 脚注 2：“Threshold accuracy measures the percentage of correct predictions for whether GDP growth exceeds 2.5%”；p22 表：“Post-cutoff, 10/2023 to 02/2025 GDP Growth 0.01 0.95 40.00 100.00 - 6 0”；p37：“lower accuracy (69.23%), with 38 refusals out of 51 post-fake-cutoff observations”。撤回：https://arxiv.org/abs/2407.17866 “temporarily withdrawn the working paper from circulation”；46.8%：https://arxiv.org/abs/2508.00828 “(OpenAI o3) achieved only 46.8% accuracy”。

### 2. Chan-2003（C-papers.json）

- **问题**：JSON 的 finding 数字无误。错在 C-company.md 第 15 行「连续十年每年增长超过 18%」：原文是十年年化，不是每年都超过。18% 是销售额口径，净利润的前一成门槛是 20.4%；增速按每股算，含股息再投资。
- **改成**：C-company.md 第 15 行改为：「十年年化增长超过 18% 的美国公司只有约一成（Chan-2003）。」JSON caveat 补：「1951–1998 年，每股口径、含股息再投资；18% 是销售额，净利润的前一成门槛约 20%。」阶段 5 表格若写利润增速，改用约 20%。
- **依据**：https://www.lsvasset.com/pdf/research-papers/Level+Persistence_of_Growth_Rates_FINAL.pdf p3：“only about 10 percent of firms grow at a rate in excess of 18 percent per year over 10 years”；p8 Table I：(C) Income before Extraordinary Items, Average，第 90 百分位 20.4。

### 3. Greenwood-2019（C-papers.json）

- **问题**：19% / 54% / 81% 出自 2016 年 11 月草稿；更晚的 NBER 版是 20% / 53% / 80%。「涨过头」要求行业自身涨幅和跑赢大盘的幅度都超过门槛，只写「跑赢大盘」不对：旧稿里只看跑赢大盘 100% 时，概率约 35%。
- **改成**：finding 改为：「美国行业两年内自身涨幅和跑赢大盘的幅度都超过 100% 后，未来两年内从高点跌四成以上的概率约 53%（门槛 50% 时是 20%，150% 时是 80%）；任意两年的平均概率是 14%。但这些行业的平均回报并不低。」caveat 改为：「百分比来自 2017 年 NBER 版；14%、29% 和 5.8 个月来自 2016 年稿；期刊定稿只核对了摘要。美国这种情形共 40 次，21 次崩。」C-company.md 第 35–38 行表头改「两年自身涨幅和跑赢大盘都超过」，数字改 14% / 20% / 53% / 80%；第 208 行「从 14% 升到 54%」改「从 14% 升到 53%」。
- **依据**：https://web.archive.org/web/2020id_/https://www.nber.org/papers/w23191.pdf p4：“going from 50% industry net of market return in the previous two years to 100%, the probability of a crash rises from 20% to 53%. If we focus on episodes with a 150% industry net of market return, the probability of a crash rises to 80%”；p3：“increased over 100% in terms of both raw and net of market returns … We identify 40 such episodes”。旧稿（2016-11）：https://research.njit.edu/leir/sites/research.leir/files/2016_Bubbles_Fama.pdf 。期刊定稿全文没有拿到。

### 4. FamaFrench-2000（C-papers.json）

- **问题**：JSON 的 finding 无误。错在 C-company.md 第 102 行，用 38% 推算「两年后剩约 38%，三年后剩约 24%」并套到高利润公司。摘要说匀速模型不够用，低于均值时才更快；论文量的也是盈利能力，不是利润率。
- **改成**：C-company.md 第 102 行改为：「预测里默认每年向中位数靠拢。美国公司的盈利能力平均每年回去约 38%（FamaFrench-2000），低于正常水平时更快。这是盈利能力的平均数，不是利润率的，不能直接推算高利润公司两三年后剩多少。」删掉 38% / 24% 的推算。
- **依据**：https://econpapers.repec.org/RePEc:ucp:jnlbus:v:73:y:2000:i:2:p:161-75 ：“the estimated rate of mean reversion is about 38% per year. But a simple partial adjustment model with a uniform rate of mean reversion misses rich nonlinear patterns … mean reversion is faster when profitability is below its mean and when it is further from its mean in either direction”（只读到摘要）。

### 5. Campbell-2011（C-papers.json）

- **问题**：论文数字无误。siteRelation 写 agree 并引 L-051、L-070 不对：两项测的是暴跌后反弹，不是财务困境，本站没有检验过这个结论。
- **改成**：siteRelation 改 "untested"，site 改 []。
- **依据**：https://dash.harvard.edu/server/api/core/bitstreams/7312037c-adfd-6bd4-e053-0100007fdf3b/content p13：“The 1% most distressed stocks have underperformed the S&P500 index by 26% (annualized monthly return)”；p3：“present in all size and value quintiles”。站内：docs/research/LEDGER.md 的 L-051、L-070 行，检验的是暴跌后反弹。

### 6. Martineau-2022（C-papers.json）

- **问题**：论文数字无误。但站内三项都是 A 股，且盈余惊喜在 A 股排序显著，不能算「与美股漂移消失一致」。「大中型」也应写成「除微型股外」。
- **改成**：siteRelation 改 "untested"，site 改 []。finding 开头改为：「除微型股以外的美国股票，从 2006 年起，财报超预期后的 60 天里不再继续上涨；」C-company.md 第 111 行「美股大中型公司」改「美股（微型股除外）」。
- **依据**：https://doi.org/10.1561/104.00000122 对应全文 p3：“since 2006 … analyst earnings surprises fail to positively predict post-announcement returns over 60 days for all-but-microcap stocks, and since 2016 for microcap stocks”。站内：L-038、L-043、L-161 都是 A 股研究（docs/research/LEDGER.md）。

### 7. Chui-2022（C-papers.json）

- **问题**：论文数字全部无误。但论文没在 A 股看到财报漂移，本站 A 股盈余惊喜排序显著（L-038），这一半不是 agree。C-company.md 第 3 节写的是不一致，两处互相矛盾。
- **改成**：site 只留 ["L-052"]，siteRelation 保留 "agree"；caveat 补：「动量与本站一致；财报漂移与本站不一致，本站 A 股盈余惊喜排序显著（L-038）。」
- **依据**：https://ira.lib.polyu.edu.hk/bitstream/10397/95789/1/Momentum_Reversal_and_Investment_Clientele.pdf p13：“the average momentum effect is 0.27% per month for A shares in the Only A sample, and it is statistically insignificant”。站内：docs/research/factorlab/rounds/R5-2026-11-27.md 第 56 行 cn_sue t +5.5。

### 8. Bessembinder-2023（C-papers.json）

- **问题**：JSON 数字无误。错在 C-company.md 第 188 行，用「美国以外 57.4%」印证站内的「七分之四」。站内那句讲的是美股。
- **改成**：C-company.md 第 188 行改为：「站内的七分之四说的是美股，对应 Bessembinder 2018 年的研究；2023 年全球版里美股是 55.2%，方向一致。」
- **依据**：src/data/investmentMethod.ts:38 写的是「美股样本中约七分之四」；对应 Bessembinder 2018 https://econpapers.repec.org/RePEc:eee:jfinec:v:129:y:2018:i:3:p:440-457 ：“The majority of common stocks that have appeared in the … CRSP database since 1926 have lifetime buy-and-hold returns less than one-month Treasuries”（摘要没有给出七分之四）。2023 年论文摘要：55.2% / 57.4%。

### 9. SPX-HOLD（A-strategies.json）

- **问题**：来源说的是「没有一条达标」，不是「没有一条跑赢」。2011 年起，L-069 和 L-037 S1 年化都比标普高，只是跌得更深。另外 A-strategies.md 把美元的最大回撤 −55 和人民币的区间跌幅 −59 放在一起，没标币种，看着自相矛盾。
- **改成**：worksWhen 改为：「长牛市。2010 年以后，站内没有一条美股规则过线：有的年化更低，个别年化略高但跌得更深。」A-strategies.md 第 10 行同改。A-strategies.md §2.1、§2.2、§2.4、§3 里的 +543%、+340%、−59%、−25%、−33%、−32%、+4%、−15% 都标「人民币口径」。
- **依据**：docs/research/full-rebacktest-2026-12-22/us/RESULTS.md:49「从 2010 或 2011 年起算，没有一条达标。」；docs/research/full-rebacktest-2026-12-22/us/results.json 2011+ 段：L-069 15.12% 对 13.66%，回撤深 3.2；L-037 S1 14.29% 对 14.08%，回撤深 4.3。币种：docs/research/role-portfolio-2026-12-23/RESULTS.md:40「各策略管什么（单腿，人民币）」、:45「规则③ … −25%，标普 −59%」。

### 10. L-138（A-strategies.json）

- **问题**：标题是「换管理期货」（前推的是 X4），数字却是减半后放现金的 C2：区间、年化都不是同一个规则。「晚一个月执行就不过」也是 C2 的检验结果。
- **改成**：numbers 改为：「1987–2026 年，减半的钱放管理期货：年化 11.21% / 最大回撤 −14.86%；现行 10.26% / −20.06%（只看月末，回撤会偏浅）。放现金的版本 1973-02 至 2026-09 是 10.12% / −14.86%，现行 9.99% / −20.06%」。failsWhen 改为：「放现金的版本晚一个月执行就不过；一半改善靠 1987 年一次。」
- **依据**：docs/research/LEDGER.md L-132：「湍流减下放管理期货（X4）1987–2026 11.21% / −14.86% 对现行 10.26% / −20.06%（继承 1987 问题，只作线索）」；同一行写明 C2 是湍流时下月股票减半。

### 11. L-027（A-strategies.json）

- **问题**：标题和影子记录是「破位封顶 50%」，数字却是「85% / 70% 降一档」的写法，不是同一条规则。
- **改成**：numbers 改为：「降一档的写法（仓位 85% / 70%）：1973-01 至 2026-11 年化 10.18% / 最大回撤 −42.4%；标普 11.01% / −55.3%。封顶 50% 的写法叠加在现行规则上，夏普从 0.593 降到 0.579」。
- **依据**：docs/research/full-rebacktest-2026-12-22/us/RESULTS.md:19「L-027 十个月均线（85 / 70）| 1973–2026-11 | 10.18% / −42.4% | 11.01% / −55.3%」；src/features/strategy-lab/data/strategy-summary.ts 的 L-027 条目：「破位封顶叠加现行规则，1973–2026 年夏普 0.593 → 0.579 … 破位封顶只进影子记录」。

### 12. L-161-OPEN（A-strategies.json）

- **问题**：0.189% 和 0.154% 只是收跌的股票；标题和做法说的是任何 A 股，对应的数是 0.171%。
- **改成**：numbers 改为：「2010-01 至 2023-10：全部股票平均省 0.171%；收跌的省 0.189%（t 11.2，2017 年起 0.154%），收涨的省 0.279%」。A-strategies.md 第 78 行「平均省 0.189%」改「平均省 0.171%」。
- **依据**：docs/research/short-term-scan-2026-12-23/RESULTS.md:21「2010–2016 省 0.246，2017 起 0.154 … 上涨股省得更多（0.279）… 全部股票不分涨跌省 0.171」；:16「B 收跌后要买等开盘 | +0.189（11.2）」。

### 13. L-139（A-strategies.json）

- **问题**：「名单晚一个月就不过线」没写对照。numbers 比的是中证转债，对它晚一个月仍然过线；不过的是同池等权。
- **改成**：failsWhen 改为：「名单晚一个月，年化从 20.02% 降到 13.28%：对中证转债仍过线，对同池等权不过（回撤深 8.6 个百分点）；回撤比指数深。」
- **依据**：docs/research/full-rebacktest-2026-12-22/alt/RESULTS.md:96「X4 | 20.02% | 13.28% | 56% | +4.57，但回撤深 8.6，不通过」；:98「晚一个月后三条对中证转债仍通过，对同池等权都不通过。」

### 14. ANNUAL-REBALANCE（A-strategies.json）

- **问题**：JSON 的 numbers 写明了只测「红利低波与规则④各半」，A-strategies.md 第 79 行却写成一般规律。
- **改成**：A-strategies.md 第 79 行改为：「每年恢复一次比例（L-155）。只测过 A 股那一半（红利低波 + 规则④，2020-01 至 2026-11）：每年一月调 10.17 / −12.35，不调 9.84 / −12.39。整套五部分方案没有测过，用处是守住风险。」JSON 的 failsWhen 补同一句「整套方案没有测过」。
- **依据**：docs/research/annual-rebalance-2026-12-16/RESULTS.md:11–12「不调 | 9.84 | −12.39」「一月 | 10.17 | −12.35」。

### 15. L-098（A-strategies.json）

- **问题**：worksWhen 只提 2021–2023 年，漏了所引指数超额最大的一年：2017 年 +80.9%，恒指 +40.5%。
- **改成**：failsWhen 补：「指数的超额有一大块来自 2017 年一年（+80.9%，恒指 +40.5%）；去掉这一年，旧测的年化超额从 8.11 降到 6.14 个百分点。」
- **依据**：docs/research/hk-dividend-2026-11-30/RESULTS.md:30「去掉 2017 年后 +6.14」；:48「2017 | +80.9% … | +40.5%」；:58「一年就贡献了 C1 全期超额的很大一部分（去掉 2017 年后超额从 +8.11 降到 +6.14）」。

## 3. 不属于单条的两处

1. **A-strategies.md 第 24 行，「其中 2 条连前推记录都没有」少算了。** L-137-CARRY 和 L-096-C2 没有；L-044 的锁箱预注册还没写，L-050 还没决定做不做，L-161-PEAD 的规则没冻结。改为：「其中 5 条没有在跑的前推记录（L-137-CARRY、L-096-C2、L-044、L-050、L-161-PEAD）」。
2. **C-company.md 第 167 行，Fama–French《Migration》只说了一半。** 摘要列了几个来源：便宜股好转或被收购、成长股变差，以及没换类的便宜股回报略高（https://econpapers.repec.org 所收摘要：“The value premium comes from (1) value stocks that improve in type because their companies are acquired by other companies or because they earn high …”）。改为：「价值溢价有几个来源：一部分便宜股好转或被收购，一部分成长股变差，没换类的便宜股回报也略高（Fama 与 French 2007，《Migration》，摘要）；」。

## 4. 次要

### 16. BenDavid-2023（C-papers.json）

- **问题**：JSON 无误。C-company.md 第 226 行「前者头五年累计约亏 30%」漏了「经风险调整」，会被读成账户真亏 30%。
- **改成**：C-company.md 第 226 行改为：「前者头五年经风险调整后累计约落后 30%（不是账户亏 30%）」。
- **依据**：https://gwern.net/doc/economics/2022-bendavid.pdf p1：“over their first 5 years, specialized ETFs lose about 30% (risk-adjusted)”。

### 17. Green-2016（C-papers.json）

- **问题**：主论文数字无误。caveat 把样本数配错：78,509 是折现率的样本，71% 的终值占比只来自 8,685 份。
- **改成**：caveat 后半改为：「Décaire 与 Graham 2024 年会议稿（https://conference.nber.org/conf_papers/f199131/f199131.pdf）里，8,685 份有终值数据的报告平均 71% 来自终值；78,509 份报告的平均折现率 9.1%；终值增长率平均 2.2%（51,016 份）。」
- **依据**：https://conference.nber.org/conf_papers/f199131/f199131.pdf p49：“Terminal value share of total valuation(%) 70.87 … 8,685”“Discount rate(%) 9.11 … 78,509”。主论文：https://ideas.repec.org//a/spr/reaccs/v21y2016i2d10.1007_s11142-016-9352-4.html （摘要核对 3 个错、4 处可疑、−2% 到 14%）。

### 18. NovyMarx-2013（C-papers.json）

- **问题**：「大盘股里也成立」把摘要的意思搬错了：摘要说的是控制盈利能力后，价值策略在最大的股票里改善尤其明显。L-044 也不含盈利因子。
- **改成**：finding 末句改为：「和便宜一起用时，价值策略明显改善，在最大、最好交易的股票里尤其如此。」site 改 []，caveat 注明「本站证据见因子实验室第 2、9 轮」。
- **依据**：https://econpapers.repec.org/RePEc:eee:jfinec:v:108:y:2013:i:1:p:1-28 ：“Controlling for profitability also dramatically increases the performance of value strategies, especially among the largest, most liquid stocks”。站内：docs/research/factorlab/rounds/R9-2026-11-28.md:104，L-044 四个因子是「净回购、低特质波动、高盈利收益率、低应计」。

### 19. Cooper-2008（C-papers.json）

- **问题**：「解释力强于市净率、市值、过去涨幅和应计」超出摘要；摘要只说放在一起比时仍显著。L-044 也不含低投资因子。
- **改成**：finding 末句改为：「和市净率、市值、过去涨幅、应计放在一起比，它仍然显著。」site 改 []，caveat 注明「本站数字来自因子实验室第 9 轮」。
- **依据**：https://econpapers.repec.org/RePEc:bla:jfinan:v:63:y:2008:i:4:p:1609-1651 ：“When we compare asset growth rates with the previously documented determinants … a firm's annual asset growth rate emerges as an economically and statistically significant predictor”。站内：docs/research/factorlab/rounds/R9-2026-11-28.md:104。

### 20. McLeanPontiff-2016（C-papers.json）

- **问题**：数字无误，但没写这是多空组合、未扣成本。C-company.md 第 233 行「幅度同样会被成本吃掉一部分」没有出处，却写在「反面意见」名下。
- **改成**：caveat 开头补：「多空组合收益，未扣成本。」C-company.md 第 233 行改为：「反面意见认为多数因子仍可复制。成本会再吃掉一部分，这句是推理，没有出处。」
- **依据**：https://gwern.net/doc/economics/2016-mclean.pdf p1：“Portfolio returns are 26% lower out-of-sample and 58% lower post-publication”。

### 21. Liu-2019（C-papers.json）

- **问题**：论文内容无误。但 L-043 是四个信号合成、锁箱没开，不能单独证明便宜有效，写 agree 过头。2000–2016 的样本年份没有在读到的摘要里看到。
- **改成**：siteRelation 改 "untested"，site 保留 ["L-043"]；caveat 补：「本站便宜股排序有效，但只做多没有过线；L-043 锁箱未开，只算部分一致。」
- **依据**：https://www.nber.org/papers/w24458 ：“The size factor excludes the smallest 30% of firms … The value factor is based on the earnings-price ratio, which subsumes the book-to-market ratio”。站内：src/features/strategy-lab/data/strategy-summary.ts 的 L-043「锁箱待确认」。

### 22. L-044（A-strategies.json）

- **问题**：2.4% 是四个因子等权合成后的 α，不是「年化多」，也不是四个因子各自的数。标题漏了低应计。
- **改成**：title 改为：「美股四个经典因子合成：净回购、低特质波动、高盈利收益率、低应计」；numbers 改为：「四个等权合成：全样本年化 α 2.36%（t 5.2），2000 年后 2.43%（t 2.8）。α 是扣掉已知因子后的部分，不是比大盘多赚的数」。
- **依据**：docs/research/factorlab/rounds/R9-2026-11-28.md:104「（没被 L-042 看过的 4 个：净回购、低特质波动、高盈利收益率、低应计）等权组合：全样本 α +2.36%（t 5.17），2000 年后 +2.43%（t 2.83）」。

### 23. L-078（A-strategies.json）

- **问题**：年化和回撤无误。但 confidence 里的「信号 p 0.28」只对应去掉续持条件的写法，不是现行规则的 p，也没有注明只有一方算过。
- **改成**：confidence 改为：「中：降回撤可信；多赚的部分证据中低（去掉事后加的续持条件后，对标普每年只多 0.31 个百分点，信号 p 0.28，这个 p 只有审计一方算过）。」
- **依据**：docs/research/full-rebacktest-2026-12-22/RESULTS.md:83「去掉事后加的续持条件是 +0.31，信号 p 0.28」；:151「去掉续持的 p 0.28 只有审计一方算过。」

### 24. L-004（A-strategies.json）

- **问题**：numbers 无误。confidence 写「确认检验（L-056）没有通过」，登记簿写的是「部分确认」。
- **改成**：confidence 改为：「弱：p 0.23 与 0.03；2005–2010 年确认检验（L-056）只是部分确认：同仓位下回撤改善成立，收益代价没有确认；朋友的 ETF 名单本身没用（L-003）。」
- **依据**：docs/research/LEDGER.md:90 L-056「部分确认（同仓位下回撤改善成立，收益代价未确认）」。

### 25. L-104（A-strategies.json）

- **问题**：没写对照是谁，也没写回撤只看月末。
- **改成**：numbers 改为：「2001 至 2026 年年化 9.74% / 最大回撤 −43.8%；20 国等权一直持有 9.17% / −60.5%（只看月末，按日会更深）」。
- **依据**：docs/research/full-rebacktest-2026-12-22/RESULTS.md:93「9.74 / −43.8 | 相同（月） | +0.57 / −16.7 过」；docs/research/LEDGER.md L-104：「C1 年化 9.74%、回撤 −43.76% … 持有 9.17% / −60.48%」。

### 26. L-047（A-strategies.json）

- **问题**：「一直持有」没说持有什么。对照是全部 A 股按流通市值加权，不是沪深 300；前推记录才用沪深 300。
- **改成**：numbers 末句改为：「一直持有全部 A 股（按流通市值加权）11.26% / −70.4%」。
- **依据**：docs/research/full-rebacktest-2026-12-22/cn/RESULTS.md:35「L-047 C1 跌停潮半仓（到 2023-10）| 2005-12 起 | 10.94% / −57.44% | 11.26% / −70.43%」；:12「全市场长持」。

### 27. L-055（A-strategies.json）

- **问题**：只写了年化，没写最大回撤和大盘对照。
- **改成**：numbers 改为：「1987-01 至 2026-05、加在 1.3 倍借钱配置上：年化 13.37% / 最大回撤 −26.60%；不加是 12.24% / −26.06%，大盘年化 11.41%。2010 年以后只多约 0.34 个百分点」。
- **依据**：src/features/strategy-lab/data/strategy-summary.ts L-055：「1987–2026 年化 13.37% 对 M13 12.24%、大盘 11.41% … 回撤只深 0.54 个百分点」；docs/research/LEDGER.md L-055：「最大回撤 −26.60% 对 −26.06%」。

### 28. L-141（A-strategies.json）

- **问题**：板块 ETF 版没有同期标普。读者会拿 8.78 去和前面的 11.42 比，区间不同。
- **改成**：numbers 末句改为：「换成买得到的板块 ETF，2000 年至 2026-11 是 8.78% / −29.4%，同期标普 8.15% / −55.3%」。
- **依据**：docs/research/full-rebacktest-2026-12-22/us/RESULTS.md:16「L-077 K2 用 SPDR | 2000–2026-11 | 8.78% / −29.4% | 8.15% / −55.3%」。

### 29. L-062（A-strategies.json）

- **问题**：没写区间。
- **改成**：numbers 开头补：「2006-01 至 2026-11，」。
- **依据**：src/features/strategy-lab/data/strategy-summary.ts L-062：「15 个指数全期年化收益中位数从 8.9% 升至 14.9%，最大回撤从 −31.6% 加深至 −65.8%」；docs/research/LEDGER.md L-062：「2006-01 至 2026-11」。

### 30. L-042（A-strategies.json）

- **问题**：没写回撤只看月末。
- **改成**：numbers 末尾补：「（只看月末，回撤会偏浅）」。
- **依据**：docs/research/full-rebacktest-2026-12-22/alt/RESULTS.md:28「L-042 R1 除美国发达（月）| 1991-11–2023-10 | 6.70/−52.63 | 十条腿等权 5.11/−56.72」；:13「标「月」的只有月末数据」。

### 31. L-137-CARRY（A-strategies.json）

- **问题**：没写对照是什么。
- **改成**：numbers 末句改为：「对照（70% 沪深 300 + 30% 国债）4.65% / −28.05%，只看月末」。
- **依据**：src/features/strategy-lab/data/strategy-summary.ts L-137：「2010-08 至 2026-11 年化 5.86% / −27.44%，对照 4.65% / −28.05%」「对照 70% 沪深 300 + 30% 国债」。

## 5. 核对无误

- **论文**：HuangGuoZhang-2020、Allen-2024、Moskowitz-1999、McLeanPontiffWatanabe-2009、Walkshausl-2020、Beneish-2022、Altman-2017、Hou-2024、Bradshaw-2013、LiuNissimThomas-2002、BenDavid-2013。
- **策略**：L-093、L-152、L-007、L-149、L-110、L-096-C1、L-117、L-135、L-112、L-069、L-096-C2、L-038、L-043、L-045、L-020、L-123、L-057、L-140、L-050、L-161-PEAD。

## 6. 没核对到的地方

- Greenwood-2019 的期刊定稿全文没有拿到，53% / 80% 来自 2017 年 NBER 版。
- Hou-2024 的 caveat 提到「另一稿 101 / 36」，没有找到那一稿。
- Liu-2019 的样本年份 2000–2016 没有在摘要里看到。
