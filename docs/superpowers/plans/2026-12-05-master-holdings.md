# 大师持仓选股页 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 宏观大师页新增「大师持仓」页签：12 位投资人的 13F 季度持仓、季度变化、跨大师汇总，并与公司库对接做「优中选优」，可一键加入候选池；每处标明持仓真实日。

**Architecture:** 季度 GitHub Action 运行 Node 脚本，从 SEC EDGAR 抓 13F-HR 信息表，经 OpenFIGI 映射代码，写入带统一外壳的 `public/data/master-holdings.json`。前端用 `loadDataset` 读持仓，用 `loadCompanies` 在浏览器里对接公司库，算分档与排序。13F 解析、季度日历、选股排序都是纯函数，单测覆盖。

**Tech Stack:** Node 24（`node --test`）、React 18 + TypeScript + Vite、vitest + Testing Library、zod、GitHub Actions。

**Spec:** `docs/superpowers/specs/2026-12-05-master-holdings-design.md`

## Global Constraints

- SEC 请求头 `User-Agent: BusinessWeb-research admin@example.org`，不带个人信息；请求间隔 ≥150ms（低于 SEC 每秒 10 次上限）。
- 数据文件经 `writeDatasetFile` 写，规则登记在 `scripts/lib/dataset-specs/us.mjs`；前端经 `loadDataset` 读，并接 `PageDataFreshness`。
- 每处持仓数字带三个日期：持仓真实日（报告期末）、申报日、距今天数；外加下一期报告期末与申报截止日。
- 页首说明原文：「13F 是季度快照：持仓只代表报告期末那一天，之后可能已经买卖；只含美股多头与上市期权，看不到期货、外汇、债券和空头。不是当前仓位，不构成买卖建议。」
- 季度动作写成「2026Q2→Q3 加仓」，不写「最近加仓」。
- 宏观组不进选股排序。
- 共享工作区：另一会话在 `src/data/siteMap.ts` 等文件上有未提交改动。只暂存自己的文件，不切分支；`siteMap.ts` 只提交自己的改动块（见 Task 8）。
- 部署预算：本计划最多推送 2 次（Task 4 的数据 + 页面一起推、收尾修正一次）。

## Review Focus

1. **13F 金额单位变化**：2022Q4 及以前的信息表 `value` 以千美元计，之后以美元计。回溯 20 季时不换算，占比没问题，但市值会差 1000 倍 → Task 1 测试。
2. **大师本季没申报或保密申报**：该卡片显示「等待新一期」和上一期数据，不能报错或整页空白 → Task 5 测试。
3. **同一发行人多行**（A/C 类股、看涨/看跌期权行）：按 CUSIP 前 6 位合并股票行，期权行单列且不计入占比 → Task 1 测试。
4. **代码映射不到或非美国上市**：显示发行人名和「代码待核」，不显示加入按钮，不进分档 → Task 5 测试。
5. **公司库有该公司但缺情景价**（如 GRAL「事件观察」）：归「等价格」，赔率和门槛显示「—」，不能算出 NaN → Task 5 测试。

---

### Task 1: 13F 信息表解析与季度对比（纯函数）

**Files:**
- Create: `scripts/lib/masters-13f.mjs`
- Test: `scripts/lib/masters-13f.test.mjs`
- Create: `scripts/fixtures/masters-13f/infotable-2026q3.xml`、`infotable-2026q2.xml`、`infotable-2021q3-thousands.xml`（各 4–6 行，手写最小样例：含同发行人 A/C 两类股、一行 Put、一行只在 Q2 出现）

