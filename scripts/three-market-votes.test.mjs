// L-117：票规则回放（冻结快照 → f_series 逐月零差）+ 前推台账只追加 + 生产口径核对。
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import {
  FIRST_JUDGE, HIBOR_DAILY_PAGESIZE, LATE_DAYS, LATEST_FIRST_JUDGE, LATEST_SIGNAL_THROUGH,
  RETURN_THROUGH, SINCE, addMonth, buildRecord, daysPastMonthEnd, fSeriesForReturns,
  freezeMonth, frozenViolations, hiborDailyListUrl, lastByMonth, lastTradingDayOfMonth,
  liquidityNativeReady, liquidityUnfavorable, marketReading, monthReady, monthSettled,
  monthlyFfill, monthlyFfillToLastObs, pendingMonths, returnTargetForMissingSignal,
  returnTargetFromSignal, shareFromVotes, trendUnfavorable, valuationUnfavorableStrict,
} from './lib/three-market-votes.mjs'
import { beijingDate, leguleguToken } from './lib/legulegu-token.mjs'

const root = p => fileURLToPath(new URL(`../${p}`, import.meta.url))
const readGz = rel => JSON.parse(gunzipSync(readFileSync(root(rel))).toString('utf8'))
const readJson = rel => JSON.parse(readFileSync(root(rel), 'utf8'))

function loadStudyInputs() {
  const A = readGz('docs/research/cn-us-allocation-2026-11-30/inputs.json.gz')
  const O = readGz('docs/research/hk-timing-2026-11-30/inputs.json.gz')
  const S = readGz('docs/research/three-market-sizing-2026-12-01/inputs.json.gz')
  const realtime = readJson('docs/research/robustness-2026-11-25/inputs.json').realtime

  const peA = new Map()
  for (const r of A.lg_pe_csi300) {
    if (r[1] == null) continue
    peA.set(String(r[0]).slice(0, 7), { date: String(r[0]).slice(0, 10), value: Number(r[1]) })
  }
  const pxA = lastByMonth(A.csi_000300)
  const irRaw = new Map()
  for (const r of A.fred_ir3tib01cnm156n) {
    if (r[1] == null) continue
    irRaw.set(String(r[0]).slice(0, 7), { date: String(r[0]).slice(0, 10), value: Number(r[1]) })
  }
  const rateA = monthlyFfill(irRaw, '1970-01', '2026-11')

  const peH = lastByMonth(S.eniu_hsi_pe)
  const pxH = lastByMonth(O.yahoo_hsi_daily)
  const hibRaw = new Map()
  for (const r of O.hkma_hibor_month_end) {
    if (r[1] == null) continue
    hibRaw.set(String(r[0]).slice(0, 7), { date: `${String(r[0]).slice(0, 7)}-01`, value: Number(r[1]) })
  }
  const rateH = monthlyFfill(hibRaw, '1996-07', '2026-11')

  const tiers = new Map()
  for (const r of realtime) {
    if (r?.d && r.pageFinal) tiers.set(r.d, r.pageFinal)
  }

  return {
    A: { pe: peA, px: pxA, rate: rateA },
    H: { pe: peH, px: pxH, rate: rateH },
    tiers,
    raw: { rateA: irRaw, rateH: hibRaw },
  }
}

test('估值 / 趋势票：窗口边界与 run.py 一致', () => {
  const pe = new Map()
  for (let i = 0; i < 30; i += 1) pe.set(addMonth('2005-01', i), { date: `${addMonth('2005-01', i)}-28`, value: 10 + i * 0.1 })
  assert.equal(valuationUnfavorableStrict(pe, '2005-12'), null) // 12 个月 < 24
  assert.equal(typeof valuationUnfavorableStrict(pe, '2006-12'), 'boolean') // 2005-01..2006-12 = 24 → 有读数

  const px = new Map()
  for (let i = 0; i < 12; i += 1) px.set(addMonth('2007-01', i), { date: `${addMonth('2007-01', i)}-28`, value: 100 + i })
  assert.equal(trendUnfavorable(px, '2007-09'), null) // 9 个月
  assert.equal(trendUnfavorable(px, '2007-10'), false) // 价格在均线上方（递增）
})

test('C1 / C2 由票数合成', () => {
  const votes = { valuation: true, trend: false, liquidity: false, global: false }
  assert.equal(shareFromVotes(votes, 'C1'), 0.75)
  assert.equal(shareFromVotes(votes, 'C2'), 1)
  assert.equal(shareFromVotes({ valuation: true, trend: true, liquidity: true, global: false }, 'C2'), 0)
})

