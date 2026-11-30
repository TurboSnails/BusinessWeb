# L-086 接入说明

预注册 `SPEC.md` 已单独提交（**2ac6291d**，2026-12 前推开始之前）。本次另外加了记录脚本、测试、工作流、初始数据和页面组件；按任务书，**没有改** `src/pages/VerifiedStrategies.tsx`、`src/features/strategy-lab/monitor/records.ts`、`docs/research/LEDGER.md`、`src/data/siteUpdates.ts`、`src/features/strategy-lab/data/strategy-summary.ts`、`src/features/strategy-lab/data/research-map.ts`。下面是这些文件要改的全文，由 manager 合并时照抄。

## 1. 本次已经加的

| 位置 | 内容 |
|---|---|
| `docs/research/refill-shadow-2026-11-30/SPEC.md` | 预注册（规则、口径核对、判定条件），2ac6291d |
| `scripts/lib/refill-shadow.mjs` | 纯计算：信号（逐行对应 `r2common.Signals`）、档位读取、回补、目标权重、月收益与成本、回补段、判定状态、冻结检查 |
| `scripts/refill-shadow-record.mjs` | 取 Yahoo `^GSPC` / SPY / DBMF / KMLM / BIL，读 `public/data/macro-posture.json` 的前推档位，写 `public/data/refill-shadow/l086.json`；退出码 0 / 1 / 2 |
| `scripts/refill-shadow.test.mjs` | 8 个测试（`npm run test:scripts` 的 `scripts/*.test.mjs` 会收集到）：49 个 L-074 信号月复现、2000 起算与全历史逐位相同、2020 年回放的回补段与 L-078 相同、成本与换手、等档位、增量 = 一次算完、改写检出、两部分判定 |
| `.github/workflows/refill-shadow.yml` | 每月 1–15 日 UTC 23:45、2–16 日 UTC 14:00；并发组 `market-data-publish`（排在宏观快照月末定档之后）；只在 main 上运行 |
| `public/data/refill-shadow/l086.json` | 初始文件：元数据 + 起点前读数 2026-06 至 2026-10（都没有回补信号），`months` 为空。2026-11 起点读数要等 11-30 收盘和 12 月初的月末正式定档，第一次工作流运行时写入 |
| `src/features/strategy-lab/RefillShadowRecord.tsx` + `.test.tsx` | 页面组件：读 `refill-shadow/l086.json`（`loadDataJson`），显示最新月末读数、下月目标权重、两部分判定进度、逐月收益表（含累计与回撤）和回补段；404 按空记录，其他失败显示「影子记录暂时取不到」 |

## 2. `src/pages/VerifiedStrategies.tsx`

### 2.1 import（与其他 strategy-lab 组件放一起）

```tsx
import RefillShadowRecord from '../features/strategy-lab/RefillShadowRecord'
```

### 2.2 `VERIFIED` 里 `id: 'refill'` 一项，替换 `adviceTag`、`advice`、`shadow` 三个字段

```tsx
    adviceTag: '影子记录中',
    advice: '本页最值得跟踪的一项，2026-12 起已建前推影子记录（L-086），用 DBMF / KMLM 的实际收益代替模拟的管理期货。现在不改仓位，综合策略照旧；管理期货部分 2029-11 满 36 个月时判定，回补部分要等新的谷底触发满 3 段。',
    shadow: '2026-12 起每月初结算上个月：股票比例用上月末宏观攻守实际公布的档位，回补信号按研究原规则读标普日收盘，股票与持有用 SPY、管理期货用 DBMF / KMLM 各半、现金用 BIL，对比 R2、现行、现行 + 管理期货（不回补）与持有 SPY。判定事先写定（L-086 SPEC）：管理期货部分满 36 个月（2026-12 至 2029-11）时，「现行 + 管理期货」年化高于现行、回撤不深超过 1 个百分点、夏普不低于现行才算前推确认；回补部分满 3 段才判，任何一段 R2 比不回补少赚 5% 以上立即判不成立，不满 3 段最迟 2036-11-30 描述一次。2027-12、2028-12 只描述不判定。期内很可能一次回补都不触发，那时只能检验管理期货部分。',
```

一览表与建议里的标签颜色仍用 `x.id === 'refill' ? 'go'`，不用改。

### 2.3 组件放在「3 建议」里、影子记录那一段之后

在 `data-testid="verified-advice"` 的 `<div className="vf-advice">` 里，把

