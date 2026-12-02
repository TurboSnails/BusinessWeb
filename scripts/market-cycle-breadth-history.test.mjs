import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { appendBreadthHistory, priorDateOf, qualifiedReading, seedFromReport, writeBreadthHistory } from './market-cycle-breadth-history.mjs'
import { unwrapDataset } from './lib/dataset-envelope.mjs'
import { envelopeFor } from './lib/dataset-specs.mjs'

const entry = (observationDate, breadth, over = {}) => ({
  universeId: 'csi300-constituents', universeDate: '2026-11-25', source: 'https://x', kind: 'observed', observationDate,
  coverage: 0.96, eligible: 288, total: 300, newListings: 0, breadth, priorBreadth: 20.2, exclusions: {},
  detail: `当期与前期使用同一批 288 只成分，统一观测日 ${observationDate}，对照日 2026-10-29，覆盖 96%`, ...over,
})
const snap = markets => ({ schemaVersion: 1, generatedAt: '2026-12-02T00:00:00Z', markets, issues: [] })

test('宽度留档：首次记录带观测日、对照日、名单日与门禁结果', () => {
  const { history, appended } = appendBreadthHistory(null, snap({ csi300: entry('2026-11-26', 25.8), hsi: entry('2026-11-24', null, { breadth: null }) }), '2026-12-02T04:00:00.000Z')
  assert.equal(appended, 1)
  assert.equal(history.startedAt, '2026-12-02')
  assert.deepEqual(Object.keys(history.markets), ['csi300'])
  const [e] = history.markets.csi300
  assert.equal(e.observationDate, '2026-11-26')
  assert.equal(e.priorDate, '2026-10-29')
  assert.equal(e.universeDate, '2026-11-25')
  assert.equal(e.qualified, true)
  assert.equal(e.recordedAt, '2026-12-02T04:00:00.000Z')
})

test('宽度留档：只追加更晚的观测日，同日或更早不改动已有记录', () => {
  const first = appendBreadthHistory(null, snap({ csi300: entry('2026-11-26', 25.8) }), '2026-12-02T04:00:00.000Z').history
  const same = appendBreadthHistory(first, snap({ csi300: entry('2026-11-26', 99) }), '2026-12-03T04:00:00.000Z')
  assert.equal(same.appended, 0)
  assert.equal(same.history.markets.csi300[0].breadth, 25.8)
  const older = appendBreadthHistory(first, snap({ csi300: entry('2026-11-20', 10) }), '2026-12-03T04:00:00.000Z')
  assert.equal(older.appended, 0)
  const later = appendBreadthHistory(first, snap({ csi300: entry('2026-12-03', 31.2, { coverage: 0.9 }) }), '2026-12-04T04:00:00.000Z')
  assert.equal(later.appended, 1)
  assert.deepEqual(later.history.markets.csi300.map(e => [e.observationDate, e.breadth, e.qualified]), [['2026-11-26', 25.8, true], ['2026-12-03', 31.2, false]])
  assert.equal(later.history.startedAt, '2026-12-02')
  // 未来观测日不记
  assert.equal(appendBreadthHistory(first, snap({ csi300: entry('2026-12-09', 40) }), '2026-12-04T04:00:00.000Z').appended, 0)
})

test('宽度留档：门禁与对照日解析', () => {
  assert.equal(qualifiedReading(entry('2026-11-26', 25.8, { kind: 'proxy' })), false)
  assert.equal(qualifiedReading(entry('2026-11-26', 25.8, { eligible: 270, total: 300, coverage: 0.9 })), false)
  assert.equal(qualifiedReading(entry('2026-11-26', 25.8, { eligible: 280, total: 300, newListings: 10, coverage: 0.96 })), true)
  assert.equal(priorDateOf('无'), null)
})

test('宽度留档：带外壳写回、外壳数据日取最后观测日；内容未变不重写', () => {
  const dir = mkdtempSync(join(tmpdir(), 'breadth-history-'))
  try {
    const breadthFile = join(dir, 'b.json'), historyFile = join(dir, 'h.json')
    writeFileSync(breadthFile, JSON.stringify(snap({ csi300: entry('2026-11-26', 25.8), hstech: entry('2026-11-27', 13.8) })))
    assert.equal(writeBreadthHistory({ breadthFile, historyFile, now: '2026-12-02T04:00:00.000Z' }).appended, 2)
    const { meta, data } = unwrapDataset(JSON.parse(readFileSync(historyFile, 'utf8')))
    assert.equal(meta.asOf, '2026-11-27')
    assert.equal(data.markets.hstech[0].breadth, 13.8)
    const before = readFileSync(historyFile, 'utf8')
    assert.equal(writeBreadthHistory({ breadthFile, historyFile, now: '2026-12-02T16:00:00.000Z' }).appended, 0)
    assert.equal(readFileSync(historyFile, 'utf8'), before)
    assert.equal(envelopeFor('market-cycle-breadth-history.json', data).frequency, 'weekly')
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('宽度留档回填：只取当时周报里实际计票的宽度行，按观测日去重，保留当时决策时间', () => {
  const row = (date, breadth, available = true) => ({ id: 'breadth', available, date, values: { breadth, priorBreadth: 20 },
    detail: `站上200日均线的成分股占${breadth}%。有效覆盖287/300只（95.7%）。`, methodDetail: `成分名单快照2026-11-25；统一观测日 ${date}，对照日 2026-10-29` })
  const report = { records: [
    { weekEnding: '2026-11-28', decisionAt: '2026-12-02T04:31:26.154Z', markets: { csi300: { rows: [row('2026-11-26', 25.8)] }, hsi: { rows: [row('2026-11-24', 29.5, false)] } } },
    { weekEnding: '2026-11-21', decisionAt: '2026-11-27T17:28:58.381Z', markets: { csi300: { rows: [row('2026-11-20', 28.4)] } } },
    { weekEnding: '2026-11-14', decisionAt: '2026-11-20T21:51:45.217Z', markets: { csi300: { rows: [row('2026-11-20', 99)] } } },
  ] }
  const seed = seedFromReport(report)
  assert.deepEqual(Object.keys(seed.markets), ['csi300'])
  assert.deepEqual(seed.markets.csi300.map(e => [e.observationDate, e.breadth, e.universeDate, e.priorDate, e.eligible, e.coverage, e.seed]),
    [['2026-11-20', 28.4, '2026-11-25', '2026-10-29', 287, 0.957, 'market-cycle-report'], ['2026-11-26', 25.8, '2026-11-25', '2026-10-29', 287, 0.957, 'market-cycle-report']])
  assert.equal(seed.markets.csi300[0].recordedAt, '2026-11-27T17:28:58.381Z')
  // 回填后常规追加照旧只追加更晚观测日
  assert.equal(appendBreadthHistory(seed, snap({ csi300: entry('2026-11-26', 1) }), '2026-12-03T00:00:00.000Z').appended, 0)
})
