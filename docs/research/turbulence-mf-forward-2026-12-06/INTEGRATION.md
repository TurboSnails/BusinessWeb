# L-138 接入说明（manager 合并用）

预注册 `SPEC.md` 已单独提交（**d41cd3559**，`research(L-138): …前推预注册冻结（尚无前推数据）`），同一提交里有 `check_formula.py`、`check-formula.mjs`、`overlap.py` / `overlap.json`、`fetch_inputs.py`、`inputs/`（月末复权收盘 + MANIFEST）和前推库 `scripts/lib/turbulence-mf-forward.mjs`。之后另一提交加了记录脚本、测试、工作流、初始数据、页面组件与 `check-formula.json`。按任务书**没有改**共享文件：`records.ts`、`StrategyLab.data.ts`、`StrategyLab.tsx`、`strategy-summary.ts`、`research-map.ts`、`siteUpdates.ts`、`LEDGER.md`、`dataset-specs/forward.mjs`、`docs/data-maintenance.md`。下面是要加的全文。

> **合并顺序要求**：`scripts/turbulence-mf-forward-record.mjs` 每次运行都调用 `writeDatasetFile`（内容不变时不写盘，但仍先按规则加外壳），没有外壳规则会直接抛错。工作流 12 月 1–15 日的排程也会跑，所以**第 4 节的外壳规则必须和工作流同一次合并**。

## 1. 本次已经加的

| 位置 | 内容 |
|---|---|
| `docs/research/turbulence-mf-forward-2026-12-06/SPEC.md` | 预注册（规则、两处口径替换与历史差异、记录、防守型判定、预期分布），d41cd3559 |
| `overlap.py` → `overlap.json` | 冻结前的口径核对与滚动回放（只存汇总，不存 AQR 序列） |
| `check_formula.py` + `check-formula.mjs` → `check-formula.json` | Python（只读 import L-132 common / L-077 modules）对 JS 前推库逐期核对，`ok: true` |
| `fetch_inputs.py`、`inputs/` | Yahoo 月末复权收盘（9 只板块 ETF、SPY、BIL、DBMF、KMLM，至 2026-11），SHA 见 MANIFEST |
| `scripts/lib/turbulence-mf-forward.mjs` | 纯计算：马氏距离湍流、扩张分位信号、目标权重、月收益与成本、判定（D1–D3、Bs）、冻结检查 |
| `scripts/turbulence-mf-forward-record.mjs` | 取 Yahoo 13 个品种、读 macro-posture 前推档位，写 `public/data/turbulence-mf-forward/l138.json`；`--probe` 只查接口；退出码 0 / 1 / 2 |
| `scripts/turbulence-mf-forward.test.mjs` | 8 个测试（`npm run test:scripts` 收集）：线性代数与分位、ETF 湍流亮灯月与 overlap.json 逐月相同、目标权重、历史回放的成本与换手、等档位、增量 = 一次算完、改写检出、判定四种结局、初始文件为空 |
| `.github/workflows/turbulence-mf-forward.yml` | 每月 1–15 日 UTC 23:45（北京次日 07:45）、2–16 日 UTC 14:00（北京 22:00）；并发组 `market-data-publish`；只在 main；`scripts/git-push-retry.sh` 提交 |
| `public/data/turbulence-mf-forward/l138.json` | 初始文件：外壳 + 元数据，`readings` / `months` 为空，没有任何前推读数 |
| `src/features/strategy-lab/TurbulenceMfForwardRecord.tsx` + `.test.tsx` | 页面组件：最新湍流读数与门槛、下月目标、判定进度（含首判 / 终判三条读数）、逐月收益表 |
| `src/features/strategy-lab/VolDefenseFrontierStudy.tsx` | 只改这张卡片：末尾挂 `<TurbulenceMfForwardRecord />`，「保留」里板块 ETF 一条改为引用前推记录的核对数字 |

## 2. `src/features/strategy-lab/monitor/records.ts`

### 2.1 来源

`SourceKey` 末尾加 `| 'turbMf'`；`SOURCES` 加一行：

```ts
  turbMf: { path: 'data/turbulence-mf-forward/l138.json', kind: 'json' },
```

### 2.2 记录对象（放在 `refill` 之后）

