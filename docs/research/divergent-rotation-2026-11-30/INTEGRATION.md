# L-073 接入说明（给 manager）

本分支**没有改**共享文件（`src/pages/StrategyLab.tsx`、`strategy-summary.ts`、`research-map.ts`、`src/data/siteUpdates.ts`、`StrategyLab.test.tsx`、`docs/research/LEDGER.md`）。下面每段都可直接粘贴。

- 结论：C1、C2 都「**证伪：不通过**」。**不是「通过」**，所以不放「通过检验」页（`src/pages/VerifiedStrategies.tsx`），只放研究中 · 轮动 · 板块动量。
- 新增文件：`src/features/strategy-lab/DivergentRotationStudy.tsx`（article id `lab-divergent-rotation`）、`src/features/strategy-lab/data/divergent-rotation.json`，以及独立组件测试 `src/features/strategy-lab/DivergentRotationStudy.test.tsx`。
- 预注册提交：`03a6ffdf`。

## 1. `src/pages/StrategyLab.tsx`

import 放在 `SectorEarlyClimbStudy` 那一行之后：

```ts
import DivergentRotationStudy from '../features/strategy-lab/DivergentRotationStudy'
```

`LAB_STUDIES` 条目放在 `lab-sector-early-climb` 之后，同属 `rotate / sector` 组：

```ts
  { id: 'lab-divergent-rotation', tab: 'rotate', group: 'sector', title: '轮动族发散再研究：按擅长点择时，能不能比纯动量更好？', date: '2026-11-30', status: 'fail', statusText: '不通过（证伪）', summary: '熊市后暂停动量（C1）年化 12.77%，低于纯动量的 12.84%，回撤 −84.5% 比大盘还深；大盘走弱才轮动（C2）年化 10.13%、回撤 −73.9%，字面胜过大盘，但夏普 0.461 远低于纯动量 0.569。两者都被证伪。探索里「双动量放现金」回撤减到 −51%，但 2011 年后 ETF 跑输 SPY，只能算探索。纯动量仍是这一族最好的写法，仓位不变。', Component: DivergentRotationStudy },
```

`StrategyLab.test.tsx` 里页签计数是按 `LAB_STUDIES` 动态算的，不用改；如果想加断言，可以仿照第 246–251 行检查 `lab-group-rotate-sector` 里有 `#lab-divergent-rotation`。

## 2. `src/features/strategy-lab/data/strategy-summary.ts`

放在 `L-065` 条目之后：

```ts
  {
    id: 'L-073',
    title: '轮动族发散再研究：动量崩溃开关、弱势才轮动',
    market: 'us',
    family: '轮动',
    verdict: 'unreliable',
    verdictText: '不通过（证伪）',
    when: '两个确认候选都被历史证伪；纯动量（L-037）的超额几乎在所有状态下都为正，「有时改持大盘」只会扔掉超额。',
    why: 'C1 过去 24 个月大盘为负时改持大盘：1927–2023 年化 12.77% 对纯动量 12.84%，回撤 −84.5% 比大盘 −83.7% 还深，六道门槛全不过。C2 跌破十个月均线才轮动：年化 10.13%、回撤 −73.9%，胜过大盘，但夏普 0.461 对纯动量 0.569，时点安慰剂 Holm p 0.56。探索 25 个写法里「双动量放现金」回撤 −51.2%、夏普 +0.074，但 2011 年后 ETF 跑输 SPY 1.7 个百分点，是已看过变体的近亲。',
    next: '不建前推；如要检验「双动量 / 熊市放现金」，可作为 L-037 影子记录旁的并行读数，由 manager 决定。',
    link: lab('lab-divergent-rotation'),
    date: '2026-11-30',
  },
```

（`'unreliable'` 与 L-041 等不通过条目的取值相同。）

## 3. `src/features/strategy-lab/data/research-map.ts`

第 3 行「主线强度与资金集中」的 `us` 数组里，L-065 那一行之后加：

