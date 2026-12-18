import { test } from 'node:test'
import assert from 'node:assert/strict'
import { collect, parseEntry, parsePage, regionOf, windowOf } from './macro-calendar.mjs'

// 2026-12-18 21:30 北京时间 = 13:30 UTC
const at = (iso) => Date.parse(iso) / 1000
const row = (over = {}) => ({
  id: 1, public_date: at('2026-12-18T13:30:00Z'), country: '美国', title: '11月CPI同比', importance: 3,
  calendar_type: 'FD', unit: '%', actual: '', forecast: '2.9', previous: '3.0', revised: '', deleted_at: 0,
  uri: 'https://wallstreetcn.com/calendar/US1/overview', ...over,
})

test('经济数据：北京日期、时间、空值转 null、地区归类', () => {
  const item = parseEntry(row())
  assert.deepEqual(item, {
    id: 'wscn:macro:1', kind: 'data', at: '2026-12-18T13:30:00.000Z', day: '2026-12-18', timeKnown: true,
    country: '美国', region: 'us', title: '11月CPI同比', importance: 3, unit: '%',
    actual: null, forecast: '2.9', previous: '3.0', revised: null, url: 'https://wallstreetcn.com/calendar/US1/overview',
  })
  assert.equal(regionOf('德国'), 'eu')
  assert.equal(regionOf('中国香港'), 'hk')
  assert.equal(regionOf('巴西'), 'other')
})

test('一星数据、删除的条目、非宏观事件不收；央行决议收', () => {
  assert.equal(parseEntry(row({ importance: 1 })), null)
  assert.equal(parseEntry(row({ deleted_at: 123 })), null)
  assert.equal(parseEntry(row({ calendar_type: 'FE', title: '2026火山引擎FORCE原动力大会' })), null)
  assert.equal(parseEntry(row({ calendar_type: 'FE', title: 'openGauss开源数据库峰会' })), null)
  assert.equal(parseEntry(row({ calendar_type: 'FE', title: '日本央行公布利率决议', importance: 1 }))?.kind, 'event')
  assert.equal(parseEntry(row({ calendar_type: 'FE', title: '2026年迈阿密G20领导人峰会' }))?.kind, 'event')
})

test('12:02 与 00:00 是源站的「时间待定」', () => {
  assert.equal(parseEntry(row({ public_date: at('2026-12-18T04:02:00Z') })).timeKnown, false)
  assert.equal(parseEntry(row({ public_date: at('2026-12-17T16:00:00Z') })).timeKnown, false)
  assert.equal(parseEntry(row({ public_date: at('2026-12-17T16:00:00Z') })).day, '2026-12-18')
})

test('响应结构异常时报错', () => {
  assert.throws(() => parsePage({ code: 60502, message: '只能筛选一周内的财经日历数据', data: {} }), /只能筛选一周内/)
})

test('窗口为过去 7 天到未来 35 天，按 7 天一段请求；某段失败沿用上次这一段的条目', async () => {
  const now = new Date('2026-12-18T02:00:00Z')
  assert.deepEqual(windowOf(now), { from: '2026-12-11', to: '2027-01-22' })
  const calls = []
  const request = async (path, params) => {
    calls.push(params)
    if (calls.length === 2) throw new Error('timeout')
    return { code: 20000, data: { items: calls.length === 1 ? [row({ id: 7, public_date: params.start + 3600 })] : [] } }
  }
  const carried = { id: 'wscn:macro:9', at: new Date((at('2026-12-11T16:00:00Z') + 7 * 86400 + 60) * 1000).toISOString() }
  const body = await collect({ now, request, previous: { items: [carried] } })
  assert.equal(calls.length, 7)
  assert.ok(calls.every(c => c.end - c.start < 7 * 86400))
  assert.equal(body.status, 'partial')
  assert.equal(body.errors.length, 1)
  assert.deepEqual(body.items.map(i => i.id), ['wscn:macro:7', 'wscn:macro:9'])
})

test('全部请求失败时报错，不写空文件', async () => {
  await assert.rejects(collect({ now: new Date('2026-12-18T02:00:00Z'), request: async () => { throw new Error('down') } }), /全部请求失败/)
})
