import { expect, it } from 'vitest'
import { ownerMarks } from './ownerMarks'
import { computeTracking } from './tracking'

const entry = { asOf: '2026-12-16 15:17:40', prices: { GOOG: 260, QQQ: 640, SPY: 700 } }
const live = { asOf: '2026-12-16 15:30:00', prices: { GOOG: 265, QQQ: 650, SPY: 693 } }
const history = Object.fromEntries(Object.keys(entry.prices).map(code =>
  [code, { dates: ['2026-12-16', '2026-12-17'], close: [270, 280], adjClose: [250, 255] }]))
const track = (marks: ReturnType<typeof ownerMarks>) => computeTracking({
  positions: [{ id: 'go', label: '谷歌', symbol: 'GOOG', shares: 10, asOf: '2026-12-16' }],
  cashUsd: 400, book: marks.book, opening: marks.opening,
})

it('同日更新现价和基准，不改变盘中建仓成本或份额', () => {
  const r = track(ownerMarks(entry, {}, live))
  expect(r).toMatchObject({ state: 'ok', capital: 3000, nav: [3000, 3050], rows: [{ p0: 260, p1: 265, shares: 10 }] })
  if (r.state === 'ok') expect(r.summary?.bench.SPY.totalReturn).toBeCloseTo(-0.01)
})
it('收盘覆盖同日盘中价，历史保留未复权收盘价，缺报价时整批回退', () => {
  const marks = ownerMarks(entry, history, live)
  expect(track(marks)).toMatchObject({ nav: [3000, 3100, 3200] })
  expect(history.GOOG.adjClose).toEqual([250, 255])
  for (const q of [null, { ...live, prices: { GOOG: 260 } }, { ...live, asOf: '2026-12-15 15:00:00' }]) {
    expect(track(ownerMarks(entry, {}, q))).toMatchObject({ nav: [3000], summary: null })
  }
})

it('建仓日从建仓时点算，下一交易日用随行情返回的昨收，收盘后用日线前收', () => {
  const quote = { ...live, previousClose: { GOOG: 255, QQQ: 620, SPY: 670 } }
  expect(ownerMarks(entry, {}, quote).dayBase).toEqual(entry.prices)
  expect(ownerMarks(entry, {}, { ...quote, asOf: '2026-12-21 11:00:00' }).dayBase).toEqual(quote.previousClose)
  expect(ownerMarks(entry, history, null).dayBase?.GOOG).toBe(270)
  expect(ownerMarks(entry, {}, null).dayBase).toBeNull()
  expect(ownerMarks(entry, {}, { ...live, asOf: '2026-12-21 11:00:00' }).dayBase).toBeNull()
})

it('1 月 4 日缺去年最后的收盘时，不能把多日累计误报为当日盈亏', () => {
  const book = (dates: string[]) => Object.fromEntries(Object.keys(entry.prices).map(code =>
    [code, { dates, close: dates.map((_, i) => 100 + i), adjClose: dates.map((_, i) => 100 + i) }]))
  expect(ownerMarks(entry, book(['2026-12-30','2027-01-04']), null).dayBase).toBeNull()
  expect(ownerMarks(entry, book(['2026-12-31','2027-01-04']), null).dayBase?.GOOG).toBe(100)
})
