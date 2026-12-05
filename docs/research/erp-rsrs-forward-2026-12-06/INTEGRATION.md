# L-140 前推记录接入说明（共享文件的改动，由 manager 合并时统一处理）

本分支只改了前推记录自己的文件和 L-135 卡片组件本身（`src/features/strategy-lab/CnTimingFrontierStudy.tsx`，卡片末尾加一段说明并挂上 `ErpRsrsForwardRecord`）。下面这些共享文件**没有改**，合并时按需加入。

## 本分支已有的文件

| 文件 | 作用 |
|---|---|
| `docs/research/erp-rsrs-forward-2026-12-06/SPEC.md` | 预注册（单独提交 `df792e19f`，在任何前推数据之前） |
| `docs/research/erp-rsrs-forward-2026-12-06/check_formula.py`、`check-python.json`、`check-reference.json` | Python 复现 L-135 E9（直接 import run.py），口径替换的历史差异，滚动 36 个月回放，生成预热快照与逐日参照 |
| `docs/research/erp-rsrs-forward-2026-12-06/check-formula.mjs`、`check-formula.json` | JS 前推库对 Python 参照逐日核对 + 「预热快照 + 逐日追加」记账路径在 2024-07 至 2026-12 历史上整段回放 |
| `docs/research/erp-rsrs-forward-2026-12-06/fetch_hl.py`、`inputs/csindex-000300-ohlc.json` | 中证官网 000300 开高低收（2004 起，含各 4 年段起始日的 1 月 1 日假行，消费方按交易日历丢掉） |
| `scripts/research/erp-rsrs-forward/warmup.json` | 冻结预热快照（640 根 000300 高低收至 2026-12-04、72 个月 ERP 原料至 2026-11、2026-12-04 收盘状态） |
| `scripts/lib/erp-rsrs-forward.mjs` | 纯计算：RSRS、ERP z、记账、判定、冻结检查、记录维护、中证官网解析 |
| `scripts/erp-rsrs-forward-record.mjs` | 抓取与写入；`--probe` 只检查接口 |
| `scripts/erp-rsrs-forward.test.mjs` | node 测试 12 个（`npm run test:scripts` 会收集） |
| `.github/workflows/erp-rsrs-forward.yml` | 北京 19:50、23:30（工作日）与次日 07:30 各跑一次；并发组 `market-data-publish`；提交用 `scripts/git-push-retry.sh`；只在 main 上运行 |
| `public/data/erp-rsrs-forward/l140.json` | 初始文件：只有元数据、空记录和冻结起点状态（暂未加统一外壳，见第 4 节） |
| `src/features/strategy-lab/ErpRsrsForwardRecord.tsx` + `.test.tsx` | L-135 卡片里的前推区块（最新信号 / 持仓、逐月收益、判定读数） |

核对结果：E9 在 L-135 数据上 Python 复现与 `results.json` 完全一致（年化 7.6181%、回撤 −43.8892%）；JS 逐日重算 5,324 个交易日 RSRS 值最大差 5.6e-10，RSRS 状态、ERP 便宜、目标仓位 0 天不同，净值最大相对差 9.3e-12；ERP 月度 z 最大差 5.0e-11。换成中证官网高低价：RSRS 值最大差 0.0012，信号 0 天不同。记账路径回放 591 个交易日、29 个月末：信号 0 天不同。

## 1. `src/features/strategy-lab/monitor/records.ts`（监控页签登记）