**Interfaces:**
- Produces:
  - `parseInfoTable(xml: string): Row13F[]`，`Row13F = { cusip: string, issuer: string, titleOfClass: string, value: number, shares: number, putCall: 'Put' | 'Call' | null }`。按 `localName` 取标签（信息表带命名空间前缀），不依赖第三方 XML 库，用正则或简易解析即可。
  - `aggregate(rows: Row13F[], period: string): Position[]`，`Position = { key: string /* CUSIP 前 6 位 */, cusip: string, issuer: string, value: number /* 美元 */, shares: number, weight: number /* 0–1，只按股票行合计 */, options: { putCall: 'Put' | 'Call', value: number }[] }`。`period <= '2022-12-31'` 时 `value × 1000`。
  - `diffPositions(prev: Position[] | null, cur: Position[]): { actions: Record<string, Action>, exits: Position[] }`，`Action = { kind: 'new' | 'add' | 'trim' | 'hold', sharesChangePct: number | null }`。股数变化 ≥ +10% 为 add，≤ −10% 为 trim，其余为 hold；`prev` 为 null 时全部 `kind: 'hold'`、`sharesChangePct: null`。
  - `quartersHeld(history: Position[][], key: string): number`：从最新一期往回数，连续出现的季度数（history[0] 为最新）。

- [ ] **Step 1: Write the failing tests**

```js
test('parseInfoTable 读出 CUSIP、金额、股数与期权标记', () => {
  const rows = parseInfoTable(read('infotable-2026q3.xml'))
  assert.equal(rows.length, 5)
  assert.deepEqual(rows.find(r => r.putCall === 'Put')?.cusip.length, 9)
})
test('aggregate 合并同发行人两类股、期权不计占比', () => {
  const pos = aggregate(parseInfoTable(read('infotable-2026q3.xml')), '2026-09-30')
  assert.equal(pos.filter(p => p.key === '02079K').length, 1)
  assert.ok(Math.abs(pos.reduce((s, p) => s + p.weight, 0) - 1) < 1e-9)
  assert.equal(pos.find(p => p.options.length)?.options[0].putCall, 'Put')
})
test('2022Q4 及以前的金额按千美元换算', () => {
  const pos = aggregate(parseInfoTable(read('infotable-2021q3-thousands.xml')), '2021-09-30')
  assert.equal(pos[0].value, 1234 * 1000)
})
test('diffPositions 分出新进、加仓、减仓、持平与清仓', () => {
  const { actions, exits } = diffPositions(q2, q3)
  assert.equal(actions['AAAAAA'].kind, 'new')
  assert.equal(actions['BBBBBB'].kind, 'add')   // 股数 +12%
  assert.equal(actions['CCCCCC'].kind, 'hold')  // 股数 −0.8%
  assert.deepEqual(exits.map(e => e.key), ['DDDDDD'])
})
test('quartersHeld 遇到缺席即停止', () => {
  assert.equal(quartersHeld([[a], [a], [], [a]], a.key), 2)
})
```

- [ ] **Step 2: Run** `node --test scripts/lib/masters-13f.test.mjs`，Expected: FAIL（模块不存在）
- [ ] **Step 3: Implement** 上述四个函数于 `scripts/lib/masters-13f.mjs`
- [ ] **Step 4: Run** 同上命令，Expected: PASS
- [ ] **Step 5: Commit** `git add scripts/lib/masters-13f.mjs scripts/lib/masters-13f.test.mjs scripts/fixtures/masters-13f && git commit -m "feat(masters-13f): 13F 信息表解析与季度对比"`

### Task 2: 13F 季度日历（申报截止日顺延）

**Files:**
- Create: `scripts/lib/thirteenf-calendar.mjs`
- Test: `scripts/lib/thirteenf-calendar.test.mjs`

**Interfaces:**
- Produces:
  - `nextPeriodEnd(period: string): string`（'2026-09-30' → '2026-12-31'）
  - `filingDeadline(period: string): string`：报告期末 + 45 天，遇周六、周日或美国联邦假日顺延到下一个工作日。
  - `usFederalHolidays(year: number): Set<string>`：元旦、马丁·路德·金日、总统日、阵亡将士纪念日、六月节、独立日、劳动节、哥伦布日、退伍军人节、感恩节、圣诞节；固定日期假日落在周六时前一天补休，落在周日时后一天补休。

- [ ] **Step 1: Write the failing tests**

```js
test('截止日顺延', () => {
  assert.equal(filingDeadline('2026-09-30'), '2026-11-16') // 11/14 周六 → 周一
  assert.equal(filingDeadline('2026-12-31'), '2027-02-16') // 2/14 周日、2/15 总统日
  assert.equal(filingDeadline('2026-03-31'), '2026-05-15')
  assert.equal(filingDeadline('2026-06-30'), '2026-08-14')
})
test('下一期报告期末', () => {
  assert.equal(nextPeriodEnd('2026-09-30'), '2026-12-31')
  assert.equal(nextPeriodEnd('2026-12-31'), '2027-03-31')
})
```

