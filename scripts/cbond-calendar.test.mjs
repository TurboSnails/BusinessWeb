// 可转债前推的交易日历备用源：东财连不上时改用腾讯日期，只拿日期、不拿收盘。
import assert from 'node:assert/strict'
import test from 'node:test'
import { fetchCbondCalendar } from './lib/cbond-calendar.mjs'

const days = Array.from({ length: 40 }, (_, i) => new Date(Date.UTC(2026, 10, 2 + i)).toISOString().slice(0, 10))
const em = { rc: 0, data: { klines: days.map((d, i) => `${d},${400 + i}`) } }
const tencent = { code: 0, data: { sh000300: { day: days.map((d) => [d, '1', '2', '3', '0.5', '10']) } } }

test('东财能取到时只用东财，日期和收盘都来自同一份响应', async () => {
  const urls = []
  const out = await fetchCbondCalendar(async (url) => { urls.push(url); return em }, { log: () => {} })
  assert.equal(out.source, 'eastmoney')
  assert.deepEqual(out.cal, days)
  assert.equal(out.em.get(days[0]), 400)
  assert.equal(urls.length, 1)
})

test('东财四个域名都连不上时改用腾讯：日期相同，不带收盘，并写进日志', async () => {
  const lines = []
  const out = await fetchCbondCalendar(async (url) => {
    if (url.includes('eastmoney')) throw new Error('fetch failed')
    assert.match(url, /sh000300,day/)
    return tencent
  }, { log: (line) => lines.push(line) })
  assert.equal(out.source, 'tencent')
  assert.deepEqual(out.cal, days)
  assert.equal(out.em.size, 0)
  assert.match(lines[0], /改用腾讯/)
})

test('两家都取不到时照常报错，并写清各自原因', async () => {
  await assert.rejects(fetchCbondCalendar(async () => { throw new Error('fetch failed') }, { log: () => {} }), /push2his\.eastmoney\.com fetch failed.*腾讯备用 fetch failed/)
})