```ts
// SourceKey 加 'erpRsrs'
export type SourceKey = … | 'lvTiming' | 'threeMarket' | 'erpRsrs'

// SOURCES 加一行
  erpRsrs: { path: 'data/erp-rsrs-forward/l140.json', kind: 'json' },

// 新记录（放在 lvTiming 后面）
const ERP_RSRS_START = '2026-12-07'
const ERP_RSRS_DECISION_MONTHS = 36
const erpRsrs: MonitorRecord = {
  id: 'erp-rsrs-l140',
  name: '沪深 300 股债性价比 + RSRS 前推',
  ledger: 'L-140（规则即 L-135 探索格 E9）',
  verdict: { kind: 'pending', text: 'L-135 探索 E9：2008 年起年化 7.62%、最大回撤 −43.89%，持有沪深 300 全收益 0.52% / −71.33%，同平均仓位 1.85%；2020 年起比持有多 0.56、2023 年起多 2.94 个百分点。这是看过 RSRS 结果后拼的组合、ERP 族在冷却期，历史不是证据；2026-12-07 起前推确认。不改仓位规则。' },
  market: 'A 股',
  start: '2026-12-07 起，每个 A 股交易日一行（2026-12-07 收盘为基点）',
  cadence: '收盘后取中证官网 000300 最高 / 最低 / 收盘与 H00300 算 RSRS；月末读 L-057 前推记录当月行的乐咕 PE 与 10 年国债算股债性价比 z；目标仓位 = max(便宜, RSRS)，次日收盘成交；只追加',
  sources: ['erpRsrs'],
  reviews: [
    { date: '2029-12-07', label: '满 36 个月第一次判定（第一条不早于 2029-12-07 的记录）' },
    { date: '2031-12-08', label: '「暂未证伪」或「不确定」时，满 60 个月最后一次判定' },
  ],
  rules: [
    { text: '持有遇到过 ≥ 20% 回撤，且最大回撤比持有浅 ≥ 10 个百分点、年化不比持有少 1 个百分点以上、年化胜过同平均仓位 → 前推确认；年化落后持有或同平均仓位 1 个百分点以上、或回撤比持有深 → 前推不成立；没遇到大跌的「暂未证伪」，其余「不确定」，满 60 个月再判一次。', source: 'L-140 SPEC 第 5 节' },
    { text: '第 t 日的行须在 t+1 日北京 15:00 前写入，迟写标 late（信号照规则算），超过 1/10 只描述不判定；月末股债性价比用 L-057 按时写下的值，取不到当月只听 RSRS、不补录；已写入内容只追加。', source: 'L-140 SPEC 第 4 节' },
  ],
  expected: { text: '已见数据回放（191 个 36 个月窗口）：2008–2017 年起点 120 个里确认 79、不成立 12；2018 年以后起点 71 个里确认 2、不成立 50、不确定 17——近年回撤只浅约 3 个百分点，最可能的结局是「前推不成立」。', source: 'L-140 SPEC 第 6 节' },
  evaluate(loaded, now) {
    const fail = failed(loaded, ['erpRsrs'])
    if (fail) return fail
    const d = obj(loaded.erpRsrs?.data)
    const days = arr(d?.days).filter(Array.isArray) as unknown[][]
    const summary = obj(d?.summary)
    const state = obj(d?.state)
    const last = days.at(-1)
    const lastDate = typeof last?.[0] === 'string' ? last[0] : null
    const checks: Check[] = [
      { label: '逐日记账', ...readingStatus({ observed: lastDate, threshold: FRESHNESS.dailyQuote, now, market: 'cn', notBefore: '2026-12-09' }) },
    ]
    const strategies = obj(summary?.strategies)
    const e9 = obj(strategies?.E9), rs = obj(strategies?.RSRS), h = obj(strategies?.HOLD)
    const months = num(summary?.months) ?? 0
    const late = arr(d?.days).filter(r => Array.isArray(r) && Array.isArray(r[13]) && (r[13] as unknown[]).includes('late')).length
    const stateText = state
      ? `RSRS ${num(state.score)?.toFixed(2) ?? '—'}（${num(state.rsrs) ? '持有' : '空仓'}），${str(state.erpMonth) ?? '—'} 股债性价比 z ${num(state.erpZ)?.toFixed(2) ?? '—'}（${num(state.cheap) ? '便宜' : '不便宜'}），目标仓位 ${num(state.signal) ? '满仓' : '空仓'}`
      : ''
    return combine(checks, {
      accumulated: days.length ? `${days.length} 个交易日记账${late ? `，迟写 ${late} 天` : ''}` : '尚无记录',
      latest: summary
        ? `${str(summary.from)} 至 ${str(summary.through)}：本规则 ${signedPct(num(e9?.total), 2)}、单独 RSRS ${signedPct(num(rs?.total), 2)}、沪深 300 ${signedPct(num(h?.total), 2)}；回撤 ${pct(num(e9?.maxDrawdown), 1)} 对 ${pct(num(h?.maxDrawdown), 1)}。${stateText}`
        : `尚无记录（${ERP_RSRS_START} 起每个交易日一行）${stateText ? `；冻结起点：${stateText}` : ''}`,
      gauges: [
        {
          label: '判定条件一：满 36 个月',
          value: monthsCount(months),
          target: `≥ ${ERP_RSRS_DECISION_MONTHS} 个月`,
          distance: months >= ERP_RSRS_DECISION_MONTHS ? '已满足，按 SPEC 判定' : `还差约 ${ERP_RSRS_DECISION_MONTHS - months} 个月`,
          progress: Math.min(1, months / ERP_RSRS_DECISION_MONTHS),
        },
        {
          label: '判定条件二：区间内沪深 300 回撤 ≥ 20%',
          value: summary ? (obj(d?.current)?.bigDrop ? '已出现' : `最深 ${pct(num(h?.maxDrawdown), 1)}`) : '—',
          target: '≥ 20%',
          distance: obj(d?.current)?.bigDrop ? '已满足' : '未出现时只能判「暂未证伪」',
        },
      ],
    })
  },
}

// 导出列表里加 erpRsrs（lvTiming 后面）
  macro, vt3, defensive, sector, style, late, etf, crypto, erp, gsrSilver, refill, limitdown, cbond, lvTiming, erpRsrs, threeMarket, factorCn, factorHk, factorUs,
```

