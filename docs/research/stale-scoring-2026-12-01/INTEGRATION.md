# L-118 接入说明（交给 manager 统一合并）

## 1. 本次已经改的（只在本研究目录与新文件里）

| 位置 | 内容 |
|---|---|
| `docs/research/stale-scoring-2026-12-01/` | LITERATURE、IDEAS、SPEC（冻结 **888b73533**）、`dump_inputs.mjs` + `inputs/radar-inputs.json`（SHA-256 7ccee398…），`run.py`、`replicate.mjs`（第二实现，调用生产 `scoresAt`）、`export_ui.py`、`results.json`、`replication.json`、RESULTS、本文件 |
| `src/features/strategy-lab/StaleScoringStudy.tsx` + `.test.tsx` | 研究卡片（article id `lab-stale-scoring`）与组件测试 |
| `src/features/strategy-lab/data/stale-scoring.json` | 页面数据（`export_ui.py` 导出；第二实现 72 个数字不一致时拒绝导出） |

**没有改**：`StrategyLab.tsx`、`strategy-summary.ts`、`research-map.ts`、`siteUpdates.ts`、`LEDGER.md`、`VerifiedStrategies.tsx`、`scripts/lib/market-radar/*`、`scripts/lib/macro-posture*`、综合策略、说明书。

## 2. LEDGER.md 检验记录加一行（L-117 之后；L-116 若由别人登记，按编号排序）

```
| L-118 | 2026-12-01 | 低频数据超过最长沿用期就不计分（审计 5.6 计分部分）：C1 市场雷达 9 项计分指标的最新读数年龄超过现行 staleDays（季度 200 天、行业宽度 100 天、其余月度 75 天，写死）时按缺值处理（同维度其余项平均、维度全缺不计），**防守型 · 数据纪律**：不劣 N0 综合策略仓位不变、N1 「按综合分持仓」年化 ≥ 现行 − 0.5、N2 回撤不深超过 3、N3 热度一致率 ≥ 98%；可靠性 A1 / A2 = 9 项 × 每个起始月停更 12 个月的模拟里，热度、档位与「数据按时到」真值的错配率都不高于现行 + 1 个百分点且至少一项低 ≥ 2；R1 两半、R2 晚一期、R3 起始月 24 个月分块自助法（2026-12 美股 m = 2，p ≤ 0.05）、R4 去掉最有利一项、R5 成本翻倍、R6 2015 年起（另报 2020 / 2023）。不是 L-008 F3（按市场状态停用估值项）或其他冷却中方法的参数变体 | 888b73533（SPEC、IDEAS、LITERATURE、取数脚本与输入快照，计算前提交） | 美国 1973–2026 月度雷达（生产 buildRadarSeries 序列与生产信号，646/646 复现；已用掉，最高「历史未证伪」） | 1（另 7 个探索；占 2026-12 美股确认预算 2/2） | **不采用**（2026-12-01，第二实现直接调用生产 scoresAt，72 个数字最大差 2.2e-16）：按回测发布滞后与真实日历，646 个月里超期 0 个月（月末最大年龄：季度 153 天 / 200、行业宽度 62 / 100、其余 ≤ 31 / 75；2025 年停摆推迟 Z.1 也只到约 184 天），回测逐位相同 9.75% / −31.25% / 0.59（N0–N3 过）；但停更模拟里「超期不计分」离真值更远：热度错配 18.8% 对沿用 7.1%，档位错配 22.2% 对 12.8%，12 个月持仓收益偏差 0.74 对 0.48 个百分点，9 项里 8 项沿用更准（每股盈利 48.1% 对 24.2%、市盈率 25.1% 对 5.5%），2015 年后中断热度 33.4% 对 8.3%；A1 / A2 / R1 / R3 / R4 / R6 不过。原因：分数只有三档且变化慢，旧值多半仍对；丢掉独占维度的项（企业债利差、盈利）或两项维度中的一项（估值）会打乱权重。探索：沿用期 × 0.5 / × 1.5、中断 6 / 24 个月方向相同；按「季度 4 个月、月度 2 个月」定沿用期正常节奏下 323 个月丢掉家庭与盈利，等于改结构。雷达计分不改，过期只在页面说明。见 `docs/research/stale-scoring-2026-12-01/RESULTS.md` |
```

## 3. StrategyLab.tsx（LAB_STUDIES）

放 `late` 页签 `signal` 组，紧跟 `lab-radar-vix` 之后：

```tsx
import StaleScoringStudy from '../features/strategy-lab/StaleScoringStudy'
// …
{ id: 'lab-stale-scoring', tab: 'late', group: 'signal', title: '数据过期了还算不算分：低频指标超期不计分', date: '2026-12-01', status: 'fail', statusText: '不采用', summary: '正常发布节奏下 1973–2026 年一个月都不会超期，回测完全相同；模拟数据源停更 12 个月，「过期就不计分」热度判错 18.8%，沿用旧值只有 7.1%。雷达计分不改，过期只在页面写清楚。', Component: StaleScoringStudy },
```

## 4. strategy-summary.ts（「牛市后期与预警」族，L-022 之后）

