# L-134 合并说明（manager 统一合并；本分支没有改这些共享文件）

本分支新增：`docs/research/rotation-frontier-2026-12-06/`、`src/features/strategy-lab/RotationFrontierStudy.tsx`、`.test.tsx`、`data/rotation-frontier.json`。

## 1. `src/pages/StrategyLab.data.ts` · LAB_STUDIES

放在 `lab-divergent-rotation` 之后（同组 sector）：

```ts
  { id: 'lab-rotation-frontier', tab: 'rotate', group: 'sector', title: '轮动族前沿复查：残差板块动量、波动管理板块动量（新论文的两条改法）', date: '2026-12-06', status: 'fail', statusText: '不通过（C1 部分成立）', summary: '残差动量 C1 1929–2023 年化 11.85% 对纯动量 12.12%、大盘 9.33%，成本翻倍后不足 2 个百分点，部分成立、不是纯动量的改进；但 ETF 2015 年起 14.86% 对纯动量 13.44%、SPY 13.47%。波动管理 C2 回撤 −56.8% 对纯动量 −76.5%，年化 11.12% 没胜过同平均仓位恒定持有 11.32%，2015 年起比 SPY 少 2.8 个百分点，不通过。另 11 格探索覆盖本页签 6 项研究。板块轮动与综合策略不变。' },
```

## 2. `src/pages/StrategyLab.tsx` · studyComponents

```ts
import RotationFrontierStudy from '../features/strategy-lab/RotationFrontierStudy'
// studyComponents 内，紧跟 'lab-divergent-rotation' 一行：
  'lab-rotation-frontier': RotationFrontierStudy,
```

## 3. `src/features/strategy-lab/data/strategy-summary.ts`（放在 L-073 条目附近）

```ts
  {
    id: 'L-134',
    title: '轮动族前沿复查：残差板块动量、波动管理板块动量',
    market: 'us',
    family: '轮动',
    verdict: 'unreliable',
    verdictText: '不通过（C1 部分成立）',
    when: '两条改法都不能代替纯动量 S1：残差动量长样本夏普略低于 S1、成本翻倍过不了；波动管理少亏但不多赚。',
    why: 'C1 残差板块动量 1929–2023 年化 11.85% / 回撤 −79.75% / 夏普 0.511，S1 12.12% / −76.50% / 0.539，大盘 9.33%；O1–O3 过，R5 成本翻倍 +1.82（门槛 2）与改进条件 O4 不过；ETF 2015 年起 14.86% 对 S1 13.44%、SPY 13.47%。C2 波动管理（目标 15%，不借钱）11.12% / −56.80% / 0.570，同平均仓位恒定 11.32% / −71.74%，D3 不过；2015 年起 10.70% 对 SPY 13.47%，R6 不过。第二实现 57 项一致。',
    next: 'C1 可作为 L-037 影子记录旁的并行对照读数（由 manager / 用户决定，不建新前推）；若更看重「同仓位少亏」，需在新数据上另立防守型预注册（D3 用回撤版本）。',
    link: lab('lab-rotation-frontier'),
    date: '2026-12-06',
  },
```

## 4. `src/features/strategy-lab/data/research-map.ts`

第 3 行「主线强度与资金集中」· `us` 数组，在 L-073 那条之后加：

```ts
      { s: 'partial', text: '轮动族前沿复查（L-134）：残差板块动量部分成立（ETF 近期胜过纯动量，长样本不如），波动管理少亏不多赚、不通过；加速度型「刚转强」板块明显更差' },
```

（如需同步「多资产 / 跨国」相关行，可在对应 L-036 / L-034 所在行的 us 数组加：`{ s: 'note', text: 'DAA 金丝雀、国家 1 个月 / 残差动量（L-134 探索：回撤浅或打平，但 2015 年后都落后于只持美国）' }`。）

## 5. `src/data/siteUpdates.ts`（数组最前）

```ts
  {
    id: 'rotation-frontier-2026-12-06',
    date: '2026-12-06',
    title: '研究中 · 轮动新增「轮动族前沿复查」',
    description: '逐项检索轮动页签 7 项研究的近年论文与开源实现，挑两条最有依据的改法做事先登记的回测：按「去掉大盘影响后的板块自身强弱」选板块，部分成立，ETF 时代比纯动量好，但长样本和高成本下不如；波动高时减仓，回撤从 −76% 降到 −57%，但不多赚，不通过。另有 11 种探索写法和每项研究的文献要点。板块轮动与综合策略不变。',
    href: '/invest/strategy-lab?tab=rotate#lab-rotation-frontier',
  },
```

