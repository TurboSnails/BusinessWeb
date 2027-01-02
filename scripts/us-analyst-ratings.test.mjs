import assert from 'node:assert/strict'
import test from 'node:test'
import { missingCoverage, checkObservation, buildSnapshot, isChange, ratingRows, sortRows, summarize, tooManyFailures, yahooSymbol } from './us-analyst-ratings.mjs'

globalThis.fetch = async () => { throw new Error('Network forbidden in offline tests') }

const epoch = date => Date.parse(`${date}T14:00:00Z`) / 1000
const summary = history => ({ upgradeDowngradeHistory: { history } })

test('ratingRows keeps window, drops unchanged maintain/reiterate, nulls a zero prior target', () => {
  const rows = ratingRows('AAA', summary([
    { epochGradeDate: epoch('2026-11-27'), firm: 'Alpha', toGrade: 'Buy', fromGrade: 'Hold', action: 'up', currentPriceTarget: 425, priorPriceTarget: 0 },
    { epochGradeDate: epoch('2026-11-26'), firm: 'Beta', toGrade: 'Buy', fromGrade: 'Buy', action: 'main', currentPriceTarget: 380, priorPriceTarget: 370 },
    { epochGradeDate: epoch('2026-11-25'), firm: 'Gamma', toGrade: 'Neutral', fromGrade: 'Neutral', action: 'reit', currentPriceTarget: 50, priorPriceTarget: 50 },
    { epochGradeDate: epoch('2026-11-24'), firm: 'Delta', toGrade: 'Overweight', fromGrade: '', action: 'init', currentPriceTarget: 99.999, priorPriceTarget: 0 },
    { epochGradeDate: epoch('2026-11-01'), firm: 'Old', toGrade: 'Sell', fromGrade: 'Buy', action: 'down' },
  ]), { since: '2026-11-17' })
  assert.deepEqual(rows.map(row => row.firm), ['Alpha', 'Beta', 'Delta'])
  assert.deepEqual(rows[0], { date: '2026-11-27', symbol: 'AAA', firm: 'Alpha', action: 'up', fromGrade: 'Hold', toGrade: 'Buy', priorTarget: null, target: 425 })
  assert.equal(rows[2].fromGrade, null)
  assert.equal(rows[2].target, 100)
})

test('isChange treats a grade change under "main" as a change', () => {
  assert.equal(isChange({ action: 'main', fromGrade: 'Buy', toGrade: 'Hold' }), true)
  assert.equal(isChange({ action: 'main', fromGrade: 'Buy', toGrade: 'Buy', priorTarget: null, target: 10 }), false)
  assert.equal(isChange({ action: 'down' }), true)
})

test('sortRows: newest first, upgrades/downgrades/initiations before target-only changes', () => {
  const sorted = sortRows([
    { date: '2026-11-26', action: 'up', symbol: 'B', firm: 'x' },
    { date: '2026-11-27', action: 'main', symbol: 'A', firm: 'x' },
    { date: '2026-11-27', action: 'down', symbol: 'Z', firm: 'x' },
    { date: '2026-11-27', action: 'up', symbol: 'Y', firm: 'x' },
  ])
  assert.deepEqual(sorted.map(row => row.symbol), ['Y', 'Z', 'A', 'B'])
})

test('summarize counts actions and target direction', () => {
  assert.deepEqual(summarize([
    { action: 'up', priorTarget: 10, target: 12 },
    { action: 'main', priorTarget: 10, target: 8 },
    { action: 'init', priorTarget: null, target: 8 },
    { action: 'down', priorTarget: 10, target: 10 },
  ]), { up: 1, down: 1, init: 1, targetUp: 1, targetDown: 1 })
})