- [ ] **Step 2: Run** `node --test scripts/lib/thirteenf-calendar.test.mjs`，Expected: FAIL
- [ ] **Step 3: Implement** 三个函数（纯 UTC 日期运算）
- [ ] **Step 4: Run** 同上，Expected: PASS
- [ ] **Step 5: Commit** `git commit -m "feat(masters-13f): 13F 申报截止日历"`（只 add 这两个文件）

### Task 3: 抓取脚本、名单配置与 CUSIP 映射

**Files:**
- Create: `scripts/lib/masters-13f-config.mjs`
- Create: `scripts/masters-holdings.mjs`
- Test: `scripts/masters-holdings.test.mjs`
- Create: `data-raw/masters-13f/cusip-map.json`（首跑生成，提交）
- Modify: `scripts/lib/dataset-specs/us.mjs`（登记 `'master-holdings.json'`）

**Interfaces:**
- Consumes: Task 1 全部导出；Task 2 的 `nextPeriodEnd`、`filingDeadline`。
- Produces:
  - `MASTERS_13F: { slug: string, name: string, group: 'value' | 'macro', filer: string, cik: string }[]`。价值组 6 位的 CIK 从 `data-raw/masters-13f/masters_13f.py` 抄；宏观组 slug 与 `src/features/macro-masters/masters.ts` 一致（druckenmiller、dalio、marks、tudor-jones、soros、grantham），Duquesne CIK 1536411，其余 5 家在 EDGAR 公司检索核定后写入，并在注释里写核定日期。价值组 slug：buffett、duan-yongping、li-lu、ackman、akre、terry-smith。
  - `DECEASED: { slug: string, name: string, reason: string }[]`：templeton、zweig、kostolany，reason 写「已去世，没有 13F」。
  - `buildPayload({ fetchJson, fetchText, postJson, now, cusipMap }): Promise<{ payload: MasterHoldingsPayload, cusipMap: Record<string, CusipInfo> }>`，网络函数全部注入，测试不联网。
  - `MasterHoldingsPayload = { checkedAt: string, masters: MasterEntry[], deceased: typeof DECEASED }`
  - `MasterEntry = { slug, name, group, filer, cik, status: 'ok' | 'no-filing' | 'error', error?: string, period: string | null, filedAt: string | null, accession: string | null, edgarUrl: string | null, nextPeriod: string | null, nextDeadline: string | null, totalValue: number | null, holdings: HoldingRow[], exits: { key, issuer, ticker: string | null, prevWeight: number }[] }`
  - `HoldingRow = { key, cusip, issuer, ticker: string | null, exchCode: string | null, value, weight, shares, options, action: Action['kind'], sharesChangePct: number | null, quartersHeld: number }`
  - `CusipInfo = { ticker: string | null, exchCode: string | null, securityType: string | null }`

规则：
- 每位取 EDGAR `submissions/CIK##########.json`（含 `filings.files` 翻页）里报告期最新的两期 13F-HR，并往回取到 20 期用于 `quartersHeld`。同一报告期有 13F-HR/A 且其 `primary_doc.xml` 的 `amendmentType` 为 `RESTATEMENT` 时用修正版，否则用原始申报。
- 某位抓取失败时 `status: 'error'`，保留上次文件中该位的数据（脚本读取现有文件作为后备），其余照常。
- CUSIP 映射：只对缓存里没有的 CUSIP 调 `POST https://api.openfigi.com/v3/mapping`（`[{ idType: 'ID_CUSIP', idValue, exchCode: 'US' }]`，每批 ≤10 个），结果写回缓存。
- 写盘：`writeDatasetFile('public/data/master-holdings.json', payload)`；内容未变不写。dataset spec：`shape: 'inline', schemaVersion: 1, frequency: 'quarterly', calendar: 'days', expectedLagDays: 140, currency: 'USD'`，`derive` 的 `asOf` 取 `status === 'ok'` 的各位 `period` 的最小值，`status` 有任一 `error` 时为 `'partial'`。

