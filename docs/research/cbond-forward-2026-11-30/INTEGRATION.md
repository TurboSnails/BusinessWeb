# L-093 前推记录接入说明（共享文件的改动，由 manager 合并时统一处理）

本分支只改了前推记录自己的文件和 L-093 卡片组件本身（`src/features/strategy-lab/CbondDoubleLowStudy.tsx`，在卡片末尾加了一段说明并挂上 `CbondForwardRecord`）。下面这些共享文件**没有改**，合并时按需加入。

## 本分支已有的文件

| 文件 | 作用 |
|---|---|
| `docs/research/cbond-forward-2026-11-30/SPEC.md` | 预注册（单独提交 `366f93d3`，在任何前推数据之前） |
| `docs/research/cbond-forward-2026-11-30/check_formula.py`、`check-formula.mjs`、`check-formula.json` | 前推公式对 L-093 C1 的复现核对（只用 L-093 已用过的 2018-01-02 至 2026-11-27 数据）+ 前推资格口径的历史近似 + 判定规则的滚动回放 |
| `scripts/lib/cbond-forward.mjs` | 纯计算：资格、双低排序、票息、逐日账（含不能卖出的信用事件仓位）、指标、判定、冻结检查、记录维护 |
| `scripts/cbond-forward-record.mjs` | 抓取与写入；`--probe` 只检查接口；`--dump-list <file>` 导出转债清单（口径核对用） |
| `scripts/cbond-forward.test.mjs` | node 测试 14 个（`npm run test:scripts` 会收集） |
| `.github/workflows/cbond-forward.yml` | 北京 16:10 / 18:40 / 22:10 与次日 08:30 / 13:30（工作日）各跑一次；并发组 `market-data-publish`；提交用 `scripts/git-push-retry.sh`；只在 main 上运行 |
| `public/data/cbond-forward/l093.json` | 初始文件：只有元数据和空记录 |
| `src/features/strategy-lab/CbondForwardRecord.tsx` + `.test.tsx` | L-093 卡片里的前推区块（最新名单 / 当前持仓、逐期收益、判定读数） |

核对结果（`check-formula.json`）：给定 L-093 的资格，前推排序重排 107 个月名单 0 个月不一致；票息 1,969 笔 0 处不一致；日净值最大绝对差 6.7×10⁻¹⁵（年化 12.3972%、回撤 −22.5253%、夏普 0.7359，与 L-093 相同）。换成前推资格口径（只用排序日已公告的日期）的历史近似：14 个月名单有差别、平均重合 99.3%，C1 12.34% / −21.46% / 0.733。

## 1. `src/features/strategy-lab/monitor/records.ts`（监控页签登记）

