# L-094 文献（简要）：策略在发表 / 上线之后会衰减多少

本研究是描述性体检，不提出新策略。读文献只为回答一个问题：**一条历史上有效的规则，最近变差了，算不算意外？应该预期它衰减多少？**

| 文献 | 样本与方法 | 核心结论 | 对本研究的含义 |
|---|---|---|---|
| McLean, R. D. & Pontiff, J. (2016). Does Academic Research Destroy Stock Return Predictability? *Journal of Finance* 71(1), 5–32. DOI 10.1111/jofi.12365 | 97 个已发表的美股截面预测变量；比较原论文样本内、样本结束到发表之间（样本外）、发表之后三段 | 组合收益样本外下降约 26%，发表后下降约 58%；作者把 26% 视为数据挖掘的上限，差值约 32% 归因于发表后被交易掉。发表后各预测变量彼此相关性上升 | 历史回测的超额要先打折；「被很多人知道」本身就会削弱规则。站内规则多数基于广为人知的信号（均线、动量、低波、股债性价比），近期变弱属于预期之内 |
| Falck, A., Rej, A. & Thesmar, D. (2022). When do systematic strategies decay? *Quantitative Finance* 22(11), 1955–1969. DOI 10.1080/14697688.2022.2098810（工作论文 arXiv 2105.01380《Why and how systematic strategies decay》） | 重新编码 72 个已发表策略，用样本内特征解释样本外夏普的衰减 | 样本外平均只保留样本内表现的一半左右；工作论文版里「发表年份」是最强的衰减预测变量（约解释 30% 的方差），过拟合代理变量再解释约 15%，套利成本类变量帮助不大 | 越晚发现、越像「调出来」的规则衰减越多。站内 L-078 R2 等在 2026 年才组合出来的写法，按此应预期近期表现明显低于全期 |
| Chordia, T., Subrahmanyam, A. & Tong, Q. (2014). Have capital market anomalies attenuated in the recent era of high liquidity and trading activity? *Journal of Accounting and Economics* 58(1), 41–58. DOI 10.1016/j.jacceco.2014.06.001 | 美股 12 个常见异象，按十进制报价改革前后与套利活跃度分段 | 多数异象在高流动性时期减弱，十进制之后收益约减半；对冲基金规模、卖空与换手率上升能解释下降。Auer & Rottmann (2019, *Journal of Economics and Business*) 在 21 个发达市场复查，结论不完全稳健 | 「最近变弱」可能是市场结构变化（套利更充分），不一定是规则本身被证伪；体检只描述，不据此改判 |

## 读法约定（写进 SPEC 之前定好）

1. 体检以 **2015 年起** 为主要的近期段（约 11 年，与攻守门槛 R6 相同），**2020 年起**、**2023 年起**只描述。按 McLean–Pontiff 的量级，近期超额只剩全期的一半左右也属正常，所以结论只看**方向**是否还在，不要求幅度。
2. 站内规则多数在 2026 年 11 月才写定，对它们来说 2015 年以后的数据**不是样本外**（研究时都看过），只是「最近」。真正的样本外只有 2026-12 起的前推记录（B-3）。
3. 管理期货（时间序列动量）近期偏弱在站内已有记录：L-055 的增量 1987–2009 年 +1.68 个百分点、2010–2026 年只有 +0.34。本研究不为此另读文献，只在结果里对照。

## 来源

- McLean & Pontiff 2016 摘要：<https://onlinelibrary.wiley.com/doi/10.1111/jofi.12365>；CFA Institute 摘要 <https://rpc.cfainstitute.org/research/cfa-digest/2016/06/does-academic-research-destroy-stock-return-predictability-digest-summary>
- Falck, Rej & Thesmar 2022：<https://econpapers.repec.org/RePEc:taf:quantf:v:22:y:2022:i:11:p:1955-1969>；开放版本 <https://dspace.mit.edu/handle/1721.1/163650>；工作论文 <https://arxiv.org/abs/2105.01380>
- Chordia, Subrahmanyam & Tong 2014：<https://econpapers.repec.org/RePEc:eee:jaecon:v:58:y:2014:i:1:p:41-58>；Auer & Rottmann 复查 <https://www.cesifo.org/DocDL/cesifo1_wp7204.pdf>