- [ ] **Step 1: Write the failing tests**（用假 fetch 返回 Task 1 的 fixture）

```js
test('buildPayload 产出两期对比、日期与映射', async () => {
  const { payload } = await buildPayload(fakeNet())
  const d = payload.masters.find(m => m.slug === 'druckenmiller')
  assert.equal(d.period, '2026-09-30')
  assert.equal(d.nextPeriod, '2026-12-31')
  assert.equal(d.nextDeadline, '2027-02-16')
  assert.ok(d.holdings.every(h => typeof h.quartersHeld === 'number'))
})
test('单人抓取失败时保留旧数据并标 error', async () => {
  const { payload } = await buildPayload(fakeNet({ failCik: '1536411', previous: oldFile }))
  const d = payload.masters.find(m => m.slug === 'druckenmiller')
  assert.equal(d.status, 'error')
  assert.equal(d.period, oldFile.masters[0].period)
})
test('只为缓存里没有的 CUSIP 调 OpenFIGI', async () => {
  const net = fakeNet({ cusipMap: { '02079K305': { ticker: 'GOOGL', exchCode: 'US', securityType: 'Common Stock' } } })
  await buildPayload(net)
  assert.ok(!net.figiRequested.includes('02079K305'))
})
```

- [ ] **Step 2: Run** `node --test scripts/masters-holdings.test.mjs`，Expected: FAIL
- [ ] **Step 3: Implement** 配置、`buildPayload` 与 CLI 入口（`node scripts/masters-holdings.mjs [--dry-run]`）
- [ ] **Step 4: Run** 测试 PASS；再联网实跑 `node scripts/masters-holdings.mjs`，Expected: 12 位里价值组 6 位、德鲁肯米勒为 `ok`，德鲁肯米勒 NTRA 行 `shares === 3160666`、`period === '2026-09-30'`、`filedAt === '2026-11-16'`
- [ ] **Step 5: 抽查** 伯克希尔、H&H 两家前 3 大持仓与 `data-raw/masters-13f/output-2026-11-22.txt` 一致（占比误差 <0.2 个百分点）
- [ ] **Step 6: Run** `node --test scripts/dataset-specs-us.test.mjs` 与 `node scripts/migrate-dataset-envelope.mjs --check`，Expected: PASS / 无差异
- [ ] **Step 7: Commit** 配置、脚本、测试、spec 改动、`cusip-map.json`、`public/data/master-holdings.json`

### Task 4: 季度自动更新工作流

**Files:**
- Create: `.github/workflows/masters-holdings.yml`

**Interfaces:**
- Consumes: Task 3 的 CLI。

内容仿照 `.github/workflows/finra-short-volume.yml`：`cron: '0 6 16,21 2,5,8,11 *'` 加 `workflow_dispatch`；先跑 `node --test scripts/lib/masters-13f.test.mjs scripts/lib/thirteenf-calendar.test.mjs scripts/masters-holdings.test.mjs`，再跑脚本；只 `git add public/data/master-holdings.json data-raw/masters-13f/cusip-map.json`，无变化不提交；提交信息 `data(master-holdings): 13F 季度持仓 <最早报告期>`；推送用 `scripts/git-push-retry.sh`。

- [ ] **Step 1:** 写工作流
- [ ] **Step 2: Run** `npx --yes @action-validator/cli .github/workflows/masters-holdings.yml`（若仓库已有其他校验方式，按 `docs/data-maintenance.md` 用现有方式），Expected: 无错误
- [ ] **Step 3:** 在 `docs/data-maintenance.md` 的数据表里加一行（文件、频率、命令、工作流），与工作流一起提交

### Task 5: 前端数据层：类型、新鲜度、选股排序

**Files:**
- Create: `src/features/master-holdings/types.ts`（zod schema，与 Task 3 的 payload 一致）
- Create: `src/features/master-holdings/load.ts`
- Create: `src/features/master-holdings/freshness.ts`
- Create: `src/features/master-holdings/picks.ts`
- Test: `src/features/master-holdings/freshness.test.ts`、`picks.test.ts`