test('回放：研究冻结快照 → results.json f_series.C1 / C2 逐月零差', () => {
  const inputs = loadStudyInputs()
  const expected = readJson('docs/research/three-market-sizing-2026-12-01/results.json').f_series
  // results.json 的键是收益月 t，值是信号月 t−1 的仓位
  const got = fSeriesForReturns(inputs, { from: '2007-04', to: '2026-10' })
  for (const rule of ['C1', 'C2']) {
    for (const market of ['A', 'H']) {
      const want = expected[rule][market]
      const months = Object.keys(want).sort()
      assert.equal(Object.keys(got[rule][market]).length, months.length, `${rule}.${market} 月数`)
      for (const m of months) {
        assert.equal(got[rule][market][m], want[m], `${rule}.${market}.${m}: got ${got[rule][market][m]} want ${want[m]}`)
      }
    }
  }
})

test('前推台账：只追加、已冻结行改写被检出；起点前不写；未就绪 break 不跳月', () => {
  const pe = new Map([['2026-11', { date: '2026-11-30', value: 12 }], ['2026-12', { date: '2026-12-31', value: 12 }]])
  for (let i = 0; i < 130; i += 1) {
    const m = addMonth('2016-01', i)
    if (!pe.has(m)) pe.set(m, { date: `${m}-28`, value: 12 })
  }
  const px = new Map(pe)
  const rate = new Map()
  for (const m of pe.keys()) rate.set(m, { date: lastTradingDayOfMonth(m, 'cn'), value: 2 })
  const tiers = new Map([['2026-11', 'neutral'], ['2026-12', 'lean-defense'], ['2027-01', 'offense']])
  const series = { A: { pe, px, rate }, H: { pe, px, rate }, tiers }
  const sources = {
    A: { pe: 'test', px: 'test', rate: 'test' },
    H: { pe: 'test', px: 'test', rate: 'test' },
    tier: 'test',
  }
  const liveRows = [
    { d: '2026-11', final: 'neutral', status: 'official' },
    { d: '2026-12', final: 'lean-defense', status: 'official' },
  ]
  const first = buildRecord({ previous: null, series, sources, today: '2027-01-05', generatedAt: 't0', liveRows })
  assert.deepEqual(first.rows.map(r => r.month), ['2026-12']) // SINCE=2026-12，不写 2026-11
  assert.equal(first.rows[0].markets.A.share, marketReading({ pe, px, rate, tier: 'lean-defense' }, '2026-12').share)
  assert.equal(first.since, SINCE)
  assert.equal(first.firstJudge, FIRST_JUDGE)
  assert.equal(first.returnThrough, RETURN_THROUGH)
  assert.equal(first.returns[0]?.month, '2027-01')
  assert.equal(first.returns[0]?.fA, first.rows[0].markets.A.share)
  assert.equal(first.returns[0]?.weights.cash, returnTargetFromSignal(first.rows[0]).weights.cash)
  assert.ok(!String(first.returns[0].weights.cash).includes('000000000'))

  const again = buildRecord({ previous: first, series, sources, today: '2027-01-06', generatedAt: 't1', liveRows })
  assert.deepEqual(again.rows, first.rows)
  assert.deepEqual(frozenViolations(first, again), [])

  const tampered = { ...again, rows: [{ ...again.rows[0], markets: { ...again.rows[0].markets, A: { ...again.rows[0].markets.A, share: 0 } } }] }
  assert.deepEqual(frozenViolations(first, tampered), ['2026-12'])

  const missTampered = { ...again, missing: [] }
  const withMiss = { ...again, missing: [{ month: '2027-01', reasons: ['x'], markedAt: '2027-02-01' }] }
  assert.deepEqual(frozenViolations(withMiss, missTampered), ['missing 2027-01'])
  const retTampered = { ...again, returns: [{ ...again.returns[0], fA: 0 }] }
  assert.deepEqual(frozenViolations(again, retTampered), ['returns 2027-01'])

  // 缺 2027-01 正式档：即使后面有 2027-02 也不跳过追加（today 仍在宽限内 → blocked，不 missing）
  const liveGap = [
    ...liveRows,
    { d: '2027-02', final: 'offense', status: 'official' },
  ]
  const peGap = new Map([...pe, ['2027-01', { date: '2027-01-29', value: 12 }], ['2027-02', { date: '2027-02-26', value: 12 }]])
  const rateGap = new Map([...rate, ['2027-01', { date: '2027-01-29', value: 2 }], ['2027-02', { date: '2027-02-26', value: 2 }]])
  const withGap = buildRecord({
    previous: first,
    series: {
      ...series,
      A: { pe: peGap, px: peGap, rate: rateGap },
      H: { pe: peGap, px: peGap, rate: rateGap },
    },
    sources,
    today: '2027-02-05',
    generatedAt: 't2',
    liveRows: liveGap,
  })
  assert.deepEqual(withGap.rows.map(r => r.month), ['2026-12'])
  assert.equal(withGap.blocked?.month, '2027-01')
  assert.ok(withGap.blocked.reasons.some(r => /正式定档/.test(r)))
  assert.equal(withGap.newlyMissing.length, 0)
})

