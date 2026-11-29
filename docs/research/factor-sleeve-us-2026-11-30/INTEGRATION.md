# L-081 接入说明（交给 manager 统一合并）

## 1. 本研究已经新增的文件（都不是共享文件）

| 位置 | 内容 |
|---|---|
| `docs/research/factor-sleeve-us-2026-11-30/` | LITERATURE、IDEAS、SPEC（冻结 d657149b）、CLARIFY-1、`common.py`、`fetch_inputs.py`、`diag.py`、`run.py`、`replicate.py`、`export_ui.py`、`diag.json`、`results.json`、`replication.json`、`inputs/`（ETF 原始 JSON + MANIFEST）、RESULTS、本文件 |
| `src/features/strategy-lab/FactorSleeveUsStudy.tsx` + `.test.tsx` | 研究卡片（article id `lab-factor-sleeve-us`）与组件测试 |
| `src/features/strategy-lab/data/factor-sleeve-us.json` | 页面数据（`export_ui.py` 导出；第二实现不一致时拒绝导出） |

**没有改**：`StrategyLab.tsx`、`strategy-summary.ts`、`research-map.ts`、`siteUpdates.ts`、`LEDGER.md`、`VerifiedStrategies.tsx`、综合策略、说明书。

## 2. LEDGER 行（加到 L-078 之后，按编号排序）

```
| L-081 | 2026-11-30 | 综合策略股票部分换成只做多、可用 ETF 落地的大市值因子组合（进攻型，OFFENSE-OR-DEFENSE 门槛）：C1 股票部分 = KF Size×Momentum 的 Big-High（MTUM 思路）；C2 = 一半 Big-High 动量 + 一半 Size×OP 的 Big-Robust 盈利（每月调回）；v2.2 档位与现金不变、不借钱；对照现行 v2.2（不借钱）与持有标普；门槛 O1 年化 ≥ 现行 + 1 个百分点、O2 回撤不深超过 3 个百分点、O3 夏普 ≥ 现行，R1 两半、R2 档位晚一个月、R3 平稳块自助法（Holm）、R4 去掉最好一年、R5 成本翻倍；另 7 个探索（全盈利、三因子、保守投资、核心卫星、动量崩溃开关、跟踪误差缩放、反向腿安慰剂）。文献：JT 1993、AMP 2013、Daniel & Moskowitz 2016、Novy-Marx 2013、FF 2015、AFP 2019、Israel & Moskowitz 2013、McLean & Pontiff 2016 | d657149b（`factor-sleeve-us-2026-11-30/SPEC.md`，计算前冻结；CLARIFY-1 晚一期从 1973-03 起） | 美国 1973-02 至 2023-10 月度（已用掉）；KF 大盘风格腿复用 L-042 冻结的 legs_us.csv（截到 2023-10，M+ / P+ 曾作 L-042 否决与事后对照）；**为避开 L-044 锁箱不用低波 / 价值 / 盈利收益率 / 回购组合、不读 2023-11 以后 KF 截面组合**；MTUM / QUAL / SPY 2013–2026 只作描述（首次使用） | 2（另 7 个探索） | **C1、C2 都「不通过」**（2026-11-30，第二实现 58 个数字一致到 2.2e-16，自助法 p 逐位相同）：年化 C1 10.16%、C2 10.10% 对现行 9.50%（+0.66 / +0.60，O1 要 +1.0）、持有 10.49%；回撤 −20.45% / −20.42% 对 −20.06%（O2 过）；夏普 0.544 / 0.574 对 0.529（O3 过）；自助法 p 0.086 / 0.037（Holm 0.086 / 0.074，过）；C1 后半 −0.17、成本翻倍 −0.07；C2 两半 +0.94 / +0.26、成本翻倍 +0.10。好处集中在 1998 年前：2010 年后 C1 8.21%、C2 9.19% 对现行 9.11%；盈利发表后（2013-05 起）C1 −1.04。2009 年动量崩溃：动量腿 +14.4% 对大盘 +28.6%（3–5 月 +11.6% 对 +26.4%），v2.2 当时 30% 股票，C1 全年只少 4.4 个百分点。ETF（描述）：2013-08 至 2026-09 v2.2 × MTUM 12.29% 对 × SPY 10.73%，但 2013-08 至 2023-10 只多 0.07，超额几乎全在 2023-11 以后。探索：反向腿安慰剂 −2.18（选腿有信息）；保守投资 X3 +0.98 / 回撤浅 0.72 最接近，事后挑选不能采用；动量崩溃开关回撤更深 2.6。综合策略不改，不建前推。见 `docs/research/factor-sleeve-us-2026-11-30/RESULTS.md` |
```

## 3. LAB_STUDIES 条目（`src/pages/StrategyLab.tsx`）