**Interfaces:**
- Consumes: Task 3 的 payload 形状；`loadDataset`（`src/utils/dataJson.ts`）；`loadCompanies`、`Company`（`src/data/companies.ts`）；`scenarioPoint`（`src/data/scenarioPrice.ts`）；`parseRating`（`src/features/research/rating.ts`）；`CandidateMarket`。
- Produces:
  - `useMasterHoldings(): { state: 'loading' } | { state: 'error', message: string } | { state: 'ok', data: MasterHoldingsPayload, meta: DatasetMeta }`
  - `freshnessOf(m: MasterEntry, checkedAt: string, today: string): { level: 'latest' | 'awaiting' | 'stale', daysSincePeriod: number | null }`：`today <= nextDeadline` 为 latest；`today > nextDeadline` 且 `checkedAt >= nextDeadline` 为 awaiting；`today > nextDeadline + 3 天` 且 `checkedAt < nextDeadline` 为 stale；`today` 在截止日后 1–3 天且未检查也算 awaiting。
  - `quarterLabel(period: string): string`（'2026-09-30' → '2026Q3'）；`actionLabel(prevPeriod, period, kind): string`（→「2026Q2→Q3 加仓」，new 为「新进」，hold 为「持平」）。
  - `buildPicks(masters: MasterEntry[], companies: Company[], lists: { us: Set<string>, ndx: Set<string> }): Pick[]`
  - `Pick = { ticker: string | null, issuer: string, holders: { slug: string, name: string, weight: number, action: string, quartersHeld: number }[], sumWeight: number, maxQuartersHeld: number, addedThisQuarter: boolean, company: { market: CandidateMarket, code: string, name: string, rating: string } | null, price: number | null, bear: number | null, base: number | null, ratio: number | null, threshold: number | null, tier: 'buy' | 'wait' | 'unresearched' | 'avoid', candidate: { market: CandidateMarket, code: string } | null }`

排序规则（写死，页面原样展示）：
- 只用 `group === 'value'` 且 `status !== 'no-filing'` 的大师；只取股票行（期权不算）。
- 按 `ticker` 合并；`ticker` 为 null 的按 `key` 合并，`tier` 固定为 `unresearched`，`candidate` 为 null。
- 公司库查找顺序 us → ndx → adr，按 `code === ticker`（`BRK-B`/`BRK.B` 视为同一）。
- `bear`/`base` 取名称为「悲观」「基准」的情景价 `scenarioPoint`；`threshold = (base + 2 × bear) / 3`；`ratio` 只在 `bear < price < base` 时为 `(base − price) / (price − bear)`，否则 null；任一缺失则为 null。
- `tier`：`parseRating(rating).level === 'avoid'` → avoid；否则 `price != null && threshold != null && (price <= threshold || (ratio ?? 0) >= 2)` → buy；否则有公司 → wait；无公司 → unresearched。
- 排序：tier（buy > wait > unresearched > avoid）→ `sumWeight` 降序 → `holders.length` 降序 → `maxQuartersHeld` 降序 → `addedThisQuarter` 优先。
- `candidate`：有公司用公司的 market/code；没有公司且 `exchCode === 'US'` 时，`lists.us` 有为 us，`lists.ndx` 有为 ndx，否则 adr；其他为 null。

- [ ] **Step 1: Write the failing tests**

