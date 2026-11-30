# L-115 文献：缓冲带 / 不交易区 / 部分调整

检索与阅读日期 2026-12-01（NBER、RePEc、出版社摘要页与工作论文版）。只记与「信号在分界附近来回翻、要不要加缓冲」直接相关的结论。

| # | 文献 | 发表 | 核心结论 | 样本外 / 发表后 / 已知局限 | 对本研究的含义 |
|---|---|---|---|---|---|
| 1 | Davis, M. H. A. & Norman, A. R. "Portfolio Selection with Transaction Costs" | *Mathematics of Operations Research* 15(4), 1990 | 比例交易成本下，最优策略是一个**不交易区**：持仓在区内不动，越界才交易、且只交易到最近的边界。 | 理论结果（Black-Scholes、对数效用），不依赖样本；区宽随成本增大（量级约为成本的 1/3 次方）。 | 缓冲带的理论依据。区内不动、越界才动，正是 C1 的写法；但它的好处来自**省成本**，不是提高毛收益。 |
| 2 | Balduzzi, P. & Lynch, A. W. "Transaction Costs and Predictability: Some Utility Cost Calculations" | *Journal of Financial Economics* 52(1), 1999 | 收益可预测时，忽略现实成本的效用损失为财富的 0.8%–16.9%；最优策略交易明显更少。 | 美国月度、股息率预测；结论依赖预测力强度。 | 有预测信号时更该放慢交易；本项目 v2.2 的预测力本身不显著（L-010 p ≈ 0.05、L-028 DSR 0.40），可省的主要是成本。 |
| 3 | Lynch, A. W. & Balduzzi, P. "Predictability and Transaction Costs: The Impact on Rebalancing Rules and Behavior" | *Journal of Finance* 55(5), 2000 | 可预测性下的最优再平衡仍是不交易区，但区的位置与宽度随状态变化；交易频率明显降低。 | 同上，模型校准结果。 | 区宽可随状态变化；本研究只用固定宽度（少一个可调参数）。 |
| 4 | Gârleanu, N. & Pedersen, L. H. "Dynamic Trading with Predictable Returns and Transaction Costs" | *Journal of Finance* 68(6), 2013（NBER w15205, 2009） | 最优持仓 = 现有持仓与「目标组合」的加权：**只向目标走一部分**，并瞄准未来目标；信号均值回复越快，权重越小。商品期货上扣成本后优于简单基准。 | 实证为商品期货，扣成本后的改善随成本水平而定；对低成本的大盘指数 ETF 意义小。 | 「部分调整」作探索格 X6，不进确认。 |
| 5 | Novy-Marx, R. & Velikov, M. "A Taxonomy of Anomalies and Their Trading Costs" | *Review of Financial Studies* 29(1), 2016（NBER w20721） | 比较多种降成本办法，**买入 / 持有价差（buy/hold spread，即缓冲带）是最有效的单一办法**；月换手 < 50% 的异象在加了降成本设计后多数仍有显著净收益。 | 截面个股异象、按 1963–2013 年有效价差估成本；结论是「净收益更高」，不是「回撤更浅」。 | 缓冲带是文献里最可靠的降成本工具；在本项目每月仅约 0.3 次档位变化、成本 0.05% 的设定下，可省的成本按量级只有每年个位数基点。 |
| 6 | Zakamulin, V. "The Real-Life Performance of Market Timing with Moving Average and Time-Series Momentum Rules" | *Journal of Asset Management* 15(4), 2014 | 均线 / 时间序列动量择时的历史优势含大量数据挖掘偏差、常忽略摩擦；规则在牛熊两种趋势里都会产生大量假信号（来回打脸），优势主要出现在熊市。 | 美国长样本，扣成本与去前视后优势明显缩小。 | 来回打脸（whipsaw）是真实存在的成本，但减少假信号的过滤器同样会**推迟真信号**；防守型研究要看回撤是否反而变深。 |

## 文献给出的预期（写在计算之前）

1. 缓冲带的可靠好处是**少交易、省成本**（#1、#5），对毛收益与回撤的影响没有一致方向（#6：过滤假信号的同时推迟真信号）。
2. 本项目的设定（月度、约 3.9 次档位变化 / 年、每单位换手 0.05%）下，成本本来就很小，攻守门槛要求的「回撤浅 3 个百分点」或「年化高 1 个百分点」**都很难由缓冲带单独做到**。预期结论是「不通过」，换手明显下降、收益与回撤差不多——这一点会如实写，不因此改门槛。
3. 发表后衰减（McLean & Pontiff 2016）与数据挖掘（Harvey, Liu & Zhu 2016）在这里的含义：缓冲带不是收益异象，没有「发表后衰减」可言；但缓冲宽度是一个新参数，在已用过多次的美国 1973–2026 数据上只能给「历史未证伪」。

来源：
- Davis & Norman (1990)：Gerhold, Muhle-Karbe & Schachermayer 引用与综述，https://www.mat.univie.ac.at/~schachermayer/pubs/preprnts/prpr0149.pdf ；Guasoni & Muhle-Karbe "Portfolio Choice with Transaction Costs: a User's Guide"，https://arxiv.org/pdf/1207.7330
- Balduzzi & Lynch (1999)：https://ideas.repec.org/p/fth/nystfi/98-049.html
- Lynch & Balduzzi (2000)：https://econpapers.repec.org/RePEc:bla:jfinan:v:55:y:2000:i:5:p:2285-2309
- Gârleanu & Pedersen (2013)：https://www.nber.org/papers/w15205 ；https://econpapers.repec.org/RePEc:bla:jfinan:v:68:y:2013:i:6:p:2309-2340
- Novy-Marx & Velikov (2016)：https://www.nber.org/papers/w20721 ；https://ideas.repec.org/a/oup/rfinst/v29y2016i1p104-147..html
- Zakamulin (2014)：https://link.springer.com/article/10.1057/jam.2014.25 ；https://ideas.repec.org/a/pal/assmgt/v15y2014i4d10.1057_jam.2014.25.html
