# L-119 接入说明

研究本身（SPEC、run.py、explore.py、results.json、explore.json、signals.csv、RESULTS）已在 f7017a202 / 829d1e10f 提交；本次只做页面发布，没有改任何数字或结论。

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
