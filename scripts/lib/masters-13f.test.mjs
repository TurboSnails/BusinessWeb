import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { aggregate, diffPositions, filingValuation, parseInfoTable, quartersHeld } from './masters-13f.mjs'

const read = name => readFileSync(new URL(`../fixtures/masters-13f/${name}`, import.meta.url), 'utf8')
const positions = quarter => aggregate(parseInfoTable(read(`infotable-${quarter}.xml`)))

test('parseInfoTable 读出 CUSIP、金额、股数与期权标记', () => {
  const rows = parseInfoTable(read('infotable-2026q3.xml'))
  assert.equal(rows.length, 5)
  assert.deepEqual(rows[0], { cusip: '02079K305', issuer: 'Alphabet & Co', titleOfClass: 'CL A', value: 70, shares: 10, amountType: 'SH', putCall: null })
  assert.equal(rows.find(row => row.putCall === 'Put')?.cusip.length, 9)
  assert.throws(() => parseInfoTable('<html/>'), /13F/)
  assert.throws(() => parseInfoTable(read('infotable-2026q3.xml').replace('<n:value>70</n:value>', '')), /value/)
})

test('aggregate 合并同发行人两类股、期权不计占比', () => {
  const pos = positions('2026q3')
  assert.equal(pos.filter(p => p.key === '02079K').length, 1)
  assert.equal(pos.find(p => p.key === '02079K').shares, 15)
  assert.ok(Math.abs(pos.reduce((sum, p) => sum + p.weight, 0) - 1) < 1e-9)
  assert.deepEqual(pos.find(p => p.options.length), {
    key: 'ZZZZZZ', cusip: 'ZZZZZZ001', issuer: 'Z', shares: 0, value: 0, weight: 0, options: [{ putCall: 'Put', value: 500 }],
  })
})

test('金额单位依据申报日期及版本，伯克希尔 2022Q4 原件已按美元填报', () => {
  const rows = parseInfoTable(read('berkshire-2022q4-aapl.xml'))
  const { multiplier } = filingValuation(rows, { filedAt: '2023-02-14', accession: '0000950123-23-002585' })
  assert.equal(aggregate(rows, multiplier)[0].value, 116_305_043_218)
  const oldRows = parseInfoTable(read('infotable-2021q3-thousands.xml'))
  assert.equal(filingValuation(oldRows, { filedAt: '2023-01-02' }).multiplier, 1000)
  assert.equal(filingValuation(oldRows, { filedAt: '2023-01-03' }).multiplier, 1)
})

test('diffPositions 分出新进、加仓、减仓、持平与清仓', () => {
  const previous = positions('2026q2')
  const current = positions('2026q3')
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
  const [a, , , option] = positions('2026q3')
  assert.equal(quartersHeld([[a], [a], [], [a]], a.key), 2)
  assert.equal(quartersHeld([[option]], option.key), 0)
})


test('低价组合只警告，核实的 Duquesne 例外才换算整个申报', () => {
  const rows = [
    { cusip: 'STOCK1001', issuer: 'Stock', value: 60, shares: 1000, amountType: 'SH', putCall: null },
    { cusip: 'STOCK1001', issuer: 'Stock', value: 1000, shares: 1, amountType: 'SH', putCall: 'Put' },
    { cusip: 'BONDS1001', issuer: 'Bonds', value: 55, shares: 1, amountType: 'PRN', putCall: null },
  ]
  const unverified = filingValuation(rows, { filedAt: '2026-11-16' })
  assert.deepEqual(unverified, { multiplier: 1, note: '金额单位疑似千美元，待核' })
  assert.equal(aggregate(rows, unverified.multiplier)[0].value, 60)
  const verified = filingValuation(rows, { filedAt: '2026-11-16', accession: '0001536411-26-000011' })
  const [stock, bond] = aggregate(rows, verified.multiplier)
  assert.equal(stock.value, 60_000)
  assert.equal(stock.options[0].value, 1_000_000)
  assert.deepEqual(bond.other, [{ kind: 'PRN', cusip: 'BONDS1001', value: 55_000, principal: 1 }])
  assert.equal(stock.weight, 1)
  assert.equal(bond.weight, 0)
  assert.equal(bond.shares, 0)
})

test('隐含股价中位数恰为一美元时保留申报金额', () => {
  const rows = [
    { cusip: 'STOCK1001', issuer: 'Stock', value: 1, shares: 2, amountType: 'SH', putCall: null },
    { cusip: 'STOCK2001', issuer: 'Other', value: 3, shares: 2, amountType: 'SH', putCall: null },
  ]
  assert.deepEqual(filingValuation(rows, { filedAt: '2026-11-16' }), { multiplier: 1 })
})
