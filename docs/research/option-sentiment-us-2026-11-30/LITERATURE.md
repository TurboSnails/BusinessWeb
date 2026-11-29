# L-080 文献：期权市场读数能不能当美股仓位信号

2026-11-30 读。只记能核实的内容；全文读不到的地方注明「只读了摘要 / 工作论文版」。总的折扣先说在前面：McLean & Pontiff（2016 JF）统计 97 个已发表的收益预测变量，发表后平均衰减约 58%（样本外约 26%）；Harvey, Liu & Zhu（2016 RFS）主张新因子的 t 值门槛应到 3 左右。下面的结论都要按这两条打折。

## 1. 方差风险溢价（VRP = 期权隐含方差 − 已实现方差）——证据最强

| 文献 | 样本 | 核心结论 | 已知问题 / 样本外 |
|---|---|---|---|
| **Bollerslev, Tauchen & Zhou（2009 RFS 22(11):4463–4492）** | 1990–2007，季度为主（工作论文版 1990–2005） | VRP = VIX²/12 − 上月已实现方差（5 分钟收益），**高 VRP 预测高的未来超额收益**，系数为正；预测力在**季度（约 3 个月）**最强，强过 P/E、股息率、违约利差、cay；与 P/E 合用季度 R² 超过 25%（工作论文版）。 | **工作论文版明确写：换成 Black-Scholes 隐含方差和「日收益算的已实现方差」时，结论没有那么强**（FEDS 2007-11 第 1 节）。本研究只有日收盘，这是最大的口径风险。R² 是样本内。 |
| **Bollerslev, Marrone, Xu & Zhou（2014 JFQA 49(3):633–661）** | 美国 + 7 国，2000–2010（含金融危机，作为美国结果的样本外） | 蒙特卡洛显示有限样本偏误解释不了 VRP 的预测力；各国驼峰形预测、峰值在 2–4 个月；**各国单独的 VRP 预测力和显著性都弱于美国**，用全球 VRP 的面板回归才强。2008 年秋、2001–02 年各国 VRP 大幅为负。 | 国别证据弱；危机期 VRP 为负的几次是主要影响点。 |
| **Bekaert & Hoerova（2014 JoE 183(2):181–192）** | 1990–2010 | 把 VIX² 拆成条件方差与方差溢价：**方差溢价预测股票收益，条件方差预测经济活动**；VIX² 本身不预测收益。 | 他们指出 BTZ 的「上月已实现方差」口径**恰好让 VRP 的预测力最大**；换成更好的波动预测模型，只剩季度一档显著，R² 从约 7% 降下来；作者原话「统计证据不是很强」（NBER w18995 第 5 节）。 |
| Pyun（2019 JFE 132(1):150–174） | — | VRP 的预测力随「市场收益对方差冲击的同期回归斜率」变化，斜率大时预测关系更陡。 | 只读了摘要；二手文献引用其早期版本说 VRP 对标普超额收益的样本外表现弱。 |
| Byun, Frijns & Roh（2018 J. Futures Markets 38(4)） | 多资产 | VRP 对美国股指、外汇、信用指数样本外可预测，实时择时有利可图；债券和商品不行。 | 只读了摘要。 |

**对本研究的含义**：VRP 是期权读数里文献最扎实的一个（顶刊、多次复现、有国际证据），方向是「VRP 高 → 之后一个季度收益高」，天然是**进攻型**（加仓）信号；VRP 为负（实际波动超过期权定价）多出现在危机中，对应低预期收益，是线性关系的另一端。风险：①日收益口径弱于 5 分钟口径；②BTZ 发表（2009）后已十几年，按 McLean-Pontiff 应预期衰减；③Bekaert-Hoerova 显示结果对「已实现方差怎么算」敏感。所以本研究把 1990–2008 / 2008–2026 两半分开报告，后半段大致相当于发表后。

## 2. VIX 期限结构——有证据，但多是对波动率资产，样本短

| 文献 | 核心结论 | 已知问题 |
|---|---|---|
| **Johnson（2017 JFQA 52(6):2461–2490）** | 期限结构的形状反映方差风险的价格，而不是 VIX 的预期变化（拒绝预期假说）；第二主成分 SLOPE 预测**方差互换、VIX 期货、标普跨式**的超额收益，且独立于其他 VRP 代理。 | 发表版的预测对象主要是波动率类资产；2011 年求职论文版说 VIX 期限结构预测下季度**标普收益**调整 R² 5.2%，但增量主要来自第 4 主成分（「闪电形」），不是斜率——不稳定的信号。需要 VIX 各期限（本研究只有 VIX 与 VIX3M）。 |
| Simon & Campasano（2014 J. Derivatives；EFMA 2013 工作论文） | VIX 期货基差**不预测**之后 VIX 现货的变化（2006–2011），但预测 VIX 期货本身的收益（升水时做空、贴水时做多）。 | 对股票择时没有直接结论。 |
| Fassas & Hourvouliades（2019 JRFM 12(3):113） | 期货曲线倒挂（贴水）是**反向买入**信号；升水（正常）时系数不显著。 | 期刊层级低；只读了摘要和二手摘要。 |

