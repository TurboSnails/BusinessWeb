# L-139 接入说明（交给 manager 统一合并）

## 1. 本次已经改的（只在研究目录、新文件与来源研究卡片里）

| 位置 | 改动 |
|---|---|
| `docs/research/cbond-bs-dl-forward-2026-12-06/` | 预注册冻结 **4010e16b8**：SPEC、`check_formula.py`、`check-formula.mjs`、`check-formula.json`、`fetch_stocks.py`、`inputs-stock-closes.json.gz`（+ manifest）；本文件在第二个提交 |
| `scripts/lib/cbond-bsdl-forward.mjs` | 前推纯计算（条款解析、BS、波动率、两排名平均、记录维护、另报 L-093）；成交、记账、判定、冻结检查直接 import `cbond-forward.mjs`（**没有改** `cbond-forward.mjs`，`scripts/cbond-forward.test.mjs` 14/14 过，L-093 记录行为不变） |
| `scripts/cbond-bsdl-forward-record.mjs` | 抓取与写入，`--probe`、`--dry-run <T> <日历.json>`（只对起点前历史月末重排、不写记录） |
| `scripts/cbond-bsdl-forward.test.mjs` | 10 个 node 测试（`npm run test:scripts` 收集） |
| `.github/workflows/cbond-bsdl-forward.yml` | 北京 16:15 / 18:45 / 22:15 + 次日 08:35 / 13:35（周一至周五），只在 main，并发组 `market-data-publish`，`scripts/git-push-retry.sh` 提交 |
| `public/data/cbond-bsdl-forward/l139.json` | 初始文件：只有元数据与空记录 |
| `src/features/strategy-lab/CbondBsdlForwardRecord.tsx` + `.test.tsx` | 页面组件（最新名单 / 持仓含模型价与偏离、逐期收益、当前读数、判定、同期双低） |
| `src/features/strategy-lab/CnSelectFrontierStudy.tsx` + `.test.tsx` | 卡片末尾加「X4 前推记录（L-139）」小节与组件 |

**没有改**：`records.ts`、`StrategyLab.data.ts`、`StrategyLab.tsx`、`strategy-summary.ts`、`research-map.ts`、`siteUpdates.ts`、`LEDGER.md`、`dataset-specs/forward.mjs`、`docs/data-maintenance.md`、L-093 的任何文件。

## 2. dataset-specs 条目（`scripts/lib/dataset-specs/forward.mjs`）

在 `cbondSpec` 之后加：

```js
// L-139：月末名单 + 逐日持有转债收盘（同 L-093；排序另用个股估值表正股收盘与 Shibor 3M）
const cbondBsdlSpec = ledgerSpec({
  frequency: 'daily', calendar: 'cn', expectedLagDays: 3, currency: 'CNY',
  units: {
    'rankings[].picks[][2]': 'CNY（转债收盘）', 'rankings[].picks[][3]': '%（转股溢价率）', 'rankings[].picks[][4]': '双低值（收盘 + 溢价率 %）',
    'rankings[].picks[][5]': 'CNY（BS 理论价，每 100 元面值）', 'rankings[].picks[][6]': '%（收盘 ÷ 理论价 − 1）', 'rankings[].picks[][7]': '名次（两排名平均）',
    'rankings[].picks[][8]': 'ratio（年化波动率）', 'rankings[].shibor[1]': 'ratio（Shibor 3M）',
    'prices[][1].*': 'CNY（转债收盘）', 'index[][1]': '点（中证转债 000832）', 'params.cost': 'ratio', 'params.cashAnnual': 'ratio',
  },
  asOf: b => maxIsoDate([...rowsOf(b?.prices).map(r => (Array.isArray(r) ? r[0] : null)), ...rowsOf(b?.rankings).map(r => r?.rankDate)]),
  source: b => [
    src('eastmoney-datacenter', 'https://datacenter-web.eastmoney.com/api/data', fetched(b)),
    src('eastmoney-push2his-kline', 'https://push2his.eastmoney.com/api/qt/stock/kline/get', fetched(b)),
    src('csindex-000832', 'https://www.csindex.com.cn/csindex-home/perf/index-perf', fetched(b)),
  ],
})
```

`exact` 里加 `'cbond-bsdl-forward/l139.json': cbondBsdlSpec,`。登记前脚本照常写（没有外壳时 `writeJsonIfChanged` 原样写，登记后自动加外壳，冻结内容不变）。`scripts/dataset-specs-forward.test.mjs` 的表里照 `cbond-forward/l093.json` 加一行：

