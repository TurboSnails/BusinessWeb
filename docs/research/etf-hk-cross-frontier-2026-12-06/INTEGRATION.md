# L-136 接入说明（交给 manager 统一合并）

## 1. 本次已经改的（只在研究目录与新文件里）

| 位置 | 改动 |
|---|---|
| `docs/research/etf-hk-cross-frontier-2026-12-06/` | LITERATURE、FRONTIER、IDEAS、SPEC（冻结 **4635b9e49**）、`fetch_inputs.py`、`data_check.py`、`data-check.json`、`inputs.json.gz`、`inputs-manifest.json`、CLARIFY-1、`run.py`、`results.json`、`replicate.py`、`replication.json`、`export_ui.py`、RESULTS、本文件 |
| `src/features/strategy-lab/EtfHkCrossFrontierStudy.tsx` + `.test.tsx` | 研究卡片（article id `lab-etf-hk-cross-frontier`）与组件测试 |
| `src/features/strategy-lab/data/etf-hk-cross-frontier.json` | 页面数据（`export_ui.py` 导出；第二实现不一致时拒绝导出） |

**没有改**：`src/pages/StrategyLab.tsx`、`src/pages/StrategyLab.data.ts`、`strategy-summary.ts`、`research-map.ts`、`src/data/siteUpdates.ts`、`docs/research/LEDGER.md`、`src/pages/VerifiedStrategies.tsx`、综合策略、说明书、任何影子运行与前推记录。

## 2. 需要 manager 决定的（先看这里）

- **规则 7 预算**：C1 属「跨市场」，2026-12 跨市场确认预算（按 2 个计）已由 L-117 用满。页面与下面的条目默认按「**超预算 · 只按探索**」写（按门槛读数「历史未证伪」照常展示）。若 manager 认为用户 2026-12-06 原话「研究里面所有的策略……优化然后回测，看是否有效」构成明确要求超额，则改标「超预算 · 用户要求」，并与 L-117 C1 / C2 合并 Holm：C1 的 R3 p 0.0043 × 3 = 0.013，仍 ≤ 0.10，等级不变。改标只需改 `export_ui.py` 的 `finalLabel` 后重导出。
- 本轮其他 agent 若也有 2026-12 跨市场确认候选，同样计入合并 Holm。

## 3. LEDGER.md 新行（检验记录表末尾）

