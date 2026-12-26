import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { buildRecord as sectors } from './lib/l077k2-forward.mjs'
import { buildRecord as turbulence } from './lib/turbulence-mf-forward.mjs'
import { buildRecord as refill } from './lib/refill-shadow.mjs'
import { isTradingDay } from './lib/trading-calendar.mjs'
import { buildOfficial, nextReviewDate } from './lib/combined-strategy/current.mjs'
import { monthlyAveragesFromDaily, mergeSpxCloses } from './macro-posture.mjs'
import { evaluate } from './lib/macro-posture/model.mjs'
import { updateLive } from './lib/macro-posture/backtest.mjs'

const read = path => JSON.parse(readFileSync(new URL('../' + path, import.meta.url)))
const macro = read('public/data/macro-posture.json')
const prices = read('public/data/us-market-slices.json')
const etfs = read('docs/research/turbulence-mf-forward-2026-12-06/inputs/etf_month_end.json').series
const prior = read('public/data/refill-shadow/l086.json')
const initialReading = prior.readings.find(row => row.m === '2026-11')
const initialLive = macro.backtest.live.rows.filter(row => row.d <= '2026-11')
const historicalCloses = read('public/data/macro-posture-daily.json').rows
  .filter(([day]) => day <= '2026-12-22').map(([day, value]) => [day, value])
// 十二月公布的宏观环境。固定输入读数，由生产模型重新评分，两条路径只改变标普收盘。
const components = Object.fromEntries(Object.entries({
  sahm: -0.03, claims: 0, payrolls: 0.0295, indpro: 1.0088, hours: 0.3, baaLevel: 2.9167, baaChange: -0.09,
  nfciCredit: { value: 0.009, delta: 0.01 }, fedPath: { value: 0, delta6: 0 },
  curve: { value: 0.85, inverted12: false, inverted24: false }, nfci: { value: -0.438, delta: 0.01 },
  realRate: 0.4669, corePce: { value: 2.971, yoy: 3 },
}).map(([key, value]) => [key, typeof value === 'number' ? { value } : value]))
const prior9 = 7383.663333333334
const days = ['2026-12-23', '2026-12-24', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-04', '2027-01-05']
const clocks = [
  ['2026-12-31T15:30:00-05:00', 5, false], ['2026-12-31T20:00:00-05:00', 5, false],
  ['2026-12-31T23:30:00-05:00', 6, false], ['2027-01-01T12:00:00-05:00', 6, true],
  ['2027-01-02T12:00:00+08:00', 6, true], ['2027-01-03T12:00:00+08:00', 6, true],
  ['2027-01-04T21:00:00-05:00', 7, true], ['2027-01-05T21:00:00-05:00', 8, true],
]

function quotes(count, close) {
  const series = Object.fromEntries(Object.entries(etfs).map(([key, rows]) => {
    const value = rows.at(-1)[1]
    return [key.startsWith('XL') ? key : key.toLowerCase(), new Map([...rows, ...days.slice(0, count).map(day => [day, value])])]
  }))
  const spx = mergeSpxCloses([], prices, '2026-12-22', assert.fail).rows
  const gspc = new Map([...historicalCloses, ...spx, ...days.slice(0, count).map(day => [day, close])])
  return { series, gspc }
}

for (const [close, expected, w] of [[7318, 'neutral', 0.7], [8100, 'lean-offense', 0.85]]) {
  test('跨年各个时刻：月均价、正式档位和三份前推配置 ' + expected, () => {
    let live = initialLive
    let shadow = { ...prior, readings: [initialReading], latest: initialReading, months: [] }
    let turb = null
    let rotation = null
    for (const [clock, count, freeze] of clocks) {
      const generatedAt = new Date(clock).toISOString()
      const today = clock.slice(0, 10)
      const { series, gspc } = quotes(count, close)
      const avg = monthlyAveragesFromDaily(gspc, '2026-11', '2026-12-31', 0)
      assert.equal(avg.length, count < 6 ? 0 : 1)
      const calculated = evaluate({ components, tactical: { below: avg.length ? avg[0][1] < prior9 : false } })
      if (count >= 6) assert.equal(calculated.final.tier, expected)
      const official = freeze && { d: '2026-12', final: calculated.final.tier, regime: calculated.regime.tier }
      live = updateLive(live, today, calculated.final, new Map(), official).rows
      const state = buildOfficial(live, today)
      assert.equal(state.tier, freeze ? expected : 'lean-offense')
      assert.equal(nextReviewDate(today), freeze ? '2027-01-29' : '2026-12-31')
      const args = { generatedAt, liveRows: live }
      shadow = refill({ ...args, previous: shadow, closes: { gspc, ...Object.fromEntries(['spy','dbmf','kmlm','bil'].map(k => [k, series[k]])) } })
      turb = turbulence({ ...args, previous: turb, closes: series })
      rotation = sectors({ ...args, previous: rotation, closes: series })
      assert.equal(shadow.latest.next.t, count >= 7 ? '2027-01' : '2026-12')
      for (const record of [turb, rotation]) assert.equal(record.latest?.next.t ?? null, count >= 7 ? '2027-01' : null)
      if (count >= 7) {
        assert.deepEqual(shadow.latest.next.R2, { eq: w, mf: 0.15, cash: w === 0.7 ? 0.15 : 0 })
        assert.equal(turb.latest.w, w)
        assert.equal(rotation.latest.w, w)
      }
    }
  })
}

test('三市场元旦休市，首个交易日是 1 月 4 日', () => {
  for (const market of ['us', 'cn', 'hk']) {
    for (const day of ['01','02','03']) assert.equal(isTradingDay(market, '2027-01-' + day), false)
    assert.equal(isTradingDay(market, '2027-01-04'), true)
  }
})

test('所有行情漏了 12-31，1 月 4 日的收盘不能把 12-30 变为月末', () => {
  const { series, gspc } = quotes(7, 7318)
  for (const prices of [gspc, ...Object.values(series)]) prices.delete('2026-12-31')
  const args = { closes: series, generatedAt: '2027-01-05T02:00:00Z', liveRows: [{ d: '2026-12', status: 'official', final: 'neutral' }] }
  assert.deepEqual(monthlyAveragesFromDaily(gspc, '2026-11', '2026-12-31'), [])
  assert.equal(turbulence(args).latest, null)
  assert.equal(sectors(args).latest?.m, undefined)
})

test('可转债 L-093、L-139 共用的排序日不拿漏掉月末的交易日历冻结', async () => {
  const { monthEnds } = await import('./lib/cbond-forward.mjs')
  assert.deepEqual(monthEnds(['2026-12-30','2027-01-04'], '2027-01-04'), [])
  assert.deepEqual(monthEnds(['2026-12-30','2026-12-31','2027-01-04'], '2027-01-04'), ['2026-12-31'])
})