```js
  'cbond-bsdl-forward/l139.json': {
    frequency: 'daily', calendar: 'cn', lag: 3, frozen: ['rankings', 'missedRankings', 'bonds', 'prices', 'index', 'ended', 'recoveries'], lib: bsdl,
    build: () => { const base = bsdl.emptyRecord(GEN); return { ...base, ...bsdl.derive(base), versusL093: null } },
  },
```

（`import * as bsdl from './lib/cbond-bsdl-forward.mjs'`；字段名照该测试文件现有写法调整。）

## 3. records.ts（`src/features/strategy-lab/monitor/records.ts`）

`SourceKey` 加 `'cbondBsdl'`；`SOURCES` 加 `cbondBsdl: { path: 'data/cbond-bsdl-forward/l139.json', kind: 'json' },`；`MONITOR_RECORDS` 里 `cbond` 之后加 `cbondBsdl`。记录对象（放在 `cbond` 之后）：

```ts
const CBOND_BSDL_FIRST_RANK = '2026-12-31'
const CBOND_BSDL_DECISION_MONTHS = 36
const cbondBsdl: MonitorRecord = {
  id: 'cbond-bsdl-l139',
  name: '可转债「模型价 + 双低」前推',
  ledger: 'L-139 前推（规则来自 L-137 探索格 X4）',
  verdict: { kind: 'pending', text: 'L-137 探索 X4：按 BS 模型偏离与双低两个排名取平均挑 20 只转债，2018–2026 年化 15.90% / 回撤 −22.97%，中证转债 4.78% / −21.85%；看过 C1 与双低之后才组合出来，事后挑出。前推改用正股收盘还原转股价（原字段 2025-11 起空缺），同规则历史近似 20.11% / −26.40%。2026-12-31 起前推确认，另报同期双低。不改仓位规则。' },
  market: 'A 股可转债',
  start: '2026-12-31 起，每月最后一个交易日写一份名单，每个交易日记账',
  cadence: '月末收盘后用东财数据中心当天与过去 120 个交易日转债数据、个股估值表正股收盘、Shibor 3M 算 BS 理论价，「偏离 + 双低」两排名平均最低 20 只，须在下一交易日 15:00 成交前写入；之后逐日记持仓与中证转债收盘；只追加',
  sources: ['cbondBsdl'],
  reviews: [
    { date: '2030-01-02', label: '满 36 个月第一次判定（起点月 + 36 个月之后的第一个交易日）' },
    { date: '2032-01-02', label: '第一次「不确定」时，满 60 个月最后一次判定' },
  ],
  rules: [
    { text: '年化至少比中证转债多 2 个百分点、最大回撤不深 3 个百分点以上、夏普不低于指数，三条都过 → 前推确认；没跑赢指数，或多赚不到 2 个百分点且夏普也更低 → 前推不成立；其余第一次判「不确定」，满 60 个月仍不满足的记「前推部分成立」。同期 L-093 双低只报告。', source: 'L-139 SPEC 第 5 节' },
    { text: '名单须在成交日北京 15:00 前写入，过时限记漏记、这个月不调仓、不补录；排序日数据不完整（转债行 < 97%、正股收盘 < 90%、7 天内无 Shibor）不排序；漏记超过月数 1/6 只描述不判定；已写入内容只追加。', source: 'L-139 SPEC 第 4、5 节' },
  ],
  expected: { text: '历史回放（样本内、前推口径）：从每个月末起算满 36 个月，71 次里「前推确认」35 次、「不确定」36 次（都卡在回撤深 3 个百分点以上）、「不成立」0 次；起点 2020-11 以前全部不确定、以后全部确认。事后挑出的组合样本外大概率更弱，最可能「前推部分成立」。', source: 'L-139 SPEC 第 6 节' },
  evaluate(loaded, now) {
    const fail = failed(loaded, ['cbondBsdl'])
    if (fail) return fail
    const d = obj(loaded.cbondBsdl?.data)
    const rankings = arr(d?.rankings).map(obj).filter((e): e is Obj => !!e)
    const missed = arr(d?.missedRankings)
    const prices = arr(d?.prices).filter(Array.isArray) as unknown[][]
    const summary = obj(d?.summary)
    const current = obj(d?.current)
    const vs = obj(d?.versusL093)
    const lastRank = str(rankings.at(-1)?.rankDate) ?? null
    const lastPrice = typeof prices.at(-1)?.[0] === 'string' ? prices.at(-1)![0] as string : null
    const checks: Check[] = [
      { label: '月末名单', ...readingStatus({ observed: lastRank, threshold: FRESHNESS.monthly, now, notBefore: '2027-01-05' }) },
      { label: '逐日记账', ...readingStatus({ observed: lastPrice, threshold: FRESHNESS.dailyQuote, now, market: 'cn', notBefore: '2027-01-06' }) },
    ]
    const months = num(summary?.months) ?? 0
    const s = obj(summary?.strategy), h = obj(summary?.hold), l = obj(vs?.l093)
    return combine(checks, {
      accumulated: rankings.length ? `${rankings.length} 份名单、${prices.length} 个交易日记账${missed.length ? `，漏记 ${missed.length} 个月` : ''}` : '尚无记录',
      latest: summary
        ? `${str(summary.from)} 至 ${str(summary.through)}：模型价 + 双低 ${pct(num(s?.total), 2)}、中证转债 ${pct(num(h?.total), 2)}${vs ? `、双低 ${pct(num(l?.total), 2)}` : ''}；回撤 ${pct(num(s?.maxDrawdown), 2)} 对 ${pct(num(h?.maxDrawdown), 2)}${current ? `；O1 ${current.O1 ? '✓' : '✗'} O2 ${current.O2 ? '✓' : '✗'} O3 ${current.O3 ? '✓' : '✗'}（未到判定时点）` : ''}`
        : lastRank ? `${lastRank} 名单已写入，等成交日收盘开始记账` : `尚无记录（${CBOND_BSDL_FIRST_RANK} 起每月一份名单）`,
      gauges: [{
        label: '判定条件：满 36 个月',
        value: `${months} 个月`,
        target: `≥ ${CBOND_BSDL_DECISION_MONTHS} 个月`,
        distance: months >= CBOND_BSDL_DECISION_MONTHS ? '已满足，按 SPEC 判定' : `还差约 ${CBOND_BSDL_DECISION_MONTHS - months} 个月`,
        progress: Math.min(1, months / CBOND_BSDL_DECISION_MONTHS),
      }],
      ...(missed.length ? { notes: [`漏记月份：${missed.join('、')}（这个月不调仓，不补录）`] } : {}),
    })
  },
}
```

