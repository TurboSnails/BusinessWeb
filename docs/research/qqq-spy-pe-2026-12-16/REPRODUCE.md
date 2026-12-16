# 复算说明

在仓库根目录运行以下命令。回测仅需已保存的 `prices.csv` 和 `pe.csv`，本次使用 Python 3.12、NumPy 2.5.5 和 pandas 2.3.3。

```sh
research-py/.venv/bin/python docs/research/qqq-spy-pe-2026-12-16/backtest.py
```

## 收益来源

2026-12-16 获取 [SPY](https://finance.yahoo.com/quote/SPY/history/)、[QQQ](https://finance.yahoo.com/quote/QQQ/history/) 和 [BIL](https://finance.yahoo.com/quote/BIL/history/) 的 Yahoo Finance 日频复权价，逐月保留最后交易日。用相邻月末复权价比值减一计算美元含分红收益。2007 年 1 月至 2026 年 11 月的 SPY 和 QQQ 月末价格与仓库 `public/data/portfolio-prices` 同源快照核对，最大相对误差均低于 0.0005%。

短债采用 [Kenneth French 因子月表](https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/ftp/F-F_Research_Data_Factors_CSV.zip) 202610 版 RF 列，除以 100 转为小数。据[来源说明](https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/Data_Library/f-f_factors.html)，2024 年 5 月前含当月使用 Ibbotson 一个月期国库券数据，之后使用 ICE BofA 一个月期美国国库券指数。2026 年 11 月 RF 尚缺，用 BIL 复权收益 0.3042% 代理该月，期限和费用略有不同。`extract_returns.py` 可重新获取上述数据并覆盖价格快照，后续历史修订可能造成微小差异。PE 来源及口径限制见 [审核记录](REVIEW.md)。

## 结果文件

- `signals.csv` 保留所有 PE 月份，包括最后两个月尚无可实现收益的信号。`gap`、`ratio`、`spy` 依次代表两指数 PE 差、比值、标普自身 PE。分位为过去 120 个月中不超过当前值的比例，至少需 60 个历史月，主回测各月均有完整 120 个月。`gap60` 固定只看过去 60 个月。
- `monthly.csv` 每行从信号月到下一月末成交，再到随后一个月末收益。首行 2006 年 10 月信号，11 月末建仓，12 月末收取首月收益。前瞻收益从成交日起算，含本行当月收益。未完成的远期窗口留空。`*_net`、`*_traded` 是主信号各策略扣费后月收益和买卖合计金额占净值比例。
- `forward.csv` 中 12 个月用累计收益，36 个月先逐个窗口年化再取组均值。相对收益按两只 ETF 的同期年化收益相减。亏损频率为 SPY 收益严格小于零的比例。`n_high_runs` 只数可完整观察该期限的连续高位段。按首个收益月分段，剔除结尾超出该段的窗口。
- `high_minus_nonhigh` 行给高位减其余月份的差。对信号和前瞻结果配对做循环区块自助抽样，块长等于前瞻期，分别为 12 和 36 个月。每次均匀随机抽起点，拼接连续区块后截断至原长度，种子 20261216，合计抽 10,000 次。缺任一组则跳过，`valid_boot` 记录有效次数，`lo`、`hi` 为差值第 2.5 和 97.5 百分位。有效次数为零时不估计。高信号集中在后半段，循环抽样无法消除市场环境变化造成的偏差。
- `strategies.csv` 分段独立建仓，月初权重为前月末成交后的目标权重。按上月收益漂移后的权重与新目标的绝对差总和计买卖额，每美元扣 0.001 美元，初次建仓计费，期末不清仓。净增长倍数为当月组合毛增长倍数乘以扣费后的剩余本金比例。最大回撤以含期初净值 1 的月末序列计算。`static_timing`、`static_rotation` 各自使用对应策略在该段事后平均目标权重，按月再平衡，只用于区分平均仓位与交易时点的影响。

表内比例均为小数。分段以收益月份为准，2017 年 1 月的收益对应 2016 年 11 月信号和 12 月末成交。
