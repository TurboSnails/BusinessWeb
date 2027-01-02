import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { completeYearEnd, saveWeekly } from './narrative-fetch.mjs'
import { buildPanel } from './lib/narrative-engine.mjs'

function part(dates, close) {
  const rows = Array.from({ length: 10 }, (_, i) => ['c' + i, { dates: [...dates], close: [...close], vol: dates.map(() => 30) }])
  return { year: 2026, benchmark: { dates, close }, series: Object.fromEntries(rows) }
}
const old = part(['2026-12-18', '2026-12-23'], [10, 11])
const fresh = part(['2026-12-18', '2026-12-25', '2026-12-31'], [10, 12, 13])

test('周三中断后的跨年补齐保留原始读数，按周只取一次，重跑无变化', () => {
  const filled = completeYearEnd(old, fresh, new Set(['2026-12-14']))
  assert.deepEqual(old.benchmark.close, [10, 11])
  assert.deepEqual(filled.benchmark.close, [10, 11, 12, 13])
  assert.deepEqual(filled.series.c0.close, [10, 11, 12, 13])
  const panel = buildPanel([filled], [{ code: 'c0', name: 'test' }])
  assert.deepEqual(panel.dates, fresh.benchmark.dates)
  assert.deepEqual(panel.bench, [10, 12, 13])
  assert.deepEqual(panel.concepts[0].close, [10, 12, 13])
  assert.equal(completeYearEnd(filled, fresh, new Set()), null)
})

test('遇到已冻结的周、基准修订或半周数据未补全，拒绝合并', () => {
  assert.throws(() => completeYearEnd(old, fresh, new Set(['2026-12-21'])), /已冻结/)
  const altered = structuredClone(fresh)
  altered.benchmark.close[0] = 99
  assert.throws(() => completeYearEnd(old, altered, new Set()), /重叠/)
  assert.throws(() => completeYearEnd(old, { ...fresh, stale:['c0'] }, new Set()), /覆盖不足/)
  assert.deepEqual(old.series.c0.close, [10, 11])
})

test('完全缺失的一周覆盖至少九成才补，沿用项不冒充新值', () => {
  const closed = part(['2026-12-18','2026-12-25'], [10,12])
  const filled = completeYearEnd(closed, { ...fresh, stale:['c0'] }, new Set())
  assert.deepEqual(filled.stale, ['c0'])
  assert.deepEqual(filled.series.c0.close, [10, 12])
  assert.throws(() => completeYearEnd(closed, { ...fresh, stale:['c0','c1'] }, new Set()), /覆盖不足/)
})

test('上年覆盖不足时发出告警，保留旧分区原文且本年继续落盘', t => {
  const dir = mkdtempSync(join(tmpdir(), 'narrative-years-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'weekly-2026.json')
  writeFileSync(file, JSON.stringify(old))
  const warnings = []
  const next = { ...part(['2027-01-08'], [14]), year: 2027 }
  saveWeekly(new Map([[2026, { ...fresh, stale:['c0'] }], [2027, next]]), 2027, [], dir, m => warnings.push(m))
  assert.match(warnings.join(), /warning.*覆盖不足/)
  assert.equal(readFileSync(file, 'utf8'), JSON.stringify(old))
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'weekly-2027.json'))).benchmark.close, [14])
})