```tsx
            <p className="ss-p"><strong>影子记录：</strong>{item.shadow}</p>
            <p className="vf-muted">现行仓位仍只按宏观攻守的档位定，股票部分仍买宽基。</p>
```

改为

```tsx
            <p className="ss-p"><strong>影子记录：</strong>{item.shadow}</p>
            {item.id === 'refill' && <RefillShadowRecord />}
            <p className="vf-muted">现行仓位仍只按宏观攻守的档位定，股票部分仍买宽基。</p>
```

这样不用展开「完整研究」就能看到影子记录。组件用 `<h3>`，不影响 `VerifiedStrategies.test.tsx` 里「前 4 个 h2」的顺序断言；那个测试把 fetch 设为离线，组件会显示「影子记录暂时取不到」，不影响其他断言。

## 3. `src/features/strategy-lab/monitor/records.ts`

### 3.1 来源

```ts
export type SourceKey = 'macro' | 'vt3' | 'defensive' | 'sector' | 'style' | 'late' | 'etf' | 'crypto' | 'erp' | 'gsrSilver' | 'refill'
```

`SOURCES` 末尾加：

```ts
  refill: { path: 'data/refill-shadow/l086.json', kind: 'json' },
```

### 3.2 新条目（放在 `gsrSilver` 定义之后）

```ts
const REFILL_START = '2026-12'
const REFILL_MF_MONTHS = 36
const REFILL_SEGMENTS = 3
const REFILL_VERDICT: Record<string, string> = { accumulating: '积累中', confirmed: '前推确认', rejected: '前推不成立' }
const refill: MonitorRecord = {
  id: 'refill-l086',
  name: '谷底回补 + 管理期货补位前推影子记录',
  ledger: 'L-086',
  verdict: { kind: 'pending', text: 'L-078「谷底回补 + 管理期货补位」判「历史未证伪」（1987–2026 年化 12.40%、回撤 −20.55%，现行 10.26% / −20.06%）；美国历史都已看过，是否成立看 2026-12 起的前推。不改综合策略仓位规则。' },
  market: '美股',
  start: '2026-12 起，每月一行（2026-11 月末为起点读数，不计收益）',
  cadence: '每月初读上月末回补信号与实际公布的 v2.2 档位，结算上月 R2、现行、现行 + 管理期货与持有 SPY 的月收益；只追加',
  sources: ['refill'],
  reviews: [
    { date: '2027-12', label: '满 12 个月：只描述，不判定' },
    { date: '2028-12', label: '满 24 个月：只描述，不判定' },
    { date: '2029-12', label: '管理期货部分满 36 个月（2026-12 至 2029-11）判定' },
    { date: '2036-11-30', label: '回补不满 3 段时最迟描述一次（不判定）' },
  ],
  rules: [
    { text: '管理期货部分：2026-12 至 2029-11 共 36 个月，「现行 + 管理期货（不回补）」年化 > 现行、最大回撤不比现行深超过 1 个百分点、夏普 ≥ 现行 → 前推确认；任何一条不满足 → 前推不成立。', source: 'L-086 SPEC 第 4.1 节' },
    { text: '回补部分：前推结束满 3 段回补时判定，3 段里「回补 + 管理期货」对「现行 + 管理期货」的财富比乘积 > 1、至少 2 段 > 1，且「回补 + 管理期货」回撤不比现行深超过 3 个百分点 → 前推确认；否则不成立。任何一段结束时财富比 < 0.95 立即判不成立。', source: 'L-086 SPEC 第 4.2 节' },
    { text: '前推期内不改信号、门槛、窗口、资产与成本；已写入的读数与月度收益只追加。', source: 'L-086 SPEC 第 3、4.3 节' },
  ],
  expected: { text: 'L-078 的 16 段回补分布在 1975–2026 年（约每 3.2 年一段），满 3 段大约要 10 年；36 个月内很可能一次回补都不触发，那时只能检验管理期货部分。', source: 'L-086 SPEC 第 4.2 节' },
  evaluate(loaded, now) {
    const fail = failed(loaded, ['refill'])
    if (fail) return fail
    const d = obj(loaded.refill?.data)
    const readings = arr(d?.readings).map(obj).filter((r): r is Obj => !!r && r.phase !== 'pre')
    const months = arr(d?.months).map(obj).filter((r): r is Obj => !!r)
    const summary = obj(d?.summary)
    const mf = obj(summary?.mf)
    const refillPart = obj(summary?.refill)
    const last = readings.at(-1)
    const next = obj(last?.next)
    const r2 = obj(next?.R2)
    const checks: Check[] = [
      { label: '月末读数', ...readingStatus({ observed: str(last?.lastDay) ?? null, threshold: FRESHNESS.monthly, now, notBefore: '2026-12-10' }) },
    ]
    const mfMonths = num(mf?.months) ?? 0
    const segments = num(refillPart?.complete) ?? 0
    const stats = obj(summary?.stats)
    const cum = (id: string): number | null => num(obj(stats?.[id])?.cum)
    return combine(checks, {
      accumulated: months.length
        ? `${months.length} 个前推收益月；累计 回补 + 管理期货 ${signedPct(cum('R2'))}、现行 ${signedPct(cum('B'))}、现行 + 管理期货 ${signedPct(cum('E1'))}、SPY ${signedPct(cum('H'))}`
        : '尚无前推收益月',
      latest: last
        ? `${str(last.m)} 月末：档位 ${TIER_LABEL[str(last.tier) ?? ''] ?? '—'}，回补信号${last.S ? '成立' : '未成立'}，${last.T ? '站在' : '低于'}十个月均线；${str(next?.t) ?? '—'} ${next?.refill ? '回补' : '不回补'}，股票 ${pct(num(r2?.eq))}、管理期货 ${pct(num(r2?.mf))}`
        : `尚无起点读数（2026-11 月末读数在 2026-12 初写入，${REFILL_START} 起每月一行）`,
      gauges: [
        {
          label: '管理期货部分：满 36 个月判定',
          value: `${mfMonths} 个月（${REFILL_VERDICT[str(mf?.verdict) ?? 'accumulating'] ?? '—'}）`,
          target: `${REFILL_MF_MONTHS} 个月（2029-11）`,
          distance: mfMonths >= REFILL_MF_MONTHS ? '已满足，可以判定' : `还差 ${REFILL_MF_MONTHS - mfMonths} 个月`,
          progress: Math.min(1, mfMonths / REFILL_MF_MONTHS),
        },
        {
          label: '回补部分：满 3 段判定',
          value: `${segments} 段（${REFILL_VERDICT[str(refillPart?.verdict) ?? 'accumulating'] ?? '—'}）`,
          target: `≥ ${REFILL_SEGMENTS} 段`,
          distance: segments >= REFILL_SEGMENTS ? '已满足，可以判定' : `还差 ${REFILL_SEGMENTS - segments} 段`,
          progress: Math.min(1, segments / REFILL_SEGMENTS),
        },
      ],
    })
  },
}
```

