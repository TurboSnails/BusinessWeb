# L-091 接入说明（交给 manager 统一合并）

## 1. 本研究已经新增的文件（都不是共享文件）

| 位置 | 内容 |
|---|---|
| `docs/research/option-income-us-2026-11-30/` | LITERATURE、IDEAS、SPEC（冻结 61f8bd61）、`fetch_inputs.py`、`build.py`、`common.py`、`diag.py`、`run.py`、`replicate.py`、`export_ui.py`、`diag.json`、`results.json`、`replication.json`、`inputs/`（CBOE 原始文件与旧站总表的 Wayback 快照、Yahoo JSON、MANIFEST、处理后月末 / 日线、audit.json、SHA256）、RESULTS、本文件 |
| `src/features/strategy-lab/OptionIncomeUsStudy.tsx` + `.test.tsx` | 研究卡片（article id `lab-option-income-us`）与组件测试 |
| `src/features/strategy-lab/data/option-income-us.json` | 页面数据（`export_ui.py` 导出；第二实现不一致时拒绝导出） |

**没有改**：`StrategyLab.tsx`、`strategy-summary.ts`、`research-map.ts`、`siteUpdates.ts`、`LEDGER.md`、`VerifiedStrategies.tsx`、综合策略、说明书。

worktree 里为跑测试建了 `node_modules` 软链接（指向主仓库），未提交。

## 2. LEDGER 行（加到 L-090 之后，按编号排序）

```
| L-091 | 2026-11-30 | 卖期权收入策略当股票部分（防守型，OFFENSE-OR-DEFENSE 门槛）：C1 v2.2 档位与现金不变、股票部分全换 CBOE PutWrite（PUT：国库券抵押 + 每月卖平值看跌）对现行 v2.2（不借钱）；C2 一直持有 PUT 对持有标普（单一市场栏）；期权腿每年扣 0.40%；门槛 D1 回撤浅 ≥ 3 / 10 个百分点、D2 年化 ≥ 对照 − 0.5 / 1.0、D3 胜过同波动降仓（K1 v2.2 等比缩放、K2 恒定大盘 + 现金），R1 两半、R2 档位晚一个月（C2 改按日回撤）、R3 成对平稳块自助法 ΔMDD（Holm）、R4 去掉防守最好一段危机、R5 成本翻倍、R6 2015 年起（另报 2020 / 2023 年起）；另 10 个探索（半换 PUT、BXM、半换 BXM、BXMD、BXY、CLL 领口；单独持有 BXM、BXMD、CNDR、一半 PUT 一半大盘）。不做 VIX 择时（L-080）。文献：Whaley 2002 JoD、Ungar & Moran 2009 JAI、Israelov & Nielsen 2014 / 2015 FAJ、Bondarenko 2014 QJF 与 2016 / 2019 CBOE 研究、Israelov 2019 JAI、Wang 2025（期权 ETF 需求压力） | 61f8bd61（`option-income-us-2026-11-30/SPEC.md`，计算前冻结） | CBOE 旧站月末 / 日线总表 1986-06 至 2019-07（Wayback 快照，**PUT 1986–2006 首次在站内使用**）+ 现行日线文件至 2026-11-27；Yahoo ^SP500TR；KF 大盘 / RF 与 v2.2 档位 1986-07 至 2026-09（已用掉）；PUT 2007 起、BXM 2002 起曾作 L-029 探索；JEPI / QYLD / XYLD / SPY 只作描述（首次） | 2（另 10 个探索） | **C1、C2 都「不通过」**（2026-11-30，第二实现 60 个数字一致，最大差 0）：主窗口 1986-07 至 2026-09 年化 C1 7.97% 对现行 10.02%（−2.05，D2 不过），回撤 −19.99%（2018-09→2020-03）对 −20.06%（只浅 0.07，D1 不过），同波动降仓 K1 7.45% / −12.10%（D3 过）；C2 9.22% 对持有标普 11.06%（−1.85，D2 不过）、回撤 −32.87% 对 −50.31%（D1 过）、胜同波动恒定 8.43%（D3 过）、日回撤 −37.1% 对 −55.3%、自助法 Holm p 0.013；C2 另不过 R1 / R5 / R6。前半段（1986-07 至 2006-08，发布前回测）PUT 11.55% 高于大盘 10.78%，后半段 6.92% 对 11.35%，2015 年起 7.75% 对 13.49%、2020 年起 9.17% 对 14.97%、2023 年起 13.21% 对 21.61%。2020 年 1–3 月 PUT −20.7%、大盘 −20.2%：急跌照跌；慢熊（2000–02、2008、2022）只跌大盘六成。利率：PUT 平均收益 31% 来自国库券，零利率 / 加息 / 其余月份「PUT 超额 ÷ 大盘超额」0.76 / 0.73 / 0.81，落后来自封顶（上行 β 0.40、下行 β 0.81）不是利率。ETF（描述）：v2.2 × XYLD 2013-07 至 2026-09 年化 6.51% / 回撤 −22.37% 对 × SPY 11.01% / −18.39%。探索：只有 X6 领口（买保护）回撤明显更浅（−13.50%，年化 −3.18）。综合策略不改，不建前推；同数据（CBOE 卖期权系列 × v2.2）参数变体冷却至 2027-02-28。见 `docs/research/option-income-us-2026-11-30/RESULTS.md` |
```

