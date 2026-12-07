import assert from 'node:assert/strict'
import test from 'node:test'
import { BROAD_ETFS, broadItem } from './research/etf-strategy-oos/broad.mjs'

// 造一段先跌后涨的日线：牛市里应出现金叉并持有；熊市（bull 全 false）不开仓
function bars(n = 200) {
  const out = []
  for (let i = 0; i < n; i++) {
    const d = new Date(Date.UTC(2026, 0, 1) + i * 864e5).toISOString().slice(0, 10)
    const close = i < 150 ? 10 - i * 0.02 : 7 + (i - 150) * 0.1
    out.push({ date: d, open: close, high: close, low: close, close })
  }
  return out
}

test('宽基 ETF：4 只固定名单；牛市里金叉后持有，熊市不开新仓', () => {
  assert.deepEqual(BROAD_ETFS.map((e) => e.code), ['510300', '510500', '512100', '159915'])
  const b = bars()
  const bull = new Map(b.map((x) => [x.date, true]))
  const bear = new Map(b.map((x) => [x.date, false]))
  const on = broadItem(BROAD_ETFS[1], b, bull)
  assert.equal(on.holding, true)
  assert.equal(on.lastSignal.side, 'buy')
  assert.equal(on.date, b.at(-1).date)
  assert.equal(on.index, '中证 500')
  const off = broadItem(BROAD_ETFS[1], b, bear)
  assert.equal(off.holding, false)
  assert.equal(off.lastSignal, null)
})