### 3.3 `MONITOR_RECORDS` 加在 `gsrSilver` 之后

```ts
export const MONITOR_RECORDS: MonitorRecord[] = [
  macro, vt3, defensive, sector, style, late, etf, crypto, erp, gsrSilver, refill, factorCn, factorHk, factorUs,
]
```

`StrategyMonitor.test.tsx` 断言「通过检验」恰好 3 条（defensive-tilt、sector-rotation、style-rotation），新条目用 `pending`，不受影响；文案里不能出现 R2、E1 这类代号（「读者文案」测试），上面已用中文名。它用仓库里的真实 `public/data/refill-shadow/l086.json`，`NOW` 为 2026-11-28，早于 `notBefore`，状态为「待出现」。若 `docs/research/MONITOR-INVENTORY-2026-11-28.md` 要求逐条出处，补一行：L-086 → `docs/research/refill-shadow-2026-11-30/SPEC.md` 第 4 节。

## 4. `docs/research/LEDGER.md`

### 4.1 检验记录表末尾加一行

```
| L-086 | 2026-11-30 | L-078 R2「谷底回补 + 管理期货补位」前推影子记录（用户 2026-11-30 同意建）：收益月 t 用 t−1 月末实际公布的 v2.2 档位（macro-posture.json 前推记录的月末正式定档，不重算历史）；L-074 回补信号按 r2common 原定义读 Yahoo ^GSPC 日收盘；管理期货用 DBMF / KMLM 各半实际月收益代替 AQR 因子，现金 BIL，股票与持有 SPY；对比 R2、现行 B、E1（现行 + 管理期货、不回补）与持有 SPY，成本按 L-078 口径。**不重算历史，建前推记录** | 2ac6291d（`refill-shadow-2026-11-30/SPEC.md`，2026-12 前推开始前写定） | 前推 2026-12 起 Yahoo ^GSPC / SPY / DBMF / KMLM / BIL 月度（B-3 类，未见）；^GSPC 与 L-074 冻结输入同源，2025-01 至 2026-11 共 478 个交易日逐日相同，2015 年起读数逐位相同；JavaScript 信号复现 L-074 49 个信号月 | 0 个确认候选（1 个前推写法，分两部分判定） | **前推中**：管理期货部分 2026-12 至 2029-11 满 36 个月判定（E1 年化 > B、回撤不深超 1 个百分点、夏普 ≥ B → 前推确认，否则不成立），2027-12 / 2028-12 只描述；回补部分满 3 段判定（R2 / E1 财富比乘积 > 1、至少 2 段 > 1、回撤不深超 3 个百分点），任何一段 < 0.95 立即不成立，不满 3 段最迟 2036-11-30 描述。期内很可能一次回补都不触发。起点不在回补段（2026-06 至 10 无信号，2026-11 不可能出现）。不改综合策略与说明书。 |
```