```ts
const TURB_MF_FIRST = 36
const TURB_MF_FINAL = 60
const TURB_MF_VERDICT: Record<string, string> = {
  accumulating: '积累中', uncertain: '不确定（继续到 60 个月）', confirmed: '前推确认', rejected: '前推不成立', partial: '前推部分成立',
}
const turbMf: MonitorRecord = {
  id: 'turb-mf-l138',
  name: '现行 + 湍流减半放管理期货前推',
  ledger: 'L-138（规则即 L-132 探索格 X4）',
  verdict: { kind: 'pending', text: 'L-132 探索格 X4（看过 C2 结果后提出，只是线索）：1987-01 至 2026-05 年化 11.21%、回撤 −14.86%，同窗口现行 10.26% / −20.06%；回撤改善一半来自 1987 年 9 月一次亮灯。2027-01 起用板块 ETF 湍流与 DBMF / KMLM 前推。不改综合策略。' },
  market: '美股',
  start: '2027-01 起，每月一行（2026-12 月末为起点读数，不计收益）',
  cadence: '每月初读上月末 9 只 SPDR 板块 ETF 的湍流读数与实际公布的 v2.2 档位，结算上月 X4、现行、减半放现金与持有 SPY 的月收益；只追加',
  sources: ['turbMf'],
  reviews: [
    { date: '2027-12', label: '满 12 个月：只描述，不判定' },
    { date: '2028-12', label: '满 24 个月：只描述，不判定' },
    { date: '2030-01', label: '满 36 个月（2027-01 至 2029-12）第一次判定' },
    { date: '2032-01', label: '第一次「不确定」时满 60 个月（至 2031-12）最后一次判定' },
  ],
  rules: [
    { text: '防守型：最大回撤比现行浅 ≥ 3 个百分点、年化不低于现行 − 0.5 个百分点、年化胜过同平均比例恒定缩小的现行，三条全过 → 前推确认。', source: 'L-138 SPEC 第 5.3、5.4 节' },
    { text: '回撤比现行深，或年化比现行低超过 1 个百分点 → 前推不成立；其余第一次判为不确定，60 个月仍不满足确认或不成立 → 前推部分成立。', source: 'L-138 SPEC 第 5.4 节' },
    { text: '前推期内不改信号、门槛、窗口、资产与成本；已写入的读数与月度收益只追加。', source: 'L-138 SPEC 第 1、4 节' },
  ],
  expected: { text: '历史滚动回放（L-132 原口径）满 36 个月：确认 44.5%、不确定 41.6%、不成立 13.9%（1999 年起 38% / 41% / 21%）；两次判定合起来确认约 57%。不确定几乎都卡在回撤一条：没遇到较深回撤时防守优势显不出来。', source: 'L-138 SPEC 第 6 节' },
  evaluate(loaded, now) {
    const fail = failed(loaded, ['turbMf'])
    if (fail) return fail
    const d = obj(loaded.turbMf?.data)
    const readings = arr(d?.readings).map(obj).filter((r): r is Obj => !!r)
    const months = arr(d?.months).map(obj).filter((r): r is Obj => !!r)
    const summary = obj(d?.summary)
    const judgement = obj(summary?.judgement)
    const last = readings.at(-1)
    const next = obj(last?.next)
    const x4 = obj(next?.X4)
    const checks: Check[] = [
      { label: '月末读数', ...readingStatus({ observed: str(last?.lastDay) ?? null, threshold: FRESHNESS.monthly, now, notBefore: '2027-01-10' }) },
    ]
    const stats = obj(summary?.stats)
    const cum = (id: string): number | null => num(obj(stats?.[id])?.cum)
    const n = months.length
    return combine(checks, {
      accumulated: n
        ? `${n} 个前推收益月（湍流 ${num(summary?.turbulentMonths) ?? 0} 个）；累计 X4 ${signedPct(cum('X4'))}、现行 ${signedPct(cum('B'))}、减半放现金 ${signedPct(cum('C2'))}、SPY ${signedPct(cum('H'))}`
        : '尚无前推收益月',
      latest: last
        ? `${str(last.m)} 月末：湍流读数 ${num(last.d)?.toFixed(2) ?? '—'}（门槛 ${num(last.threshold)?.toFixed(2) ?? '—'}）${last.turbulent ? '湍流' : '不湍流'}，档位 ${TIER_LABEL[str(last.tier) ?? ''] ?? '—'}；${str(next?.t) ?? '—'} SPY ${pct(num(x4?.eq))}、管理期货 ${pct(num(x4?.mf))}、现金 ${pct(num(x4?.cash))}`
        : '尚无起点读数（2026-12 月末读数在 2027-01 初写入，2027-01 起每月一行）',
      gauges: [{
        label: '满 36 个月第一次判定（不确定则 60 个月）',
        value: `${n} 个月（${TURB_MF_VERDICT[str(judgement?.verdict) ?? 'accumulating'] ?? '—'}）`,
        target: `${TURB_MF_FIRST} 个月（2029-12；终判 ${TURB_MF_FINAL} 个月 2031-12）`,
        distance: n >= TURB_MF_FIRST ? '已满足，可以判定' : `还差 ${TURB_MF_FIRST - n} 个月`,
        progress: Math.min(1, n / TURB_MF_FIRST),
      }],
    })
  },
}
```