```ts
it('截止日前为最新，截止后已检查为等待，漏检超 3 天为过期', () => {
  const m = { ...base, period: '2026-09-30', nextDeadline: '2027-02-16' }
  expect(freshnessOf(m, '2026-12-01T00:00:00Z', '2026-12-05').level).toBe('latest')
  expect(freshnessOf(m, '2027-02-17T06:00:00Z', '2027-02-18').level).toBe('awaiting')
  expect(freshnessOf(m, '2026-12-01T00:00:00Z', '2027-02-20').level).toBe('stale')
  expect(freshnessOf(m, '2026-12-01T00:00:00Z', '2026-12-05').daysSincePeriod).toBe(66)
})
it('季度动作写成具体季度', () => {
  expect(actionLabel('2026-06-30', '2026-09-30', 'add')).toBe('2026Q2→Q3 加仓')
})
it('多人重仓且现价低于门槛排第一档', () => {
  const picks = buildPicks([buffett, duan], [companyAAPL({ price: 150, bear: 120, base: 240 })], lists)
  expect(picks[0]).toMatchObject({ ticker: 'AAPL', tier: 'buy', holders: expect.arrayContaining([expect.anything(), expect.anything()]) })
})
it('宏观组不进排序', () => {
  expect(buildPicks([druckenmillerOnlyNTRA], [], lists)).toEqual([])
})
it('缺情景价归等价格，赔率与门槛为 null', () => {
  const [p] = buildPicks([holderOf('GRAL')], [companyNoScenarios('GRAL')], lists)
  expect(p).toMatchObject({ tier: 'wait', ratio: null, threshold: null })
})
it('代码映射不到的归未研究且不能加入候选', () => {
  const [p] = buildPicks([holderUnmapped()], [], lists)
  expect(p).toMatchObject({ tier: 'unresearched', candidate: null, ticker: null })
})
it('未申报的大师不计入', () => {
  expect(buildPicks([{ ...buffett, status: 'no-filing', holdings: [] }], [], lists)).toEqual([])
})
```

- [ ] **Step 2: Run** `npx vitest run src/features/master-holdings`，Expected: FAIL
- [ ] **Step 3: Implement** 四个文件
- [ ] **Step 4: Run** 同上，Expected: PASS
- [ ] **Step 5: Commit**

### Task 6: 「大师持仓」页签

**Files:**
- Modify: `src/pages/MacroMasters.data.ts`（`MastersView` 加 `'holdings'`，`MASTER_VIEWS` 加 `{ id: 'holdings', label: '大师持仓' }`）
- Modify: `src/pages/MacroMasters.tsx`（`view` 解析支持 `?view=holdings`，渲染懒加载的 `MasterHoldings`）
- Create: `src/pages/MasterHoldings.tsx`
- Create: `src/features/master-holdings/PicksTable.tsx`、`CrossSummary.tsx`、`MasterCards.tsx`
- Create: `src/styles/master-holdings.css`
- Test: `src/pages/MasterHoldings.test.tsx`

**Interfaces:**
- Consumes: Task 5 全部导出；`useCandidates(true)` 的 `items` 与 `toggle(market, code)`；`hasCandidate`；`CandidateButton`；`PageDataFreshness`；`loadCompanies`。
- Produces: 默认导出 `MasterHoldings({ tabs }: { tabs: React.ReactNode }): JSX.Element`；URL 参数 `master=<slug>` 选中某位大师卡片并滚动到它。

页面结构按设计文档「页面」一节的草图：顶部说明（Global Constraints 的原文）、日期条（持仓真实日取最早，列出各人申报日范围、下一期截止日）、三层内容。选股表分档筛选：全部 / 可研究买入 / 等价格 / 未研究；每行公司名链接到 `/research-notes/<market>/<code>`，未研究的不链。排序规则以一段文字放在表下。宏观组在跨大师汇总里单独一栏，显示指数类、黄金、现金类 ETF 与期权行的季度增减（按发行人名关键字 SPDR S&P 500 / INVESCO QQQ / ISHARES RUSSELL / GOLD / MINERS / TREASURY 归类，归不进的进「其他」）。

- [ ] **Step 1: Write the failing tests**（mock `useMasterHoldings` 与 `loadCompanies`）

```ts
it('显示页首说明和持仓真实日', async () => {
  render(<MasterHoldings tabs={null} />)
  expect(await screen.findByText(/持仓只代表报告期末那一天/)).toBeInTheDocument()
  expect(screen.getAllByText(/2026-09-30/).length).toBeGreaterThan(0)
  expect(screen.getByText(/下一期.*2027-02-16/)).toBeInTheDocument()
})
it('选股表按分档筛选并可加入候选', async () => {
  render(<MasterHoldings tabs={null} />)
  await userEvent.click(await screen.findByRole('button', { name: '可研究买入' }))
  expect(screen.getAllByRole('row').length).toBeGreaterThan(1)
  await userEvent.click(screen.getAllByRole('button', { name: /加入候选/ })[0])
  expect(toggle).toHaveBeenCalled()
})
it('已去世的三位注明原因', async () => {
  render(<MasterHoldings tabs={null} />)
  expect(await screen.findByText(/邓普顿.*已去世，没有 13F/)).toBeInTheDocument()
})
it('过期卡片标红并给出 EDGAR 链接', async () => { /* checkedAt 早于 nextDeadline、today 晚 4 天 */ })
```