## 3. LAB_STUDIES 条目（`src/pages/StrategyLab.tsx`）

放在 vol 页签 assets 组，紧跟 `lab-option-sentiment-us`（同为期权主题；另一侧 `lab-option-hedge` 在 trend / hedge，可在卡片文字里互相指向）：

```ts
import OptionIncomeUsStudy from '../features/strategy-lab/OptionIncomeUsStudy'
// …
{ id: 'lab-option-income-us', tab: 'vol', group: 'assets', title: '卖期权收权利金当股票部分：能不能少跌、又不少赚太多？', date: '2026-11-30', status: 'fail', statusText: '不通过（少赚太多）', summary: '把综合策略的股票部分换成「国库券 + 每月卖标普平值看跌」（CBOE PUT 指数），1986–2026 年化 7.97% 对现行 10.02%，回撤 −19.99% 对 −20.06% 几乎没变；单独持有 PUT 回撤 −32.9% 比标普 −50.3% 浅得多，但年化 9.22% 对 11.06%。好成绩集中在指数发布前的 1986–2006 年回测，2007 年后每年落后股票 4 个百分点以上，2015、2020、2023 年起都一样；2020 年急跌 PUT 跌得和标普一样多。同样的波动，直接少持股票回撤更浅。两个都不通过，综合策略不改。', Component: OptionIncomeUsStudy },
```

## 4. strategy-summary 条目（放 L-090 之后）

```ts
{
  id: 'L-091',
  title: '卖期权收入策略当股票部分：CBOE PutWrite（防守型）',
  market: 'us',
  family: '仓位与杠杆',
  verdict: 'unreliable',
  verdictText: '不通过（少赚太多）',
  when: '宏观攻守 v2.2 档位与现金不变，股票部分换成 CBOE PUT 指数（国库券抵押 + 每月卖平值看跌，C1）；或一直持有 PUT 对持有标普（C2）；期权腿每年扣 0.40%；不借钱；按攻守门槛选「防守型」。',
  why: '1986-07 至 2026-09 年化 C1 7.97% 对现行 10.02%，回撤 −19.99% 对 −20.06%（只浅 0.07）；C2 9.22% 对持有标普 11.06%，回撤 −32.87% 对 −50.31%。两者都胜过同波动降仓，但年化落后超过容差（D2 不过）。前半段（发布前回测）PUT 跑赢标普，2007 年后每年落后 4 个百分点以上，2015 / 2020 / 2023 年起都一样；2020 年急跌 PUT 跌 20.7%、标普 20.2%。利率不是原因：PUT 超额对大盘超额在零利率与加息期都约 0.75。',
  next: '综合策略不改，不建前推。波动风险溢价真实（单独持有夏普 0.64 对 0.56），但换不来「明显少跌、年化差不多」；想少跌，事先降低上限更直接。同数据参数变体冷却至 2027-02-28。',
  link: lab('lab-option-income-us'),
  date: '2026-11-30',
},
```

## 5. research-map

第 8 行「动态仓位与风险缩放」`us` 追加（L-080 那一条之后）：

```ts
{ s: 'fail', text: '股票部分换成卖期权收入（PUT / BXM，L-091 防守型）：回撤几乎不变、年化少 2 个百分点；单独持有回撤浅 17 个百分点但少赚 1.9，2007 年后落后更多' },
```

## 6. siteUpdates（顶部加一条）

```ts
{
  id: 'lab-option-income-us-2026-11-30',
  date: '2026-11-30',
  title: '研究中新增「卖期权收权利金当股票部分」：少跌不明显，少赚太多',
  description: '先读 BXM、PutWrite、备兑看涨拆解与买保护代价的经典研究，再把综合策略的股票部分换成 CBOE 的 PUT 指数（国库券抵押、每月卖平值看跌），或单独一直持有它。1986–2026 年综合策略版年化 7.97% 对现行 10.02%，回撤几乎没变；单独持有回撤 −32.9% 对标普 −50.3%，但年化 9.22% 对 11.06%。好成绩集中在指数发布前的回测年代，2007 年后每年落后股票 4 个百分点以上，2020 年急跌照样大跌。两个都不通过，综合策略不改（L-091）。',
  href: '/invest/strategy-lab?tab=vol#lab-option-income-us',
},
```

## 7. 通过检验页

不适用（两个候选都不通过）。

## 8. 给后续研究的提示

- `inputs/raw/` 已入库 CBOE 旧站两份总表（月末 1986-06 至 2019-06、日线 1986 至 2019-07-26，含 PUT、BXM、BXMD、CLL、CNDR、CMBO、BFLY、CLLZ、PPUT、BXY、SPTR、VIX、VXO）与 PUT 1986–2006 日线表的 Wayback 原样快照；现行 cdn 文件的 PUT 只从 2007 年起、BXM 只从 2002 年起，需要更早历史时用这些快照（拼接规则见 SPEC 第 1 节）。
- 卖期权方向在 v2.2 底座上**结构性地**难过防守型 D1：v2.2 的最深两次回撤（1987、2020）都是一个月内的急跌，卖平值期权帮不上。若以后再做期权类防守，只有「买保护」一侧（L-029、本研究 X6 领口）能改变急跌回撤，但要付年化代价。
- PUT ETF 产品（PUTW）已退市，若用户以后想前推，需要先写可执行口径（自己卖 SPX 看跌或用 XYLD 类备兑产品替代）。