### 4.2 锁箱表 B-3 一行的说明栏追加

```
；L-086 谷底回补 + 管理期货补位月度影子记录 2026-12 起（public/data/refill-shadow/l086.json）
```

（追加在「A 股 ETF 影子运行」之后、「L-039 BTC」之前或句末均可，保持「积累中」。）

另：L-078 一行与 `strategy-optimize-r2-2026-11-30/INTEGRATION.md` 写的「FRED 标普日收盘」不准确——L-074 冻结输入的标普日收盘取自 `data-raw/macro-posture-daily/spx-daily.json`，来源是 Yahoo ^GSPC。LEDGER 只追加的话，可以在 L-086 一行里已写明；是否回头改 L-078 的措辞由 manager 决定。

## 5. `src/data/siteUpdates.ts`（数组顶部加一条）

```ts
  {
    id: 'verified-refill-shadow-2026-11-30',
    date: '2026-11-30',
    title: '通过检验页「谷底回补 + 管理期货」开始前推影子记录',
    description: '2026-12 起每月初自动记一行：上月末宏观攻守实际公布的档位、谷底回补信号四项读数、下月该怎么配，以及用真实基金（SPY、DBMF / KMLM 各半、BIL）算的 R2、现行、现行 + 管理期货与持有 SPY 的月收益和累计。判定条件事先写定：管理期货部分满 36 个月（2029-11）判定，回补部分要等新的谷底触发满 3 段；期内很可能一次回补都不触发。只记录，不改综合策略（L-086）。',
    href: '/invest/verified?tab=refill',
  },
```

## 6. `src/features/strategy-lab/data/strategy-summary.ts`

L-078 条目的 `next` 改为：

```ts
    next: '综合策略不改。已移到「通过检验」页，2026-12 起建前推影子记录（L-086）：DBMF / KMLM 各半代替 AQR 因子，管理期货部分 2029-11 满 36 个月判定，回补部分满 3 段判定（最迟 2036-11-30 描述）。',
```

`verdict` / `verdictText` 不变（仍是「通过（历史）」）。是否给 L-086 单独加一条汇总由 manager 决定；它没有新的历史检验，建议不加，只更新 L-078 的 `next`。

## 7. `src/features/strategy-lab/data/research-map.ts`

不用改（L-086 没有新的历史检验，美国第 8 行已有 L-078）。

## 8. 需要注意

1. **第一笔数据的时间**：2026-11 起点读数要等 11-30 收盘（纽约 17 点后）和宏观快照在 12-01 UTC 22:30 冻结 2026-11 正式档位；本工作流 12-01 UTC 23:45 第一次运行即可写入。第一个收益月 2026-12 在 2027-01 初结算。工作流要合到 main 才会运行（`if: github.ref == 'refs/heads/main'`）。
2. **2026-12 一定不回补**（11 月末 D 与 T 不能同时成立），R2 与 E1 相同；当前读数接近恐慌（11-27 近 6 个月最高波动分位 0.867、回撤 −11.6%），如果 12 月继续下跌，回补信号可能在 2027 年上半年出现。
3. 若某月 `macro-posture.json` 没有冻结上月正式档位，脚本会等到下个月也收完后改用上月最后一次预估（标 `tierStatus: estimate`），不会无限停住。
4. DBMF / KMLM 退市或改名时，脚本要么取数失败退出码 1（工作流失败），要么停在缺数月份不写；都需按 SPEC 第 2 节写 CLARIFY 后手工处理。
