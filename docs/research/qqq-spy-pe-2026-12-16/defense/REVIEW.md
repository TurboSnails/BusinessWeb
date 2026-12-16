# QQQ 风险管理审核

回测任务见 BRIEF.md。Claude Code 编写并执行回测。独立脚本 audit.py 从原始行情和短债数据重算，以二分法求解扣费后的目标仓位和净值。报告 report.html 可以离线切换样本和均线。主规则为 200 日，250 日是事先指定的敏感性检查，不据此宣称最优。

## 数据与复核

- [QQQ](https://www.invesco.com/us/en/financial-products/etfs/invesco-qqq-trust-series-1.html)、SPY、[GLD](https://www.ssga.com/us/en/individual/etfs/spdr-gold-shares-gld) 来自 Yahoo Finance 日线。原始请求为 `https://query1.finance.yahoo.com/v8/finance/chart/{symbol}?interval=1d&period1=725846400&period2=1796083200`。月内按持股份额计算净值，信号使用拆股调整收盘价，收益使用含息复权价。共同区间各交易日价格均可匹配。GLD 在 2004 年 11 月 18 日上市，从 11 月末建仓，12 月起算收益。其余方案单独覆盖互联网泡沫。
- [Kenneth French 月表](https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/ftp/F-F_Research_Data_Factors_CSV.zip) 取 202610 版 RF。2026 年 11 月用 prices.csv 最后两行 BIL 复权价代替。月间把短债收益按交易日等比摊分，只用于估算日净值，不参与仓位决策。月末净值与日线对应。日收盘最大回撤不含盘中低点。
- 2000 年 4 月的首个收益期从 2000 年 3 月 31 日收盘开始，已有足够 250 日预热数据。2000 年 1 月的提前起点仅有 206 个信号观察日，适用于 200 日线。每月最后一个交易日收盘交易，只用其前一个交易日及以前的价格。双边交易费用按每美元 0.001 美元计算，初始资金一次买入目标资产。上轮跨市场方案假设零现金收益，建仓从现金头寸转换并双边计费，故不可直接照搬收益。
- 各段固定权重使用该段平均目标权重，事后才能获知，适合归因。重叠时间区间不构成独立样本外检验。没有测试盘中止损或每日调仓，30% 是评估目标，不是保证。

## 可复现检查

进入本目录执行。回测和自检依赖 NumPy，审核脚本使用 Python 标准库。独立交付的原始文件统一放在 inputs 下，需显式传入该路径。

```sh
shasum -a 256 -c SHA256SUMS
python3 -B -I qqq_defense.py inputs
python3 -B -I selftest.py inputs
python3 -B audit.py
python3 -B report.py
```

金融危机窗口初版误读为 2007-09 至 2010-08。审核要求 Claude 更正，最终 crisis.csv 用 2007-01 至 2009-12。35 项自检通过。独立复算核对 104 行有效汇总（年化、净值、波动、月末和日收盘回撤及峰谷恢复日期）、320 个月的交易时间与收益、116 行减仓事件相对净贡献、所有适用危机窗口的累计收益及月末回撤。off_months 与 off_episodes 是市场信号计数，基准 QQQ 未实际减仓。报告正文只适用于此次冻结的输入。

200 日均线下，A 至 D 在包含互联网泡沫的历史区间均胜过持有。若单边成本从 0.1% 增至 0.3%，仅 A、B 仍胜过持有。含黄金共同期始于 2004 年 12 月，A 至 E 的年化均低于同期持有。250 日线全转短债是全期日收盘回撤最接近 30% 的测试方案，最深处发生在 2000 年 5 月 23 日，仍超过目标。