```ts
// SourceKey 加 'cbond'
export type SourceKey = 'macro' | 'vt3' | 'defensive' | 'sector' | 'style' | 'late' | 'etf' | 'crypto' | 'erp' | 'gsrSilver' | 'refill' | 'limitdown' | 'cbond'

// SOURCES 加一行
  cbond: { path: 'data/cbond-forward/l093.json', kind: 'json' },

// 新记录（放在 limitdown 后面）
const CBOND_FIRST_RANK = '2026-11-30'
const CBOND_DECISION_MONTHS = 36
const cbond: MonitorRecord = {
  id: 'cbond-l093',
  name: '可转债双低轮动前推',
  ledger: 'L-093 前推（规则即 L-093 C1）',
  verdict: { kind: 'pending', text: 'L-093 C1「部分成立（历史）」：2018–2026 年化 12.40% 对中证转债 4.78%，最大回撤 −22.53% 对 −21.85%，夏普 0.74 对 0.28；只差 R1（前半段回撤深 8.4 个百分点）。双低在 2018–2021 年流行，历史不是样本外，2026-11-30 起前推确认。不改仓位规则。' },
  market: 'A 股可转债',
  start: '2026-11-30 起，每月最后一个交易日写一份名单，每个交易日记账',
  cadence: '月末收盘后用东财数据中心当天转债价格与溢价率排序，「价格 + 溢价率」最低 20 只，须在下一交易日 15:00 成交前写入；之后逐日记持仓与中证转债收盘；只追加',
  sources: ['cbond'],
  reviews: [
    { date: '2029-12-03', label: '满 36 个月第一次判定（起点月 + 36 个月之后的第一个交易日）' },
    { date: '2031-12-01', label: '第一次「不确定」时，满 60 个月最后一次判定' },
  ],
  rules: [
    { text: '年化至少比中证转债多 2 个百分点、最大回撤不深 3 个百分点以上、夏普不低于指数，三条都过 → 前推确认；没跑赢指数，或多赚不到 2 个百分点且夏普也更低 → 前推不成立；其余第一次判「不确定」，满 60 个月仍不满足的记「前推部分成立」。', source: 'L-093 前推 SPEC 第 5 节' },
    { text: '名单须在成交日北京 15:00 前写入，过时限记漏记、这个月不调仓、不补录；漏记超过月数 1/6 只描述不判定；已写入内容只追加。', source: 'L-093 前推 SPEC 第 4、5 节' },
  ],
  expected: { text: '历史回放（样本内）：从每个月末起算满 36 个月，71 次里「前推确认」8 次、「不确定」62 次（63 个窗口回撤比指数深 3 个百分点以上）、「前推不成立」1 次；最可能的结局是「前推部分成立」。', source: 'L-093 前推 SPEC 第 6 节' },
  evaluate(loaded, now) {
    const fail = failed(loaded, ['cbond'])
    if (fail) return fail
    const d = obj(loaded.cbond?.data)
    const rankings = arr(d?.rankings).map(obj).filter((e): e is Obj => !!e)
    const missed = arr(d?.missedRankings)
    const prices = arr(d?.prices).filter(Array.isArray) as unknown[][]
    const summary = obj(d?.summary)
    const current = obj(d?.current)
    const lastRank = str(rankings.at(-1)?.rankDate) ?? null
    const lastPrice = typeof prices.at(-1)?.[0] === 'string' ? prices.at(-1)![0] as string : null
    const checks: Check[] = [
      { label: '月末名单', ...readingStatus({ observed: lastRank, threshold: FRESHNESS.monthly, now, notBefore: '2026-12-02' }) },
      { label: '逐日记账', ...readingStatus({ observed: lastPrice, threshold: FRESHNESS.dailyQuote, now, market: 'cn', notBefore: '2026-12-03' }) },
    ]
    const months = num(summary?.months) ?? 0
    const s = obj(summary?.strategy), h = obj(summary?.hold)
    return combine(checks, {
      accumulated: rankings.length ? `${rankings.length} 份名单、${prices.length} 个交易日记账${missed.length ? `，漏记 ${missed.length} 个月` : ''}` : '尚无记录',
      latest: summary
        ? `${str(summary.from)} 至 ${str(summary.through)}：双低 ${pct(num(s?.total), 2)}、中证转债 ${pct(num(h?.total), 2)}；回撤 ${pct(num(s?.maxDrawdown), 2)} 对 ${pct(num(h?.maxDrawdown), 2)}${current ? `；O1 ${current.O1 ? '✓' : '✗'} O2 ${current.O2 ? '✓' : '✗'} O3 ${current.O3 ? '✓' : '✗'}（未到判定时点）` : ''}`
        : lastRank ? `${lastRank} 名单已写入，等成交日收盘开始记账` : `尚无记录（${CBOND_FIRST_RANK} 起每月一份名单）`,
      gauges: [{
        label: '判定条件：满 36 个月',
        value: `${months} 个月`,
        target: `≥ ${CBOND_DECISION_MONTHS} 个月`,
        distance: months >= CBOND_DECISION_MONTHS ? '已满足，按 SPEC 判定' : `还差约 ${CBOND_DECISION_MONTHS - months} 个月`,
        progress: Math.min(1, months / CBOND_DECISION_MONTHS),
      }],
      ...(missed.length ? { notes: [`漏记月份：${missed.join('、')}（这个月不调仓，不补录）`] } : {}),
    })
  },
}

// 导出列表里加 cbond（limitdown 后面）
  macro, vt3, defensive, sector, style, late, etf, crypto, erp, gsrSilver, refill, limitdown, cbond, factorCn, factorHk, factorUs,
```

说明：`summary.months` 是净值里的月度点数（第一个成交日单独算一个点，所以比实际满月数多 1 左右），只用于进度条；判定时点以 SPEC 第 5.2 节的日期为准。`StrategyMonitor.test.tsx` 里若有「记录总数」之类的断言要同步加 1；加的是 `pending`，不影响按结论计数的断言。`docs/research/MONITOR-INVENTORY-2026-11-28.md` 如需逐条出处，可补一行指向前推 SPEC 第 4、5 节。

## 2. `docs/research/LEDGER.md`

研究表末尾加一行（登记号沿用 L-093；如要单独编号，把首列改成新号并在说明里写「规则即 L-093 C1」）：