（`forward-digest` 若按 `MONITOR_RECORDS` 自动生成摘要，`scripts/forward-digest.test.mjs` 可能需要把 `cbondBsdl` 加进加载列表；请合并后跑一遍。）

## 4. LEDGER.md 新行（放 L-093 前推之后或表末）

```
| L-139 | 2026-12-06 | A 股可转债「BS 模型偏离 + 双低」排名平均前推记录（L-137 探索格 X4：月末收盘，L-093 前推资格 + 条款可用 + 剩余期限 ≥ 0.25 年 + 转股价值低于有条件赎回触发线 + 120 日波动率可算；BS 理论价 = 票息与到期赎回价按 Shibor 3M + 2% 贴现 + 以到期赎回价为行权价的 BS 看涨；「收盘 ÷ 理论价 − 1」与「收盘 + 溢价率」两个平均名次取平均最低 20 只，次日收盘等权成交，单边 0.15%；对照中证转债 000832，另报 L-093 双低前推）。口径替换：转股价改由正股不复权收盘（东财个股估值表）× 100 ÷ 转股价值还原、相对变动 > 0.1% 算变化日——L-137 用的东财 SWAPPRICE 字段 2025-11 起几乎全空，原实现把从未有值的券排除在资格池外，前推无法复现；资格换成 L-093 前推口径、现金 1.5%。前推公式在已见历史上复现 X4：107 个月条款 / 波动率 / 资格池 / 名单 0 处不一致、日净值最大差 1.1e-14；替换后同规则历史近似 20.11% / −26.40% / 夏普 1.09（X4 原样 15.90% / −22.97%），名单平均重合 67.8%；实时接口对 6 个已见月末重排名单逐只相同。用户 2026-12-06 决定建立。**不改仓位规则、不进综合策略** | `cbond-bs-dl-forward-2026-12-06/SPEC.md`（4010e16b8，第一个排序日 2026-12-31 的名单写入前冻结） | 前推 2026-12-31 起；历史部分即 L-093 / L-137 快照（已见）；正股收盘（个股估值表 2018 起、新浪 2017 年下半年）只用于还原转股价 | 1 | 满 36 个月判定一次（约 2030-01-02），「不确定」的满 60 个月再判（约 2032-01-02）；门槛同 L-093（O1 +2 / O2 −3 / O3）。事先回放（前推口径）：满 36 个月 71 次「确认」35、「不确定」36、「不成立」0，最可能「前推部分成立」 | 前推中 |
```