```
| L-136 | 2026-12-06 | 前沿文献与开源项目复查轮 · A 股 ETF 规则、港股与跨市场配置族（9 项：etf-timing-confirm / lowvol / periods、trend-offense-cn、rotation-generalize、hk-timing、hk-short-south、ah-rotation、cn-us-allocation）：确认候选 C1 **防守型**（攻守门槛单一市场一栏，对照 B = 五类等权每月调回）人民币五类资产各自趋势过滤（Faber 2007 GTAA 原样写法；Clare 等 2016 JBEF、Hurst-Ooi-Pedersen 2017 JPM）：沪深 300 全收益、恒指含息 × 人民币、标普 500 全收益 × 人民币、Au99.99、上证国债各 20%，月末总收益水平低于 10 个月均线则该 20% 放中国 3 个月银行间利率现金；年费 0.2 / 0.6 / 1.0 / 0.6 / 0.2%，κ 0.15%；D1 回撤浅 ≥ 10、D2 年化 ≥ B − 1、D3 胜过同平均仓位恒定持有，R1 两半、R2 晚一个月、R3 五类同步循环平移（230 次）、R4 去掉防守最好一段、R5 成本翻倍、R6 2015 年起（另报 2020 / 2023 / 2007-04 起）；另 13 格探索（风险平价、12 个月动量、离场放国债、半仓、创业板换装、L-092 原池过滤、美股领先港股 RSZ 2013 ×2、A 股美股各腿过滤 / 波动倒数、朋友规则 DSR / 空仓持国债 / 近期分段） | 4635b9e49（`etf-hk-cross-frontier-2026-12-06/SPEC.md`，计算前冻结；CLARIFY-1：探索格 X9 朋友规则 Python 移植的 numpy.bool_ 判牛错误入库前修正，已加对 L-056 JS 原版的逐位断言，C1 不受影响） | 已入库快照抽取：L-083（^HSI、盈富分红、HIBOR）、L-102（H00300、^SP500TR、DEXCHUS、中国 3 个月银行间利率）、L-099（上证国债、Au99.99、^NDX、QQQ、399606）、L-088（000300 / 000922）、L-100（DEXHKUS）；全部已看过，GTAA 写法在人民币资产上首次计算；未读 factorlab 锁箱 | 1（另 13 个探索；**超预算**：2026-12 跨市场名额已由 L-117 用满，按规则 7 只按探索，待 manager 决定） | **按门槛读数「历史未证伪」，最终标签「超预算 · 只按探索」**（2026-12-06，第二实现 38 个数最大差 2.2e-14，R3 p 相同）：2005-10 至 2026-10 C1 年化 8.07% / 回撤 −9.49% / 夏普 0.68，B 7.85% / −39.95% / 0.45，同平均仓位（72.9%）6.74% / −29.84%，H00300 9.04% / −70.54%；D1 浅 30.47、D2 +0.22、D3 过；R1 前半浅 31.28 / +1.81、后半浅 3.80 / −1.35；R2 浅 28.20 / +0.69；R3 p 0.004；R4 去掉 2007-10→2008-10 仍浅 3.80；R5 浅 30.32 / +0.03；R6 2015 年起 6.41% / −9.49% 对 7.45% / −13.29%（浅 3.80、−1.04）。**保留**：好处集中在 2008 年；2015 年起与同平均仓位恒定持有打平（6.34% / −9.47%）；国债处于利率下行期。探索（不能采用）：朋友规则空仓持国债 9.79% / −23.89% 对持有沪深 300 9.40% / −70.47%；朋友规则对同平均仓位 DSR（N = 10 / 30）0.16 / 0.07；美股领先港股、创业板换装、原池过滤都无改进。不改任何规则、影子运行与前推记录 |
```

「已用掉、不再是锁箱」段落末尾追加：

```
、沪深 300 全收益 / 恒指含息 / 标普 500 全收益（人民币）/ Au99.99 / 上证国债五类各自 10 个月均线过滤的组合 2005-10 至 2026-10（2026-12-06 L-136，首次计算该写法；未读 factorlab 锁箱）
```

## 4. LAB_STUDIES 条目（`src/pages/StrategyLab.data.ts`）

放在 `tab: 'cn', group: 'timing'`，建议紧跟 `lab-rotation-generalize` 之后：

```ts
  { id: 'lab-etf-hk-cross-frontier', tab: 'cn', group: 'timing', title: 'A 股、港股、美股、黄金、国债各放两成，各自跌破均线就换现金：前沿文献复查', date: '2026-12-06', status: 'note', statusText: '探索（超预算）', summary: '本族九项研究逐项查了前沿论文与开源项目。确认候选「五类各自看 10 个月均线」2005–2026 年化 8.07%、回撤 −9.49%，五类一直等权 7.85% / −39.95%，防守型九条门槛全过（按门槛读数「历史未证伪」）；但好处集中在 2008 年，2015 年起和一直只拿七成三仓位打平。本月跨市场检验名额已用完，按规则只按探索处理。探索里朋友规则空仓持国债最好看（9.79% / −23.89%），但在冷却期内不能采用。不改任何规则。' },
```

（若 manager 决定计入预算：`status: 'pass'`、`statusText: '历史未证伪（超预算 · 用户要求）'`，并按第 9 节放「通过检验」页。）

## 5. studyComponents（`src/pages/StrategyLab.tsx`）

```ts
import EtfHkCrossFrontierStudy from '../features/strategy-lab/EtfHkCrossFrontierStudy'
// studyComponents 内：
  'lab-etf-hk-cross-frontier': EtfHkCrossFrontierStudy,
```

## 6. strategy-summary.ts 条目（建议放 L-102 之后）

