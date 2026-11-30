// L-117：票规则回放（冻结快照 → f_series 逐月零差）+ 前推台账只追加。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import {
  SINCE, addMonth, buildRecord, fSeriesForReturns, freezeMonth, frozenViolations, lastByMonth, marketReading,
  monthlyFfill, shareFromVotes, trendUnfavorable, valuationUnfavorableStrict,
} from './lib/three-market-votes.mjs'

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

test('前推台账：只追加、已冻结行改写被检出；起点前不写', () => {
  const pe = new Map([['2026-11', { date: '2026-11-30', value: 12 }], ['2026-12', { date: '2026-12-31', value: 12 }]])
  // 填满 24+ 个月估值窗与 10 个月趋势窗
  for (let i = 0; i < 130; i += 1) {
    const m = addMonth('2016-01', i)
    if (!pe.has(m)) pe.set(m, { date: `${m}-28`, value: 12 })
  }
  const px = new Map(pe)
  const rate = new Map()
  for (const m of pe.keys()) rate.set(m, { date: `${m}-01`, value: 2 })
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

  const again = buildRecord({ previous: first, series, sources, today: '2027-01-06', generatedAt: 't1', liveRows })
  assert.deepEqual(again.rows, first.rows)
  assert.deepEqual(frozenViolations(first, again), [])

  const tampered = { ...again, rows: [{ ...again.rows[0], markets: { ...again.rows[0].markets, A: { ...again.rows[0].markets.A, share: 0 } } }] }
  assert.deepEqual(frozenViolations(first, tampered), ['2026-12'])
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