## 5. siteUpdates.ts 一条

```ts
  {
    id: 'lab-cbond-bsdl-forward-2026-12-06',
    date: '2026-12-06',
    title: '可转债「模型价 + 双低」2026-12-31 起自动前推记录',
    description: '按你的决定，把前沿复查里看着最好的那格探索——按期权模型算「比模型价便宜多少」与「双低」两个排名取平均，挑最低的 20 只转债——放到以后的新数据上记录：每月最后一个交易日收盘后写下名单，必须在下一个交易日收盘成交前写下，过时限记漏记、不补；之后每天记账，对照中证转债，另报同期双低。原研究判断「转股价哪天变了」用的字段 2025 年 11 月起空缺，前推改用正股收盘还原，同规则回放 2018–2026 年化 20.11%、回撤 −26.40%（原口径 15.90% / −22.97%）。门槛照原研究：满 3 年年化至少多 2 个百分点、回撤不深 3 个百分点以上、夏普不低于指数；事先回放满 3 年一半确认、一半卡在回撤。不改任何仓位规则（L-139）。',
    href: '/invest/strategy-lab?tab=cn#lab-cn-select-frontier',
  },
```

## 6. strategy-summary.ts：L-137 的 `next` 改为

```ts
    next: '不改规则。X4「模型价 + 双低排名平均」2026-12-31 起前推记录（L-139，满 36 个月约 2030-01 判定，另报同期双低）；C2 若要前推，建议先补大商所逐合约数据再由用户决定。',
```

## 7. docs/data-maintenance.md 一行（前推记录相关处）

```
- L-139 转债「模型价 + 双低」前推（`cbond-bsdl-forward.yml`，比 L-093 晚 5 分钟、同并发组）：月末排序要取 121 天的数据中心逐日转债、个股估值表正股收盘与 Shibor 3M，单次约 3–5 分钟；个股估值表当天没更新到 90% 正股就不排序、等下一次（成交日 13:35 是最后一次），证据留档在 `data-raw/cbond-bsdl-forward/raw/`。
```

## 8. 通过检验页

不进（前推记录，未判定）。

## 9. manager 须知

1. **口径替换对读数影响大**：L-137 X4 的 15.90% 依赖东财 `SWAPPRICE` 字段的缺口（从未有值的券被排除，每月 14–96 只）。该字段 2025-11 起几乎全空，前推若照抄会让新上市的券永远进不了资格池，所以换成正股收盘还原转股价。换后名单约三分之一不同，历史近似 20.11% / −26.40%：O2 在全样本上不过（回撤比指数深 4.55），这才是前推真正在比的口径。页面与 SPEC 都写明了，用户若不接受替换，只能不建这条前推。
2. **`--probe` 本机没跑通**：东财 push2his（000832 日线，交易日历）从本机连接返回空响应（L-093 的 `cbond-forward-record.mjs --probe` 同样失败），中证官网、数据中心逐日转债、转债清单、个股估值表、利率表都实测可用；`--dry-run` 已用实时接口对 6 个已见月末完整重排，名单与历史逐只相同。GitHub Actions 上 L-093 一直在用 push2his，所以沿用；建议合并后手动看第一次 Actions 日志（不要求立即触发）。
3. 个股估值表 `RPT_VALUEANALYSIS_DET` 当天什么时候更新到 T 日没有实测（周六查周五的已有）；若晚于 22:15，名单会在次日 08:35 或 13:35 写入，仍在时限内。
4. 正股快照 `inputs-stock-closes.json.gz` 2.4 MB（压缩编码，明文 SHA-256 见 manifest）。2017-06 至 2017-12 用新浪日线补（东财个股估值表 2018 年起），只影响 2018 年初几个月的波动率窗口。6 只正股取不到（其转债波动率不可算），实时接口同样会把它们排除。
5. 第一次判定约 2030-01-02（起点月 2026-12 + 36 个月），比 L-093 晚一个月。

## 10. 未完成

- 2026-06-30 的 `--dry-run` 因后台时限被中断，没有纳入第 3.6 节（已完成 6 个月末，全部逐只相同）。
- 本机 `--probe` 因 push2his 被拒未跑通（见第 9.2 条）。