`MONITOR_RECORDS` 里 `refill` 之后加 `turbMf`。

## 3. `docs/research/LEDGER.md`

### 3.1 B-3 行末尾（「各前推 / 影子记录的到期判定见 L-107」之前）加

```
；L-138 现行 + 湍流减半放管理期货月度前推 2027-01 起（public/data/turbulence-mf-forward/l138.json，2026-12 月末起点读数；36 个月至 2029-12 第一次判，不确定则 60 个月至 2031-12）
```

### 3.2 新行（放在 L-137 之后）

```
| L-138 | 2026-12-06 | L-132 探索格 X4 前推记录（用户 2026-12-06「把那三条探索建成前推记录」）：现行 v2.2（不借钱）+ 金融湍流（9 只 SPDR 板块 ETF 月收益对过去 120 个月的马氏距离 ≥ 扩张 80% 分位）时下月股票减半，减下来的放管理期货（DBMF / KMLM 各半），现金 BIL，股票 SPY；对照现行 B（SPY w、BIL 1 − w），另报 C2（减半放现金）与持有 SPY；成本 0.05% × 换手。口径替换两处：湍流 KF 11 板块 → 9 只板块 ETF（2018-12 起有信号，扩张分位从 2009-01 的读数累计）；管理期货 AQR 模拟 → DBMF / KMLM。**不重算历史，建前推记录** | d41cd3559（`turbulence-mf-forward-2026-12-06/SPEC.md` + 核对脚本 + 输入清单 + 前推库，起点读数 2026-12-31 之前写定） | 前推 2027-01 起 Yahoo 板块 ETF / SPY / DBMF / KMLM / BIL 月度（B-3 类，未见）；重叠期核对：湍流信号 2018-12 至 2026-09 共 94 个月同向 81 个（d 相关 0.76），只换信号 2021-01 至 2026-05 X4 年化 12.31% → 10.85%；管理期货 2021-01 至 2026-05 月收益相关 0.68（年化 5.85% 对 7.61%），只换管理期货 12.31% → 13.93%；全换前推口径 X4 13.15% / −6.16% 对现行 12.58% / −13.43%（原口径 12.31% / −6.06% 对 11.59% / −14.56%）；JS 前推库逐期复现 L-132 X4（年化 / 回撤差 0）与 Python 湍流、信号、净值、滚动判定 | 0 个确认候选（1 个前推写法；不占规则 7 预算） | **前推中**（防守型）：满 36 个月（2027-01 至 2029-12）判一次，D1 回撤比现行浅 ≥ 3、D2 年化 ≥ 现行 − 0.5、D3 胜过同平均比例缩小的现行 → 前推确认；回撤比现行深或年化少 1 个百分点以上 → 前推不成立；其余不确定，60 个月（至 2031-12）再判，仍不满足 → 前推部分成立。历史滚动回放 36 个月确认 44.5% / 不确定 41.6% / 不成立 13.9%（1999 年起 38% / 41% / 21%），两次判定合起来确认约 57%。起点前 ETF 版 2026-10、11 湍流。不改综合策略与说明书，不进综合策略。 |
```

## 4. `scripts/lib/dataset-specs/forward.mjs`（外壳规则）与 `scripts/dataset-specs-forward.test.mjs`

### 4.1 规则（放在 `refillSpec` 之后）

```js
// L-138：每月初记上月末湍流读数（面板「月末读数」按 45 天判滞后）
const turbMfSpec = ledgerSpec({
  ...monthly,
  units: { 'readings[].d': '马氏距离平方 / 9（金融湍流读数）', 'readings[].threshold': '同上（截至当月全部读数的 80% 分位）', 'months[]': '收益均为小数（ratio）' },
  asOf: b => maxIsoDate(rowsOf(b?.readings).map(r => r?.lastDay)),
  source: b => [src('yahoo-chart', YAHOO, fetched(b)), src('macro-posture', 'data/macro-posture.json')],
})
```

`exact` 里 `'refill-shadow/l086.json': refillSpec,` 之后加：

```js
  'turbulence-mf-forward/l138.json': turbMfSpec,
```

（初始文件 `public/data/turbulence-mf-forward/l138.json` 已按这条规则的字段手工加了外壳：asOf 2026-12-06 = `notStartedAsOf`（起点 2027-01 前一天 2026-12-31 晚于生成日，取生成日）。接入后第一次运行，内容只有 generatedAt 变化时不改文件。）

