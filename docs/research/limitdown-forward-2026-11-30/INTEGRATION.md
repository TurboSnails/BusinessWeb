# L-087 接入说明（共享文件的改动，由 manager 合并时统一处理）

本分支只改了 L-087 自己的文件和 L-047 卡片组件本身（`src/features/strategy-lab/LiquidityDefenseStudy.tsx`，在卡片末尾挂了 `LimitdownForwardRecord`）。下面这些共享文件**没有改**，合并时按需加入。

## 本分支已有的文件

| 文件 | 作用 |
|---|---|
| `docs/research/limitdown-forward-2026-11-30/SPEC.md` | 预注册（单独提交 `47e52dc8`，在任何前推数据出现之前） |
| `docs/research/limitdown-forward-2026-11-30/check_formula.py`、`check-formula.mjs`、`check-formula.json` | 前推公式对 L-047 LD 的口径核对（只用 2020-08-24 至 2023-10-31 的数据） |
| `scripts/lib/limitdown-forward.mjs` | 纯计算：跌停占比、仓位、逐日账、窗口、判定 |
| `scripts/limitdown-forward-record.mjs` | 抓取与写入；`--probe` 只检查接口 |
| `scripts/limitdown-forward.test.mjs` | node 测试（`npm run test:scripts` 会收集） |
| `.github/workflows/limitdown-forward.yml` | 北京 15:40 / 17:40 / 21:40 与次日 07:30 各跑一次；只在 main 上运行 |
| `public/data/limitdown-forward/l087.json` | 初始文件：只有元数据和空记录 |
| `src/features/strategy-lab/LimitdownForwardRecord.tsx` + `.test.tsx` | 研究中 L-047 卡片里的前推区块 |

## 1. `src/features/strategy-lab/monitor/records.ts`（监控页签登记）

```ts
// SourceKey 加 'limitdown'
export type SourceKey = 'macro' | 'vt3' | 'defensive' | 'sector' | 'style' | 'late' | 'etf' | 'crypto' | 'erp' | 'gsrSilver' | 'limitdown'

// SOURCES 加一行
  limitdown: { path: 'data/limitdown-forward/l087.json', kind: 'json' },

// 新记录（放在 gsrSilver 后面）
const LIMITDOWN_START = '2026-12-01'
const LIMITDOWN_EVENTS = 10
const limitdown: MonitorRecord = {
  id: 'limitdown-l087',
  name: 'A 股跌停潮半仓前推',
  ledger: 'L-087（规则即 L-047 C1）',
  verdict: { kind: 'pending', text: 'L-047 C1「部分成立」：2006–2023 年最大回撤 −71.6% → −58.9%、两半都有效，但时机检验 Holm p 0.141 未过。L-084 按攻守二选一口径挑为 A 股防守型线索，2026-12 起前推确认。不改仓位规则。' },
  market: 'A 股',
  start: '2026-12-01 起，每个 A 股交易日一行',
  cadence: '收盘后用东财全市场快照算跌停占比；≥ 5% 次日收盘降到半仓，持续 20 个交易日；标的沪深 300 全收益；只追加',
  sources: ['limitdown'],
  reviews: [{ date: '2036-11-30', label: '第一次判定未确认也未否定、或不满 10 个窗口时，最迟判定 / 描述一次' }],
  rules: [
    { text: '第 10 个半仓窗口结束时判定：遇到 20% 以上大跌，窗口合计相对满仓为正，最大回撤浅 ≥ 3 个百分点，年化比持有少不超过 1 个百分点，胜过同平均仓位 → 前推确认。', source: 'L-087 SPEC 第 5 节' },
    { text: '窗口合计为负且不胜过同平均仓位；或遇到大跌但回撤没浅 3 个百分点、窗口合计也为负 → 前推不成立。漏记交易日按未触发处理，不补录；已写入内容只追加。', source: 'L-087 SPEC 第 4、5 节' },
  ],
  expected: { text: '2006–2023 年按同一口径约每年 2 个半仓窗口（共 34 个），等到第 10 个窗口大约 3–7 年、中位约 5 年。', source: 'L-087 SPEC 第 5.2、6 节' },
  evaluate(loaded, now) {
    const fail = failed(loaded, ['limitdown'])
    if (fail) return fail
    const d = obj(loaded.limitdown?.data)
    const readings = arr(d?.readings).filter(Array.isArray) as unknown[][]
    const missing = arr(d?.missing)
    const events = arr(d?.events).map(obj).filter((e): e is Obj => !!e)
    const state = obj(d?.state)
    const last = readings.at(-1)
    const lastDate = typeof last?.[0] === 'string' ? last[0] : null
    const checks: Check[] = [
      { label: '逐日读数', ...readingStatus({ observed: lastDate, threshold: FRESHNESS.dailyQuote, now, market: 'cn', notBefore: '2026-12-03' }) },
    ]
    const closed = events.filter(e => e.status === 'closed').length
    const half = (num(state?.exposureNext) ?? 1) < 1 || (num(state?.exposureAfter) ?? 1) < 1
    return combine(checks, {
      accumulated: readings.length ? `${readings.length} 个交易日读数，${events.length} 个半仓窗口（已结束 ${closed}）${missing.length ? `，漏记 ${missing.length} 天` : ''}` : '尚无记录',
      latest: lastDate
        ? `${lastDate}：跌停占比 ${pct(num(last?.[1]), 2)}${last?.[4] ? '，触发' : ''}；${half ? `半仓窗口中（最后触发 ${str(state?.lastTrigger) ?? '—'}）` : '满仓'}`
        : `尚无记录（${LIMITDOWN_START} 起每个交易日一行）`,
      gauges: [{
        label: '判定条件：第 10 个半仓窗口结束',
        value: `${closed} 个`,
        target: `≥ ${LIMITDOWN_EVENTS} 个`,
        distance: closed >= LIMITDOWN_EVENTS ? '已满足，按 SPEC 判定' : `还差 ${LIMITDOWN_EVENTS - closed} 个`,
        progress: Math.min(1, closed / LIMITDOWN_EVENTS),
      }],
      ...(missing.length ? { notes: [`漏记交易日：${missing.join('、')}（按未触发处理）`] } : {}),
    })
  },
}

// 导出列表里加 limitdown（gsrSilver 后面）
  macro, vt3, defensive, sector, style, late, etf, crypto, erp, gsrSilver, limitdown, factorCn, factorHk, factorUs,
```

