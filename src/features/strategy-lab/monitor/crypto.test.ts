import { expect, it } from 'vitest'
import { MONITOR_RECORDS } from './records'

it('只把按时取得的完整读数用于覆盖和下穿估算', () => {
  const record = MONITOR_RECORDS.find(row => row.id === 'crypto-l039')!
  const rows = [
    { date: '2026-12-01', k1Signal: 'btc', close: 120, ma200: 100, k1OnTime: true },
    { date: '2026-12-02', k1Signal: 'cash', close: 80, ma200: 100, k1OnTime: false },
    { date: '2026-12-04', k1Signal: 'cash', close: null, ma200: 100, k1OnTime: true },
  ]
  const evaluate = () => record.evaluate({ crypto: { text: rows.map(row => JSON.stringify(row)).join('\n') } }, new Date('2026-12-05T12:00:00Z'))
  const missing = evaluate()
  expect(missing.status).toBe('lagging')
  expect(missing.accumulated).toBe('3 天留档，缺 1 天，其中 2 天没有可用的按时读数')
  expect(missing.latest).toContain('沿用 2026-12-01 趋势开')
  expect(missing.gauges.map(gauge => gauge.value)).toEqual(['1 天', '0 次'])
  expect(missing.notes).toEqual(['日历留档漏记 1 天，原样保留断点。'])

  rows.push({ date: '2026-12-05', k1Signal: 'cash', close: 80, ma200: 100, k1OnTime: true })
  const recovered = evaluate()
  expect(recovered.status).toBe('ok')
  expect(recovered.latest).toContain('2026-12-05：趋势关')
  expect(recovered.gauges.map(gauge => gauge.value)).toEqual(['2 天', '1 次'])
})

it('均线方向不一致或蜡烛日期不符的读数不计入覆盖', () => {
  const record = MONITOR_RECORDS.find(row => row.id === 'crypto-l039')!
  const text = [
    { date: '2026-12-01', k1Signal: 'cash', close: 120, ma200: 100, k1OnTime: true },
    { date: '2026-12-02', marketDate: '2026-12-01', k1Signal: 'btc', close: 120, ma200: 100,
      k1OnTime: true, bitstampCandle: { date: '2026-11-30', close: 120 } },
  ].map(row => JSON.stringify(row)).join('\n')
  const result = record.evaluate({ crypto: { text } }, new Date('2026-12-05T12:00:00Z'))
  expect(result.gauges.map(gauge => gauge.value)).toEqual(['0 天', '0 次'])
  expect(result.latest).not.toContain('趋势')
})

it.each([
  ['重复', ['2026-12-01', '2026-12-01']],
  ['倒序', ['2026-12-03', '2026-12-02']],
  ['无效', ['2027-02-30']],
  ['未来', ['2027-04-01']],
])('拒绝含%s日期的留档', (_, dates) => {
  const record = MONITOR_RECORDS.find(row => row.id === 'crypto-l039')!
  const text = dates.map(date => JSON.stringify({ date, k1Signal: 'btc', close: 120, ma200: 100, k1OnTime: true })).join('\n')
  const result = record.evaluate({ crypto: { text } }, new Date('2027-03-01T12:00:00Z'))
  expect(result.status).toBe('broken')
  expect(result.latest).toBe('留档日期异常，无法核对信号')
  expect(result.gauges).toEqual([])
})