### 4.2 测试（`LEDGERS` 里 `refill-shadow/l086.json` 之后）

import 区加 `import * as turbMf from './lib/turbulence-mf-forward.mjs'`，然后：

```js
  'turbulence-mf-forward/l138.json': {
    frequency: 'monthly', calendar: 'days', lag: 45, frozen: ['readings', 'months'], lib: turbMf,
    rebuild: previous => turbMf.buildRecord({
      previous,
      closes: { spy: new Map(), dbmf: new Map(), kmlm: new Map(), bil: new Map(), ...Object.fromEntries(turbMf.SECTORS.map(s => [s, new Map()])) },
      liveRows: [], generatedAt: GEN,
    }),
  },
```

## 5. `src/data/siteUpdates.ts`（放在最前）

```ts
  {
    id: 'lab-turbulence-mf-forward-2026-12-06',
    date: '2026-12-06',
    title: '「湍流减半、减下来的放管理期货」2027-01 起自动前推记录',
    description: '按你的要求，把波动与防守资产前沿复查里的探索格 X4 建成前推记录：每月底看 9 只 SPDR 板块 ETF 的走势相对过去 10 年是否异常（金融湍流），异常就把现行宏观攻守的股票砍一半，砍下来的放管理期货基金（DBMF / KMLM 各半），现金用 BIL；对照现行，另报持有 SPY。历史上用的行业数据和模拟管理期货月末拿不到，换成了可交易的 ETF，重叠期两种湍流信号 94 个月里 81 个月同向。判定写在开始之前：满 36 个月（2029-12）看回撤是否比现行浅 3 个百分点以上、年化不少于 0.5 个百分点，不确定就记到 60 个月。只记录，不进综合策略（L-138）。',
    href: '/invest/strategy-lab?tab=vol#lab-vol-defense-frontier',
  },
```

（`href` 的 tab 与锚点按 L-132 的 `LAB_STUDIES` 条目：`tab: 'vol'`、`id: 'lab-vol-defense-frontier'`；若 L-132 合并时 tab 有变，跟着改。）

## 6. `src/features/strategy-lab/data/strategy-summary.ts`：L-132 条目的 `next` 改为

```ts
    next: '综合策略不改。X4（湍流减半、减下来的放管理期货）已建前推记录 L-138：2027-01 起用板块 ETF 湍流与 DBMF / KMLM 前推，2029-12 满 36 个月第一次判，不确定则 2031-12 再判；C1、C2 不建前推。条件波动目标、下行波动等冷却期改法 2027-02-23 后可预注册。',
```

## 7. `docs/data-maintenance.md`

「部署预算」表里「其余约 25 个（宏观、公司行情、财报、息差、前推记录、美股扫描等）」那一行不用改数（L-138 每月只在 1–3 日有一次提交）。在前推记录相关说明处（或该表下方）加一行：

```
- `turbulence-mf-forward`（`data(turbulence-mf-forward)`，L-138）：每月 1–15 日 UTC 23:45、2–16 日 UTC 14:00；只在上月收完且上月末正式定档后写一次（通常每月 1 次提交），其余运行没有变化不提交。
```

## 8. research-map.ts / StrategyLab.data.ts / StrategyLab.tsx

不用改：页面组件挂在 L-132 卡片（`VolDefenseFrontierStudy.tsx`）末尾，不新增研究卡片。

## 9. 自检（2026-12-06）

- `node --test scripts/turbulence-mf-forward.test.mjs`：8 / 8 通过。
- `npx vitest run src/features/strategy-lab/TurbulenceMfForwardRecord.test.tsx src/features/strategy-lab/VolDefenseFrontierStudy.test.tsx`：7 / 7 通过。
- `node scripts/turbulence-mf-forward-record.mjs --probe`：13 个品种可取（板块 ETF 7,031 行、SPY 7,046 行、DBMF 1,906、KMLM 1,509、BIL 4,912，至 2026-12-04），macro-posture 正式定档 2026-11。
- `check_formula.py`：`ok: true`（见 `check-formula.json`）。
- `npm run typecheck`、`npm run lint`：见提交说明。

## 10. 未完成 / 要知道的

- **外壳规则必须和工作流同一次合并**（见开头）。
- 判定时点约 2030-01 初（36 个月）与 2032-01 初（60 个月），比任务书「满 36 个月」写法一致；收益月从 2027-01 起算。
- 重叠期只有 2019–2026 年，ETF 湍流信号在近年比 KF 版少赚约 0.6–1.5 个百分点，实盘管理期货比 AQR 模拟多赚，两者抵消后对现行的增量与原口径接近；这只是 5–6 年、两段湍流期的证据。
