# 仓位控制建议：来源核对（2026-12-02）

来源简称：
- 【OUWS】Lynch《One Up on Wall Street》(1989，2000 千禧版)，按章引用
- 【BTS】Lynch《Beating the Street》(1994 Fireside 平装本)，按页引用
- 【Thorp06】Thorp，《The Kelly Criterion in Blackjack, Sports Betting, and the Stock Market》，*Handbook of Asset and Liability Management* 第 1 卷第 9 章，pp.385–428
- 【MTZ】MacLean、Thorp、Ziemba，《Good and bad properties of the Kelly criterion》(2010)
- 【Dhandho】Pabrai《The Dhandho Investor》(2007) 第 10 章
- 【BRK93】Buffett 1993 年致股东信 berkshirehathaway.com/letters/1993.html

以上原文均已逐段读过。

## 一、彼得·林奇的真实仓位

**麦哲伦（1977–1990）**
- 接手时基金规模 1,800 万美元【BTS p.84】。第一年持股 41 只，换手率 343%，之后三年每年约 300%【BTS p.90】。头两年任意时点持股 50–60 只，1980 年中增到 130 只，遇赎回又减到 90 只【BTS p.99】。
- 1983 年中持股 450 只，同年秋天到 900 只。其中 700 只合计不到基金的 10%【BTS pp.117–118】。
- 约 1989 年时："Although I own 1,400 stocks in all, half of my fund's assets are invested in 100 stocks, and two-thirds in 200 stocks." 另有 500 只观察仓合计只占 1%【OUWS 第 16 章】。意思是：持股 1,400 只，但一半资产在前 100 只，三分之二在前 200 只。
- 单只上限：基金规定买入时单只不得超过 5%。Chrysler 涨过 5% 后不准再加仓，涨价导致的超限则允许保留【BTS p.119】。对单家公司最多持有其 10% 股份【BTS p.118】。书中提到的最大单只约 3%–5%：Chrysler 5%、IBM 3%【BTS p.116】，Fannie Mae 一度约 5%【BTS p.135】。
- 小仓起步：小仓位的用途是 "tune in later"。持有一些股份就能收到公司资料、持续跟踪，故事变好再升为主仓【BTS p.118；OUWS 第 16 章】。
- 类别配比（他自己的基金）："I never put more than 30–40 percent of my fund's assets into growth stocks." 稳健股（stalwart）和周期股通常各占 10%–20%，其余是困境反转股（turnaround）【OUWS 第 16 章】。早期成长股"从未超过约 50%"，一度把 15% 放在公用事业【BTS p.88】。
- 现金：平时不择时，只留够应付赎回的现金【OUWS 第 16 章】。离任那天，140 亿美元资产中有 14 亿是现金（约 10%）【BTS p.135】。
- 前 10 大或前 50 大的精确占比：书中只有上面两组数字，其余**未核实**。

**给个人投资者的建议**
- "In small portfolios I'd be comfortable owning between three and ten stocks." 前提是：每只都要有你的优势、都通过研究；"There's no use diversifying into unknown companies just for the sake of diversity."【OUWS 第 16 章】
- "Owning stocks is like having children—don't get involved with more than you can handle." 业余投资者大约能跟踪 8–12 家公司，同一时间持有不必超过 5 家【BTS p.306，25 条黄金法则】。"By owning too many stocks, you lose this advantage of concentration."【同页】
- 稳健股的作用："I always keep some stalwarts in my portfolio because they offer pretty good protection during recessions and hard times."【OUWS 第 7 章】组合里可以放几只稳健股，"just to moderate the thrills and chills of owning four fast growers and four turnarounds"【OUWS 第 16 章】。
- 轮动：稳健股涨了约 40%、又没有新的利好时，就卖出，换成没涨的同类股。他算过，连续 6 次 30% 的涨幅复利下来相当于 4 倍多【OUWS 第 16 章】。慢增长股涨 30%–50% 就卖【OUWS 第 17 章】。
- **没有给个人开过百分比配方**。原话是 "There's no pat way to quantify these risks and rewards"【OUWS 第 16 章】。30–40% 那组数字说的是他自己的基金。
- "diworseification"（林奇的拼法）说的是**公司**乱做多元化收购，不是指投资组合【OUWS 第 7、9 章】。

## 二、半凯利与硬上限