**对本研究的含义**：文献里倒挂更像「反向买点」而不是「该降仓」，与「倒挂时降仓」的直觉相反；而且 VIX3M 只有 2007-12 起（FRED VXVCLS，Cboe VIX3M 2009-09 起），倒挂月末只有 27 个，**只能探索**。L-074 的探索 X6「倒挂转正 + 深跌」7 个窗口反而为负。

## 3. CBOE SKEW——证据弱，甚至相反

| 文献 | 核心结论 |
|---|---|
| **Liu & Faff（2017 Economic Modelling 64:449–464，「Hitting SKEW for SIX」）** | 用 1996–2013 年 SPX 期权比较 CBOE SKEW 与他们的 SIX 指数；后续文献引用其发现：SKEW 在平静和动荡期都会冲高、常与收益同向变动，**在牛市反而比熊市更「偏」**，作为恐慌指标存疑。 |
| Bevilacqua & Tunaru（2021 J. Financial Stability 53:100816） | 把 SKEW 拆成看涨部分（与情绪相关）和看跌部分（与尾部风险相关）；**只有看跌部分**能提前一年预测衰退、下跌和不确定性，且样本外成立——等于说 CBOE 发布的合成 SKEW 本身信息混杂。 |
| Kozhan, Neuberger & Schneider（2013 RFS 26(9)） | 偏度风险溢价占隐含波动率曲线斜率的 40% 以上，但与方差风险溢价高度共线，单独做偏度交易溢价不显著。 |
| 从业者回测（R-bloggers 2019–2020 系列） | SKEW 处在最高两个五分位时月均收益略低，但对大跌没有提前预测力，结果无规律。非同行评审，只作旁证。 |

**对本研究的含义**：SKEW 是研究地图里标「还没做」的方向，但**没有可靠文献支持它预测大盘收益**，按共用任务书只能放探索（两个方向都报：按 CBOE 本意「高 SKEW 降仓」、按 Liu-Faff「高 SKEW 反而是牛市特征」）。

## 4. 本研究据此做的选择

- 确认候选只用 VRP（第 1 节）；期限结构、SKEW 只探索（第 2、3 节）。
- 持有期取 3 个月（BTZ、BMXZ 的季度峰值），阈值取扩张窗口 80% 分位（避免用全样本信息），都在 SPEC 里写死。
- 把 1990–2008-05 与 2008-06–2026-09 两半分开判（R1），后半段近似发表后样本；另报 VRP 对未来 3 个月大盘超额收益的描述性回归（1990–2007 与 2008–2026 分开），看日收益口径能不能复现 BTZ 的正系数。

## 来源

- BTZ 2009：<https://econpapers.repec.org/RePEc:oup:rfinst:v:22:y:2009:i:11:p:4463-4492>；工作论文 <https://www.federalreserve.gov/pubs/feds/2007/200711/index.html>
- BMXZ 2014：<https://www.cambridge.org/core/journals/journal-of-financial-and-quantitative-analysis/article/stock-return-predictability-and-variance-risk-premia-statistical-inference-and-international-evidence/0BE5DE1D942A0342DDBA24D7BFBEA5C8>；FEDS 2011-52
- Bekaert & Hoerova 2014：<https://econpapers.repec.org/RePEc:eee:econom:v:183:y:2014:i:2:p:181-192>；NBER w18995
- Pyun 2019：<https://ideas.repec.org/a/eee/jfinec/v132y2019i1p150-174.html>
- Byun, Frijns & Roh 2018：<https://econpapers.repec.org/RePEc:wly:jfutmk:v:38:y:2018:i:4:p:425-445>
- Johnson 2017：<https://ideas.repec.org/a/cup/jfinqa/v52y2017i06p2461-2490_00.html>；求职论文版 <https://www.bauer.uh.edu/departments/finance/documents/seminars/Johnson_020712.pdf>
- Simon & Campasano：<https://www.efmaefm.org/0EFMAMEETINGS/EFMA%20ANNUAL%20MEETINGS/2013-Reading/papers/EFMA2013_0164_fullpaper.pdf>
- Fassas & Hourvouliades 2019：<https://ideas.repec.org/a/gam/jjrfmx/v12y2019i3p113-d244838.html>
- Liu & Faff 2017：<https://ideas.repec.org/a/eee/ecmode/v64y2017icp449-464.html>
- Bevilacqua & Tunaru 2021：<https://ideas.repec.org/a/eee/finsta/v53y2021ics1572308920301194.html>
- Kozhan, Neuberger & Schneider 2013：<https://econpapers.repec.org/RePEc:oup:rfinst:v:26:y:2013:i:9:p:2174-2203>
- McLean & Pontiff 2016 JF 71(1)；Harvey, Liu & Zhu 2016 RFS 29(1)（规则性引用，未重读）
