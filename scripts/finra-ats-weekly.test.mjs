import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { buildUniverse } from './lib/finra-universe.mjs'
import {
  API_URL, buildAtsWeekly, fetchAtsBulk, fetchAtsPerSymbol, mondayOf, parseAtsRows, recentMondays, shouldWrite, weeklyVolumes,
} from './finra-ats-weekly.mjs'

globalThis.fetch = async () => { throw new Error('Network forbidden in offline tests') }

const universe = buildUniverse({ sp500: ['AAA', 'BBB', 'BRK.B'], ndx: [], library: [{ c: 'AAA', n: '甲公司', m: 'us' }] })
const api = (symbol, week, shares, trades = 100, tier = 'T1') => ({
  issueSymbolIdentifier: symbol, weekStartDate: week, totalWeeklyShareQuantity: shares, totalWeeklyTradeCount: trades,
  summaryTypeCode: 'ATS_W_SMBL', tierIdentifier: tier,
})

test('weeks: Monday of any date, recent Mondays exclude the current week', () => {
  assert.equal(mondayOf('2026-11-29'), '2026-11-23')
  assert.equal(mondayOf('2026-11-23'), '2026-11-23')
  assert.deepEqual(recentMondays(new Date('2026-11-29T12:00:00Z'), 3), ['2026-11-16', '2026-11-09', '2026-11-02'])
})

test('parses weeklySummary rows, normalises symbols and drops other summary types / bad rows', () => {
  const rows = parseAtsRows([
    api('AAA', '2026-11-02', 1000), api('BRK/B', '2026-11-02', 50),
    { ...api('AAA', '2026-11-02', 9), summaryTypeCode: 'OTC_W_SMBL' },
    api('ZZZ', '2026-11-02', 5), api('BBB', 'bad', 5), api('BBB', '2026-11-02', 'x'),
  ], new Set(['AAA', 'BRK.B', 'BBB']))
  assert.deepEqual(rows.map(r => `${r.symbol}:${r.shares}:${r.tier}`), ['AAA:1000:T1', 'BRK.B:50:T1'])
})

test('Yahoo daily bars are summed into FINRA weeks (Monday start, New York dates)', () => {
  // 2026-11-02 Mon … 2026-11-06 Fri, 2026-11-09 Mon; timestamps at 09:30 New York (14:30 UTC)
  const ts = d => Date.parse(`${d}T14:30:00Z`) / 1000
  const chart = { chart: { result: [{ meta: { gmtoffset: -18000 }, timestamp: ['2026-11-02', '2026-11-03', '2026-11-06', '2026-11-09'].map(ts), indicators: { quote: [{ volume: [100, 200, null, 50] }] } }] } }
  assert.deepEqual([...weeklyVolumes(chart)], [['2026-11-02', 300], ['2026-11-09', 50]])
})

test('bulk fetch pages by week and tier until an empty page; per-symbol fallback uses the proven request body', async () => {
  const bodies = []
  const fetchImpl = async (url, init) => {
    assert.equal(url, API_URL)
    const body = JSON.parse(init.body)
    bodies.push(body)
    const tier = body.compareFilters.find(f => f.fieldName === 'tierIdentifier')?.fieldValue
    const page = body.offset === 0 && tier === 'T1' ? [api('AAA', '2026-11-02', 10), api('ZZZ', '2026-11-02', 1)] : []
    return new Response(JSON.stringify(page), { headers: { 'content-type': 'application/json' } })
  }
  const rows = await fetchAtsBulk({ weeks: ['2026-11-02'], keep: new Set(['AAA']), fetchImpl })
  assert.deepEqual(rows.map(r => r.symbol), ['AAA'])
  assert.deepEqual(bodies.map(b => `${b.compareFilters[1].fieldValue}@${b.offset}`), ['T1@0', 'T1@2', 'T2@0'])
  assert.deepEqual(bodies[0].dateRangeFilters, [{ fieldName: 'weekStartDate', startDate: '2026-11-02', endDate: '2026-11-02' }])
  // Record-Total header stops paging without the extra empty request
  bodies.length = 0
  const withTotal = async (_url, init) => {
    const body = JSON.parse(init.body)
    bodies.push(body)
    return new Response(JSON.stringify(body.offset === 0 ? [api('AAA', '2026-11-02', 10)] : []), { headers: { 'record-total': '1' } })
  }
  await fetchAtsBulk({ weeks: ['2026-11-02'], keep: new Set(['AAA']), fetchImpl: withTotal })
  assert.deepEqual(bodies.map(b => `${b.compareFilters[1].fieldValue}@${b.offset}`), ['T1@0', 'T2@0'])

  const single = []
  const perSymbol = async (_url, init) => {
    const body = JSON.parse(init.body)
    single.push(body)
    return new Response(JSON.stringify([api(body.compareFilters[0].fieldValue, '2026-11-02', 7)]))
  }
  const fallback = await fetchAtsPerSymbol({ symbols: ['AAA', 'BBB'], from: '2026-09-07', to: '2026-11-16', fetchImpl: perSymbol })
  assert.deepEqual(fallback.map(r => r.symbol).sort(), ['AAA', 'BBB'])
  assert.deepEqual(single[0].compareFilters[1], { fieldName: 'summaryTypeCode', compareType: 'EQUAL', fieldValue: 'ATS_W_SMBL' })
  const blocked = async () => new Response('', { status: 307, headers: { location: 'error.waf.finra.org' } })
  await assert.rejects(fetchAtsBulk({ weeks: ['2026-11-02'], keep: new Set(['AAA']), fetchImpl: blocked }), /防火墙/)
})