`StrategyMonitor.test.tsx` / `scripts/forward-digest.test.mjs` 里若有「记录总数」之类的断言要同步加 1（加的是 `pending`）。`docs/research/MONITOR-INVENTORY-2026-11-28.md` 如需逐条出处，可补一行指向 L-140 SPEC 第 4、5 节。

## 2. `docs/research/LEDGER.md`

研究表末尾加一行：

```
| L-140 | 2026-12-06 | 沪深 300「股债性价比（ERP）便宜时满仓，否则听光大 RSRS」逐日前推记录（L-135 探索格 E9 原样：18 日最高价对最低价 OLS 斜率的 600 日 z × R²，> 0.7 持有、< −0.7 空仓、其余维持；月末 100 / 乐咕滚动 PE − 10 年国债的 60 个月 z ≥ +1 则整个下月满仓；目标仓位 = max(便宜, RSRS)，次日收盘成交，单边 0.1%，空仓按一年定存；对照持有沪深 300 全收益 H00300，另报同平均仓位与单独 RSRS）。数据：中证官网 000300 高低收（替换新浪，2005–2026 逐日信号 0 天不同）与 H00300；2026-12 起月末 ERP 取 L-057 前推记录当月行（L-057 冻结快照与 L-135 输入 2005-04 至 2026-10 相同，2026-11 用 L-135 的月末值）。用户 2026-12-06「把那三条探索建成前推记录」。**不改仓位规则，不进综合策略** | `erp-rsrs-forward-2026-12-06/SPEC.md`（df792e19f，2026-12-07 收盘前冻结） | 前推 2026-12-07 起（B-3）；历史部分即 L-135（已见，ERP 族冷却期内） | 1 | 满 36 个月（第一条 ≥ 2029-12-07 的记录）判定：持有有 ≥ 20% 回撤且回撤浅 ≥ 10、年化 ≥ 持有 − 1、年化 > 同平均仓位 → 确认；年化落后持有或同平均仓位 1 个百分点以上、或回撤更深 → 不成立；没遇大跌「暂未证伪」、其余「不确定」，满 60 个月（≥ 2031-12-08）再判。事先回放（已见）191 个窗口：2008–2017 起点确认 79 / 不成立 12 / 不确定 29，2018 年后起点确认 2 / 不成立 50 / 不确定 17 / 暂未证伪 2——最可能「前推不成立」 | 前推中 |
```

