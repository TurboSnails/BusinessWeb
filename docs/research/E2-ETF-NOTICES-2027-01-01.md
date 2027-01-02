# E2 成交输入的停牌依据与 R2 文件核对

2027-01-01 核对 [E2 短窗口](RESEARCH-PRIORITIES-2027-01-01.md#e2-只延后年度计划中的标普补仓)的三项基金缺价。披露日期和交易日期均为北京时间。公告与 [L-095 原始报价档案](etf-adjust-audit-2026-11-30/inputs-manifest.json)的缺价、前后报价日期一致。

| 基金 | 停牌及份额登记 | 可重新交易或核对的最早证据 | 来源 |
| --- | --- | --- | --- |
| 512890 红利低波 | 2021-10-21 为权益登记日并正常交易。10-22 停牌，登记份额按每 1 份变为 2 份，并暂停申购赎回。 | 10-25 复牌、恢复申购赎回，持有人自该日起可向券商查询拆分后的份额。结果是 10-25 披露的。 | [10-13 拆分安排](https://static.cninfo.com.cn/finalpage/2021-10-13/1211245550.PDF) · [10-25 结果](https://www.sse.com.cn/disclosure/fund/announcement/c/new/2021-10-25/512890_20211025_1_lJ5GeyLb.pdf) |
| 512100 南方中证 1000 | 2022-09-01 为权益登记日并正常交易。09-02 合并并停牌，暂停申购赎回。发行人确认每份按 0.36555 份换算，账户产生的零碎份额向上进位。 | 09-05 复牌、恢复申购赎回，同日起可查询合并后的份额。行情分拆记录所列的 0.3656 精度不足，份额账使用发行人确认的精确比例和进位规则。 | [08-26 合并提示](https://www.sse.com.cn/disclosure/fund/announcement/c/new/2022-08-26/512100_20220826_1_DvbMgABI.pdf) · [09-05 结果](https://www.sse.com.cn/disclosure/fund/announcement/c/new/2022-09-05/512100_20220905_1_UJdHwEYe.pdf) |
| 159915 易方达创业板 | 2021-02-08 开市起因持有人大会计票停牌。 | 提示公告安排在决议披露日上午 10:30 复牌。年度报告列决议于 02-09 披露，原始日线的下一报价日同为 02-09。日线没有第一笔成交的实际时刻。 | [02-08 基金管理人公告的东方财富存档](https://pdf.dfcfw.com/pdf/H2_AN202102081459963456_1.pdf?1612777675000.pdf=) · [2021 年年报的重大事件表](https://pdf.dfcfw.com/pdf/H2_AN202203301555874269_1.pdf#page=80) |

在日历中保留三个交易所开市日，并单独标记对应基金停牌。拆分和合并登记、二级市场复牌、券商可查询份额各自使用公告所列日期。公告没有盘中披露时刻，也没有账户实际可用份额的时间戳。若需要沿用估值，估值和换算后的份额单位须彼此匹配，停牌日无可执行报价。

159915 的报价档案沿用 XSHG 日历比覆盖，停牌原因由易方达公告单独证实。成交账还需使用深圳交易所的实际交易时刻。

## 复核原件

```sh
node scripts/check-rebalance-inputs.mjs --prepare-cn --json
```

`--prepare-cn` 在缺件时取回公告原件，保存到 Git 忽略的 `research-py/data/raw/.staging/rebalance-e2/`。每份原件必须同时符合 PDF 文件头和已核对的完整 SHA-256，版本变化时保留本机原件，交回人工核查。常规检查只读，JSON 在 `china.noticeEvidence` 列出已核对公告的 URL、摘要、披露日期及事件。披露时刻和券商实际可用份额时刻未知时均保留空值。

## R2 原件仍缺

现有仓库路径中的同标的输入逐一比过完整摘要。下表的匹配结果仅适用于列出的原件，摘要缩写用于识别。

| 冻结所需原件 | 已核对的本地候选与摘要前八位 | 原版摘要前八位 |
| --- | --- | --- |
| `fred_DTB3.csv` | `data-raw/bofa-css/raw/fred_DTB3.csv` 为 `4c15fa99` | `834c8385` |
| `fred_TB3MS.csv` | `data-raw/sp500-backtest/fred-tb3ms.csv` 为 `745bc67f` | `276cea74` |
| `y_DBMF.json` | `data-raw/managed-futures/raw/yahoo-DBMF-1d.json` 为 `0ba57375` | `5371b910` |
| `y_GSPC.json` | `data-raw/spx-qqq-tilt/raw/yahoo_GSPC_chart.json` 为 `7358c7c5`，`data-raw/portfolio-explore/longrun/GSPC-yahoo-chart.json` 为 `9ea23695`，`data-raw/gsr-vix/raw/yahoo_GSPC.json` 为 `385f6528` | `9e2ed148` |
| `y_KMLM.json` | `data-raw/managed-futures/raw/yahoo-KMLM-1d.json` 为 `e006e5cb` | `bf6cdd7f` |
| `y_SP500TR.json` | 已查的仓库数据路径未找到候选 | `62eb15c3` |

在本机所有可达 Git 分支及标签中按原文件名查找，未发现上表六份原始下载或 R2 日记录的同名历史路径。

恢复 [美股审计冻结清单](full-rebacktest-2026-12-22/us/FREEZE.md)所列的 `L-078_R2-live2021.csv` 时，可用 `--r2` 核对完整摘要及纽约交易日。当前检查返回 3，等待该原件。未执行旧研究代码，未进行策略计算。
