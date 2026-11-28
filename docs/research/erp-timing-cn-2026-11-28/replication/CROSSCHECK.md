# L-057 两实现交叉核对（CLARIFY-1 对齐后）

- 主实现：`../results.json`（schema `../results.schema.json`）；**没有读 `run.py` 源码**。
- 第二实现：`run.mjs` → `results.json`，已按 `../CLARIFY-1.md` 的 16 条口径修改并重跑。
- 比对脚本：`compare.mjs` → `compare-results.json`。用法 `node docs/research/erp-timing-cn-2026-11-28/replication/compare.mjs`。

## 结论

| 项目 | 结果 |
|---|---|
| 主实现可比叶子 | **535 个**（另有 6 个元数据叶子跳过：study、prereg_commit、ledger_commit、conventions、E3.note、clarify_alternatives.keep_2018_06_18_row_note） |
| 超出容差 1e-9 的差异 | **0** |
| 最大绝对差 | 1.2e-14（`vetoes.V1.B0.sharpe`）；126 个数值叶子差在 1e-14 以内，其余逐位相同；字符串、布尔、整数、日期全部一致 |
| 判定 | 两边都是「不稳定」；G1–G6 全为 false；降级都是 {V1, 单一事件}；E1 规则 7.4 都触发 |
| 输入哈希 | 11 个文件全部一致 |
| 随机类 | 主实现 results.json 不含模拟结果，无从对比。第二实现与冻结前 `diag-results.json` 按蒙特卡洛容差比对：83 项中 83 项在容差内；GARCH H0 的 G4 单项按 CLARIFY #16 只报告（0.0115 对 0.0215）。前推门槛 c = 0.99 复现 |
| 人为改值检查 | 通过：534 个叶子逐个改值，**534 个全部报出**（数值 +2e-9·max(1,\|x\|)，整数 +1，字符串加后缀，布尔取反，日期数组改首元素）；降级数组加一条、减一条都报出；删除第二实现的一个字段报「缺失」；容差边界 +1.5e-9 报出，+0.5e-9 不报 |

**交 manager 裁定的差异：无。** 全部 0 个差异，不需要改主实现。

## 比对方法

1. `compare.mjs` 按 schema 把第二实现的 `results.json` 映射成与主实现同形的对象（下表），然后**以主实现为准**遍历它的每个叶子。主实现有、映射里取不到的叶子记为 `unmapped_or_missing`，算作差异，不会被静默跳过。
2. 数值按 |a − b| ≤ 1e-9 比较。绝对值大于 1 的整数（天数、K、月数）要求完全相等。字符串、布尔、日期完全相等。数组逐元素比较。
3. 主实现的 `downgrades` 是中文描述，按前缀归一化（「V1」→ V1，「V2」→ V2prime，「V3」→ V3，「单一事件」→ single_event）后按集合比较。
4. 路径用键数组表示，因为有的键本身含「.」，如 `cost_0.3pct`、`0.5`、`lg_pe_csi300.json`。第一版按「.」切分路径，误报了 38 个「缺失」。改值检查原先跳过基线已不同的叶子，所以没发现这个问题；现已改为对所有叶子都做改值检查。
5. schema 顶层 `properties` 的每个键都在主实现 results.json 中出现（缺失 0）。第二实现多出、主实现没有的叶子只有 `inputs["diag-results.json"]`（模拟比对用），不计差异。

## 字段映射表（主实现 schema → 第二实现 results.json）