锁箱表 B-3 一行的前推记录列表里补上「L-140 沪深 300 ERP + RSRS 逐日前推 2026-12-07 起（public/data/erp-rsrs-forward/l140.json）」。L-135 行不改（E9 仍是探索格）。

## 3. `src/data/siteUpdates.ts`

```ts
  {
    id: 'lab-erp-rsrs-forward-2026-12-06',
    date: '2026-12-06',
    title: '沪深 300「股债性价比便宜时满仓、否则听 RSRS」2026-12-07 起逐日前推记录',
    description: '按你的要求，把 A 股择时前沿复查里最有意思的探索格（股债性价比处在近 5 年高位时一律满仓，其余时间听光大 RSRS）原样放到以后的新数据上：每个交易日收盘后用中证指数官网的沪深 300 最高价、最低价算 RSRS，每月末用 ERP 前推记录同一天取到的市盈率和国债收益率判断便不便宜，当天写下仓位、次日收盘才算成交，对照持有沪深 300 全收益，另报同平均仓位和单独 RSRS。判定写在记录开始之前：满 3 年时持有遇到过 20% 以上的回撤、且回撤浅 10 个百分点、年化不比持有少 1 个百分点以上、胜过同平均仓位才算确认。事先回放历史，2018 年以后起算的 3 年窗口 71 个里只有 2 个确认、50 个不成立，最可能的结局是「前推不成立」。不改任何仓位规则。',
    href: '/invest/strategy-lab?tab=cn#lab-erp-rsrs-forward-title',
  },
```

## 4. `scripts/lib/dataset-specs/forward.mjs`（统一外壳）与 `scripts/dataset-specs-forward.test.mjs`

```js
// L-140：每个 A 股交易日一行（2026-12-07 基点行起；面板「逐日记账」按 3 个交易日判滞后）
const erpRsrsSpec = ledgerSpec({
  frequency: 'daily', calendar: 'cn', expectedLagDays: 3,
  units: {
    'days[][1]': '点（000300 最高）', 'days[][2]': '点（000300 最低）', 'days[][3]': '点（000300 收盘）', 'days[][4]': '点（H00300）',
    'days[][7]': 'RSRS 标准分', 'days[][10]': '倍标准差（股债性价比 z）', 'erp[].erp': '百分点（股债性价比）', 'nav.*': '净值（基点 = 1）',
  },
  asOf: b => maxIsoDate(rowsOf(b?.days).map(r => (Array.isArray(r) ? r[0] : null))),
  source: b => [
    src('csindex', 'https://www.csindex.com.cn/csindex-home/perf/index-perf', fetched(b)),
    src('erp-forward-l057', 'data/erp-forward/l057.jsonl'),
    src('erp-rsrs-warmup', 'scripts/research/erp-rsrs-forward/warmup.json'),
  ],
})
// exact 里加
  'erp-rsrs-forward/l140.json': erpRsrsSpec,
```

测试 `LEDGERS` 里加（import `* as erpRsrs from './lib/erp-rsrs-forward.mjs'`，并读 warmup）：

```js
  'erp-rsrs-forward/l140.json': {
    frequency: 'daily', calendar: 'cn', lag: 3, frozen: ['columns', 'days', 'erp'], lib: erpRsrs,
    // 与 buildRecord 末尾相同的组装（行情要联网取官网，这里只重算推导部分）
    rebuild: previous => {
      const warmup = read('scripts/research/erp-rsrs-forward/warmup.json')
      const days = structuredClone(previous.days)
      const erp = structuredClone(previous.erp)
      return { ...erpRsrs.emptyRecord(warmup, GEN), days, erp, ...erpRsrs.derive({ days, warmupState: warmup.state }) }
    },
  },
```

