# L-089 接入说明（交给 manager 统一合并）

## 1. 本分支已经加的（只新增，不动共享文件）

| 位置 | 内容 |
|---|---|
| `docs/research/canary-taa-2026-11-30/` | LITERATURE、IDEAS、SPEC（冻结 `92a41d74`）、CLARIFY-1、`fetch.py` / `inputs/yahoo_monthly.json`（Yahoo 复权月末价快照，SHA `a2e84edc…`）、`ctcommon.py`、`diag.py` / `diag.json`、`run.py` / `results.json`、`replicate.py` / `replication.json`、`export_ui.py`、RESULTS、本文件 |
| `src/features/strategy-lab/CanaryTaaStudy.tsx` + `.test.tsx` | 研究卡片（article id `lab-canary-taa`）与组件测试（3 项） |
| `src/features/strategy-lab/data/canary-taa.json` | 页面数据（`export_ui.py` 导出；第二实现不一致时拒绝导出） |

**没有改**：`src/pages/StrategyLab.tsx`、`strategy-summary.ts`、`research-map.ts`、`src/data/siteUpdates.ts`、`docs/research/LEDGER.md`、`src/pages/VerifiedStrategies.tsx`、综合策略、说明书、任何仓位规则。

注意：`ctcommon.py` 通过 `modules.load()` 读 L-077 口径，worktree 缺 AQR 文件时只读主仓库同一文件（SHA 照样核对；本研究不用管理期货序列，不写盘）。为跑前端检查在 worktree 建了 `node_modules` 软链（指向主仓库，未提交）。

## 2. 要合并的共享文件内容

### 2.1 `docs/research/LEDGER.md`（检验记录表末尾加一行）

```
| L-089 | 2026-11-30 | 「金丝雀」战术资产配置用在综合策略上（Keller & Keuning DAA 2018：VWO + BND 的 13612W 动量，b 个转负）：C1 防守型 = v2.2 股票比例 × (1 − b/2)，砍掉部分放 SHY / IEF / LQD 中 13612W 最好的一只（DAA 原文 CF = b/2 与现金宇宙）；C2 进攻型 = 金丝雀全绿（b = 0）时股票补满到 100%，否则 v2.2。对照现行 v2.2 不借钱，另报持有标普；攻守门槛 D1–D3 / O1–O3 + R1 两半、R2 晚一个月、R3 金丝雀循环平移安慰剂（Holm）、R4 去掉最好一段危机 / 一年、R5 成本翻倍、R6 2015 年起（另报 2020、2023 年起）；主读数按 DAA 2018-07 公开日切发表前 / 发表后。探索 X1–X8（砍到现金、只持标普 + 金丝雀、BAA 四只金丝雀、HAA 的 TIP 金丝雀、VAA-G4 广度、C1 + C2、BAA 全绿补满、13612U）与原文策略原样 S1–S8（VAA-G4、DAA-G12、BAA-G12、BAA-G4、HAA-Balanced、HAA-Simple、GEM、GTAA5，2003-08 起，各按发表日期切前后）。文献：Keller & Keuning 2017 / 2018 / 2023 SSRN、Keller 2022 SSRN（全文核对）、Antonacci 2012 / 2014、Faber 2007 JWM、MOP 2012 JFE、Hurst-Ooi-Pedersen 2017 JPM、AMP 2013 JF、Zakamulin 2014 JAM、McLean-Pontiff 2016 JF、HLZ 2016 RFS | 92a41d74（`canary-taa-2026-11-30/SPEC.md`，计算前冻结；冻结前只数过金丝雀信号月份并读了 B / H；CLARIFY-1 晚一个月第一个月用 1995-05 信号） | Yahoo 复权月末价（ETF + 上市前 Vanguard / PIMCO 指数基金代理：VEIEX、VBMFX 等，2026-11-30 取数，首次使用）+ L-077 统一月末口径（KF 大盘 / RF、v2.2 pageFinal）+ 黄金现货；主窗口 1995-06 至 2026-09（新兴市场 1994 年才有指数基金），美国收益数据已见，最高「历史未证伪」；未读 factorlab 锁箱 | 2（另 X1–X8、S1–S8 探索） | **C1、C2 都「不通过」**（2026-11-30，pandas 第二实现 37 组一致，最大差 2.2e-16）：C1 年化 9.28%、回撤 −11.29%，现行 10.26% / −19.17%（D1 浅 7.88 过、D2 −0.97 不过；D3 胜过静态缩放 8.56%；平移安慰剂 p 0.006 过；两半后半 −3.02、晚一个月 −1.76、成本翻倍 −1.22、2015 年起 −3.49 不过）；**发表前 10.77% / −11.29% 对现行 10.60% / −18.73%，发表后（2018-08 起）5.19% / −10.71% 对现行 9.31% / −19.17%、持有 14.26%**——金丝雀的防守一直有效（五次大跌每次都少亏，2020 年 2–3 月 −7.65% 对 −19.17%），衰减的是收益。C2 11.51%（+1.25，夏普 0.761 对 0.756），但 2000–2002 年熊市中途金丝雀转绿补满，回撤 −30.33%（深 11.16，O2 不过），晚一个月回撤 −39.65%；发表后 10.08% 对 9.31%、回撤相同。8 个原文策略发表后全部跑输持有 SPY（每年少 5.4–18.0 个百分点），回撤也没明显更浅；只有 HAA-Simple 2015 年起够防守型（事后设计）。探索 X8（13612U 金丝雀）9.77% / −11.80%，年化 −0.49 刚好在 D2 容差内，但是看过结果后的变体。综合策略不改；同数据金丝雀叠加变体冷却至 2027-02-28 |
```