test('freezeMonth 带上输入值与来源', () => {
  const pe = new Map()
  for (let i = 0; i < 130; i += 1) pe.set(addMonth('2016-01', i), { date: `${addMonth('2016-01', i)}-28`, value: 10 })
  const px = new Map(pe)
  const rate = new Map([...pe.keys()].map(m => [m, { date: `${m}-01`, value: 1.5 }]))
  const series = { A: { pe, px, rate }, H: { pe, px, rate }, tiers: new Map([['2026-10', 'offense']]) }
  const sources = { A: { pe: 'lg', px: 'csi', rate: 'shibor' }, H: { pe: 'eniu', px: 'hsi', rate: 'hibor' }, tier: 'v22' }
  const row = freezeMonth('2026-10', series, sources, { tierStatus: 'official', frozenAt: '2026-11-01' })
  assert.equal(row.markets.A.inputs.pe.source, 'lg')
  assert.equal(row.markets.H.inputs.rate.source, 'hibor')
  assert.equal(row.markets.A.inputs.tier.value, 'offense')
  assert.equal(row.frozenAt, '2026-11-01')
})

test('港股月末价：生产 hsi.daily lastByMonth 与研究 yahoo_hsi_daily 近月一致；hsi.monthly 已按当地时间订正后与 daily 一致', () => {
  const ih = readJson('public/data/index-history.json')
  const study = lastByMonth(readGz('docs/research/hk-timing-2026-11-30/inputs.json.gz').yahoo_hsi_daily)
  const fromDaily = lastByMonth(ih.indexes.hsi.daily)
  const fromMonthly = lastByMonth(ih.indexes.hsi.monthly)
  // 研究快照取于 2026-11-30 当天，最后一个月可能还没收盘（快照里是月中最新价），只比较它之前的完整月份
  const studyLast = [...study.keys()].sort().at(-1)
  const overlap = [...fromDaily.keys()].filter(m => study.has(m) && m >= '2025-01' && m < studyLast).sort()
  assert.ok(overlap.length >= 6, `重叠近月太少：${overlap.length}`)
  const near = (a, b) => Math.abs(a - b) < 0.05
  for (const m of overlap) {
    assert.ok(near(fromDaily.get(m).value, study.get(m).value), `daily ${m}: ${fromDaily.get(m).value} vs ${study.get(m).value}`)
  }
  // 2026-12-01 起 index-history 的雅虎月线按交易所当地时间标日期（scripts/fix-index-monthly-labels.mjs），与 daily 月末一致；
  // 台账仍只用 daily（monthly 末行可能是当月未收盘的最新价）
  for (const m of overlap) {
    if (fromMonthly.has(m) && m < [...fromDaily.keys()].sort().at(-1)) assert.ok(near(fromMonthly.get(m).value, fromDaily.get(m).value), `monthly ${m}: ${fromMonthly.get(m).value} vs daily ${fromDaily.get(m).value}`)
  }
  assert.ok(near(fromDaily.get('2026-10')?.value, 23294.42))
})

test('利率：ffill 不到未发布月；冻结要求 M 与 M−3 原生值', () => {
  const raw = new Map([
    ['2026-08', { date: '2026-08-01', value: 1.0 }],
    ['2026-09', { date: '2026-09-01', value: 1.2 }],
    // 缺 2026-10 内部缺口
    ['2026-11', { date: '2026-11-01', value: 2.5 }],
  ])
  const filled = monthlyFfillToLastObs(raw, '2026-08', '2026-12')
  assert.ok(filled.has('2026-10')) // 内部缺口可填
  assert.equal(filled.get('2026-10').value, 1.2)
  assert.equal(filled.get('2026-11').value, 2.5)
  assert.equal(filled.has('2026-12'), false) // 未发布月不填

  assert.equal(liquidityNativeReady(raw, '2026-11'), true) // 11 与 8 都有
  assert.equal(liquidityNativeReady(raw, '2026-12'), false) // 12 无原生
  // 若错误地把 12 填成 11：票会变成「11 减 9」
  const bad = monthlyFfill(raw, '2026-08', '2026-12')
  assert.equal(bad.get('2026-12').value, 2.5)
  assert.equal(liquidityUnfavorable(bad, '2026-12'), liquidityUnfavorable(filled, '2026-11'))
})

