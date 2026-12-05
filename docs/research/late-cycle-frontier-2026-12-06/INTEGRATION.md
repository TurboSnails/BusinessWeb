# L-130 合并说明（给 manager）

本研究**没有改**任何共享文件。新增文件：

- `docs/research/late-cycle-frontier-2026-12-06/`（FRONTIER、LITERATURE、IDEAS、SPEC、RESULTS、INTEGRATION、build_inputs.py、common.py、run.py、replicate.py、export_ui.py、results.json、replication.json、inputs/）
- `src/features/strategy-lab/LateCycleFrontierStudy.tsx` + `.test.tsx`
- `src/features/strategy-lab/data/late-cycle-frontier.json`

结论：两个确认候选（都是防守型）**不通过**，不改综合策略、不建前推、不进「通过检验」页。

## 1. `src/pages/StrategyLab.data.ts` · LAB_STUDIES

放在 `lab-predictor-zoo-us` 之后（`late` 页签、`signal` 组）：

```ts
  { id: 'lab-late-cycle-frontier', tab: 'late', group: 'signal', title: '牛市后期前沿复查：信贷过热「R 区」与行业泡沫退出', date: '2026-12-06', status: 'fail', statusText: '不通过', summary: '逐项检索「后期」9 项研究的新论文与开源项目，挑两种防守写法：信贷和资产价格同时过热（Greenwood 等 2022「R 区」）时降一档，年化 9.70%、回撤 −19.73%；某个行业两年翻倍且还在加速（Greenwood-Shleifer-You 2019）时把它换成现金，10.32% / −19.84%；现行 9.99% / −20.06%。都没能把最深回撤浅 3 个百分点，判不通过。行业泡沫在 2000–02 年少亏一大截（−7.2% 对 −18.1%），但 2015 年起没有改善。综合策略不改。' },
```

## 2. `src/pages/StrategyLab.tsx` · studyComponents

```ts
import LateCycleFrontierStudy from '../features/strategy-lab/LateCycleFrontierStudy'
// studyComponents 里，放在 'lab-predictor-zoo-us' 一行之后：
  'lab-late-cycle-frontier': LateCycleFrontierStudy,
```

## 3. `src/features/strategy-lab/data/strategy-summary.ts`

放在 `id: 'L-090'` 条目之后：

```ts
  {
    id: 'L-130',
    title: '牛市后期前沿复查：信贷过热 R 区降档、行业泡沫换现金',
    market: 'us',
    family: '宏观仓位',
    verdict: 'unreliable',
    verdictText: '不通过',
    when: 'C1：过去三年企业债务 / GDP 增幅 > 8.99 个百分点且三年实际股价涨幅 > 26.56%，或住户债务 / GDP 增幅 > 7.60 且三年实际房价涨幅 > 12.67%（GHSS 2022 面板阈值，季度数据滞后 3 个月）时，v2.2 降一档。C2：49 个行业里两年涨 ≥ 100%（也比大盘多 ≥ 100%）、五年 ≥ 50% 且涨幅集中在最近一年（加速度 ≥ 1.228，GSY 2019）的，股票部分里换成现金 24 个月。都不借钱。',
    why: '1973-02 至 2026-09 C1 9.70% / −19.73%、C2 10.32% / −19.84% / 夏普 0.616，现行 9.99% / −20.06% / 0.574：现行最深回撤来自 1987-10 与 2020-03 的全市场急跌，两种写法都只浅 0.2–0.3 个百分点（要求 3）。C2 时点安慰剂 p 0.0016、2000–02 年段内 −7.2% 对 −18.1%，但阈值是含 2000 年的论文样本定的，2015 年起、发表后都没有改善；C1 在 1987 年股灾前一个月跳出 R 区，住户 R 区覆盖 2003–07 年牛市，降档代价大于帮助。',
    next: '综合策略不改，不建前推。现读数（2026-11）不在 R 区；行业泡沫名单正在排除金矿与电脑硬件（2026-05 触发的 AI 硬件大涨），只作展示参考。同类写法在美国 1973–2026 上冷却至 2027-03-06。',
    link: lab('lab-late-cycle-frontier'),
    date: '2026-12-06',
  },
```

## 4. `src/features/strategy-lab/data/research-map.ts`

- 第 1 行「宏观状态识别」`us` 数组末尾加：
  `{ s: 'fail', text: '信贷过热「R 区」（企业 / 住户债务 + 股价 / 房价）降一档（L-130）：1987 年股灾前一个月跳出，回撤只浅 0.33，不通过' },`
- 第 5 行「拥挤度与主线退潮」`us` 数组末尾加：
  `{ s: 'fail', text: '行业泡沫（两年翻倍 + 加速）换现金 24 个月（L-130）：2000–02 少亏一大截，但组合最深回撤不变、2015 年起无改善，不通过' },`

## 5. `src/data/siteUpdates.ts`（列表最前）

