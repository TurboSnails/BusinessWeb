import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { OUT, SHILLER_CSV, buildCapeFile, capeHistory, parseShiller } from './us-cape-history.mjs'

const csvOf = rows => ['date,P,D,E,CPI,GS10', ...rows.map(r => `${r.month},${r.P},${r.D ?? ''},${r.E ?? ''},${r.CPI},4`)].join('\n')
const month = i => `${2000 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`

test('CAPE：价格 ÷ 120 个月平均实际盈利；物价不变时等于 P ÷ 平均 E', () => {
  const rows = Array.from({ length: 121 }, (_, i) => ({ month: month(i), P: 100, D: 0, E: i < 60 ? 4 : 6, CPI: 100 }))
  const out = capeHistory(parseShiller(csvOf(rows)))
  assert.equal(out[0][0], month(119))
  assert.equal(out[0][1], 20) // 平均盈利 5
  assert.equal(out[1][1], Number((100 / ((59 * 4 + 61 * 6) / 120)).toFixed(2)))
})

test('此后 10 年实际总回报：股息按月再投资，再扣通胀；缺盈利或缺股息的月份不出结果', () => {
  const rows = Array.from({ length: 260 }, (_, i) => ({ month: month(i), P: 100, D: 12, E: 5, CPI: 100 * 1.001 ** i }))
  rows[5].E = null
  const out = capeHistory(parseShiller(csvOf(rows)))
  assert.equal(out[0][0], month(125)) // 第 6 个月缺盈利，往后 120 个月才凑满
  // 每月收益 1%（股息 12/12 ÷ 价格 100），10 年名义 1.01^120，实际再除以 1.001^120
  const expected = Math.pow(1.01 ** 120 / 1.001 ** 120, 0.1) - 1
  assert.ok(Math.abs(out[0][2] - expected) < 1e-4)
  assert.equal(out.at(-1)[2], null) // 末尾不足 10 年
})

test('真实席勒数据：与公开的历史 CAPE 吻合（1999-12 约 44，2009-03 约 13，1982-08 约 6.6）', () => {
  const pts = capeHistory(parseShiller(readFileSync(SHILLER_CSV, 'utf8')))
  const at = m => pts.find(p => p[0] === m)[1]
  assert.ok(Math.abs(at('1999-12') - 44.2) < 1)
  assert.ok(Math.abs(at('2009-03') - 13.3) < 0.5)
  assert.ok(Math.abs(at('1982-08') - 6.6) < 0.3)
})

test('public/data/us-cape-history.json 与席勒快照同步（快照更新后请运行 node scripts/us-cape-history.mjs）', () => {
  const expected = buildCapeFile(readFileSync(SHILLER_CSV, 'utf8'))
  const actual = JSON.parse(readFileSync(OUT, 'utf8'))
  assert.equal(actual.asOf, expected.asOf)
  assert.equal(actual.points.length, expected.points.length)
  assert.deepEqual(actual.points.at(-1), expected.points.at(-1))
})