```ts
{
  id: 'L-118',
  title: '雷达低频数据超期不计分',
  market: 'us',
  family: '牛市后期与预警',
  verdict: 'unreliable',
  verdictText: '不采用',
  when: '—',
  why: '按真实发布节奏 1973–2026 年超期 0 个月，回测与现行相同（9.75% / −31.25%）；模拟每项指标停更 12 个月，超期不计分热度判错 18.8% 对沿用 7.1%、档位 22.2% 对 12.8%，9 项里 8 项沿用更准。分数变化慢，丢掉一项反而打乱维度权重。',
  next: '雷达计分维持沿用最后一个读数；页面逐项写数据日期，超过最长沿用期时写明「已过期仍沿用」与天数。',
  link: lab('lab-stale-scoring'),
  date: '2026-12-01',
},
```

## 5. research-map.ts

第 10 行「点时数据与防过拟合」`us` 追加：

`{ s: 'note', text: '雷达低频数据超期不计分（L-118 不采用：正常节奏 0 个月超期；停更时沿用旧值更准）' }`

## 6. siteUpdates.ts

```ts
{
  id: 'lab-stale-scoring-2026-12-01',
  date: '2026-12-01',
  title: '研究中新增「数据过期了还算不算分」：不采用',
  description: '市场雷达的家庭股票占比、每股盈利等是季度数据。检验「超过最长沿用期就不计分」：按真实发布节奏 1973–2026 年一个月都不会超期，回测完全相同；模拟数据源停更一年，不计分反而更容易判错冷热（18.8% 对 7.1%）。雷达计分不改，过期情况在页面写清楚（L-118）。',
  href: '/invest/strategy-lab?tab=late#lab-stale-scoring',
},
```

## 7. 建议的生产改法（展示层，不改计分，不需要回测）

1. `scripts/lib/market-radar/indicators.mjs` `buildCurrent`（约 937–939 行）：保留「仍按冻结规则计分」，但改成有依据的说法，例如
   `计分指标「${row.label}」读数滞后 ${row.ageDays} 天，超过最长沿用期 ${limit} 天；按规则沿用最后一个读数（L-118：数据停更时沿用比不计分更接近真实读数）。`
   需要把 `staleDays` 解析结果（`def.staleDays ?? STALE_BY_FREQ[def.frequency]`）随指标一起输出（例如 `buildIndicators` 加 `staleLimitDays` 字段），页面可显示「已过期 X 天」。
2. 综合策略页「数据截至」（5.6 展示部分已完成 `current.inputsAsOf`）：当最旧计分项超过沿用期时，在日期旁加「其中 n 项已超过最长沿用期，仍沿用旧值」并链接到本研究卡片。
3. 数据巡检：计分项超过沿用期是**数据管道故障**信号（正常节奏下 1973–2026 年从未发生，余量 38–47 天）。建议在现有巡检里对 9 项计分指标按 `staleDays` 报警（而不是改计分），优先级高于只展示指标。
4. 不要在 `scoredIndicatorsAt` / `aggregateScores` 里加超期丢弃逻辑；不要按「季度 4 个月、月度 2 个月」定沿用期（正常节奏下就会丢掉家庭配置与盈利，见探索 E6）。
5. TODO 5.6 第二子条目建议改为：「[x] 超期不计分 L-118 不采用（正常节奏 0 个月超期；停更模拟中沿用更准：热度错配 7.1% 对 18.8%）。计分维持沿用，展示层与巡检改法见 `docs/research/stale-scoring-2026-12-01/INTEGRATION.md` §7。」

## 8. 「通过检验」页

不采用，不放。

## 9. manager 需要知道的

- **结果与预期相反**：任务预期「差不多也行 → 可以采用」，实测在数据中断时候选明显更差（A1 不过），按预注册判「不采用」。正常情况下两者逐位相同，所以这一判定完全来自中断模拟。
- 规则 7：本项占 2026-12 美股确认预算第 2 个，**2026-12 美股名额已满（L-115 + L-118）**；季度 Holm m = 2，本项 p = 1.000。LEDGER 目前没有 L-116 行，若 L-116 也是美股确认候选，需要核对是否超预算。
- 取数：Node 26 内置 fetch 访问 FRED 被 HTTP/2 重置，脚本改用 curl；且 FRED 对 `Mozilla/5.0 (research)` 这类 UA 会挂起连接（不带 UA 正常）。Multpl 本机不可达，按生产逻辑退回席勒快照；快照里的生产信号与已发布 `market-radar.json` 646 个月逐月一致。`today = 2026-12-01` 时生产 `buildMonthlySignals` 因 11 月标普月均价不全而报错（`标普月均价缺少 2026-11`），本项用 11-30；若 12 月 1 日生产定时任务在 Multpl 不可达时运行，可能遇到同样报错，值得看一眼。
- 发现但未处理：生产实时读数的企业债利差（FRED BAA 月均值）月末只到上月（今天 60 天），回测假设当月月末可得（30 天）；E7 显示即便按实时口径也不超期，不影响结论，但实时与回测口径差一个月，可在披露里写明。
