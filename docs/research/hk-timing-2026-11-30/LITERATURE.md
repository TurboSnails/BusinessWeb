# L-083 文献：港股指数层面的择时 / 配置

2026-11-30 写定，在任何候选收益计算之前。按「可靠度」排序，每篇记作者、年份、期刊、核心结论、样本外 / 发表后表现、已知失效。只有文献支撑可靠的点子才进确认候选；其余只放探索。

## A. 趋势 / 时间序列动量（进确认候选）

### A1. Moskowitz, Ooi & Pedersen (2012), "Time Series Momentum", *Journal of Financial Economics* 104(2): 228–250

- **结论**：58 个期货（股指、债券、货币、商品）1985–2009，过去 12 个月超额收益为正的资产下个月继续偏强；12 个月回看最稳健，1–12 个月的信号都有正收益，持有期超过 1 年后部分反转。时间序列动量组合在极端行情（大涨、大跌）里表现最好（「微笑」）。
- **样本**：股指部分是发达市场股指期货。本研究**没有核对原文的股指名单**；同一作者团队的延伸 A2 的 11 个股指名单已核对，不含恒生指数。
- **样本外**：见 A2（向前延伸到 1880 年）。
- **已知问题**：多空、按波动缩放、跨资产分散；单一指数「只做多 + 现金」的效果要小得多，见 A5、A6。

### A2. Hurst, Ooi & Pedersen (2017), "A Century of Evidence on Trend-Following Investing", *Journal of Portfolio Management* 44(1)

- **结论**：67 个市场 1880–2016，1、3、12 个月时间序列动量等权组合在每个十年都是正收益；在 60/40 组合最大的 10 次回撤里大多赚钱。1880–1984 是相对原文献的样本外（论文自称「前 10 个十年是样本外证据」）。信号晚一个月仍多数十年为正，但变弱，短回看变弱更多。
- **样本**（附录 A 原文）：11 个股指为 SPI 200、S&P/TSE 60、CAC 40、DAX、FTSE/MIB、TOPIX、AEX、IBEX 35、FTSE 100、罗素 2000、标普 500——**同样不含恒生指数**。所以香港是这一族文献的**独立样本**。
- **已知问题**：2009 年以后收益明显变低（论文讨论了 2008 年后的弱势）；结论来自跨资产分散组合，单一股指的效果需要单独检验。

### A3. Georgopoulou & Wang (2017), "The Trend is Your Friend: Time-Series Momentum Strategies across Equity and Commodity Markets", *Review of Finance* 21(4): 1557–1592

- **结论**：45 个 MSCI 国家指数（23 个发达、22 个新兴）与 22 个商品指数，1969-12 至 2015-08，时间序列动量在所有资产类别都显著且稳健；新兴市场收益更高但持续期更短，换成本币后两类市场相近；国际共同基金业绩里有相当部分可以用时间序列动量解释，而且主要来自「做多」一侧。
- **与本研究的关系**：MSCI 发达市场 23 国里有香港，所以香港本身被包含在这篇的面板里，但论文没有单独报告香港，也没有做「只做多 + 现金」的单一指数择时。
- **已知问题**：作者指出近年央行干预扭曲了资产间相关，组合表现受挑战（发表前已出现的衰减）。

### A4. Faber (2007), "A Quantitative Approach to Tactical Asset Allocation", *Journal of Wealth Management* 9(4)（2013 年更新版）

- **结论**：月末收盘高于 10 个月简单均线就持有、否则持现金，美股 1901 年以来与 5 个资产类别 1973 年以来：收益与持有相近、波动和最大回撤大幅降低。这是「只做多 + 现金」写法的标准出处，也是站内现行十个月均线的来源。
- **样本外 / 发表后**：2008 年躲过大部分下跌；2010 年代多次假破位（2011、2015–16、2018）。站内 L-027（美国 1872–1934）与 L-031（14 个发达国家 1975–2025，**不含香港**）都检验过同族写法：时机信息显著（14 国安慰剂 p 0.005），但幅度小，按当时更严的门槛「部分成立 / 不通过」，**晚一个月执行后全周期变成亏**。
- **已知问题**：工作论文性质的期刊，非顶刊；同一规则被大量机构使用后可能拥挤。

### A5. Huang, Li, Wang & Zhou (2020), "Time Series Momentum: Is It There?", *Journal of Financial Economics* 135(3): 774–794

- **结论（反方）**：逐个资产做时间序列回归，样本内外都**几乎看不到**时间序列动量的预测力；合并回归的大 t 值通不过自助法临界值；时间序列动量策略的利润与「按历史平均收益决定多空」的策略几乎一样，利润不需要真正的可预测性。
- **对本研究的含义**：单一指数上「信号能预测下个月收益」的证据很弱；如果趋势规则在港股有用，更可能是**降低大跌暴露（防守）**，而不是提高收益（进攻）。因此两个确认候选都写成「防守型」。

### A6. Zakamulin (2014), "The Real-Life Performance of Market Timing with Moving Average and Time-Series Momentum Rules", *Journal of Asset Management* 15(4): 261–278

- **结论**：考虑数据挖掘偏差和交易成本后做样本外检验，均线与时间序列动量择时的表现「被严重高估」；主要好处是波动比持有低约三成，风险调整后最多略好。
- **含义**：进攻型（年化 ≥ 持有 + 2 个百分点）几乎不可能；防守型门槛（回撤浅 10 个百分点、年化不低于持有 − 1 个百分点）才是合理目标。成本翻倍（R5）必须做。

