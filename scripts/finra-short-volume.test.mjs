import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { buildUniverse, normalizeSymbol, parseNdxCodes } from './lib/finra-universe.mjs'
import {
  BlockedError, buildShortVolume, candidateDays, collectDays, fetchDay, fileUrl, parseRegShoFile, shouldWrite,
} from './finra-short-volume.mjs'

globalThis.fetch = async () => { throw new Error('Network forbidden in offline tests') }

const file = (date, rows) => [
  'Date|Symbol|ShortVolume|ShortExemptVolume|TotalVolume|Market',
  ...rows.map(([symbol, short, total]) => `${date.replaceAll('-', '')}|${symbol}|${short}|0|${total}|B,Q,N`),
  String(rows.length),
].join('\n')

const universe = buildUniverse({ sp500: ['AAA', 'BRK.B'], ndx: ['CCC'], library: [{ c: 'AAA', n: '甲公司', m: 'us' }, { c: 'HK1', n: '港股', m: 'hk' }] })

test('universe: S&P 500 + NDX + US library, class shares normalised, non-US library entries skipped', () => {
  assert.equal(normalizeSymbol('brk/b'), 'BRK.B')
  assert.equal(normalizeSymbol('BRK-B'), 'BRK.B')
  assert.equal(normalizeSymbol('BFHpA'), 'BFHPA')
  assert.equal(normalizeSymbol('A..B'), null)
  assert.deepEqual([...universe.symbols.keys()], ['AAA', 'BRK.B', 'CCC'])
  assert.equal(universe.symbols.get('AAA').name, '甲公司')
  assert.deepEqual(universe.counts, { total: 3, sp500: 2, ndx: 1, library: 1 })
  assert.deepEqual(parseNdxCodes("export const NDX_CODES: string[] = [\n  'AAPL', 'MSFT',\n]\nexport const X = ['NO']"), ['AAPL', 'MSFT'])
})

test('parses the CNMS file: header check, BRK/B → BRK.B, trailing count line ignored, universe filter', () => {
  const parsed = parseRegShoFile(file('2026-11-25', [['AAA', 515153.88, 1061246.03], ['BRK/B', 10, 40], ['ZZZ', 1, 2]]), new Set(['AAA', 'BRK.B']))
  assert.equal(parsed.date, '2026-11-25')
  assert.deepEqual([...parsed.rows.keys()], ['AAA', 'BRK.B'])
  assert.deepEqual(parsed.rows.get('BRK.B'), { short: 10, total: 40 })
  assert.throws(() => parseRegShoFile('<html>blocked</html>'), /表头不符/)
  assert.throws(() => parseRegShoFile('Date|Symbol|ShortVolume|ShortExemptVolume|TotalVolume|Market\n0'), /没有数据行/)
})

test('fetchDay: WAF redirect is reported as blocked, 403/404 means not published, body is returned otherwise', async () => {
  const respond = (status, body = '', headers = {}) => async () => new Response(body, { status, headers })
  await assert.rejects(fetchDay('2026-11-27', { fetchImpl: respond(307, '', { location: 'error.waf.finra.org' }) }), BlockedError)
  assert.equal(await fetchDay('2026-11-27', { fetchImpl: respond(403, '<Error>AccessDenied</Error>') }), null)
  assert.equal(await fetchDay('2026-11-27', { fetchImpl: respond(404) }), null)
  const text = file('2026-11-27', [['AAA', 1, 2]])
  assert.equal(await fetchDay('2026-11-27', { fetchImpl: respond(200, text) }), text)
  assert.equal(fileUrl('2026-11-27'), 'https://cdn.finra.org/equity/regsho/daily/CNMSshvol20261127.txt')
})

test('candidate days skip weekends and NYSE holidays (Thanksgiving 2026-11-26)', () => {
  const days = candidateDays(new Date('2026-11-29T15:00:00Z'), 7)
  assert.deepEqual(days, ['2026-11-27', '2026-11-25', '2026-11-24', '2026-11-23'])
})

test('collectDays tolerates unpublished days and fails loudly when FINRA blocks every request', async () => {
  const published = { '20261127': file('2026-11-27', [['AAA', 1, 2]]), '20261125': file('2026-11-25', [['AAA', 1, 4]]) }
  const fetchImpl = async url => {
    const key = url.match(/(\d{8})\.txt$/)[1]
    return published[key] ? new Response(published[key]) : new Response('', { status: 403 })
  }
  const days = await collectDays({ now: new Date('2026-11-29T15:00:00Z'), keep: new Set(['AAA']), fetchImpl })
  assert.deepEqual(days.map(d => d.date), ['2026-11-27', '2026-11-25'])
  const blocked = async () => new Response('', { status: 307, headers: { location: 'error.waf.finra.org' } })
  await assert.rejects(collectDays({ now: new Date('2026-11-29T15:00:00Z'), fetchImpl: blocked }), /防火墙/)
})