### 2.2 `src/pages/StrategyLab.tsx`（LAB_STUDIES，放在 `lab-defensive-sleeve` 之后，vol / assets 组「多资产与防守部分」）

```ts
import CanaryTaaStudy from '../features/strategy-lab/CanaryTaaStudy'
// …
{ id: 'lab-canary-taa', tab: 'vol', group: 'assets', title: '「金丝雀」战术资产配置：看新兴市场和债券的动量决定股票多少', date: '2026-11-30', status: 'fail', statusText: '不通过', summary: 'Keller 2018 年 DAA 规则：新兴市场（VWO）或综合债（BND）的短期动量转负，就把现行的股票砍一半到全部，换成短中期债券。1995–2026 最大回撤从 −19.17% 降到 −11.29%，五次大跌每次都少亏、时点显著，但年化从 10.26% 降到 9.28%；发表前 10.77% 对现行 10.60%，发表后（2018 年 8 月起）只有 5.19% 对 9.31%。反过来金丝雀全绿时补满股票年化 11.51%，但 2000–2002 年回撤到 −30.33%。8 个原文策略（VAA、DAA、BAA、HAA、双动量、GTAA）发表后全部跑输持有标普。综合策略不改。', Component: CanaryTaaStudy },
```

（备选：`tab: 'rotate', group: 'multi'` 放在 `lab-trend-momentum` 旁；但两个确认候选都是改现行的股票比例，放 vol / assets 与 L-085、L-080 等同类改法在一起更顺。）

### 2.3 `src/features/strategy-lab/data/strategy-summary.ts`（放 L-085 之后）