## 6. `docs/research/LEDGER.md` 检验记录（L-133 / L-135 之间）

```
| L-134 | 2026-12-06 | 轮动族前沿复查（板块 / 行业 / 国家 / 多资产轮动 7 项研究逐项检索，`FRONTIER.md`）：确认候选 C1 **进攻型** 残差板块动量（KF 11 板块，36 个月对大盘回归，残差 t−11…t−1 之和 ÷ 残差标准差，前 3 等权；Blitz-Huij-Martens 2011）、C2 **防守型** 波动管理板块动量（S1 持仓，仓位 min(1, 15% ÷ 过去 126 日 S1 日波动)，余下国库券；Barroso-Santa-Clara 2015、Grobys 等 2018），攻守门槛「单一市场」一栏对大盘，另加改进条件 O4（夏普 > S1、年化 > 等权）/ D4（回撤比 S1 浅 ≥ 10 且夏普 ≥ S1）；R1 两半、R2 晚一个月、R3 循环平移（Holm m = 2，另报 m = 4）、R4、R5 成本翻倍、R6 ETF 2015 年起；另 11 格探索（12−7、持前 5、叠加、目标波动、加速度、熊市才缩放、四资产 / ETF DAA 金丝雀、国家 1 个月 / 残差动量、三地 ERC） | feec7b633（CLARIFY-1：R2 从 1929-08 起、国家探索 1980 起、ETF 日线对齐） | KF 12 行业月度 / 日度与 F-F 1926-07 至 2023-10（截到 us_kf 锁箱前，已用）、9 只 SPDR 与 SPY 1999–2026-10（已用）、FRED DTB3、13 国美元股票、5 年国债、黄金、L-106 组件（均已用）；未读 factorlab 锁箱 | 2（另 11 个探索，约 16 个比较；计入美股 2026Q4，若超预算按规则 7 改作探索） | **C1「部分成立（历史）」、C2「不通过」**（2026-12-06，第二实现 57 项一致，最大差 4.7e-15）：主窗口 1929-07 至 2023-10 C1 11.85% / −79.75% / 夏普 0.511、C2 11.12% / −56.80% / 0.570，S1 12.12% / −76.50% / 0.539，大盘 9.33% / −83.67% / 0.403；C1 O1–O3、R1–R4、R6 过（平移 Holm p 0.004），R5 成本翻倍 +1.82 不过、O4 夏普比 S1 低 0.029；C2 D1、D2、D4、R1–R5 过（p 0.030），D3 对同平均仓位恒定 −0.20、R6 2015 年起 10.70% 对 SPY 13.47% 不过。ETF 2015 年起 C1 14.86% / −15.47% 对 S1 13.44%、SPY 13.47%（0.3% 成本下 13.03%，低于 SPY）。探索：加速度型 7.57%（明显更差，与 Novy-Marx / Goyal-Wahal 一致）；只在熊市状态缩放 12.08% / −62.94%（事后挑格）；ETF DAA 8.76% / −15.63% 对 SPY 11.04% / −50.78%；国家与三地 ERC 无改进。板块轮动 S1 与综合策略不变，不建前推。见 `docs/research/rotation-frontier-2026-12-06/RESULTS.md` |
```

## 7. 通过检验页

无（两个候选都没有全过）。板块轮动 S1 的通过检验页内容不动。若 manager 愿意，可在 S1 影子记录旁并行显示 C1 读数作对照，不改 S1 规则。

## 8. 给 manager 的提醒

- 两个确认候选都记美股 2026Q4；本轮其他子 agent 也在美股登记，若当季累计超过规则 7 名额，请把超出部分改记探索（结论文字改为「探索」）。Holm m = 4 时 C2 p 0.091，仍 ≤ 0.10。
- 本轮补充任务书 `frontier-round-2026-12-06.md` 只在主仓库工作区里（未入库），worktree 里没有；我是只读引用的主仓库副本。