| 主实现 | 第二实现 |
|---|---|
| `inputs.<文件名>` | `inputs.<路径>` 取文件名（`counts.json` → `counts.json(lowvol)`） |
| `verdict` | `verdict.conclusion` |
| `gates.G1…G6`（布尔） | `gates.Gk.pass` |
| `downgrades[]` | `downgrades.{V1,V2prime,V3,single_event}.triggered` 为真的键 |
| evaluation：`window` / `days` / `wbar` / `jensen` | `[from, to]` / `days` / `w_bar` / `jensen_daily` |
| evaluation：`C` / `Bc` / `B0` 的 `sigma, mdd, sharpe, ann_return, mdd_peak, mdd_trough` | 同名（`C` / `Bc` / `B0`） |
| evaluation：`sigma_ratio` / `mdd_diff_pp` | 同名 |
| `C1.main` / `C1.H1` / `C1.H2` | `main_window.C1` / `halves.H1` / `halves.H2` |
| `C1.decision_months_main`、`tier_months_main`、`switches_main`、`expensive_entries_main` | `C1_decisions_affecting_main.{decision_months, tier_months, switches, expensive_entries}`（决策月 2010-03 至 2023-09，共 163 个） |
| `G5.{K, k_first, k_last, p, ratio_min, ratio_median, ratio_max}` | `gates.G5.*` |
| `G6.episodes[i].{peak, trough, C, Bc, B0, delta}` | `drawdown_segments.segments[i].{peak, trough, C1, Bc, delta}`，B0 取自 `segments_B0[i].B0` |
| `G6.L` / `leave_one_out["峰~谷"]` | `drawdown_segments.L` / `leave_one_out[].{dropped "峰..谷", L}` |
| `G6.L_2015_merged`、`merged_2015.{C, Bc}` | `drawdown_segments.merged_2015_as_one_segment.{L, merged.C1, merged.Bc}` |
| `G6.top_episode` / `top_share` / `L_without_top` | `downgrades.single_event.{max_delta_segment, max_share, L_without_max}` |
| `G6.truncated_2021.{C, Bc}` | `drawdown_segments.open_2021_02_10_to_2023_10_31.{C1, Bc}` |
| `mdd_attribution.{C_peak, C_trough, Bc_peak, Bc_trough, C_in_truncated_2021, Bc_in_truncated_2021}` | `main_window.mdd_attribution.{C1, Bc}.{peak, trough, in_2021_02_10_open_drawdown}` |
| `vetoes.V1` / `V2prime` / `V3.<窗口>` / `V3_count_over_1` | `vetoes.V1.primary` / `vetoes.V2prime.primary` / `vetoes.V3.<窗口>` / `downgrades.V3.windows_ratio_gt_1` |
| `E1`（+ `rule_7_4_triggered`） | `explore.E1`（+ `verdict.E1_no_increment_statement_required`） |
| `E2prime` / `E5` / `E6` | `explore.E2prime` / `explore.E5` / `explore.E6` |
| `E3.{reduced_months_in_main_decisions, decision_months}` | `C1_decisions_affecting_main.{E3_reduced_months, decision_months}` |
| `E4`（+ `overlap_with_C1.{months, e4_reduced, c1_50, both}`） | `explore.E4`（日频口径，CLARIFY #7；+ `overlap_with_C1`） |
| `E7.{k, sigma, mdd, sharpe, ann_return}` | `E7_Bc_star.*` |
| `sensitivity.cash_shibor3m` / `sensitivity["cost_0.3pct"]` | `explore.cash_shibor_3m` / `explore.cost_0_3pct` |
| `holdout_2023_11_2026_11` | `post_2023_11` |
| `clarify_alternatives.{V1_calendar_months, E5_calendar_months}.{first_decision, window, sigma_ratio, mdd_diff_pp}` | `clarify_alternatives.*`（同名） |

## 第二实现按 CLARIFY-1 做的修改（逐条）

| CLARIFY | 修改前 | 修改后 | 影响 |
|---|---|---|---|
| #1 日历 | 已按 SOURCES 用 000300 日期 | 不变 | — |
| #2 z 窗口 | 已按 60 个有值月末计 | 另加「60 个日历月、缺月不给信号」敏感性：V1 1.04108，E5 1.03900，首个决策都是 2017-02 | 新增字段，与主实现一致 |
| #3 ddof | 已为 1 | 不变 | — |
| #4 MDD | 起点 1.0 已计入峰值；峰为起点时峰日记作窗口前一交易日 | 峰日改记为窗口首日 | 只改日期标签；本次所有 MDD 的峰都不在起点，数值不变 |
| #5 平移 | 已一致 | 不变 | — |
| #6 z 无值按 75% | 已一致 | 不变 | — |
| #7 E4 | 取月末状态，按月度机制执行（σ 比 0.93666） | 日频状态前向填充到交易日历，d+2 生效、d+1 计成本 | E4 σ 比 **0.93858**，MDD 浅 4.89pp，w̄ 0.93589；月度写法留作 `monthly_variant_sigma_ratio` |
| #8 Shibor | d 日用当日或之前最近一个值；夏普超额用 1.5% | 第 m 月用上月末值；夏普超额用逐日 rf | σ 比 0.992405（原 0.992407），夏普 C1 0.0575 |
| #9 2015 合并 | 两种读法都报 | 主口径定为「一整段」（L = 0.95986），另报「同时去掉两段」（L = 1.03828） | 只改标注 |
| #10 段内跌幅 | 已一致 | 不变 | — |
| #11 B0 | 只在主窗口算 | 每个 evaluation 都算 B0（含年费） | 新增字段 |
| #12 G4 相等 | 已用 ≥ | 不变 | — |
| #13 E2′ | 已一致 | 不变 | — |
| #14 留出段 | 已一致（2023-11-01 至 2026-11-27） | 不变 | — |
| #15 社融 | 未计算 | 不变 | — |
| #16 G4 模拟 | 计入容差判定（83/84） | 标为只报告（83/83 在容差内） | — |

另外：决策月计数按主实现的定义（「影响主窗口收益的决策月」2010-03 至 2023-09，163 个，各档 25 / 84 / 54）新增了字段；原先按 2010-03 至 2023-10 的 164 个月（25 / 84 / 55）保留在 `signal.C1`。两种都对，定义不同。G5 新增平移比值的最小值、中位数、最大值。输出改为全精度（原先按 1e-12 取整）。

## 主实现没有、只有第二实现做了的

- 冻结前模拟复算（第十节）与前推门槛 c 复算（第九节 (c)，得 0.99）：PREREG 第十二节要求第二实现核对，主实现 results.json 没有这部分，所以只能与 `diag-results.json` 比对（见上）。
- DATA.md 的确定性诊断计数复算（S1/S2 一致率、E4 重合度、窗口敏感性、E2′ 翻转次数、詹森基线）：全部一致，见 `results.json.diag_checks`。
- V1、V2′ 的其他起点写法，以及「保留 2018-06-18 行」的敏感性：只报告，判定不变。