```ts
  {
    id: 'L-136',
    title: '人民币五类资产各自趋势过滤（中国版 GTAA）',
    market: 'cn',
    family: '趋势与均线',
    verdict: 'unreliable',
    verdictText: '探索（超预算）',
    when: '—',
    why: '2005-10 至 2026-10 人民币计：A 股、港股、美股、黄金、国债各 20%，各自低于 10 个月均线就换现金，年化 8.07%、回撤 −9.49%，五类等权 7.85% / −39.95%；九条防守门槛全过（按门槛读数「历史未证伪」）。但去掉 2008 年那段回撤只浅 3.8 个百分点，2015 年起与同平均仓位恒定持有打平（6.41% / −9.49% 对 6.34% / −9.47%）；2026-12 跨市场名额已用完，按规则 7 只按探索。',
    next: '不改规则、不建前推。若 manager / 用户决定计入，可考虑以「同平均仓位恒定持有」为主对照的前推记录。',
    link: lab('lab-etf-hk-cross-frontier'),
    date: '2026-12-06',
  },
```

## 7. research-map.ts

- 第 2 行「跨资产动量与趋势」`cn` 末尾加：
  `{ s: 'note', text: '人民币五类资产各自 10 个月均线过滤（L-136：年化 8.07% / 回撤 −9.5% 对等权 7.85% / −40%，门槛全过但超预算只按探索；2015 年起与同平均仓位打平）' }`
- 同行 `hk` 末尾加：
  `{ s: 'note', text: '标普趋势领先港股（L-136 探索，RSZ 2013：回撤只浅 2 个百分点，1997 年无效）' }`
- `MAP_AS_OF` 视合并时情况更新。

## 8. siteUpdates.ts（顶部加一条）

```ts
  {
    id: 'lab-etf-hk-cross-frontier-2026-12-06',
    date: '2026-12-06',
    title: '研究中新增「A 股 ETF / 港股 / 跨市场」前沿文献复查：五类资产各自看均线，回撤从 −40% 降到 −9.5%',
    description: '把这一族九项研究逐项对照了最新论文和开源项目。按文献最常见的做法——A 股、港股、美股、黄金、国债各放两成，各自跌破 10 个月均线就换现金——2005–2026 年年化 8.07%、最大回撤 −9.49%，五类一直等权 7.85% / −39.95%，事先写定的九条门槛全过；但好处集中在 2008 年，2015 年起和「一直只拿七成三」差不多。本月跨市场检验名额已用完，这次只按探索看。卡片里有九项研究各自的前沿改进和 13 格探索（L-136）。不改任何规则。',
    href: '/invest/strategy-lab?tab=cn#lab-etf-hk-cross-frontier',
  },
```

## 9. 通过检验页（仅当 manager 决定计入预算时）

- 页签建议：「A 股 / 跨市场」下新增「人民币五类资产各自趋势过滤（L-136，历史未证伪 · 超预算 · 用户要求）」。
- **为什么不进综合策略**：（1）好处集中在 2008 年，2015 年起与同平均仓位恒定持有打平，近年没有择时增量；（2）数据都看过，只是「历史未证伪」；（3）综合策略是美股 v2.2 档位体系，这是人民币多资产配置，口径不同；（4）国债腿受益于利率下行期，利率上行期没有样本。

## 10. 需要 manager 知道的

- 探索格 X9 朋友规则的 Python 移植第一次运行有 `numpy.bool_` 判牛错误（熊市被当成牛市），入库前已修正并加了对 L-056 JS 原版的逐位断言（CLARIFY-1）；C1 与门槛不受影响。
- `trend-offense-cn-2026-11-30/inputs-manifest.json` 没有整文件 sha256，只记了行级哈希。
- worktree 里的 `node_modules` 是指向主仓库的软链接（.gitignore 忽略，未提交）。
- 自检：`npm run typecheck` 通过；`npm run lint` 0 error（27 个既有 warning，与本次无关）；`npx vitest run src/features/strategy-lab/EtfHkCrossFrontierStudy.test.tsx` 3/3 通过。
