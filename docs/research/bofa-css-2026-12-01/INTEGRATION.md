# L-119 接入说明

研究本身（SPEC、run.py、explore.py、results.json、explore.json、signals.csv、RESULTS）已在 e71e19e70 / 829d1e10f 提交；本次只做页面发布，没有改任何数字或结论。

## 改了什么

| 位置 | 内容 |
|---|---|
| `docs/research/bofa-css-2026-12-01/export_ui.py` | 读 results.json、explore.json、signals.csv，导出页面数据；顺带核对 RESULTS 里的关键数字（θ 40%、17 / 27、p 0.45 / 0.0008、当下 38%、探索 27 格等），不一致就拒绝导出。用法：`research-py/.venv/bin/python -I docs/research/bofa-css-2026-12-01/export_ui.py` |
| `src/features/strategy-lab/data/bofa-css.json` | 页面数据（约 7 KB）：复刻匹配的 31 个开始日、基准率 2 行、触发后收益 7 行 × 4 个持有期、逆向买入与风险规避各 6 行、近 6 天读数、探索格摘要 |
| `src/features/strategy-lab/BofaCssStudy.tsx` + `.test.tsx` | 研究卡片（article id `lab-bofa-css`）与组件测试 |
| `src/pages/StrategyLab.tsx` | LAB_STUDIES 加一条：`vol` 页签「恐慌择时」组，紧跟 `lab-gsr-silver-forward`；status `note`，statusText「探索：底部说法不超基准率」 |
| `src/features/strategy-lab/data/strategy-summary.ts` | 「事件与资金」段 L-066 之后加 L-119：market `global`，verdict `unreliable`，verdictText「探索：底部说法不超基准率」 |
| `src/features/strategy-lab/data/research-map.ts` | 第 7 行「逆向与困境反转」美股栏加一格 note（本研究是全球股市，地图没有全球栏，放最接近的美股栏并写明「全球股市」） |
| `src/data/siteUpdates.ts` | 2026-12-01 更新一条，链接 `/invest/strategy-lab?tab=vol#lab-bofa-css` |

## 没有改

`LEDGER.md`（已有 L-119）、综合策略、说明书、「通过检验」页（结论是不超基准率，不放）。前推只定口径，没有建设施。

## 补：每日读数上线（2026-12-01）

| 位置 | 内容 |
|---|---|
| `scripts/lib/stress-signal.mjs` | 复刻规则的 Node 实现（只用内置模块）：23 个分项、对齐、扩张 z 分数、Δ10、share、开启与区间、OFR 对照、前推记录 |
| `docs/research/bofa-css-2026-12-01/parity.mjs` | 本机核对：用 `data-raw/bofa-css/raw/` 跑 Node 实现，与 `signals.csv`、`results.json` 逐日比对（1990-01-01 至 2026-11-27 共 9,448 天 share、n、on 全部一致，46 个区间一致，近 15 天命中分项与 OFR 读数一致） |
| `scripts/stress-signal.mjs` → `public/data/stress-signal.json` | macro-snapshot 工作流每天抓全历史重算；某个来源失败则相关分项缺失、外壳标 partial；2026-12-01 起的新信号写入 `forward`（首见即冻结，满 21 / 63 个交易日补 ACWI 收益） |
| `src/features/us-market/StressSignalCard.tsx` | 宏观温度 · 美股市场的卡片；口径登记在 `src/features/macro/indicatorRegistry.ts` 的 `STRESS_SIGNAL`（role diagnostic） |

只作提示：不进宏观攻守、市场雷达评分、档位与综合策略。研究数字与结论没有改动。