test('buildSnapshot: asOf is the newest action date; symbols table only covers kept rows', () => {
  const library = new Map([['AAA', { m: 'us', n: '甲公司' }], ['BBB', { m: 'adr', n: '' }], ['CCC', { m: 'us', n: '丙' }]])
  const snapshot = buildSnapshot({
    rows: [
      { date: '2026-11-25', action: 'up', symbol: 'BBB', firm: 'f' },
      { date: '2026-11-27', action: 'down', symbol: 'AAA', firm: 'f' },
    ],
    library, universe: 3, failed: 1, failedSymbols: ['ERIE'], fetchedAt: '2026-11-27T22:00:00Z',
  })
  assert.equal(snapshot.asOf, '2026-11-27')
  assert.deepEqual(snapshot.symbols, { AAA: { m: 'us', n: '甲公司' }, BBB: { m: 'adr', n: '' } })
  assert.equal(snapshot.universe.failed, 1)
  assert.deepEqual(snapshot.universe.failedSymbols, ['ERIE'])
  assert.equal(snapshot.truncated, false)
  assert.equal(buildSnapshot({ rows: [], library, universe: 3, failed: 0, fetchedAt: 'x' }).asOf, null)
})

test('tooManyFailures and Yahoo symbol mapping', () => {
  assert.equal(tooManyFailures(1, 580), false)
  assert.equal(tooManyFailures(200, 580), true)
  assert.equal(tooManyFailures(0, 0), true)
  assert.equal(yahooSymbol('BRK.B'), 'BRK-B')
})

test('覆盖很多只却 0 条评级视为异常，不覆盖原文件；小范围试跑不受影响', async () => {
  const { suspiciousEmpty } = await import('./us-analyst-ratings.mjs')
  assert.equal(suspiciousEmpty(0, 582), true)
  assert.equal(suspiciousEmpty(3, 582), false)
  assert.equal(suspiciousEmpty(0, 10), false)
})

test('繁忙时段也能从明细复算全部评级和目标价计数', () => {
  const rows = Array.from({ length: 837 }, (_, i) => ({
    date: '2026-12-07', action: 'main', symbol: 'ABC', firm: String(i), priorTarget: 50, target: 52,
  }))
  const snapshot = buildSnapshot({ rows, library: new Map(), universe: 1, failed: 0, fetchedAt: '2026-12-17T11:00:00Z' })
  assert.equal(snapshot.rows.length, rows.length)
  assert.deepEqual(summarize(snapshot.rows), snapshot.counts)
})

test('requestedSymbols 记录本次实际请求的代码（limit 后），含失败代码；不传则不写该字段', () => {
  const full = new Map([['AAA', { m: 'us', n: 'a' }], ['BBB', { m: 'us', n: 'b' }], ['CCC', { m: 'us', n: 'c' }]])
  const limited = [...full.entries()].slice(0, 2)
  const snapshot = buildSnapshot({
    rows: [{ date: '2026-11-27', action: 'up', symbol: 'AAA', firm: 'f' }],
    library: full, universe: limited.length, failed: 1, failedSymbols: ['BBB'], requested: limited.map(([code]) => code), fetchedAt: 'x',
  })
  assert.deepEqual(snapshot.universe.requestedSymbols, ['AAA', 'BBB'])
  assert.equal(snapshot.universe.requestedSymbols.includes('CCC'), false)
  assert.deepEqual(Object.keys(snapshot.symbols), ['AAA'])
  assert.equal('requestedSymbols' in buildSnapshot({ rows: [], library: full, universe: 3, failed: 0, fetchedAt: 'x' }).universe, false)
})

test('评级不能用旧观测、未来日期或空快照覆盖已有文件', () => {
  for (const date of [null, '2026-12-22', '2027-01-02'])
    assert.throws(() => checkObservation(date, '2026-12-23', '2027-01-01'), /保留原文件/)
  checkObservation('2026-12-23', '2026-12-23', '2027-01-01')
  checkObservation('2026-12-31', null, '2027-01-01')
})

test('即使有少量新评级，历史大面积缺失也不得覆盖上次快照', () => {
  assert.equal(missingCoverage(490, 0, 500), true)
  assert.equal(missingCoverage(98, 3, 500), true)
  assert.equal(missingCoverage(98, 2, 500), false)
  assert.equal(missingCoverage(1, 0, 2), false)
})
