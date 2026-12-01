# L-118 文献：过期数据怎么处理

本项不是找新的收益来源，而是数据纪律：低频指标的最新读数已经很旧时，继续拿它计分（「沿用最后一个值」，LOCF）还是当作缺值（「超期不计分」，其余指标重新平均）。下面几篇决定了 SPEC 的写法。

| # | 文献 | 核心结论 | 对本项的含义 |
|---|---|---|---|
| 1 | Giannone, Reichlin & Small (2008), "Nowcasting: The real-time informational content of macroeconomic data", *Journal of Monetary Economics* 55(4): 665–676（工作论文版 FEDS 2005-42） | 各数据发布日期不同步，最近几个月形成「锯齿边缘」（jagged / ragged edge）；正确做法是按每个序列的真实发布时点只用当时已有的数据，并让模型对缺的那一块重新分配权重，而不是把旧值当作新值 | 支持「按真实发布滞后重放」，也支持「缺了就让其余指标顶上」；但他们的模型用序列间相关性填补缺口，比简单等权平均精细 |
| 2 | Croushore & Stark (2001), "A real-time data set for macroeconomists", *Journal of Econometrics* 105(1): 111–130 | 用事后修订过的数据评估预测会高估实时表现；回测必须用当时可得的版本与时点 | 本项的回测必须 point-in-time：每个指标按发布滞后决定何时可用。雷达家庭配置与盈利数据用的是修订后序列（生产披露已写明），本项不能修正这一点，只能如实保留 |
| 3 | Lachin (2016), "Fallacies of last observation carried forward analyses", *Clinical Trials* 13(2): 161–168 | LOCF 只有在「缺的那一期分布与最后观测期相同」时才无偏，这个条件无法验证；LOCF 还会低估不确定性 | 沿用旧值的风险：指标在中断期间如果已经转向，旧值会给出错误冷热，而且页面看不出不确定性变大。但反过来，对变化极慢的序列（家庭股票占比的百分位），LOCF 的偏差可能小于丢掉它 |
| 4 | OECD / JRC (2008), *Handbook on Constructing Composite Indicators: Methodology and User Guide*（第 1.3 节 Imputation of missing data；JRC 10 步指南第 3 步） | 综合指数遇到缺值的几种处理（整条删除、均值替代、回归 / EM、多重插补、用其余指标平均）都有缺陷；缺值会降低综合指数可靠性并扭曲排序 | 「超期不计分、其余指标平均」就是手册里的「可得项平均」，属于标准做法之一，但不是天然更好；需要按本数据实测哪种误差更小 |
| 5 | Welch & Goyal (2008), "A comprehensive look at the empirical performance of equity premium prediction", *Review of Financial Studies* 21(4): 1455–1508 | 预测变量必须按真实发布滞后使用（如盈利、账面价值滞后数月），否则样本内预测力被高估；多数估值类预测变量样本外不稳 | 计分指标（市盈率、家庭配置、盈利同比）本来就预测力弱（L-008 已见），改缺值处理不应期望提高收益，只能期望减少「拿旧值说新话」 |
| 6 | Bańbura & Modugno (2014), "Maximum likelihood estimation of factor models on datasets with arbitrary pattern of missing data", *Journal of Applied Econometrics* 29(1): 133–160 | 用 EM / 卡尔曼滤波在任意缺值模式下估计因子，缺口用其他序列的信息推断 | 理论最优是「用相关序列推断」，介于 LOCF 与「直接丢弃」之间；本项受 radar-v1 冻结规则限制，只比较这两种简单做法，EM 类方法只记为将来方向 |

## 发表后 / 已知局限

- 这些文献讨论的是宏观预测的精度，不是择时收益；没有文献声称「超期不计分」能提高收益。本项按「不劣 + 更可靠」设计门槛，符合文献能支持的范围。
- 文献 3 与 4 都指出两种做法各有偏差，**哪种更好取决于序列的持续性和中断时长**，所以 SPEC 用模拟数据中断实测，而不是事先假定丢弃更好。
- 美国 1973–2026 月度雷达数据已被 L-008 / L-009 / L-022 / L-114 多次使用，本项最高只能判「历史未证伪」。

## 来源链接

- Giannone, Reichlin & Small 2008：<https://econpapers.repec.org/RePEc:eee:moneco:v:55:y:2008:i:4:p:665-676>；FEDS 2005-42：<https://www.federalreserve.gov/pubs/feds/2005/200542/200542abs.html>
- Croushore & Stark 2001：<https://econpapers.repec.org/RePEc:eee:econom:v:105:y:2001:i:1:p:111-130>
- Lachin 2016：<https://pubmed.ncbi.nlm.nih.gov/26400875>（作者稿 <https://pmc.ncbi.nlm.nih.gov/articles/PMC4785044>）
- OECD/JRC 2008：<https://www.oecd.org/en/publications/handbook-on-constructing-composite-indicators-methodology-and-user-guide_9789264043466-en.html>；JRC 第 3 步：<https://knowledge4policy.ec.europa.eu/composite-indicators/10-step-guide/step-3-imputation-missing-data_en>
- Welch & Goyal 2008、Bańbura & Modugno 2014：期刊原文（引用信息按期刊，未在本次会话重新下载全文）