```ts
      { s: 'fail', text: '轮动族发散再研究：动量崩溃开关、弱势才轮动（L-073，两者都证伪；双动量放现金只作探索）' },
```

## 4. `src/data/siteUpdates.ts`

放在 `SITE_UPDATES` 数组最前面：

```ts
  {
    id: 'lab-divergent-rotation-2026-11-30',
    date: '2026-11-30',
    title: '研究中 · 轮动新增「轮动族发散再研究」：按擅长点择时也没比纯动量更好',
    description: '把板块动量、按档位切换行业、多资产与跨国轮动、风格轮动、防守倾斜重新诊断了一遍，按「擅长点」试了两个择时写法：熊市后暂停动量（C1），以及大盘走弱才轮动（C2）。两者都被历史证伪。C1 回撤比大盘还深；C2 虽然胜过大盘，但明显不如纯动量。另附 25 个探索写法，包括离散度、低波双筛、短期反转、渐进换仓、双动量和美元趋势切换：双动量放现金能把回撤压到约一半，但 2011 年后跑输 SPY，只能算探索。纯动量影子记录照常，仓位不变（L-073）。',
    href: '/invest/strategy-lab?tab=rotate#lab-divergent-rotation',
  },
```

## 5. `docs/research/LEDGER.md`（检验记录表末尾）

```md
| L-073 | 2026-11-30 | 轮动族发散再研究：诊断 L-037 / L-065 / L-041 / L-036 / L-034 / L-042 / L-026 / L-061 后，按擅长点择时。C1 动量崩溃开关（过去 24 个月大盘为负改持大盘，否则 L-037 S1）；C2 弱势才轮动（大盘跌破十个月均线才按 S1 轮动，否则大盘）；对照 S1、11 板块等权、大盘，G1 年化 > 大盘且回撤更浅、G2 夏普胜 S1 与等权、G3 晚一个月、G4 状态平移安慰剂、G5 去掉最好一年、G6 ETF 与 2011 年后。另有探索网格 X1–X12（离散度 / 相关、宏观档位、低波双筛、短期反转、渐进 / 核心卫星 / 波动缩放、双动量、美元趋势切换、早熊）。用户要求发散再研究；X4 属 L-041 同族、X9 属 L-034 同族，规则 3 冷却期内，作探索例外 | 03a6ffdf | KF 12 行业与 F-F 1927-07 至 2023-10（截到 us_kf 锁箱之前）、板块 SPDR 与 SPY 2000-01 至 2026-10、宏观档位 1950 起、13 国含息股票 1978 起；全部已看过，最高只能「历史未证伪」 | 2 个确认候选（另约 25 个探索写法） | **C1、C2 都「证伪：不通过」**（2026-11-30，独立第二实现 44 个确认数逐项一致，最大差 2.2e-16）：C1 年化 12.77% 对 S1 12.84%、大盘 9.83%，回撤 −84.5% 比大盘 −83.7% 还深（1930 年底触发后吃满 1931–32 年跌幅），六道门槛全不过；C2 年化 10.13%、回撤 −73.9%，G1、G6 过，但夏普 0.461 对 S1 0.569、Holm p 0.56、去掉 1931 年后年化 10.59% 对大盘 10.60%。S1 超额只在过去 24 个月大盘为负时为负（−1.27 个百分点 / 年），其余状态都为正。探索：双动量放现金回撤 −51.2%、夏普 +0.074，但 2011 年后 ETF 跑输 SPY 1.73 个百分点，是 L-037 均线现金变体的近亲；美元趋势切换 2014 年后 6.43% 对只持美国 10.26%。不改仓位，不建前推。见 `docs/research/divergent-rotation-2026-11-30/RESULTS.md` |
```

## 6. 不需要做的

- 不进「通过检验」页，不改综合策略、说明书或仓位规则。
- 不建前推 / 影子设施。L-037 的 9 只 SPDR 影子记录（2026-12 至 2027-11）照常进行。
- 没有新数据，`data-raw/` 不变；factorlab 锁箱没有读，也没有解封。
