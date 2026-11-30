# L-090 接入说明（交给 manager 统一合并）

## 1. 本研究已经提交的（只在自己的目录和新文件里）

| 位置 | 内容 |
|---|---|
| `docs/research/predictor-zoo-us-2026-11-30/` | LITERATURE、IDEAS、SPEC（冻结 **fc01f4a3**）、`build_inputs.py` + `inputs/gw-monthly-2025.csv` + `inputs/manifest.json`（Goyal 主页 GW 更新版月度数据快照，截至 2025-12）、`common.py`、`run.py` → `results.json`、`replicate.py` → `replication.json`、`export_ui.py`、RESULTS、本文件 |
| `src/features/strategy-lab/PredictorZooUsStudy.tsx` + `.test.tsx` | 研究卡片（article id `lab-predictor-zoo-us`，testid 同名）与组件测试（4 项通过） |
| `src/features/strategy-lab/data/predictor-zoo-us.json` | 页面数据（`export_ui.py` 导出；第二实现不一致时拒绝导出） |

**没有改**：`src/pages/StrategyLab.tsx`、`strategy-summary.ts`、`research-map.ts`、`src/data/siteUpdates.ts`、`docs/research/LEDGER.md`、`src/pages/VerifiedStrategies.tsx`、综合策略与说明书。

**依赖**：只读仓库内文件（GW 快照、`trend-1871-2026-11-26/inputs/ff-factors.json`、`robustness-2026-11-25/inputs.json`），并 import `strategy-optimize-2026-11-30/modules.py` 的 `run_portfolio` / `stats`（不调用 `load()`，不需要 data-raw）。Python 需要 numpy、pandas（`research-py/.venv`）；`build_inputs.py` 另需 openpyxl 和下载的两个 xlsx（不入库，SHA 写在脚本里）。

## 2. LEDGER 行（全文，加在 L-089 之后；若 L-089 未占用则顺延）

| L-090 | 2026-11-30 | 美股大盘收益预测变量全集 + 组合预测作 v2.2 档位微调：先描述 Goyal-Welch 14 个宏观变量（股息价格比、股息率、盈利价格比、派息率、波动、账面市值比、净发行、短端利率、长端收益率、长期国债收益、期限利差、违约利差、违约收益利差、通胀）+ 8 个均线 / 动量信号的递归样本外 R²（Campbell-Thompson 口径，1950–1999、2000–2014、2015–2025 三段）；确认候选只用 22 个 CT 限制预测的等权池（Rapach-Strauss-Zhou 2010 / Neely-Rapach-Tu-Zhou 2014）：C1 **防守型**（池低于同期历史平均 → v2.2 降一档）、C2 **进攻型**（高于 → 升一档，不借钱）；对照现行 v2.2（不借钱），另报持有标普、同平均仓位恒定；门槛 D1–D3 / O1–O3 + R1 两半、R2 晚一个月、R3 循环平移（C1 危机段合并损失、C2 年化，Holm）、R4 去掉最好一段 / 一年、R5 成本翻倍、R6 2015 年起；另 19 格探索（对称、原提议「预期为负才降档」与「偏高补满」、无限制 / 中位数 / 宏观 / 技术 / GW 原口径 / 去重叠池、均值-方差 4 格）。估值、利差、趋势变量与 L-001 / 002 / 022 / v2.2 重叠，只作描述 | fc01f4a3（`predictor-zoo-us-2026-11-30/SPEC.md`） | Goyal 主页 GW 更新版月度数据（截至 2025-12，2026-11-30 下载）；Ken French 大盘与现金、v2.2 实时档位；组合主窗口 1973-02 至 2026-01（已用掉）；卖空兴趣只有全样本去趋势版（含前视），不进写法 | 2（另 19 个探索） | **都不通过**（2026-11-30，第二实现 140 个数一致，最大差 1.8e-15）：组合预测样本外 R² 1950–1999 +0.66%、2000–2014 +0.98%、**2015–2025 −0.50%**（8 个技术信号全负、估值族 −1% 到 −3%）。C2 年化 10.79% 对现行 9.94%（+0.85，要求 1）、回撤 −23.67% 对 −20.06%（深 3.61，容差 3），O1 / O2 / R2 / R5 不过；时点 Holm p 0.078、2015 年起 +1.09，但同期与同仓位恒定持有一样，是多持股票。C1 回撤只浅 1.27、晚一个月归零，D1 / R2 / R3（p 0.106）/ R5 不过。现行最深回撤是 1987 年 10 月单月暴跌，月度预测改不了。原提议「预期为负才降档」1973 年以来从未触发。见 `docs/research/predictor-zoo-us-2026-11-30/RESULTS.md` |

## 3. LAB_STUDIES 条目（`src/pages/StrategyLab.tsx`）

- import：`import PredictorZooUsStudy from '../features/strategy-lab/PredictorZooUsStudy'`
- 建议位置：`tab: 'late'`、`group: 'signal'`（「预警信号与新指标」，与 L-033 流动性、L-022 利差 + VIX 同组——这几项都是「加宏观 / 市场读数进宏观攻守」），放在 `lab-liquidity` 之后。若 manager 想按「仓位规则改法」归类，也可放 `vol` / `cap`（与 L-079 日历升降一档同组）。

