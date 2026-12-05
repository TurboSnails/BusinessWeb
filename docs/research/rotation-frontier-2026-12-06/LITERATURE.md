# L-134 文献（轮动族前沿复查，2026-12-06）

只列本轮真正打开过的页面；没读到全文的标「只读摘要」。数字只抄来源原文或二手摘要原文，不自己补。

| # | 文献 | 出处 | 读到什么 | 核心结论 | 样本外 / 发表后 / 已知失效 |
|---|---|---|---|---|---|
| 1 | Moskowitz & Grinblatt (1999) Do Industries Explain Momentum? | JF 54(4) 1249–1290 | 只读摘要（IDEAS/RePEc） | 行业成分里有强动量，解释了大部分个股动量；控制规模、账面市值比、个股动量、截面离散度后仍显著 | Grundy & Martin (2001) 质疑；本站 L-012 / L-037 已复现：2000 年后变弱、2011 年后按夏普不如大盘 |
| 2 | Blitz, Huij & Martens (2011) Residual Momentum | J. Empirical Finance 18(3) 506–521 | 只读摘要（IDEAS） | 按因子回归残差而不是总收益排序，去掉动量组合随时间变化的因子暴露；风险调整后收益约为总收益动量的两倍，更稳定 | 原文是个股层面；摘要未提行业。Ehsani & Linnainmaa (2022) 认为残差动量混有别的效应（见 #6） |
| 3 | Barroso & Santa-Clara (2015) Momentum Has Its Moments | JFE 116(1) 111–120 | 只读摘要（IDEAS） | 动量的风险随时间变化且可预测；按预测波动管理风险「几乎消除崩盘」，夏普「接近翻倍」 | 摘要称可实时实施、换手增加不抵消好处。多空、可加杠杆版本；本站不借钱只能做「只减不加」 |
| 4 | Grobys, Ruotsalainen & Äijö (2018) Risk-Managed Industry Momentum and Momentum Crashes | Quantitative Finance 18(10) 1715–1733 | 摘要（RePEc）+ CXO Advisory 二手摘要 | 把 #3 搬到 Ken French 49 行业（1926-07 至 2014-09）：12−2 月前 8 / 后 8，按过去 1/3/6 个月日波动把杠杆调到 12% 目标；夏普 0.56 → 0.69–0.72，窗口越短越好；两段（1971-07 切）都更好 | 二手摘要：未计成本、做空与杠杆可行性；杠杆 0.34–4.55 倍；多个窗口同数据比较有挖掘偏差；没报最大回撤 |
| 5 | Daniel & Moskowitz (2016) Momentum Crashes | JFE（NBER w20439） | 只读摘要（NBER） | 崩盘发生在「恐慌状态」：大盘下跌之后、波动高时，与市场反弹同时；预测均值与方差的动态动量约使阿尔法与夏普翻倍 | 本站 L-073 C1（过去 24 个月大盘为负改持大盘）已证伪：S1 只在该状态下超额为负，但开关吃满 1931–32 |
| 6 | Ehsani & Linnainmaa (2022) Factor Momentum and the Momentum Factor | JF 77(3) 1877–1919 | 只读摘要（RePEc / NBER w25551 页面） | 动量不是独立因子，而是在因子之间择时；工作论文称因子动量也能解释行业动量 | 复查（Liu 等）发现结论依赖因子选择；本站 L-042 风格轮动：好处来自风格溢价不是轮动 |
| 7 | Novy-Marx (2012) Is Momentum Really Momentum? / Goyal & Wahal (2015) Is Momentum an Echo? | JFE 103 429–453；JFQA 50(6) 1237–1267 | 只读摘要 | Novy-Marx：动量主要来自形成前 12–7 个月；Goyal-Wahal：美国确有「回声」，但 37 个其他国家没有稳健证据，美国的回声主要来自第 2 个月的短期反转 | 中期动量是否可推广存疑 → 只放探索 |
| 8 | Pu, Roberts, Dong & Zohren (2023) Network Momentum across Asset Classes | arXiv 2308.11294 | 只读摘要 | 64 个期货合约，用图学习推断资产网络，用邻居的动量交易；2000–2022 波动缩放后夏普 1.5 | 工作论文，未见独立复现；需要多空与期货，本站数据只有 11 个板块，不进确认 |
| 9 | Keller & Keuning (2018) Breadth Momentum and the Canary Universe: DAA | SSRN（CXO 二手摘要 + 作者博客） | 二手 | 用 VWO、BND 两个「金丝雀」资产的 13612W 动量为负的个数 b 决定现金比例 b/2，其余持动量最强资产；1971–1993 调参、1994–2018-03 样本外 | CXO：4 个资产池里 3 个复合年化胜 VAA，但 4 个最大回撤都更深；近期样本太短。参数在 1971–1993 选过，本站无 VWO / BND 长序列 |
| 10 | Antonacci GEM（双动量）各方复查 | Advisor Perspectives 2019（Investresolve 扩展到 1950–2018）等 | 搜索结果摘要 | 1950–1973 与 2012–2018 两段样本外里「原版表现回归到参数分布中位」 | 本站 L-073 X8 双动量放现金（探索）回撤 −51%，2011 年后 ETF 跑输 SPY |
| 11 | Quantpedia「How to Improve ETF Sector Momentum」 | quantpedia.com（1998-12 至 2024-09，9 只 SPDR） | 打开读过 | 传统多头 12 个月动量持前 4–6 个比前 1–3 个好；文章称 ETF 时代板块相关性升高使传统多空板块动量变弱；改进版是多 5 空 1、只在等权跌破 12 个月均线时做空，夏普 0.60–0.72 | 正文未给年化与回撤；除做空成本外未写交易成本；做空不在本站范围 |
| 12 | Cakici, Fieberg, Neszveda, Piljak & Zaremba — 国家股票收益的方法不确定性 | J. Banking & Finance | 只读搜索摘要 | 样本外设计下短期动量、股息率、市场规模较可靠 | 只读摘要，具体定义未核实 → 只放探索 |
| 13 | McLean & Pontiff (2016) | JF | 只读搜索摘要 | 平均异象发表后多空收益缩水 58%，其中约 26 个百分点归统计偏差 | 用于给发表后段打折 |
| 14 | Maillard, Roncalli & Teiletche (2010) 等风险贡献（ERC） | JPM（工作论文 2009） | 只读二手摘要 | 每个资产对组合风险贡献相等，位置在最小方差与等权之间 | 只用于跨市场组合探索 |

