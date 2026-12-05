import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { aggregate, diffPositions, parseInfoTable, quartersHeld } from './masters-13f.mjs'

const read = name => readFileSync(new URL(`../fixtures/masters-13f/${name}`, import.meta.url), 'utf8')
const positions = (quarter, period) => aggregate(parseInfoTable(read(`infotable-${quarter}.xml`)), period)

test('parseInfoTable 读出 CUSIP、金额、股数与期权标记', () => {
  const rows = parseInfoTable(read('infotable-2026q3.xml'))
  assert.equal(rows.length, 5)
  assert.deepEqual(rows[0], { cusip: '02079K305', issuer: 'Alphabet & Co', titleOfClass: 'CL A', value: 70, shares: 10, putCall: null })
  assert.equal(rows.find(row => row.putCall === 'Put')?.cusip.length, 9)
  assert.throws(() => parseInfoTable('<html/>'), /13F/)
  assert.throws(() => parseInfoTable(read('infotable-2026q3.xml').replace('<n:value>70</n:value>', '')), /value/)
})

test('aggregate 合并同发行人两类股、期权不计占比', () => {
  const pos = positions('2026q3', '2026-09-30')
  assert.equal(pos.filter(p => p.key === '02079K').length, 1)
  assert.equal(pos.find(p => p.key === '02079K').shares, 15)
  assert.ok(Math.abs(pos.reduce((sum, p) => sum + p.weight, 0) - 1) < 1e-9)
  assert.deepEqual(pos.find(p => p.options.length), {
    key: 'ZZZZZZ', cusip: 'ZZZZZZ001', issuer: 'Z', shares: 0, value: 0, weight: 0, options: [{ putCall: 'Put', value: 500 }],
  })
})

test('2022Q4 及以前的金额按千美元换算', () => {
  assert.equal(positions('2021q3-thousands', '2021-09-30')[0].value, 1234 * 1000)
  assert.equal(positions('2021q3-thousands', '2022-12-31')[0].value, 1234 * 1000)
  assert.equal(positions('2021q3-thousands', '2023-03-31')[0].value, 1234)
})

test('diffPositions 分出新进、加仓、减仓、持平与清仓', () => {
  const previous = positions('2026q2', '2026-06-30')
  const current = positions('2026q3', '2026-09-30')
  const [a, b, c] = current
  const q3 = [
    a, b, { ...c, shares: 99.2 }, { ...a, key: 'AAAAAA' },
    { ...c, key: 'TRIMME', shares: 90 },
  ]
  const { actions, exits } = diffPositions([...previous, { ...c, key: 'TRIMME', shares: 100 }], q3)
  assert.equal(actions.AAAAAA.kind, 'new')
  assert.deepEqual(actions.BBBBBB, { kind: 'add', sharesChangePct: 12 })
  assert.equal(actions.CCCCCC.kind, 'hold')
  assert.equal(actions.TRIMME.kind, 'trim')
  assert.deepEqual(exits.map(e => e.key), ['DDDDDD'])
  assert.deepEqual(diffPositions(null, [a]).actions[a.key], { kind: 'hold', sharesChangePct: null })
})

test('quartersHeld 遇到缺席即停止', () => {
  const [a, , , option] = positions('2026q3', '2026-09-30')
  assert.equal(quartersHeld([[a], [a], [], [a]], a.key), 2)
  assert.equal(quartersHeld([[option]], option.key), 0)
})