- **公式**：Kelly 1956，*Bell System Technical Journal* 35(4)。赔率 b、胜率 p 时，f* = (bp − q)/b = p − (1−p)/b【Thorp06 p.390】。连续时间近似为 f* = (m − r)/s²【Thorp06 p.407】。多资产时 F* = C⁻¹(M − R)，相关性通过协方差矩阵 C 进入公式，所以不能逐只单独算 Kelly 再相加【Thorp06 p.418】。
- **半凯利的精确性质**（连续模型，r=0）：增长率 g(cf*)/g(f*) = c(2−c)，c=½ 时为 3/4。增长率的标准差与 c 成正比，所以波动约为一半，**方差约为 1/4**【Thorp06 pp.408–409】。下注 2f* 时增长率降到 0【Thorp06 p.409；MTZ】。"half Kelly" has 3/4 the growth rate but much less chance of a big loss；资本曾经跌掉一半的概率，全凯利是 1/2，半凯利只有 1/8；"先翻倍后腰斩"的概率从 2/3 升到 8/9【Thorp06 p.415】。
- **为什么要打折**：对超额收益的估计 "are more likely to be too high than too low"。如果真实优势只有估计值的一半，按估计值下全凯利，增长率就是 0【Thorp06 p.411】。0.5f*–f* 区间能避开 g≤0，代价是增长率最多少约 25%【Thorp06 p.412】。均值估计误差的影响约为方差误差的 10 倍、协方差误差的 20 倍【MTZ，引 Chopra–Ziemba 1993】。"overbetting is much more severely penalized than ... underbetting"【Thorp06 p.402】。
- **Pabrai**：他用 Kelly 定上限（"let the Kelly Formula dictate the upper bounds"），但实际做法是 "simply placing bets at 10 percent of assets for each bet"。理由是概率估计容易出错，他自己也承认 "It is suboptimal"【Dhandho pp.83–84】。他的举例假设 8 笔下注互不相关【同章 p.83】。
- **Buffett/Munger**：Buffett 认为集中持股反而可能降低风险，但前提是对公司想得足够深。原话是 "a policy of portfolio concentration may well decrease risk if it raises ... the intensity with which an investor thinks about a business"；什么都不懂的人应该买指数基金；"know-something" 投资者持有 5–10 家公司即可【BRK93】。Munger："The wise ones bet heavily when the world offers them that opportunity."（1994 年 USC 演讲，据 fs.blog 转录）"Buffett 行为近似全凯利（不加杠杆）"是 MTZ 的推断，不是 Buffett 本人的说法【MTZ p.3】。

## 可直接用在网页上的结论
1. 林奇建议个人小组合持有 3–10 只，同一时间持有不必超过 5 家，前提是每只都研究透【OUWS 16；BTS p.306】
2. 林奇管 1,400 只股票，但一半资产在前 100 只；单只买入上限 5%【OUWS 16；BTS p.119】
3. 先小仓跟踪，故事变好再加仓【BTS p.118】
4. 放几只稳健股缓冲波动；稳健股涨约 40% 后换成没涨的同类【OUWS 7、16】
5. 半凯利：增长率约为全凯利的 3/4，波动约为一半，腰斩概率从 1/2 降到 1/8【Thorp06 pp.409, 415】
6. 高估优势比低估代价大得多，所以凯利只当上限用【Thorp06 pp.402, 411】
7. 单只凯利不考虑相关性，组合层面必须另设总上限【Thorp06 p.418】
8. Pabrai 的做法：凯利定上限，实际每只 10%【Dhandho p.84】

## 不能说的话
- "林奇建议个人把 X% 放在快速增长股"：错。那组数字说的是他自己的基金。
- "半凯利让方差减半"：错。方差约为 1/4，标准差约为一半。
- "林奇起步就是 40 只"：书里写的是 41 只，或"不到 50 只"；"60 只、被劝减到 25–30 只"的说法**未核实**。
- "diworsification 指持股太多"：错。这个词说的是公司乱做多元化收购。
- "the more stocks the less you know"：书中没有找到这句原话（**未核实**）。最接近的是：研究时间与持股数成正比【BTS p.117】，以及林奇转引 NAIC 的 "Hold no more stocks than you can remain informed on"【BTS p.34】。
- "Diversification is protection against ignorance"：普遍说是 Buffett 的话，但出处和日期**未核实**。网页上应改用 BRK93 的原文。
- "Buffett 用凯利公式"：**未核实**。Buffett 本人没有这样说过，这只是 MTZ 的推断。
- "年化 29.2%"（2026-12-02 核对）：Wharton Magazine《Stock Superstar Who Beat The Street: Peter S. Lynch, WG’68》写 Magellan 在 Lynch 任期内 “averaging an amazing 29.2 percent return a year”。CBS MoneyWatch《Lessons From a Great Fund Manager's Record》（2010-07-16）写同一时期 “earned an average annual return of 26.4 percent”。两处都不是 Fidelity 原始业绩表；网页可写「常被引用为约 29.2%（不同来源约 26%–29%）」，不要写成单一权威数字。