test('过期未就绪写入 missing；下一收益月沿用权重；pendingMonths 不含已 missing', () => {
  const pe = new Map()
  for (let m = '2016-01'; m <= '2027-02'; m = addMonth(m, 1)) {
    pe.set(m, { date: lastTradingDayOfMonth(m, 'cn'), value: 12 })
  }
  const px = new Map(pe)
  const rate = new Map([...pe.keys()].map(m => [m, { date: lastTradingDayOfMonth(m, 'cn'), value: 2 }]))
  const sources = { A: { pe: 't', px: 't', rate: 't' }, H: { pe: 't', px: 't', rate: 't' }, tier: 't' }
  // 先冻 2026-12，再让 2027-01 missing
  const live12 = [{ d: '2026-12', final: 'offense', status: 'official' }]
  const series = { A: { pe, px, rate }, H: { pe, px, rate }, tiers: new Map([['2026-12', 'offense']]) }
  const first = buildRecord({ previous: null, series, sources, today: '2027-01-05', generatedAt: 't0', liveRows: live12 })
  assert.equal(first.rows[0]?.month, '2026-12')
  assert.ok(daysPastMonthEnd('2027-01', '2027-02-15') > LATE_DAYS)
  const late = buildRecord({
    previous: first, series, sources, today: '2027-02-15', generatedAt: 't1', liveRows: live12, lateDays: LATE_DAYS,
  })
  assert.equal(late.newlyMissing[0]?.month, '2027-01')
  const missRet = late.returns.find(r => r.signalMonth === '2027-01')
  assert.equal(missRet?.signalStatus, 'missing')
  assert.equal(missRet?.carryFrom, '2026-12')
  assert.equal(missRet?.fA, first.rows[0].markets.A.share)
  assert.equal(missRet?.month, '2027-02')
  // 尚无成功月时 missing → f≡1
  const bare = returnTargetForMissingSignal('2026-12', [], '2027-01-15')
  assert.equal(bare.fA, 1)
  assert.equal(bare.fH, 1)
  assert.equal(bare.carryFrom, null)
  assert.deepEqual(pendingMonths(late, '2027-02-16'), [])
  assert.deepEqual(pendingMonths(late, '2027-03-01'), ['2027-02'])
  assert.equal(LATEST_SIGNAL_THROUGH, '2031-11')
  assert.equal(LATEST_FIRST_JUDGE, '2032-01')
})

test('HIBOR 日度取数：单页 pagesize=100，URL 不分页', () => {
  assert.equal(HIBOR_DAILY_PAGESIZE, 100)
  const url = hiborDailyListUrl()
  assert.match(url, /pagesize=100/)
  assert.match(url, /offset=0/)
  assert.match(url, /sortorder=desc/)
  assert.equal(url.includes('offset=1000'), false)
  // 约 4 个月营业日（单页额度内）→ lastByMonth 覆盖 M 与 M−3
  const daily = []
  for (let d = new Date(Date.UTC(2026, 10, 30)); daily.length < 90; d.setUTCDate(d.getUTCDate() - 1)) {
    if (d.getUTCDay() === 0 || d.getUTCDay() === 6) continue
    daily.push([d.toISOString().slice(0, 10), 2 + daily.length * 0.001])
  }
  daily.reverse()
  assert.ok(daily.length <= HIBOR_DAILY_PAGESIZE)
  const by = lastByMonth(daily)
  assert.ok(by.has('2026-11'))
  assert.ok(by.has('2026-08'), '单页应覆盖约 4 个月（含 M−3）')
  assert.ok(liquidityNativeReady(by, '2026-11'))
})

test('数据源适配：FRED IR3TIB01CNM156N vs 生产 Shibor3m 流动性票 2007-04～2026-09', () => {
  const A = readGz('docs/research/cn-us-allocation-2026-11-30/inputs.json.gz')
  const cn = readJson('public/data/cn-market-data.json')
  const fredRaw = new Map()
  for (const r of A.fred_ir3tib01cnm156n) {
    if (r[1] == null) continue
    fredRaw.set(String(r[0]).slice(0, 7), { date: String(r[0]).slice(0, 10), value: Number(r[1]) })
  }
  const fred = monthlyFfill(fredRaw, '1970-01', '2026-11')
  const shRaw = new Map()
  for (const [d, v] of cn.series.cnShibor3m.history) {
    shRaw.set(d.slice(0, 7), { date: d.slice(0, 10), value: Number(v) })
  }
  const shibor = monthlyFfill(shRaw, '2006-10', '2026-09')

  let n = 0
  let fredUnf = 0
  let shUnf = 0
  let diff = 0
  for (let m = '2007-04'; m <= '2026-09'; m = addMonth(m, 1)) {
    if (!fred.has(m) || !shibor.has(m)) continue
    if (!fred.has(addMonth(m, -3)) || !shibor.has(addMonth(m, -3))) continue
    n += 1
    const a = liquidityUnfavorable(fred, m)
    const b = liquidityUnfavorable(shibor, m)
    if (a) fredUnf += 1
    if (b) shUnf += 1
    if (a !== b) diff += 1
  }
  assert.equal(n, 234)
  assert.equal(fredUnf, 19)
  assert.equal(shUnf, 12)
  assert.equal(diff, 13)
})

