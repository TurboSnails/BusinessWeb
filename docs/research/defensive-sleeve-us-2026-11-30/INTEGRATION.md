# L-085 接入说明（交给 manager 统一合并）

## 1. 本分支已经加的（只新增，不动共享文件）

| 位置 | 内容 |
|---|---|
| `docs/research/defensive-sleeve-us-2026-11-30/` | LITERATURE、IDEAS、SPEC（冻结 `da6c449b`）、`dscommon.py`、`diag.py` / `diag.json`、`fetch_tip.py` / `inputs/tip_monthly.json`、`run.py` / `results.json`、`replicate.py` / `replication.json`、`export_ui.py`、RESULTS、本文件 |
| `src/features/strategy-lab/DefensiveSleeveStudy.tsx` + `.test.tsx` | 研究卡片（article id `lab-defensive-sleeve`）与组件测试（3 项） |
| `src/features/strategy-lab/data/defensive-sleeve.json` | 页面数据（`export_ui.py` 导出；第二实现不一致时拒绝导出） |

**没有改**：`src/pages/StrategyLab.tsx`、`strategy-summary.ts`、`research-map.ts`、`src/data/siteUpdates.ts`、`docs/research/LEDGER.md`、`src/pages/VerifiedStrategies.tsx`、综合策略、说明书、任何仓位规则。

注意：worktree 里没有 `data-raw/managed-futures/raw/` 与 `research-py/.venv`；`dscommon.py` 与 `replicate.py` 在 worktree 缺 AQR 文件时只读主仓库同一文件（SHA 照样核对）。为跑前端检查在 worktree 建了 `node_modules` 软链（指向主仓库，未提交）。

## 2. 要合并的共享文件内容

### 2.1 `docs/research/LEDGER.md`（检验记录表末尾加一行）

```
| L-085 | 2026-11-30 | 非股票部分按状态选防守资产（综合策略不借钱时没放股票的部分）：C1 看股债相关（过去 36 个月大盘与 5 年期国债月收益相关 < 0 → 全放 5 年期国债，否则一半管理期货一半黄金）、C2 看通胀（CPI 同比 ≤ 3%（晚一个月公布）→ 国债，否则同上）；v2.2 股票比例不变、不借钱；两个都按攻守门槛选**进攻型**（防守型 D1 在股票比例不变时结构上不可达：1987、2020 年急跌时非股票部分只有 0–50%）；对照现行 B，另报 L-055 E1、L-078 R2、持有标普；O1–O3 + R1 两半、R2 晚一个月、R3 状态循环平移安慰剂（Holm）、R4 去掉最好一年、R5 成本翻倍。另 17 个探索（一直国债、一直管理期货 + 黄金、同平均比例静态混合、不对冲时放现金 / 只放管理期货 / 只放黄金、相关窗口 24 / 60、通胀阈值 2.5% / 4%、两票、静态三等分、三分之一现金、TIPS 2004 起、1975 起不用管理期货）。文献：Ilmanen 2003 JPM、Campbell-Sunderam-Viceira 2017 CFR、Molenaar 等 2024 FAJ、Neville 等 2021 JPM、Baur-Lucey 2010 FR、Erb-Harvey 2013 FAJ、Hurst-Ooi-Pedersen 2017 JPM | da6c449b（`defensive-sleeve-us-2026-11-30/SPEC.md`，计算前冻结；冻结前只数过状态月份与 B 的回撤段） | L-077 统一月末口径（KF 大盘 / RF、v2.2 pageFinal、5 年期合成国债扣 0.15%/年、黄金现货扣 0.40%/年、AQR TSMOM 1987–2026-05 扣 1.5%/年，SHA 与 L-055 相同）+ FRED CPIAUCSL（2025-10 缺数退一个月）+ TIP ETF 复权价 2003-12 起（只探索）；美国 1987–2026 全部已见，最高「历史未证伪」；未读 factorlab 锁箱 | 2（另 17 个探索） | **C1、C2 都「不通过」**（2026-11-30，pandas 第二实现 45 个数一致，最大差 2.2e-16）：1987-01 至 2026-05 C1 年化 10.81%、C2 11.01%，现行 10.26%（O1 要 +1.00，只多 0.55 / 0.75）；回撤都是 −19.22% 对 −20.06%（O2 过），夏普 0.743 / 0.753 对 0.698（O3 过）；两半 +0.29 / +0.80、+0.35 / +1.14 与去掉 2008 年后 +0.36 / +0.52 过；晚一个月 +0.68 / +0.87、成本翻倍 +0.40 / +0.56 不到 1；**状态循环平移 p 0.978 / 0.838（Holm 1.00），平移年化中位 11.52% / 11.39% 高于实际**；同平均比例的静态混合 11.46%。按状态拆分：负相关期国债确实对冲（与大盘相关 −0.24）但年化 2.76%，同期管理期货 7.89%、黄金 8.21%；36 个月相关到 2022-09 才转正，C1 2022 年 −15.8% 对现行 −11.3%（C2 −8.7%）。长熊市更抗跌（2007–09 C1 −12.9% / C2 −8.7% 对 −18.6%），但最大回撤由 1987 年决定。探索：一直一半管理期货一半黄金 12.31% / −19.22%（与 L-077 E3 近亲，事后已知）、静态三等分 11.83%、不对冲放现金 +0.36、TIPS 与 1975 起不用管理期货都不如简单写法。综合策略不改，非股票部分继续放现金；同数据「按状态选防守资产」变体冷却至 2027-02-28 |
```