放在 vol 页签 assets 组，紧跟 `lab-strategy-optimize`：

```ts
import FactorSleeveUsStudy from '../features/strategy-lab/FactorSleeveUsStudy'
// …
{ id: 'lab-factor-sleeve-us', tab: 'vol', group: 'assets', title: '综合策略的股票部分换成「动量股 / 高盈利股」：能不能明显多赚？', date: '2026-11-30', status: 'fail', statusText: '不通过（增量不足）', summary: '现行档位和现金不变，只把股票部分从大盘换成只做多的大市值因子组合。1973–2023 年全放动量股年化 10.16%，一半动量一半高盈利 10.10%，现行 9.50%；回撤几乎一样（−20.4% 对 −20.1%）、夏普略高，但没达到事先要求的「至少多 1 个百分点」。好处集中在 1998 年以前，2010 年后动量版反而落后，成本翻倍后优势消失；2009 年动量崩溃时动量股只涨 14% 对大盘 29%。ETF 版的超额几乎全来自最近三年。两个都不通过，综合策略不改。', Component: FactorSleeveUsStudy },
```

## 4. strategy-summary 条目（放 L-078 之后）

```ts
{
  id: 'L-081',
  title: '综合策略股票部分换成大市值因子组合：动量 / 动量 + 盈利（进攻型）',
  market: 'us',
  family: '仓位与杠杆',
  verdict: 'unreliable',
  verdictText: '不通过（增量不足）',
  when: '宏观攻守 v2.2 档位与现金不变，股票部分换成 KF 大盘动量组合（C1，MTUM 思路），或一半动量 + 一半大盘高盈利（C2，MTUM + QUAL 思路）；不借钱；按攻守门槛选「进攻型」。',
  why: '1973-02 至 2023-10 年化 C1 10.16%、C2 10.10%，现行 9.50%、持有 10.49%；回撤 −20.45% / −20.42% 对 −20.06%，夏普 0.544 / 0.574 对 0.529；增量 +0.66 / +0.60 不到 1 个百分点（O1 不过），自助法显著（Holm 0.086 / 0.074）。C1 后半段与成本翻倍时为负；2010 年后 C1 8.21%、C2 9.19% 对现行 9.11%；2009 年动量崩溃（动量腿 +14% 对大盘 +29%）。ETF 版 2013–2026 v2.2 × MTUM 12.29% 对 × SPY 10.73%，但超额几乎都在 2023-11 以后。',
  next: '综合策略不改，不建前推。动量与盈利溢价真实（反向腿每年少 2.2 个百分点），但在 v2.2 底座上被摊薄、且发表后衰减；同数据同类组合冷却至 2027-02-28。',
  link: lab('lab-factor-sleeve-us'),
  date: '2026-11-30',
},
```

## 5. research-map

第 6 行「质量与合理价格」`us` 追加：

```ts
{ s: 'fail', text: '股票部分换成大盘动量 / 动量 + 盈利（L-081，进攻型，年化只多 0.6–0.7 个百分点，不通过）' },
```

（或第 8 行「动态仓位与风险缩放」us 追加同一句，二选一；建议第 6 行，因为是选股票种类。）

## 6. siteUpdates（顶部加一条）

```ts
{
  id: 'lab-factor-sleeve-us-2026-11-30',
  date: '2026-11-30',
  title: '研究中新增「股票部分换成动量股 / 高盈利股」：多赚了一点，但不够明显',
  description: '先读动量、盈利、动量崩溃和发表后衰减的经典论文，再把综合策略的股票部分从大盘换成只做多、能用 ETF 买到的大市值因子组合（档位和现金不变、不借钱）。1973–2023 年全放动量股年化 10.16%、一半动量一半高盈利 10.10%，现行 9.50%；回撤几乎一样，但没达到事先要求的「至少多 1 个百分点」，两个都不通过。好处集中在 1998 年以前，2010 年后动量版反而落后；2009 年动量崩溃时动量股只涨 14%，大盘涨 29%。综合策略不改（L-081）。',
  href: '/invest/strategy-lab?tab=vol#lab-factor-sleeve-us',
},
```

## 7. 通过检验页

不适用（两个候选都不通过）。

## 8. 给后续研究的提示

- `common.py` 的 `load_modules()` 会在 worktree 缺主仓库未入库文件（AQR 原始表）时改读主仓库同一相对路径，可复用。
- 本研究看过的 KF 大盘腿组合（M+、P+、I+、M−、P−，1973–2023-10，叠加 v2.2）在美国不能再判定；冷却至 2027-02-28（规则 3）。保守投资 X3 只能作为前推或海外数据上的新预注册线索。
- ETF 原始 JSON（MTUM / QUAL / SPY 至 2026-11-27）已入库，可直接用于前推对照的起点。