```
| L-093 前推 | 2026-11-30 | A 股可转债「双低」轮动前推记录（L-093 C1 原样：月末收盘排序，价格 + 转股溢价率 % 最低 20 只，次日收盘等权成交，单边 0.15%；对照中证转债 000832）。东财数据中心按日期取当天全部转债（与 L-093 同一张表）；「最后 10 个交易日不入选」改为只用排序日已公告的到期 / 强赎登记 / 摘牌日（13 个工作日内不入选）。前推公式在 L-093 历史上复现：107 个月名单 0 处不一致、日净值最大差 6.7e-15；前推资格口径历史近似 12.34% / −21.46%（L-093 12.40% / −22.53%）。用户 2026-11-30 决定建立。**不重算历史，不改仓位规则** | `cbond-forward-2026-11-30/SPEC.md`（366f93d3，第一个排序日 2026-11-30 的名单写入前冻结） | 前推 2026-11-30 起（B-3）；历史部分即 L-093（已见） | 1 | 满 36 个月判定一次（约 2029-12-03），「不确定」的满 60 个月再判（约 2031-12-01）；名单须在成交日 15:00 前写入，漏记不补录；只追加，被改写退出码 2。事先回放：满 36 个月 71 次里只有 8 次三条都过（多卡在回撤），最可能「前推部分成立」 | 前推中 |
```

锁箱表 B-3 一行的「前推记录」列表里补上「L-093 可转债双低轮动（public/data/cbond-forward/l093.json）」。

## 3. `src/data/siteUpdates.ts`

```ts
  {
    id: 'lab-cbond-forward-2026-11-30',
    date: '2026-11-30',
    title: '可转债「双低」轮动 2026-11-30 起自动前推记录',
    description: '按你的决定，把可转债双低（每月买「价格 + 转股溢价率」最低的 20 只）原样放到以后的新数据上记录：每月最后一个交易日收盘后用东方财富数据中心当天的转债数据排出名单，必须在下一个交易日收盘成交前写下，过时限就记漏记、不补；之后每天记账，对照中证转债。判定写在记录开始之前，门槛与原研究相同：满 3 年时年化至少多 2 个百分点、最大回撤不深 3 个百分点以上、夏普不低于指数才算确认，没跑赢指数算不成立，其余满 5 年再判。事先回放历史：满 3 年三条都过的只有 71 次里的 8 次，大多卡在回撤。不改任何仓位规则。',
    href: '/invest/strategy-lab?tab=cn#lab-cbond-forward-title',
  },
```

`href` 的页签参数沿用 L-093 卡片现有的 `tab=cn`（见 `siteUpdates.ts` 里 `lab-cbond-double-low-2026-11-30` 一条）。

## 4. `src/features/strategy-lab/data/strategy-summary.ts`

`id: 'L-093'` 一条的 `next` 改为：

```ts
    next: '2026-11-30 起前推记录（月末名单须在成交前写入，满 36 个月约 2029-12 判定一次，「不确定」的满 60 个月约 2031-12 再判）；不改规则，转债不在综合策略范围内。探索里「N = 30 / 50」「更重溢价率」「双低择时」看起来更好，只能另立预注册、用前推数据判定。',
```

`verdict` / `verdictText` 不变（仍是「部分成立（历史）」）。

## 5. `src/features/strategy-lab/data/research-map.ts`

第 111 行：

```ts
      { s: 'partial', text: '可转债双低轮动（L-093：2018–2026 年化 12.4% 对转债指数 4.8%，回撤相近；前半段低价券踩踏回撤深 8 个百分点，未过两半检验；2026-11-30 起前推中）' },
```

## 6. 不需要改的

- `src/pages/StrategyLab.tsx`：前推区块挂在 L-093 卡片组件里，不需要新注册。
- `scripts/data-freshness-check.mjs`：工作流自动发现。记录脚本抓取失败、新记下漏记月份（退出码 1）或冻结内容被改写（退出码 2）时，工作流都以失败结束，会被巡检列出。

## 7. 合并后要留意（manager 必读）

- **时间**：工作流只在 main 上运行。第一个排序日 2026-11-30 的名单必须在 **2026-12-01 北京 15:00 之前**写入（工作流 12-01 08:30、13:30 两次运行都会尝试）。合并晚于这个时间，2026-11-30 会被记为漏记（那次运行退出码 1、工作流红一次），起点顺延到 2026-12-31，判定时点相应顺延一个月（约 2030-01 / 2032-01）。合并后可以手动 `workflow_dispatch` 一次，不必等定时。
- **接口实测**：2026-11-30 北京约 15:20 用 `--probe` 确认：交易日历 400 天（最近已收盘 2026-11-30）；转债清单 1,068 行（在市 315 只）；数据中心 2026-11-30 共 357 行，清单内 315 行（有收盘和溢价率 312 行），完整；中证官网 000832 近 30 个交易日 29 行；东财 000832 日线 400 行。没有排序，没有写入记录行。
- **预期**：门槛按 L-093 O1–O3 原样。历史回放里满 36 个月三条都过的只有 8/71，63 个窗口回撤比指数深 3 个百分点以上——前推最可能的结局是「前推部分成立」。这是事先写进 SPEC 的预期，不因此改门槛。
- **数据中心当天就有数据**：11-30 北京 15:06 已能按日期查到当天 320 行（之后补到 357 行，清单内在市的全在）。16:10 的第一次运行一般就能排序；不完整时（清单内有收盘的行不到在市 97%）会等下一次。