test('ratios: today, volume-weighted 5/20-day averages including today, change vs 20-day, aligned history', () => {
  // 20 sessions: AAA 40% for 19 days then 70% today; CCC only 2 days of data; BRK.B missing today
  const dates = Array.from({ length: 22 }, (_, i) => `2026-10-${String(i + 1).padStart(2, '0')}`)
  const days = dates.map((date, i) => {
    const rows = new Map([['AAA', i === dates.length - 1 ? { short: 70, total: 100 } : { short: 40, total: 100 }]])
    if (i >= dates.length - 2) rows.set('CCC', { short: 1, total: 4 })
    if (i < dates.length - 1) rows.set('BRK.B', { short: 5, total: 10 })
    return { date, rows }
  })
  const doc = buildShortVolume({ days, universe, fetchedAt: '2026-10-23T00:00:00Z' })
  assert.equal(doc.asOf, '2026-10-22')
  assert.equal(doc.dates.length, 20)
  assert.equal(doc.dates[0], '2026-10-03')
  const aaa = doc.rows.find(r => r.symbol === 'AAA')
  assert.equal(aaa.name, '甲公司')
  assert.equal(aaa.ratio, 70)
  assert.equal(aaa.avg5, 46) // (4×40 + 70) / 500
  assert.equal(aaa.avg20, 41.5) // (19×40 + 70) / 2000
  assert.equal(aaa.change, 28.5)
  assert.equal(aaa.history.at(-1), 70)
  assert.equal(aaa.history.length, 20)
  const ccc = doc.rows.find(r => r.symbol === 'CCC')
  assert.equal(ccc.avg5, null) // fewer than 3 days
  assert.equal(ccc.avg20, null)
  assert.equal(ccc.change, null)
  assert.equal(ccc.history.filter(v => v !== null).length, 2)
  assert.equal(doc.rows.some(r => r.symbol === 'BRK.B'), false)
  assert.equal(doc.universe.missingToday, 1)
  assert.equal(doc.fileUrl, fileUrl('2026-10-22'))
})

test('write guard: never move the date backwards, skip rewrites that only change fetchedAt', () => {
  const prev = { asOf: '2026-11-27', fetchedAt: 'a', rows: [1] }
  assert.equal(shouldWrite(prev, { asOf: '2026-11-25', fetchedAt: 'b', rows: [2] }), false)
  assert.equal(shouldWrite(prev, { asOf: '2026-11-27', fetchedAt: 'b', rows: [1] }), false)
  assert.equal(shouldWrite(prev, { asOf: '2026-11-30', fetchedAt: 'b', rows: [1] }), true)
  assert.equal(shouldWrite(null, prev), true)
})

test('workflow: weekday 23:30 UTC with next-morning retry, commits only the data file, retries push, triggers Pages', () => {
  const wf = readFileSync(new URL('../.github/workflows/finra-short-volume.yml', import.meta.url), 'utf8')
  assert.match(wf, /cron: '30 23 \* \* 1-5'/)
  assert.match(wf, /cron: '30 3 \* \* 2-6'/)
  assert.match(wf, /node --test scripts\/finra-short-volume\.test\.mjs/)
  assert.match(wf, /node scripts\/finra-short-volume\.mjs/)
  assert.match(wf, /git add public\/data\/finra-short-volume\.json\n/)
  assert.match(wf, /bash scripts\/git-push-retry\.sh/)
  assert.match(wf, /gh workflow run pages\.yml --ref main/)
})

test('committed data file has the documented shape', () => {
  const doc = JSON.parse(readFileSync(new URL('../public/data/finra-short-volume.json', import.meta.url), 'utf8'))
  assert.match(doc.asOf, /^\d{4}-\d{2}-\d{2}$/)
  assert.equal(doc.dates.at(-1), doc.asOf)
  assert.ok(doc.rows.length > 400, `rows ${doc.rows.length}`)
  for (const row of doc.rows) {
    assert.ok(row.ratio >= 0 && row.ratio <= 100, `${row.symbol} ratio ${row.ratio}`)
    assert.equal(row.history.length, doc.dates.length)
  }
})