```ts
  {
    id: 'lab-late-cycle-frontier-2026-12-06',
    date: '2026-12-06',
    title: '研究中新增「牛市后期前沿复查」：信贷过热 R 区和行业泡沫退出都没能让综合策略少跌',
    description: '把「后期」页签 9 项研究逐项对照最新论文与开源项目（Goyal-Welch-Zafirov 2024、Kelly 等复杂模型及其批评、Greenwood 等 2022 金融危机预警、Greenwood-Shleifer-You 2019 行业泡沫等），挑两种防守写法回测：信贷和资产价格同时过热时降一档、某个行业两年翻倍且加速时换成现金。1973–2026 年都没能把最深回撤浅 3 个百分点（1987、2020 年的急跌事先没有过热信号），判不通过；行业泡沫写法在 2000–02 年少亏一大截，但 2015 年起没有改善。卡片另列每项研究的前沿说法、14 个探索写法和现在的读数（不在 R 区；电脑硬件、金矿在泡沫名单上）。综合策略不改。',
    href: '/invest/strategy-lab?tab=late#lab-late-cycle-frontier',
  },
```

## 6. `docs/research/LEDGER.md` 行（放在 L-129 之后）

| L-130 | 2026-12-06 | 前沿复查轮 · 美股牛市后期 / 过热 / 预测变量族（用户 2026-12-06「搜索所有前沿文档跟开源项目……优化然后回测」）：逐项检索 lab-heat-more、nasdaq-semis、liquidity、predictor-zoo-us、late-warning、divergent-late-cycle、radar-vix、stale-scoring、druckenmiller（`FRONTIER.md`）；确认候选都选**防守型**：C1 GHSS 2022「R 区」（企业债务 / GDP 三年增幅 > 8.99 个百分点且三年实际股价对数涨幅 > 26.56%，或住户 > 7.60 且实际房价 > 12.67%，面板阈值写死，季度数据滞后 3 个月）→ v2.2 降一档；C2 GSY 2019 行业泡沫（KF 49 行业两年 ≥ 100%、超额 ≥ 100%、五年 ≥ 50%、加速度 ≥ 1.228）→ 股票部分里该行业换现金 24 个月；对照现行 v2.2（不借钱）；D1–D3 + R1 两半、R2 晚一个月、R3 循环平移（危机段合并损失，Bonferroni 0.10/18）、R4 去掉最好一段、R5 成本翻倍、R6 2015 年起；另 15 格探索（只看涨幅、换其余行业、纳指 / SOX 事件、住户 / 企业单独、Davis-Taylor 信贷、KMZ 复杂模型、R 区描述、R 区 + 破位、反向满仓、R 区 + 波动上升、数据晚到 / 不滞后、关键时点读数、美国自身分位、叠加） | 8ec304a6（`late-cycle-frontier-2026-12-06/SPEC.md`，计算前冻结） | FRED TBSDODNS / CMDEBT / GDP / QUSR628BIS / CPIAUCNS（首次用于本站，修订后当前版）、KF 49 行业（GSY 规则首次计算）、KF 大盘 / 现金与 v2.2 实时档位 1973-02 至 2026-09（已用掉，最高「历史未证伪」）；未读 factorlab 锁箱 | 2（另 15 个探索；**超预算 · 用户要求**，2026-12 美股确认预算已由 L-115 / L-118 用完，计入 2026Q4 美股 Holm） | **都不通过**（2026-12-06，第二实现 pandas 38 个数字最大差 2.2e-16）：C1 年化 9.70% / 回撤 −19.73% / 夏普 0.552，C2 10.32% / −19.84% / 0.616，现行 9.99% / −20.06% / 0.574；D1 浅 0.33 / 0.22（要求 3）不过，D2、D3、R4 过，R1、R2、R5、R6 不过；R3 C1 p 0.768、**C2 p 0.0016（过）**。现行最深回撤来自 1987-10 与 2020-03，事先都没有过热信号；C1 在 1987-09 因新季度企业信贷 8.32 跌破阈值跳出 R 区。C2 增量几乎全在 2000-08～2002-09（−7.2% 对 −18.1%）与 1980–82，阈值来自含这两次的 GSY 样本；2015 年起 −0.06、发表后（2017-03 起）−0.07。探索：E9「不在 R 区且趋势向上满仓」11.22% / −26.68%（主要是多持股票）；KMZ 单独择时 6.68% / −53.1%，2015 年起择时夏普 −0.11，与过去 12 个月收益相关 0.23。现读数（2026-11）不在 R 区；GSY 名单排除金矿、电脑硬件（2026-05 触发）。见 `late-cycle-frontier-2026-12-06/RESULTS.md` |

## 7. 通过检验页签

不适用（都不通过）。

## 8. 需要 manager 知道的

1. **预算**：2026-12 美股确认预算已满（L-115、L-118），本份按规则 7「超预算 · 用户要求」登记。R3 用 Bonferroni 0.10/18（18 = L-115、L-118 + 本轮 8 份 × 2 的上界），如果本轮实际美股确认候选数少，结论不变（C2 已过 R3，失败在 D1）。合并其他 L-13x 时请核实当季 Holm 总数。
2. **冷却**：R 区与 GSY 行业泡沫写法自 2026-12-06 起在美国 1973–2026 上冷却 90 天（至 2027-03-06）。
3. **未测**：Dong-Li-Rapach-Zhou 2022 异象预测大盘需要 Chen-Zimmermann 异象收益，2023-11 以后的部分与 factorlab 锁箱同类，是否可用请 manager 决定。
4. 分支 `research/l130-late-cycle-frontier`（从 worktree 分支切出），没有 push。