## 对本轮的含义

- 板块轮动 S1 的两条最清楚的前沿改法都直接来自顶刊：**残差（特质）动量**（#2，对付「强势板块只是高 β」）与**按波动管理风险**（#3、#4，对付动量崩盘）。两者都没在本站测过（LEDGER 检索「残差」「波动缩放」只有 L-073 X7③ 按跟踪误差缩放主动部分，口径不同）。
- #4 是唯一直接做行业动量的风险管理论文，但它是多空 + 杠杆；本站只做多、不借钱，只能把权重封顶 100%、多余放现金 → 天然是**防守型**。
- 反面证据要事先写进判断：#5 与 L-073 说明「按状态开关」在 1931–32 会吃满；#7 说明中期动量不一定可推广；#11 说明 ETF 时代板块动量变弱，R6 近期段大概率吃紧。

来源链接：
- https://ideas.repec.org/a/bla/jfinan/v54y1999i4p1249-1290.html
- https://ideas.repec.org/a/eee/empfin/v18y2011i3p506-521.html
- https://ideas.repec.org/a/eee/jfinec/v116y2015i1p111-120.html
- https://ideas.repec.org/a/taf/quantf/v18y2018i10p1715-1733.html ；https://www.cxoadvisory.com/volatility-effects/suppressing-industry-momentum-strategy-crashes/
- https://www.nber.org/papers/w20439
- https://econpapers.repec.org/RePEc:bla:jfinan:v:77:y:2022:i:3:p:1877-1919 ；https://www.nber.org/papers/w25551
- https://econpapers.repec.org/RePEc:eee:jfinec:v:103:y:2012:i:3:p:429-453 ；https://ideas.repec.org/a/cup/jfinqa/v50y2015i06p1237-1267_00.html
- https://arxiv.org/abs/2308.11294v1
- https://www.cxoadvisory.com/strategic-allocation/multi-class-momentum-portfolio-with-canary-crash-protection/ ；https://indexswingtrader.blogspot.com/2018/07/announcing-defensive-asset-allocation.html
- https://api.advisorperspectives.com/articles/2019/05/06/global-equity-momentum-a-craftsmans-perspective
- https://quantpedia.com/how-to-improve-etf-sector-momentum/ ；https://quantpedia.com/strategies/sector-momentum-rotational-system
- https://www.finance.dauphine.fr/?p=1092
