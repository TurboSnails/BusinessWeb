import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { OUTPUT_PATH, RESULTS_PATH, buildReturnObjective, serialize } from './lib/return-objective.mjs'
import { TIERS } from './lib/macro-posture/model.mjs'

const root = resolve(new URL('..', import.meta.url).pathname)
const raw = readFileSync(resolve(root, RESULTS_PATH), 'utf8')

test('页面 JSON 与 results.json 同步（改了研究结果要重新导出）', () => {
  const committed = readFileSync(resolve(root, OUTPUT_PATH), 'utf8')
  assert.equal(committed, serialize(buildReturnObjective(raw)))
})

test('M13 映射 = v2.2 各档 × 1.3、上限 1.30；v2.2 列与规则代码相同', () => {
  const data = buildReturnObjective(raw)
  assert.deepEqual(data.mapping.map(r => r.tier), TIERS.map(t => t.id))
  for (const row of data.mapping) {
    const share = TIERS.find(t => t.id === row.tier).equityShare
    assert.equal(row.v22, share)
    assert.ok(Math.abs(row.m13 - Math.min(share * 1.3, 1.3)) < 1e-9, row.tier)
  }
})

test('v2.2 与持有标普的全期数字和 macro-posture.json 一致（复现核对）', () => {
  const data = buildReturnObjective(raw)
  const macro = JSON.parse(readFileSync(resolve(root, 'public/data/macro-posture.json'), 'utf8'))
  const v = id => macro.backtest.variants.find(x => x.id === id)
  const row = id => data.rows.find(r => r.id === id)
  // 研究冻结于 2026-10 数据；数据逐月延长后只防止数量级错误
  const strict = macro.backtest.end === data.range.to
  const tol = strict ? 1e-9 : 0.01
  assert.ok(Math.abs(row('v22').full.cagr - v('full').cagr) <= tol)
  assert.ok(Math.abs(row('buyhold').full.cagr - v('buyhold').cagr) <= tol)
  assert.ok(Math.abs(row('v22').full.maxDd - v('full').maxDd) <= (strict ? 1e-4 : 0.05))
})

test('主口径下没有强平；事实数字的符号与研究结论一致', () => {
  const { facts } = buildReturnObjective(raw)
  assert.ok(facts.excessFull > 0 && facts.excessFull < 0.01)
  assert.ok(facts.excessEarly < 0)
  assert.ok(facts.excessLate > 0)
  assert.ok(Math.abs(facts.tFull) < 1.96)
  assert.ok(facts.dailyCostExcess < facts.dailyExcess)
})
