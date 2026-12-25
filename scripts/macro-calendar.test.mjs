import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LPR_NOTE, bojEntries, collect, easternToIso, ecbEntries, fomcEntries, manualItems, parseEntry, parsePage, regionOf, windowOf, zonedToIso } from './macro-calendar.mjs'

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
  assert.deepEqual(body.items.filter(i => !i.manual).map(i => i.id), ['wscn:macro:7', 'wscn:macro:9'])
})

test('全部请求失败时报错，不写空文件', async () => {
  await assert.rejects(collect({ now: new Date('2026-12-18T02:00:00Z'), request: async () => { throw new Error('down') } }), /全部请求失败/)
})

test('美东时间换算处理夏令时：1 月、11 月下旬用 EST，3 月中旬起用 EDT', () => {
  assert.equal(easternToIso('2027-01-27', '14:00'), '2027-01-27T19:00:00.000Z')
  assert.equal(easternToIso('2027-03-17', '14:00'), '2027-03-17T18:00:00.000Z')
  assert.equal(easternToIso('2027-11-17', '14:30'), '2027-11-17T19:30:00.000Z')
  // 2026-12 会议：与源站记录的北京时间 12-10 03:00 一致
  assert.equal(fomcEntries().find(e => e.item.id === 'manual:fomc:2026-12-09:decision').item.day, '2026-12-10')
})

test('手动条目：未来 8 周内的决议、发布会与决议后三周的纪要；源站同一天有同类条目就让位', () => {
  const window = { from: '2026-12-11', to: '2027-01-22' }
  const items = manualItems([], window)
  assert.deepEqual(items.map(i => [i.day, i.title]), [
    ['2026-12-31', '美联储公布 FOMC 12 月会议纪要'],
    ['2027-01-28', '美联储 FOMC 利率决议（1 月 26–27 日会议）'],
    ['2027-01-28', '美联储主席召开 FOMC 新闻发布会'],
    ['2027-02-04', '欧洲央行公布利率决议（2 月 3–4 日会议）'],
    ['2027-02-04', '欧洲央行行长召开货币政策新闻发布会'],
    ['2027-01-22', '日本央行公布利率决议（1 月 21–22 日会议）'],
    ['2027-01-22', '日本央行行长召开货币政策新闻发布会'],
  ])
  const site = { fomc: 'federalreserve.gov', ecb: 'ecb.europa.eu', boj: 'boj.or.jp' }
  assert.ok(items.every(i => i.manual && i.importance >= 3 && i.url.includes(site[i.id.split(':')[1]])))
  const fetched = [{ day: '2027-01-28', title: 'FOMC利率决策(上限)' }, { day: '2026-12-31', title: '美联储公布货币政策会议纪要' }]
  assert.deepEqual(manualItems(fetched, window).map(i => i.id), ['manual:fomc:2027-01-27:press', 'manual:ecb:2027-02-04:decision', 'manual:ecb:2027-02-04:press', 'manual:boj:2027-01-22:decision', 'manual:boj:2027-01-22:press'])
})

test('抓取结果合并手动条目；上次文件里的手动条目不按段沿用', async () => {
  const now = new Date('2026-12-18T02:00:00Z')
  const request = async () => ({ code: 20000, data: { items: [] } })
  const body = await collect({ now, request, previous: { items: [] } })
  assert.deepEqual(body.items.map(i => i.id), [
    'manual:fomc:2026-12-30:minutes', 'manual:boj:2027-01-22:decision', 'manual:boj:2027-01-22:press', 'manual:fomc:2027-01-27:decision', 'manual:fomc:2027-01-27:press',
    'manual:ecb:2027-02-04:decision', 'manual:ecb:2027-02-04:press',
  ])
})

test('欧洲央行：法兰克福 14:15 决议、14:45 发布会，按欧洲夏令时换算；源站的利率条目和记者会让位', () => {
  assert.equal(zonedToIso('2027-03-18', '14:15', 'Europe/Berlin'), '2027-03-18T13:15:00.000Z')
  assert.equal(zonedToIso('2027-04-29', '14:15', 'Europe/Berlin'), '2027-04-29T12:15:00.000Z')
  const feb = ecbEntries().filter(e => e.item.day === '2027-02-04')
  assert.deepEqual(feb.map(e => [e.item.at, e.item.region, e.item.country]), [
    ['2027-02-04T13:15:00.000Z', 'eu', '欧元区'], ['2027-02-04T13:45:00.000Z', 'eu', '欧元区'],
  ])
  // 2026-12-17 源站的写法
  const window = { from: '2027-01-29', to: '2027-02-10' }
  const fetched = [{ day: '2027-02-04', title: '欧洲央行存款便利利率' }, { day: '2027-02-04', title: '欧央行拉加德任内最后一次记者会' }]
  assert.deepEqual(manualItems(fetched, window, ecbEntries()), [])
})

test('日本央行：决议没有固定钟点，只排日期；行长发布会东京 15:30；源站有同类条目就让位', () => {
  const jan = bojEntries().filter(e => e.item.day === '2027-01-22')
  assert.deepEqual(jan.map(e => [e.item.at, e.item.timeKnown, e.item.region]), [
    ['2027-01-22T03:00:00.000Z', false, 'jp'], ['2027-01-22T06:30:00.000Z', true, 'jp'],
  ])
  // 2026-12-18 源站的写法
  const fetched = [{ day: '2027-01-22', title: '日本央行公布利率决议' }, { day: '2027-01-22', title: '日本央行行长植田和男召开货币政策新闻发布会' }]
  assert.deepEqual(manualItems(fetched, { from: '2027-01-15', to: '2027-01-30' }, bojEntries()), [])
})

test('LPR 条目附人民银行没有议息日的说明，其他数据不附', () => {
  const lpr = parseEntry(row({ country: '中国', title: '12月一年期贷款市场报价利率(LPR)' }))
  assert.equal(lpr.note, LPR_NOTE)
  assert.equal(parseEntry(row()).note, undefined)
})

test('元旦后整窗返回空列表时保留原日历', async () => {
  await assert.rejects(collect({
    now: new Date('2027-01-02T04:00:00Z'), previous: { items: [{ day: '2027-01-05' }] },
    request: async () => ({ code: 20000, data: { items: [] } }),
  }), /保留上次日程/)
})
