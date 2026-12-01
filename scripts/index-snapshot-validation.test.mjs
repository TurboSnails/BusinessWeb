import assert from 'node:assert/strict'
import { test } from 'node:test'
import { assertIndexSnapshot, assertRetained, assertYahooMonthLabels, keepRegressedMonthly, keepRewrittenRefOwn } from './lib/index-snapshot-validation.mjs'

// 雅虎月线按交易所当地时间标在当月 1 日
const months = n => Array.from({ length: n }, (_, i) => [new Date(Date.UTC(2024, i, 1)).toISOString().slice(0, 10), 100 + i])
// 旧版按 UTC 标日期的东八区月线：每根都落在上月月末
const shiftedMonths = n => Array.from({ length: n }, (_, i) => [new Date(Date.UTC(2024, i, 0)).toISOString().slice(0, 10), 100 + i])
const index = (monthly, extra = {}) => ({
  name: extra.name ?? '指数', latest: { date: monthly.at(-1)[0], value: monthly.at(-1)[1] }, monthly, fpe: [], priceSource: extra.priceSource ?? 'Yahoo', ...extra,
})

test('assertRetained rejects shorter coverage and rewritten settled months but allows the open month to move', () => {
  const old = months(30)
  assert.doesNotThrow(() => assertRetained(old, [...old.slice(0, -1), [old.at(-1)[0], 999]], '上证 月线', 'month'))
  assert.throws(() => assertRetained(old, old.slice(5), '上证 月线', 'month'), /历史覆盖退化/)
  const rewritten = old.map(([d, v], i) => [d, i === 3 ? v + 1 : v])
  assert.throws(() => assertRetained(old, rewritten, '上证 月线', 'month'), /历史观测被改写/)
})

test('keepRegressedMonthly keeps only the regressed index on its old monthly series and the snapshot then validates', () => {
  const old = months(30)
  const previous = { indexes: { sse: index(old, { name: '上证指数' }), spx: index(old, { name: '标普 500' }) } }
  const fresher = [...old, ['2026-07-01', 200]]
  const next = {
    generatedAt: '2026-08-01',
    indexes: {
      sse: index(old.slice(6), { name: '上证指数', priceSource: 'Yahoo 截断', fpe: [['2026-07-31', 13]] }),
      spx: index(fresher, { name: '标普 500' }),
    },
  }
  const warnings = keepRegressedMonthly(next, previous)
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /^上证指数：sse 月线 历史覆盖退化，沿用旧月线$/)
  assert.deepEqual(next.indexes.sse.monthly, old)
  assert.deepEqual(next.indexes.sse.latest, previous.indexes.sse.latest)
  assert.equal(next.indexes.sse.priceSource, 'Yahoo')
  assert.deepEqual(next.indexes.sse.fpe, [['2026-07-31', 13]])
  assert.deepEqual(next.indexes.spx.monthly, fresher)
  assert.doesNotThrow(() => assertIndexSnapshot(next, previous, '2026-08-01'))
})

test('keepRegressedMonthly leaves an index untouched when its old entry was reused after a fetch failure', () => {
  const old = index(months(30))
  const next = { indexes: { sse: old } }
  assert.deepEqual(keepRegressedMonthly(next, { indexes: { sse: old } }), [])
  assert.equal(next.indexes.sse, old)
})

test('keepRewrittenRefOwn 保留旧 refOwn 并告警，不中止整份快照', () => {
  const monthly = months(30)
  const oldOwn = { source: 'HoM own', points: [['2026-08-05', 20], ['2026-08-12', 21], ['2026-08-19', 22]] }
  const previous = { indexes: { spx: index(monthly, { name: '标普 500', refOwn: oldOwn }) } }
  const next = {
    generatedAt: '2026-08-20',
    indexes: {
      spx: index(monthly, {
        name: '标普 500',
        refOwn: { source: 'HoM own', points: [['2026-08-05', 19.5], ['2026-08-12', 21], ['2026-08-19', 22]] },
      }),
    },
  }
  const warnings = keepRewrittenRefOwn(next, previous)
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /沿用旧 refOwn/)
  assert.deepEqual(next.indexes.spx.refOwn, oldOwn)
  assert.doesNotThrow(() => assertIndexSnapshot(next, previous, '2026-08-20'))
})

test('Yahoo monthly labels must be the 1st of the month (exchange local time); a trailing latest-price row may carry its own date', () => {
  assert.doesNotThrow(() => assertYahooMonthLabels(index([...months(30), ['2026-06-30', 1]]), 'spx'))
  assert.throws(() => assertYahooMonthLabels(index(shiftedMonths(30)), 'hsi'), /雅虎月线日期应为当月 1 日.*2023-12-31/)
  // 腾讯月线标在当月最后一个交易日，不受此约束
  assert.doesNotThrow(() => assertYahooMonthLabels(index(shiftedMonths(30), { priceSource: '腾讯证券指数月线' }), 'csi300'))
  assert.throws(() => assertIndexSnapshot({ generatedAt: '2026-08-01', indexes: { hsi: index(shiftedMonths(30)) } }, null, '2026-08-01'), /雅虎月线日期应为当月 1 日/)
})

test('keepRegressedMonthly falls back to the old monthly series when fresh Yahoo labels regress to UTC month-ends', () => {
  const old = months(30)
  const next = { generatedAt: '2026-08-01', indexes: { hsi: index(shiftedMonths(31), { name: '恒生指数' }) } }
  const warnings = keepRegressedMonthly(next, { indexes: { hsi: index(old, { name: '恒生指数' }) } })
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /^恒生指数：hsi 月线 雅虎月线日期应为当月 1 日/)
  assert.deepEqual(next.indexes.hsi.monthly, old)
})
