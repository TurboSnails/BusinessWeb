import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { lastUsSession } from './lib/macro-posture/calendar.mjs'
import { addMonth, buildRecord, frozenViolations } from './lib/refill-shadow.mjs'
import { writeRefillRecord } from './refill-shadow-record.mjs'

function fixture(until, lastTier) {
  const dates = []
  const liveRows = []
  for (let month = '2026-01'; month <= until; month = addMonth(month, 1)) {
    dates.push(lastUsSession(month))
    if (month >= '2026-11' && month <= lastTier) {
      liveRows.push({ d: month, status: 'official', final: 'neutral', ruleVersion: 'v2.2' })
    }
  }
  const closes = Object.fromEntries(['gspc', 'spy', 'dbmf', 'kmlm', 'bil'].map((symbol, index) =>
    [symbol, new Map(dates.map((date, i) => [date, 100 + i * (index + 1)]))]))
  const generatedAt = `${addMonth(until, 1)}-01T14:00:00.000Z`
  return { closes, liveRows, generatedAt }
}

function tempLedger(t) {
  const dir = mkdtempSync(join(tmpdir(), 'refill-shadow-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return join(dir, 'l086.json')
}

test('缺早月基金收盘时保留旧档，补齐后原样保留冻结内容并继续发布', t => {
  const file = tempLedger(t)
  const previous = buildRecord(fixture('2027-01', '2026-12'))
  assert.equal(writeRefillRecord(file, previous), null)
  const before = readFileSync(file, 'utf8')
  assert.equal(JSON.parse(before).status, 'complete')
  assert.deepEqual(previous.months.map(row => row.t), ['2026-12'])

  const args = fixture('2027-02', '2027-01')
  const priorClose = lastUsSession('2026-12')
  const price = args.closes.dbmf.get(priorClose)
  args.closes.dbmf.delete(priorClose)
  const incomplete = buildRecord({ ...args, previous })
  assert.equal(incomplete.readings.at(-1).m, '2027-01')
  assert.deepEqual(incomplete.months, previous.months)
  assert.equal(writeRefillRecord(file, incomplete), '2027-01')
  assert.equal(readFileSync(file, 'utf8'), before)

  args.closes.dbmf.set(priorClose, price)
  const recovered = buildRecord({ ...args, previous })
  assert.deepEqual(frozenViolations(previous, recovered), [])
  assert.equal(writeRefillRecord(file, recovered), null)
  const after = JSON.parse(readFileSync(file, 'utf8'))
  assert.equal(after.status, 'complete')
  assert.deepEqual(after.months.map(row => row.t), ['2026-12', '2027-01'])
  assert.deepEqual(after.months.slice(0, previous.months.length), previous.months)
  assert.deepEqual(after.readings.slice(0, previous.readings.length), previous.readings)

  const gap = { ...recovered, months: recovered.months.slice(1) }
  assert.equal(writeRefillRecord(file, gap), '2026-12')
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), after)
})

test('起点读数可单独发布，次月档位未冻结时也可以先结算收益', t => {
  const file = tempLedger(t)
  const initial = buildRecord(fixture('2026-12', '2026-11'))
  assert.equal(initial.readings.at(-1).m, '2026-11')
  assert.deepEqual(initial.months, [])
  assert.equal(writeRefillRecord(file, initial), null)
  const next = buildRecord({ ...fixture('2027-01', '2026-11'), previous: initial })
  assert.equal(next.readings.at(-1).m, '2026-11')
  assert.deepEqual(next.months.map(row => row.t), ['2026-12'])
  assert.equal(writeRefillRecord(file, next), null)
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).status, 'complete')
})