test('leguleguToken = md5(北京日期)', () => {
  const now = new Date('2026-12-01T04:00:00Z') // 北京 12:00
  assert.equal(beijingDate(now), '2026-12-01')
  assert.equal(leguleguToken(now), createHash('md5').update('2026-12-01').digest('hex'))
})

test('monthReady：利率缺原生月则未就绪', () => {
  const pe = new Map([['2026-12', { date: '2026-12-31', value: 10 }]])
  const px = new Map(pe)
  const rateFilled = new Map([
    ['2026-09', { date: '2026-09-30', value: 1 }],
    ['2026-12', { date: '2026-11-01', value: 2 }], // 假填
  ])
  const rateRaw = new Map([['2026-09', { date: '2026-09-30', value: 1 }], ['2026-11', { date: '2026-11-30', value: 2 }]])
  const check = monthReady('2026-12', {
    peA: pe, peH: pe, pxA: px, pxH: px,
    rateA: rateFilled, rateH: rateFilled,
    rateARaw: rateRaw, rateHRaw: rateRaw,
    official: { d: '2026-12', status: 'official', final: 'neutral' },
  })
  assert.equal(check.ready, false)
  assert.ok(check.reasons.some(r => /利率缺/.test(r)))
})

test('monthReady：月中数据不能冻结（仅日期在月内不够）', () => {
  const pe = new Map([['2026-12', { date: '2026-12-02', value: 10 }]])
  const px = new Map([['2026-12', { date: '2026-12-02', value: 100 }]])
  const rate = new Map([
    ['2026-09', { date: '2026-09-30', value: 1.5 }],
    ['2026-12', { date: '2026-12-15', value: 2.0 }],
  ])
  assert.equal(monthSettled(pe, '2026-12', 'cn'), false)
  assert.equal(monthSettled(rate, '2026-12', 'cn'), false)
  const check = monthReady('2026-12', {
    peA: pe, peH: pe, pxA: px, pxH: px,
    rateA: rate, rateH: rate, rateARaw: rate, rateHRaw: rate,
    official: { d: '2026-12', status: 'official', final: 'neutral' },
  })
  assert.equal(check.ready, false)
  assert.ok(check.reasons.some(r => /未结算/.test(r)))

  // 有更晚月 → 结算
  const peDone = new Map([...pe, ['2027-01', { date: '2027-01-05', value: 11 }]])
  assert.equal(monthSettled(peDone, '2026-12', 'cn'), true)
  // 观测日 = 月末交易日 → 结算
  const peEnd = new Map([['2026-12', { date: lastTradingDayOfMonth('2026-12', 'cn'), value: 10 }]])
  assert.equal(monthSettled(peEnd, '2026-12', 'cn'), true)
})

test('HKMA 日度 hibor_fixing_1m 月末 = 研究月度 ir_1m（2026-08/09/10）', () => {
  const study = Object.fromEntries(
    readGz('docs/research/hk-timing-2026-11-30/inputs.json.gz').hkma_hibor_month_end
      .map(r => [String(r[0]).slice(0, 7), Number(r[1])]),
  )
  // 用已核对的月末点构造日度序列（含月中噪声），lastByMonth 应落到公报值
  const daily = [
    ['2026-08-15', 2.9],
    ['2026-08-31', 2.85],
    ['2026-09-10', 2.95],
    ['2026-09-30', 3.00518],
    ['2026-10-15', 2.8],
    ['2026-10-30', 2.70923],
    ['2026-11-02', 2.7],
  ]
  const byMonth = lastByMonth(daily)
  for (const m of ['2026-08', '2026-09', '2026-10']) {
    assert.equal(byMonth.get(m).value, study[m], m)
  }
  assert.equal(byMonth.get('2026-08').date, '2026-08-31')
  assert.equal(byMonth.get('2026-10').date, '2026-10-30')
})