```ts
{
  id: 'L-089',
  title: '「金丝雀」战术资产配置（DAA：新兴市场 + 综合债动量）用在综合策略上',
  market: 'us',
  family: '趋势与均线',
  verdict: 'unreliable',
  verdictText: '不通过',
  when: '每月底看 VWO、BND 的 1/3/6/12 个月加权动量（13612W），b 只转负：C1 把 v2.2 的股票砍掉 b/2、换成 SHY/IEF/LQD 中动量最好的一只（防守型）；C2 两只都不转负时股票补满到 100%（进攻型）。不借钱。',
  why: '1995-06 至 2026-09 C1 年化 9.28%、回撤 −11.29%，现行 10.26% / −19.17%：回撤浅 7.88 个百分点、时点安慰剂 p 0.006，但年化少 0.97（门槛 −0.5），后半段、晚一个月、成本翻倍、2015 年起都不过。发表前 C1 10.77% 对现行 10.60%，发表后（2018-08 起）5.19% 对 9.31%、持有标普 14.26%——一只金丝雀报警的月份大盘仍涨，砍一半太多。C2 年化 11.51%，但 2000–2002 年熊市中途金丝雀转绿补满，回撤 −30.33%。8 个原文策略发表后全部跑输持有 SPY。',
  next: '综合策略不改，不建前推。慢一点的金丝雀动量（13612U）与 TIP 金丝雀只是线索，要用 2026-12 起的新数据另立预注册；同数据变体冷却到 2027-02-28。',
  link: lab('lab-canary-taa'),
  date: '2026-11-30',
},
```

### 2.4 `src/features/strategy-lab/data/research-map.ts`

第 2 行「跨资产动量与趋势」的 `us` 数组，在 L-071 那格之后追加：

```ts
{ s: 'fail', text: '「金丝雀」新兴市场 + 债券动量减仓 / 补满（L-089：防守有效但发表后收益掉太多；VAA / DAA / BAA / HAA / 双动量 / GTAA 原文策略发表后全部跑输持有标普）' },
```

### 2.5 `src/data/siteUpdates.ts`（顶部加一条）

```ts
{
  id: 'lab-canary-taa-2026-11-30',
  date: '2026-11-30',
  title: '研究中新增「金丝雀」战术资产配置：能提前躲大跌，但论文发表后代价太大',
  description: '按 Keller 2018 年 DAA 论文原样：新兴市场或综合债的短期动量转负就把现行的股票砍掉一半到全部。1995–2026 最大回撤从 −19.17% 降到 −11.29%，2020、2022 年都少亏，时点显著；但年化从 10.26% 降到 9.28%，发表后（2018 年 8 月起）只有 5.19%，持有标普 14.26%。金丝雀全绿补满股票的写法收益高一点，但 2000–2002 年回撤到 −30%。另把 8 个原文策略原样跑了一遍，发表后全部跑输持有标普。两个都不通过，综合策略不改（L-089）。',
  href: '/invest/strategy-lab?tab=vol#lab-canary-taa',
},
```

## 3. 结论与「通过检验」页

两个候选都「不通过」，**不进通过检验页**，卡片放「研究中」vol / assets 组即可。

## 4. 给后续研究的提示

- 同数据（美国 1995–2026、v2.2）上「金丝雀叠加」的变体（换金丝雀资产、换动量、换砍法）冷却到 2027-02-28（LEDGER 规则 3）。X8（13612U）几乎够到 D2，是看过结果后才看到的，不能在历史上再确认，只能前推。
- GEM、GTAA5 只做了原文原样的探索读数，与 L-034 / L-036 同族，冷却期不变（2027-02-24）。
- `ctcommon.load()` 返回 `(D, A)`：D 为 L-077 数据容器；`A.RET[资产][月]` 拼接后的月收益（含 SPY、QQQ、IWM、VGK、EWJ、VWO、VEA、EFA、EEM、VEU、VNQ、DBC、GSG、GLD、TLT、IEF、SHY、LQD、HYG、BND、AGG、TIP、BIL），`A.m13612w / m13612u / sma12 / r12 / below_sma10(资产, 信号月)`，`ctcommon.canary_bad(A, 信号月)` 为 DAA 金丝雀坏的个数。`A.SOURCE` 记录每月实际用的是 ETF 还是代理。
- 若要前推：VWO、BND 与 SHY/IEF/LQD 都是流动性很好的 ETF，月末读数可直接从 Yahoo 取；判定条件要先写定（例如满 36 个月看回撤差与年化差），再由用户决定。