### A7. Bessembinder & Chan (1995), "The Profitability of Technical Trading Rules in the Asian Stock Markets", *Pacific-Basin Finance Journal* 3(2–3): 257–284

- **结论**：均线和区间突破规则在亚洲股市（含香港）有预测力，马来西亚、泰国、台湾最强，**香港、日本这类较发达市场明显较弱**；扣除交易成本后利润大多消失。
- **含义**：香港的短线技术信号证据弱；本研究只用月度、低换手的趋势规则，并把「晚一个月」「成本翻倍」写进门槛。

### 衰减与多重检验

- **McLean & Pontiff (2016), *Journal of Finance* 71(1)**：97 个异象发表后收益平均下降约 32%（样本外约 26%）。趋势规则最早的学术记录早于 1990 年代，本研究样本大部分在发表之后，衰减已经包含在数据里。
- **Harvey, Liu & Zhu (2016), *Review of Financial Studies* 29(1)**：新因子应要求 t > 3。本研究只有 2 个事先写定的候选，并用循环平移安慰剂加 Holm 校正，不靠 t 值。

## B. 只放探索的点子（没有可靠文献支撑「指数绝对收益择时」）

### B1. AH 溢价

- Tang & Liu (2026, arXiv 2602.14754)：沪港通开通后 AH 溢价平均上升约 18.4%；Feng, Wu & Yuan（NTU 工作论文，2026）：溢价主要来自资本外流管制；Burdekin & Siklos (2018, ANU 工作论文)：资金流和情绪解释溢价，2016 年一度出现 A 股折价。
- 这些文献讨论的是**溢价本身的成因与 A、H 相对价格**，没有找到经过同行评审、证明「AH 溢价高时恒指 / 国企指数之后绝对收益更高」的工作。**只放探索。**

### B2. 美元 / 港元利率、总结余与联系汇率

- 港金管局年报与季报（2010、2020、2024、2025）描述了「兑换保证 → 总结余 → HIBOR」的机制和资金流与港股的同步关系；HKMA 工作论文 16/2009 记录了 2005–08 年股市资金流带动港元流入流出。都是**机制描述**，不是收益可预测性检验。
- Conover, Jensen & Johnson (1999, *Journal of Banking & Finance* 23(9))：美联储放松期国际股市（含若干外国市场）收益更高。**但** Durham (2001, 美联储 FEDS 2001-42)：16 国 1956–2000 的样本外检验显示这一关系「随时间大幅减弱」，用超额收益则看不到关系。属于发表后衰减的典型。**只放探索。**

### B3. 南向资金持股变化

- 免费历史只有约 2 年（港交所披露易只能查 12 个月，东财个股持股最早 2024-11-28，见 `data-raw/hk-short-south/SOURCES.md`）；南向成交 2014-11 起已被 L-058 用于探索 E1。样本太短，**不进确认，也不在本研究探索**（留给前推记录）。

### B4. 「五月卖出」（万圣节效应）

- Bouman & Jacobsen (2002, *American Economic Review* 92(5))：37 个市场里 36 个冬半年收益显著高于夏半年，**香港是少数例外之一**（与南非一起）。Jacobsen & Zhang（工作论文）称 1998–2011 的样本外 37 国都有。香港本身证据弱，**只放探索**。

## 来源

- MOP 2012：https://econpapers.repec.org/RePEc:eee:jfinec:v:104:y:2012:i:2:p:228-250
- HPO 2017：https://www.aqr.com/Insights/Research/Journal-Article/A-Century-of-Evidence-on-Trend-Following-Investing（全文 https://fairmodel.econ.yale.edu/ec439/hurst.pdf，附录 A 股指名单已核对）
- Georgopoulou & Wang 2017：https://pure.manchester.ac.uk/ws/portalfiles/portal/39718724/The_Trend_is_Your_Friend_Time_Series_Momentum_Strategies_Across_Equity_and_Commodity_Markets.pdf（DOI 10.1093/rof/rfw048）
- Huang, Li, Wang & Zhou 2020：https://econpapers.repec.org/RePEc:eee:jfinec:v:135:y:2020:i:3:p:774-794
- Zakamulin 2014：https://link.springer.com/article/10.1057/jam.2014.25
- Bessembinder & Chan 1995：https://ideas.repec.org/a/eee/pacfin/v3y1995i2-3p257-284.html
- Durham 2001：https://www.federalreserve.gov/Pubs/FEDS/2001/200142/200142pap.pdf
- Conover, Jensen & Johnson 1999：https://ideas.repec.org/a/eee/jbfina/v23y1999i9p1357-1381.html
- AH 溢价：https://arxiv.org/abs/2602.14754v1 ；https://personal.ntu.edu.sg/guiying.wu/AH.pdf ；https://crawford.anu.edu.au/sites/default/files/2025-01/9_2018_burdekin_siklos_0.pdf
- 万圣节效应：https://www.aeaweb.org/research/charts/halloween-spirits（AEA 摘要）
- 港股股息率核对：港交所《Fact Book 1999》https://www.hkex.com.hk/eng/stat/statrpt/factbook/1999/FB_1999.pdf（恒指成份股平均股息率 1995–1999 年末：3.19%、2.60%、3.73%、3.53%、1.90%）
