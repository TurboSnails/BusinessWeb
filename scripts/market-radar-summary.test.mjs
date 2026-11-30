import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { META_KEYS } from './lib/dataset-envelope.mjs'
import { buildRadarSummary, SUMMARY_INDICATOR_FIELDS } from './market-radar.mjs'

const file = {
  generatedAt: '2026-11-28T00:00:00.000Z',
  ruleVersion: 'radar-v1',
  current: { dimensions: [{ id: 'valuation', score: -0.5 }], heat: 'mid' },
  indicators: [
    { id: 'pe', dimension: 'valuation', label: '市盈率', inScore: true, score: -1, history: [['2026-10-31', 23]], rule: '长规则' },
    { id: 'vix', dimension: 'trading', label: 'VIX', inScore: false, history: [] },
  ],
  backtest: { curves: [] },
}

test('buildRadarSummary：只留当前读数与每项指标的分数，去掉历史与回测', () => {
  const summary = buildRadarSummary(file)
  assert.deepEqual(Object.keys(summary), ['generatedAt', 'ruleVersion', 'current', 'indicators'])
  assert.equal(summary.current, file.current)
  assert.deepEqual(summary.indicators, [
    { id: 'pe', dimension: 'valuation', label: '市盈率', inScore: true, score: -1 },
    { id: 'vix', dimension: 'trading', label: 'VIX', inScore: false, score: null },
  ])
  for (const ind of summary.indicators) assert.deepEqual(Object.keys(ind), SUMMARY_INDICATOR_FIELDS)
})

test('仓库里的 market-radar-summary.json 与 market-radar.json 同步（除生成时间）', () => {
  const read = name => JSON.parse(readFileSync(new URL(`../public/data/${name}`, import.meta.url), 'utf8'))
  // 两份都带统一外壳（inline）：比较外壳以外的字段，数据日应一致
  const strip = body => Object.fromEntries(Object.entries(body).filter(([key]) => !META_KEYS.includes(key)))
  const full = read('market-radar.json')
  const summary = read('market-radar-summary.json')
  assert.deepEqual(strip(summary), strip(buildRadarSummary(full)))
  assert.equal(summary.asOf, full.asOf)
})