注意：`StrategyMonitor.test.tsx` 里有按结论计数的断言（如「通过检验 3 条」），加的是 `pending`，不影响这些计数，但如有「记录总数」之类的断言要同步更新。`docs/research/MONITOR-INVENTORY-2026-11-28.md` 如需逐条出处，可补一行指向 SPEC 第 4、5 节。

## 2. `docs/research/LEDGER.md`

研究表末尾加一行：

```
| L-087 | 2026-11-30 | A 股跌停潮半仓前推记录（L-047 C1 原样：全市场跌停占比 ≥ 5% → 次日收盘降到 50%，持续 20 个交易日；标的沪深 300 全收益）。东财全市场快照自算跌停占比，口径与 L-047 的差别写入 SPEC，公式用 2020-08-24 至 2023-10-31 核对一致。用户 2026-11-30 同意；L-084 挑出的 A 股防守型线索。**不重算历史，不改仓位规则** | `limitdown-forward-2026-11-30/SPEC.md`（47e52dc8，2026-12-01 前推开始前写定） | 前推 2026-12-01 起（B-3）；历史部分即 L-047 / L-075 R1（已见） | 第 10 个半仓窗口结束时判定一次（约 5 年），未定的 2036-11-30 再判一次；只追加，被改写退出码 2 | 前推中 |
```

锁箱表 B-3 一行的「前推记录」列表里补上「L-087 A 股跌停潮半仓（public/data/limitdown-forward/l087.json）」。

## 3. `src/data/siteUpdates.ts`

```ts
  {
    id: 'lab-limitdown-forward-2026-11-30',
    date: '2026-11-30',
    title: 'A 股「跌停潮半仓」2026-12-01 起自动前推记录',
    description: '按你的同意，把 L-047 的跌停潮规则原样放到新数据上：每个 A 股交易日收盘后用东财全市场快照算跌停占比（非 ST、有成交、上市满 60 个交易日的股票里收盘跌停的比例），达到 5% 就在次日收盘把 A 股仓位降到一半、持续 20 个交易日，标的沪深 300 全收益。判定写在前推开始之前：第 10 个半仓窗口结束时判一次（历史上约每年 2 个窗口），要求遇到 20% 以上的大跌时回撤至少浅 3 个百分点、半仓窗口合计不亏、年化少不超过 1 个百分点、胜过同平均仓位。不改仓位规则。',
    href: '/invest/strategy-lab?tab=<L-047 所在页签>#lab-limitdown-forward-title',
  },
```

`href` 的页签参数按 `StrategyLab.tsx` 里 L-047 卡片所在的页签填（L-047 卡片 id 是 `lab-liquidity-defense`）。

## 4. `src/features/strategy-lab/data/strategy-summary.ts`

`id: 'L-047'` 一条的 `next` 改为：

```ts
    next: '2026-12-01 起 L-087 自动前推记录（第 10 个半仓窗口结束时判定，约 5 年，最迟 2036-11-30）；2023-11 至 2026-11 的留出数据由 L-047 在锁箱解封后单独读一次，不并入前推。',
```

`verdict` / `verdictText` 不变（仍是「部分成立」）。

## 5. `src/features/strategy-lab/data/research-map.ts`

第 89 行附近：

```ts
      { s: 'partial', text: '跌停潮防守（L-047 部分成立，L-087 前推中）' },
```

## 6. 不需要改的

- `src/pages/StrategyLab.tsx`：前推区块挂在 L-047 卡片组件里，不需要新注册。
- `scripts/data-freshness-check.mjs`：工作流自动发现。记录脚本抓取失败、新记下漏记日（退出码 1）或冻结内容被改写（退出码 2）时，工作流都以失败结束，会被巡检列出。

## 7. 合并后要留意

- 工作流只在 main 上运行。合并时间早于 2026-12-01 北京 15:40 最好，第一天的快照只能在 12-01 收盘后到 12-02 开盘前取到。错过的交易日会记为漏记，按未触发处理。
- 2026-11-30 用 `--probe` 确认过：东财 `push2delay` 全市场快照 5,931 行、字段齐全、快照日期能识别；`push2.eastmoney.com` 这次返回 302，脚本先用 `push2delay` 再试 `push2`。
- `push2ex` 跌停池和中证官网只作旁证 / 标的收盘。中证接口失败时逐日账会停在缺口前，跌停读数照常记录。