- [ ] **Step 2: Run** `npx vitest run src/pages/MasterHoldings.test.tsx src/pages/MacroMasters.test.tsx`，Expected: 新测试 FAIL
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run** 同上，Expected: PASS
- [ ] **Step 5: 视觉自查** `npm run dev`，打开 `/invest/macro-masters?view=holdings`，桌面与 390px 宽各截图一张，无横向滚动
- [ ] **Step 6: Commit**

### Task 7: 大师详情页持仓摘要

**Files:**
- Create: `src/features/master-holdings/MasterHoldingsSummary.tsx`
- Modify: `src/pages/MacroMasterDetail.tsx`（在「核心思路」之后插入）
- Test: `src/pages/MacroMasterDetail.test.tsx`（追加）

**Interfaces:**
- Consumes: `useMasterHoldings`、`freshnessOf`、`actionLabel`。
- Produces: `MasterHoldingsSummary({ slug }: { slug: string }): JSX.Element | null`：有 13F 的显示前 10 大持仓、本季新进与清仓、三个日期、新鲜度，链接到 `/invest/macro-masters?view=holdings&master=<slug>`；`DECEASED` 中的显示一句原因；其余返回 null。

- [ ] **Step 1: Write the failing tests**：德鲁肯米勒详情页出现「最新 13F 持仓」和「2026-09-30」；邓普顿详情页出现「已去世，没有 13F」
- [ ] **Step 2: Run** `npx vitest run src/pages/MacroMasterDetail.test.tsx`，Expected: FAIL
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run**，Expected: PASS
- [ ] **Step 5: Commit**

### Task 8: 站点登记、全量验证与发布

**Files:**
- Modify: `src/data/siteMap.ts`（在 `/invest/macro-masters` 附近加 `{ path: '/invest/macro-masters?view=holdings', label: '大师持仓', tab: '大师持仓', short: '13F 持仓与优中选优', tabOf: '/invest/macro-masters', desc: '12 位投资人的 13F 季度持仓、季度变化与跨大师汇总，和公司库对接筛出可研究买入的公司；持仓只代表报告期末那一天，不是当前仓位，不构成买卖建议' }`）
- Modify: `src/data/siteUpdates.ts`（加一条 2026-12 更新说明）

- [ ] **Step 1:** 查 `git status --short src/data/siteMap.ts src/data/siteUpdates.ts`。若另一会话的改动仍未提交：改完后用 `git diff src/data/siteMap.ts > /tmp/...patch`，手工删掉不属于本任务的块，再 `git apply --cached <patch>` 只暂存自己的块
- [ ] **Step 2: Run** `npx vitest run src/data/siteMap.test.ts`，Expected: PASS
- [ ] **Step 3: Run** 全量 `npx vitest run`、`npx tsc --noEmit -p tsconfig.json`、`node --test scripts/lib/masters-13f.test.mjs scripts/lib/thirteenf-calendar.test.mjs scripts/masters-holdings.test.mjs`，Expected: 全部 PASS
- [ ] **Step 4: Run** `npm run build:pages`，Expected: 成功，`dist` 中有 `data/master-holdings.json`
- [ ] **Step 5: Commit** 并推送 `main`（与精准肿瘤公司库改动合为一次推送，若用户已同意推送）
- [ ] **Step 6: 线上核对**：`git ls-remote origin main deploy` 两个 SHA 相同后，用 Playwright（`~/.openclaw/openclaw-mission-control` 的 playwright-core）打开 `https://business-web-black.vercel.app/invest/macro-masters?view=holdings`，确认页面出现「持仓只代表报告期末那一天」与「2026-09-30」，并检查 `data/master-holdings.json` 返回的是 JSON 而不是 HTML
