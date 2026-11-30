# L-115 接入说明（交给 manager 统一合并）

## 1. 本次已经改的（只在本研究目录与新文件里）

| 位置 | 内容 |
|---|---|
| `docs/research/tier-buffer-2026-12-01/` | LITERATURE、IDEAS、SPEC（冻结 **5bc2d490**）、`common.py`、CLARIFY-1、`run.py`、`replicate.py`、`export_ui.py`、`results.json`、`replication.json`、RESULTS、本文件 |
| `src/features/strategy-lab/TierBufferStudy.tsx` + `.test.tsx` | 研究卡片（article id `lab-tier-buffer`）与组件测试 |
| `src/features/strategy-lab/data/tier-buffer.json` | 页面数据（`export_ui.py` 导出；第二实现不一致时拒绝导出） |

**没有改**：`StrategyLab.tsx`、`strategy-summary.ts`、`research-map.ts`、`siteUpdates.ts`、`LEDGER.md`、`VerifiedStrategies.tsx`、`scripts/lib/macro-posture*`、`scripts/lib/market-radar/*`、综合策略、说明书。

## 2. LEDGER.md 检验记录加一行

```
| L-115 | 2026-12-01 | 宏观攻守档位缓冲带（审计 5.5）：C1 综合分缓冲带 δ = 0.10（基础档离开上月档位须 R 越过相邻分界 ≥ 0.10，熔断 / 战术 / 修复照旧），**防守型**（D1 回撤浅 ≥ 3 / D2 年化 ≥ 现行 − 0.5 / D3 胜过同平均比例等比缩放）+ R1 两半、R2 晚一期、R3 随机推迟安慰剂（危机段合并损失，按 2026-12 美股预算 m = 2 从严 p ≤ 0.05）、R4 去掉最有利一段、R5 成本翻倍、R6 2015 年起；日度档位确认与月度「两个月确认」属 L-017 D2 参数变体（冷却至 2027-02-23），只作探索 | 5bc2d490（SPEC、IDEAS、LITERATURE、common.py，计算前提交；CLARIFY-1：晚一期首月用 t−1 档位） | 美国 1973-02 至 2026-09（Ken French 月度 + v2.2 实时分项读数，Python 版 v2.2 646/646 复现 pageFinal；已用掉，最高「历史未证伪」） | 1（另 7 个探索；占 2026-12 美股确认预算 1/2） | **不通过**（2026-12-01，第二实现 44 个数字最大差 0、危机段一致，安慰剂 p 0.679 对 0.686）：调档 3.91 → 2.81 次 / 年、A→B→A 53 → 22 次、年换手 71.9% → 52.5%、成本 8.3 → 6.2 基点 / 年，但回撤 −24.57% 对 −20.06%（深 4.51，D1 不过）、年化 9.89% 对 9.99%（D2 过）、D3 / R1–R5 不过、R6 过（2015 年起 10.22% / −17.29% 对 9.84% / −19.17%）。1987-09 R = 0.13 刚破 0.15，现行降到 70% 迎接 10 月股灾，C1 仍持 85%；2020-02 反之。随机推迟同样多同样长的「不动」排中间（p 0.686）：挑的时点无信息。探索 δ 0.05–0.20、两个月确认、只升档确认、部分调整、仓位不交易区都不过 D1。规则不变；日度档位来回翻按展示层处理。同方法参数变体冷却至 2027-03-01。见 `docs/research/tier-buffer-2026-12-01/RESULTS.md` |
```

## 3. StrategyLab.tsx（LAB_STUDIES）

放 `trend` 页签 `speed` 组（与 `lab-daily-execution` 同组），紧跟其后：

```tsx
import TierBufferStudy from '../features/strategy-lab/TierBufferStudy'
// …
{ id: 'lab-tier-buffer', tab: 'trend', group: 'speed', title: '档位缓冲带：让仓位档位少来回翻，值不值得', date: '2026-12-01', status: 'fail', statusText: '不通过', summary: '综合分加 0.10 的缓冲，每年调档从 3.91 次降到 2.81 次，但 1987 年股灾前没及时降档，最大回撤从 −20.06% 变成 −24.57%；省下的成本每年约 2 个基点。不通过，综合策略不改。', Component: TierBufferStudy },
```

## 4. strategy-summary.ts（「执行频率」族，L-017 / L-040 之后）

```ts
{
  id: 'L-115',
  title: '宏观攻守档位缓冲带',
  market: 'us',
  family: '执行频率',
  verdict: 'unreliable',
  verdictText: '不通过',
  when: '—',
  why: '综合分离开上月档位须多越过分界 0.10：调档 3.91 → 2.81 次 / 年、换手少 27%，但回撤 −24.57% 对 −20.06%（1987-09 没及时降档），年化 9.89% 对 9.99%；随机推迟安慰剂 p 0.686，时点无信息。2015 年起略好（2020 年那一次），不能单独当理由。',
  next: '规则不变；每日档位来回翻改为页面标「待月末确认」（展示层）。同方法变体冷却至 2027-03-01。',
  link: lab('lab-tier-buffer'),
  date: '2026-12-01',
},
```

## 5. research-map.ts

「动态仓位与风险缩放」（或执行频率所在行）`us` 追加：`{ s: 'fail', text: '档位缓冲带 / 两个月确认（L-115 不通过：换手少 27%，回撤深 4.5 个百分点）' }`

## 6. siteUpdates.ts

```ts
{
  id: 'lab-tier-buffer-2026-12-01',
  date: '2026-12-01',
  title: '研究中新增「档位缓冲带」：让仓位档位少来回翻，不通过',
  description: '每日档位 2025 年翻了 9 次，于是检验给宏观攻守综合分加缓冲带：1973–2026 年每年调档从约 4 次降到不到 3 次，但 1987 年股灾前没及时降档，最大回撤从 −20.06% 变成 −24.57%，省下的成本每年只有约 2 个基点。综合策略不改（L-115）。',
  href: '/invest/strategy-lab?tab=trend#lab-tier-buffer',
},
```

## 7. 建议的生产改法（展示层，不改仓位，不需要回测）

- 宏观攻守页结论卡已有「这是按今天数据的预估，正式定档在月末」（`src/features/macro-posture/composite/ConclusionCard.tsx` 约 233 行）。建议再加：日度档位与上一个月末正式档不同时，在档位名旁显示「待月末确认（上月末正式档：X）」；日度时间线（`src/features/macro-posture/composite/daily.ts` 所用数据 `macro-posture-daily.json`）把月中翻转画成虚线 / 浅色，月末正式定档画实线。
- 不要在 `scripts/lib/macro-posture/daily.mjs` 或 `model.mjs` 里加任何确认 / 缓冲逻辑：仓位层面已判不通过（本研究与 L-017）。
- TODO 5.5 建议改为：「仓位缓冲带 L-115 不通过；日度展示加『待月末确认』（展示层）」。

## 8. 「通过检验」页

不通过，不放。

## 9. manager 需要知道的

- 规则 7：本研究占 2026-12 美股确认预算 1 个（上限 2）。L-114 按规则跳过（0 个）；L-116 未开始。若其他执行器 12 月也有美股确认候选，合计不得超过 2，季度 Holm 合并（本研究 p 0.686，怎么算都不过）。
- B 与 L-078 长窗口逐位一致；Python 版 v2.2 分档（`common.py`）646/646 复现页面档位，可供后续研究复用。