登记后**跑一次 `node scripts/erp-rsrs-forward-record.mjs`**（或用 `scripts/migrate-dataset-envelope.mjs`）把初始文件写成带外壳的版本再提交，否则上面的外壳测试会因「已提交文件应带外壳」失败。未登记时记录脚本会打印提示并写纯 JSON，工作流照常运行。尚无读数时 `asOf` 走 `notStartedAsOf`（记录里有 `since: '2026-12-07'`）。

## 5. `src/features/strategy-lab/data/strategy-summary.ts`

`id: 'L-135'` 一条的 `next` 改为：

```ts
    next: 'C1、C2 不建前推（RSRS 公开 9 年就是它的样本外）。探索格 E9「ERP 便宜时满仓、否则 RSRS」按用户要求 2026-12-07 起逐日前推（L-140；满 36 个月约 2029-12 判一次，「不确定」满 60 个月约 2031-12 再判；事先回放最可能「前推不成立」）；不改仓位规则。',
```

`verdict` / `verdictText` 不变。`research-map.ts` 如有 L-135 一条，可在末尾补「探索 E9 2026-12-07 起前推中（L-140）」。

## 6. `docs/data-maintenance.md`

文档没有逐条列前推记录的表；若要补，在「部署预算」那张表「其余约 25 个（宏观、公司行情、财报、息差、前推记录、美股扫描等）」下面的说明里加一句：

```
- `erp-rsrs-forward`（`data(erp-rsrs-forward)`）：工作日北京 19:50、23:30 与次日 07:30 各一次，只在有新收盘行时提交（每个交易日约 1 次）；月末那天等 L-057 写入当月 ERP。
```

## 7. 不需要改的

- `src/pages/StrategyLab.tsx`：前推区块挂在 L-135 卡片组件里，不需要新注册。
- `scripts/data-freshness-check.mjs`：工作流自动发现。

## 8. 合并后要留意（manager 必读）

- **时间**：第一行是 2026-12-07 收盘（基点）。须在 **2026-12-08 北京 15:00 前**写入（工作流 12-07 19:50、23:30 与 12-08 07:30 会尝试），否则那一行标 `late` 并让工作流红一次（信号不受影响，迟写超过 1/10 才影响判定）。合并晚于这个时间可以手动 `workflow_dispatch` 一次，但手动触发由 manager 决定。
- **依赖 L-057**：月末的股债性价比取 `public/data/erp-forward/l057.jsonl` 当月行，要求 L-057 在 D+1 日北京 15:00 前写入且有乐咕 PE。L-057 漏写、改用中证官网 PE 或迟写时，本记录那个月只听 RSRS（`erpMissing`，工作流红一次）。第一个用到的是 2026-12-31 那一行。
- **交易日历**：月末认定用 `scripts/lib/trading-calendar.mjs`，目前覆盖到 2027 年；2028 年起需要补节假日，否则休市月末会晚一天生效（`erpMonthEndLate`）。
- **接口实测**（2026-12-06 北京约 05:10，`--probe`）：中证官网 000300 与 H00300 2026-11-23 至 12-04 各 10 行，与预热快照重叠 10 天、0 天不符；L-057 记录 0 行（第一行 2026-12-31）。没有写入任何前推读数。
- **冻结起点**：2026-12-04 收盘 RSRS −0.487（空仓），2026-11 股债性价比 z −0.131（不便宜），所以前推从空仓开始；第一个收益日 2026-12-08 按空仓计。
- **判定门槛的选择**：任务书写「对沪深 300 全收益并另报同平均仓位恒定持有」。SPEC 按防守型单一市场门槛把「胜过同平均仓位」也写进确认条件（D3，与 L-135、L-110、L-087 一致，防止只是降仓位），同平均仓位的数字同时单独报告。

## 9. 未完成

- 无。