### 2.2 `src/pages/StrategyLab.tsx`（LAB_STUDIES，放在 `lab-strategy-optimize` 之后，vol / assets 组）

```ts
import DefensiveSleeveStudy from '../features/strategy-lab/DefensiveSleeveStudy'
// …
{ id: 'lab-defensive-sleeve', tab: 'vol', group: 'assets', title: '非股票部分放什么：按股债相关性或通胀选国债、黄金、管理期货', date: '2026-11-30', status: 'fail', statusText: '不通过', summary: '股票比例照现行不变，没放股票的部分在国债还在对冲（股债负相关）或通胀不高时放 5 年期国债，否则一半管理期货一半黄金。1987–2026 年化 10.81%（看相关）/ 11.01%（看通胀），现行 10.26%，回撤略浅（−19.22% 对 −20.06%），但没到多 1 个百分点；把状态随机挪年份反而更好（p 0.98 / 0.84），不择时的固定混合 11.46%。好处来自不全放现金，不来自看准状态。防守型在股票比例不变时做不到。综合策略不改。', Component: DefensiveSleeveStudy },
```

### 2.3 `src/features/strategy-lab/data/strategy-summary.ts`（放 L-078 之后）

```ts
{
  id: 'L-085',
  title: '非股票部分按股债相关性 / 通胀状态选防守资产',
  market: 'us',
  family: '仓位与杠杆',
  verdict: 'unreliable',
  verdictText: '不通过',
  when: '宏观攻守 v2.2 股票比例不变、不借钱；非股票部分在过去 36 个月股债相关为负（C1）或 CPI 同比 ≤ 3%（C2）时全放 5 年期国债，否则一半管理期货一半黄金。按进攻型门槛判定（年化至少比现行多 1 个百分点、回撤不深超过 3、夏普不低于现行）。',
  why: '1987-01 至 2026-05 C1 年化 10.81%、C2 11.01%，现行 10.26%；回撤 −19.22% 对 −20.06%，夏普 0.74 / 0.75 对 0.70。年化只多 0.55 / 0.75 个百分点，晚一个月、成本翻倍也不到 1；状态随机平移安慰剂 p 0.978 / 0.838，平移后的年化中位反而更高；同平均比例、不择时的静态混合 11.46%。国债在负相关年代确实对冲股票，但同期管理期货与黄金赚得多得多；36 个月相关到 2022 年 9 月才转正，C1 在 2022 年全放国债（−15.8% 对现行 −11.3%）。防守型（回撤浅 3 个百分点）在股票比例不变时结构上不可达。',
  next: '综合策略不改，非股票部分继续放现金；不建前推。这类写法里唯一历史未证伪的仍是 L-078 R2。',
  link: lab('lab-defensive-sleeve'),
  date: '2026-11-30',
},
```

### 2.4 `src/features/strategy-lab/data/research-map.ts`

第 8 行「动态仓位与风险缩放」的 `us` 数组，在 L-078 那格之后追加：

```ts
{ s: 'fail', text: '非股票部分按股债相关 / 通胀选国债或管理期货 + 黄金（L-085，进攻型不通过；看状态不如静态混合）' },
```

（可选）第 13 行「组合相关性与压力测试」`us` 不必改。

### 2.5 `src/data/siteUpdates.ts`（顶部加一条）

```ts
{
  id: 'lab-defensive-sleeve-2026-11-30',
  date: '2026-11-30',
  title: '研究中新增「非股票部分放什么」：按股债相关性或通胀挑国债、黄金、管理期货，没有更好',
  description: '现行综合策略不借钱时，没放股票的部分全是现金。按文献（国债只在股债负相关、低通胀时对冲股票；通胀期趋势跟踪最可靠）事先写定两条规则：国债还在对冲或通胀不高时放 5 年期国债，否则一半管理期货一半黄金。1987–2026 年化 10.81% / 11.01%，现行 10.26%，回撤略浅，但没到多 1 个百分点；把状态随机挪年份反而更好，不择时的固定混合更高。好处来自不全放现金，不来自看准状态。综合策略不改（L-085）。',
  href: '/invest/strategy-lab?tab=vol#lab-defensive-sleeve',
},
```

## 3. 结论与「通过检验」页

两个候选都「不通过」，**不进通过检验页**，卡片放「研究中」vol / assets 组即可。

## 4. 给后续研究的提示

- 「按状态选防守资产」在美国 1987–2026 上已看过，2027-02-28 前不在同一数据上做阈值 / 窗口变体（LEDGER 规则 3）。
- 若想检验「非股票部分放管理期货 + 黄金」（探索 X2、X10 最好看），只能用 2026-12 起的实盘（DBMF / KMLM + GLD / IAU）另立预注册；它和 L-077 E3、L-078 X5a 同属「静态多持有高收益资产」，历史数据已经说不出新东西。
- `dscommon.load()` 返回 `(D, X)`：D 为 L-077 数据容器；`X["RHO"]` 36 个月股债相关、`X["RHO24"]` / `X["RHO60"]`、`X["PI"]` CPI 同比（已处理公布滞后与 2025-10 缺数）、`X["TIP"]` TIP 月收益；`with_fees(D, mult)` 给出扣费后的 `BONDF`、`GOLDF` 与（mult≠1 时重建的）`MF`。
