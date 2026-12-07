import assert from 'node:assert/strict'
import test from 'node:test'
import { buildMarketUpdate, decodeDeltas, historyFromSnapshot, listedRows, marketDay, median, percentile } from './lib/cbond-guide-market.mjs'

test('中位数、双低先逐券相加再取中位、历史分位含并列', () => {
  assert.equal(median([8, 2, 6, 4]), 5)
  assert.equal(median([8, 2, 6]), 6)
  assert.equal(percentile([1, 2, 2, 5], 2), 75)
  assert.deepEqual(marketDay('2026-12-04', [
    { code: '110001', close: 90, premium: 80 },
    { code: '110002', close: 100, premium: 0 },
    { code: '110003', close: 120, premium: -5 },
    { code: '404001', close: 1, premium: 1 },
    { code: '110004', close: 500, premium: null },
    { code: '110005', close: null, premium: 70 },
  ]), ['2026-12-04', 100, 0, 115, 3])
})

test('差分跨缺失值继续累加，按日期下标还原并从 2018-01-02 起统计', () => {
  assert.deepEqual(decodeDeltas([null, 100, null, -10, 3], 100), [null, 1, null, 0.9, 0.93])
  assert.deepEqual(historyFromSnapshot({
    dates: ['2017-12-29', '2018-01-02', '2018-01-03', '2018-01-04'],
    cb_daily_cols: {
      '110001': { d: [0, 1, 2], c: [100000, -1995, -2005], r: [700, 50, -20] },
      '110002': { d: [1, 1, 1], c: [100000, null, 1000], r: [0, -10, 30] },
      '404001': { d: [1], c: [1000], r: [100] },
    },
  }), [
    ['2018-01-02', 99, 3.75, 102.75, 2],
    ['2018-01-04', 98.5, 3.75, 102.25, 2],
  ])
})

test('合并回补和已发布历史，同日覆盖，保留后来的交易日', () => {
  const seed = [['2026-11-27', 123, 65, 199, 312]]
  const existing = [['2026-11-27', 120, 65, 198, 313], ['2026-12-04', 119, 62, 191, 379]]
  const correction = ['2026-11-27', 125, 64, 197, 314]
  const update = buildMarketUpdate(seed, existing, correction, '2026-12-07T12:00:00Z')
  assert.deepEqual(update.history, [correction, existing[1]])
  assert.equal(update.asOf, '2026-12-04')
  assert.deepEqual(update.latest, {
    date: '2026-12-04', medPrice: 119, medPremium: 62, medDoubleLow: 191, n: 379,
    pctPrice: 50, pctPremium: 50, pctDoubleLow: 50,
  })
})

test('没有有效行情时不产生更新载荷', () => {
  assert.equal(buildMarketUpdate([['2026-11-27', 123, 65, 199, 312]], [], marketDay('2026-12-04', []), '2026-12-07T12:00:00Z'), null)
})

test('只统计当天在市的公开转债：剔除定向可转债、未上市和已摘牌', () => {
  const list = new Map([
    ['110084', { LISTING_DATE: '2022-01-10 00:00:00', DELIST_DATE: null }],
    ['110077', { LISTING_DATE: '2020-12-17 00:00:00', DELIST_DATE: '2026-11-20 00:00:00' }],
    ['111027', { LISTING_DATE: '2026-12-03 00:00:00', DELIST_DATE: null }],
  ])
  const rows = [
    { code: '110084', close: 116.6, premium: 43.8 },
    { code: '110077', close: 190, premium: -2.8 },
    { code: '111027', close: null, premium: 9.3 },
    { code: '110817', close: 100.6, premium: 213 },
  ]
  assert.deepEqual(listedRows(rows, list, '2026-11-27').map(r => r.code), ['110084'])
  assert.deepEqual(listedRows(rows, list, '2026-11-19').map(r => r.code), ['110084', '110077'])
  assert.deepEqual(listedRows(rows, list, '2026-12-03').map(r => r.code), ['110084', '111027'])
})