test('share of consolidated volume, change vs previous available week, tiers keep their own latest week', () => {
  const atsRows = parseAtsRows([
    api('AAA', '2026-10-26', 100), api('AAA', '2026-11-02', 300),
    api('BBB', '2026-10-19', 40, 10, 'T2'), api('BBB', '2026-10-12', 20, 10, 'T2'),
    api('BRK.B', '2026-11-02', 50),
  ])
  const volumes = new Map([
    ['AAA', new Map([['2026-10-26', 1000], ['2026-11-02', 1500]])],
    ['BBB', new Map([['2026-10-19', 400], ['2026-10-12', 400]])],
  ])
  const doc = buildAtsWeekly({ atsRows, volumes, universe, fetchedAt: '2026-11-29T00:00:00Z' })
  assert.equal(doc.latestWeek, '2026-11-02')
  assert.deepEqual(doc.weeks, ['2026-10-12', '2026-10-19', '2026-10-26', '2026-11-02'])
  const aaa = doc.rows.find(r => r.symbol === 'AAA')
  assert.deepEqual({ week: aaa.week, share: aaa.share, prevShare: aaa.prevShare, change: aaa.change, avg: aaa.avgTradeSize, name: aaa.name },
    { week: '2026-11-02', share: 20, prevShare: 10, change: 10, avg: 3, name: '甲公司' })
  assert.deepEqual(aaa.history, [null, null, 10, 20])
  const bbb = doc.rows.find(r => r.symbol === 'BBB')
  assert.deepEqual({ week: bbb.week, tier: bbb.tier, share: bbb.share, change: bbb.change }, { week: '2026-10-19', tier: 'T2', share: 10, change: 5 })
  const brk = doc.rows.find(r => r.symbol === 'BRK.B')
  assert.deepEqual({ share: brk.share, total: brk.totalVolume, prev: brk.prevWeek, change: brk.change }, { share: null, total: null, prev: null, change: null })
  assert.equal(doc.universe.covered, 3)
})

test('write guard keeps the newer week and ignores fetchedAt-only changes', () => {
  const prev = { latestWeek: '2026-11-02', fetchedAt: 'a', rows: [1] }
  assert.equal(shouldWrite(prev, { latestWeek: '2026-10-26', fetchedAt: 'b', rows: [2] }), false)
  assert.equal(shouldWrite(prev, { latestWeek: '2026-11-02', fetchedAt: 'b', rows: [1] }), false)
  assert.equal(shouldWrite(prev, { latestWeek: '2026-11-09', fetchedAt: 'b', rows: [1] }), true)
})

test('workflow: weekly schedule, commits only the data file, retries push, triggers Pages', () => {
  const wf = readFileSync(new URL('../.github/workflows/finra-ats-weekly.yml', import.meta.url), 'utf8')
  assert.match(wf, /cron: '\d+ \d+ \* \* [1-6](,[1-6])?'/)
  assert.match(wf, /node --test scripts\/finra-ats-weekly\.test\.mjs/)
  assert.match(wf, /node scripts\/finra-ats-weekly\.mjs/)
  assert.match(wf, /git add public\/data\/finra-ats-weekly\.json\n/)
  assert.match(wf, /bash scripts\/git-push-retry\.sh/)
  assert.match(wf, /gh workflow run pages\.yml --ref main/)
})

test('committed data file has the documented shape', () => {
  const doc = JSON.parse(readFileSync(new URL('../public/data/finra-ats-weekly.json', import.meta.url), 'utf8'))
  assert.match(doc.latestWeek, /^\d{4}-\d{2}-\d{2}$/)
  assert.equal(doc.weeks.at(-1), doc.latestWeek)
  assert.ok(doc.rows.length > 400, `rows ${doc.rows.length}`)
  for (const row of doc.rows) {
    if (row.share !== null) assert.ok(row.share >= 0 && row.share <= 105, `${row.symbol} share ${row.share}`)
    assert.equal(row.history.length, doc.weeks.length)
  }
})