```ts
{ id: 'lab-predictor-zoo-us', tab: 'late', group: 'signal', title: '几十个预测变量合起来，能不能帮综合策略升降一档（美股）', date: '2026-11-30', status: 'fail', statusText: '不通过', summary: '把估值、利率、利差、通胀与均线等 22 个读数各自预测下个月收益再取平均（文献里最稳的「组合预测」）：1950–2014 年确实比历史平均准一点，2015–2025 年也失效了。偏高时升一档年化 10.79%（现行 9.94%），只多 0.85 个百分点、回撤还深 3.61 个百分点；偏低时降一档回撤只浅 1.27 个百分点，晚一个月就没效果。两个都不通过，综合策略不改。', Component: PredictorZooUsStudy },
```

## 4. strategy-summary 条目（`src/features/strategy-lab/data/strategy-summary.ts`，放最近的 L-08x 之后）

```ts
{
  id: 'L-090',
  title: '美股预测变量全集 + 组合预测：给综合策略升降一档',
  market: 'us',
  family: '宏观仓位',
  verdict: 'unreliable',
  verdictText: '不通过',
  when: '宏观攻守 v2.2 档位不变；每月用 14 个宏观变量 + 8 个均线 / 动量信号各自做预测回归（只用当时能拿到的数据），取平均；平均高于历史平均时升一档（C2），低于时降一档（C1）。不借钱。',
  why: '1973-02 至 2026-01 C2 年化 10.79%、回撤 −23.67%、夏普 0.594（现行 9.94% / −20.06% / 0.569），只多 0.85 个百分点、回撤深 3.61，进攻型门槛 O1、O2 都没过；1987 年 10 月暴跌前均线信号全在上方，规则多持了一档。C1 回撤只浅 1.27 个百分点、晚一个月执行改善归零。组合预测样本外 R² 1950–2014 为正，2015–2025 −0.50%。',
  next: '综合策略不改，不建前推。中位数池升一档（探索）数字过线，但与主信号的差别只在 1987 年 10 月一个月读数的正负，不能升级；同类写法在美国 1973–2026 上冷却至 2027-02-28。',
  link: lab('lab-predictor-zoo-us'),
  date: '2026-11-30',
},
```

## 5. research-map（`src/features/strategy-lab/data/research-map.ts`）

- 第 1 行「宏观状态识别」`us`：在现有 `fail` 格之后追加
  - `{ s: 'fail', text: '几十个预测变量组合预测升降一档（L-090）：1950–2014 有一点预测力，2015 年后失效；两个写法都不通过' }`
- 如果第 8 行「动态仓位与风险缩放」`us` 有「均值-方差择时」相关的 todo，可改为 `note`：「均值-方差择时（L-090 探索）：权重主要由波动决定，回撤 −47%」。没有就不加。
- `MAP_AS_OF` 由 manager 统一更新。

## 6. siteUpdates 一条（`src/data/siteUpdates.ts` 顶部）

```ts
{
  id: 'lab-predictor-zoo-us-2026-11-30',
  date: '2026-11-30',
  title: '研究中新增「几十个预测变量合起来」：组合预测 2015 年后也失效，给综合策略升降一档都不通过',
  description: '先读 Goyal-Welch（2008 与 2024 更新）、Campbell-Thompson、Rapach 等关于股市收益预测的经典论文，用 Goyal 主页公开的月度数据（截至 2025-12）检验 14 个宏观变量和 8 个均线信号。单个变量大多比不过历史平均；22 个一起平均 1950–2014 年确实准一点，但 2015–2025 年也变成负的。拿它给现行策略升降一档：偏高时升一档年化 10.79%（现行 9.94%），只多 0.85 个百分点、回撤深 3.61 个百分点；偏低时降一档回撤只浅 1.27 个百分点。两个都不通过，综合策略不改（L-090）。',
  href: '/invest/strategy-lab?tab=late#lab-predictor-zoo-us',
},
```

（若 LAB_STUDIES 放到 `vol` 页签，href 改为 `?tab=vol`。）

## 7. 通过检验页

两个确认候选都「不通过」，**不进通过检验页**。

## 8. manager 需要知道的

- **最近一段（R6）两个候选其实都过了**（C2 2015 年起年化 +1.09、回撤 −1.05；C1 回撤 +1.88、年化 −0.58），不通过是因为主窗口门槛。但 C2 的近期好处与「同平均仓位恒定持有」相同（10.65% 对 10.70%），同期组合预测的样本外 R² 为负，所以不是「最近有效」的证据。
- 探索 X5b（中位数池升一档）年化 +1.01、回撤 −0.33，形式上过 O1 / O2；与 C2 的差别几乎只在 1987 年 10 月一个月（主信号偏离 +0.025 个百分点、中位数池 −0.001），是看结果才能挑的自由度，不建议跟进。
- 原提议「组合预期超额为负才降一档」在 1973–2026 从未触发（组合预测收缩在历史平均附近、永远为正），已在 SPEC 里事先改成「低于历史平均」，RESULTS 与页面都写明。
- 卖空兴趣（RRZ 2016）免费数据只有全样本去趋势版本（含前视），没进任何写法；若以后要做，需要 Compustat 个股卖空原始数据。
- 数据快照 `inputs/gw-monthly-2025.csv` 为公开免费数据（Goyal 主页），已入库；原始 xlsx 未入库。
