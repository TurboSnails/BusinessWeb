// 南向资金月度汇总：逐日解析与口径校验、按月汇总（当月不发布）、外壳规则、分页取数（假 fetch）、已提交文件的结构。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { buildPayload, fetchAllDays, monthly, parseDays } from './cycle-hk-south.mjs'
import { envelopeFor, specFor } from './lib/dataset-specs.mjs'

const row = (date, { net = 10, buy = 60, sell = 50, deal = 110 } = {}) => ({ MUTUAL_TYPE: '006', TRADE_DATE: `${date} 00:00:00`, NET_DEAL_AMT: net, BUY_AMT: buy, SELL_AMT: sell, DEAL_AMT: deal })

test('逐日解析：按日期升序，同日去重，净买入须等于买入减卖出', () => {
  const days = parseDays([row('2026-11-03'), row('2026-11-02'), row('2026-11-03', { net: 20, buy: 70, sell: 50, deal: 120 })])
  assert.deepEqual(days, [{ date: '2026-11-02', turnover: 110, net: 10 }, { date: '2026-11-03', turnover: 120, net: 20 }])
  assert.throws(() => parseDays([row('2026-11-02', { net: 99 })]), /口径校验失败/)
  assert.throws(() => parseDays([{ ...row('2026-11-02'), MUTUAL_TYPE: '002' }]), /字段异常/)
})

test('按月汇总：百万港元换成亿港元，当月（未走完）不发布', () => {
  const days = parseDays([row('2026-10-30', { deal: 100000, net: 500, buy: 50250, sell: 49750 }), row('2026-10-29', { deal: 50000, net: -300, buy: 24850, sell: 25150 }), row('2026-11-02')])
  assert.deepEqual(monthly(days, '2026-11-15'), [{ month: '2026-10', lastDate: '2026-10-30', days: 2, turnover: 1500, avgDaily: 750, net: 2 }])
  assert.equal(monthly(days, '2026-12-01').length, 2)
})

test('不足 24 个月拒绝发布', () => {
  assert.throws(() => buildPayload(parseDays([row('2026-10-30')]), '2026-11-15', 'x'), /不足 24 个月/)
})

const series = (n) => {
  const out = []
  for (let i = 0; i < n; i++) { const y = 2020 + Math.floor(i / 12), m = String((i % 12) + 1).padStart(2, '0'); out.push(row(`${y}-${m}-15`)) }
  return out
}

test('外壳：数据日 = 最新完整月最后交易日，月频，允许 45 天', () => {
  const payload = buildPayload(parseDays(series(30)), '2030-01-01', '2026-12-03T02:20:00Z')
  const env = envelopeFor('cycle-hk-south.json', payload)
  assert.equal(env.asOf, '2022-06-15')
  assert.equal(env.frequency, 'monthly')
  assert.equal(env.expectedLagDays, 45)
  assert.equal(env.status, 'complete')
  assert.ok(specFor('public/data/cycle-hk-south.json'))
})

test('分页取完全部页；条数不足时报错', async () => {
  const all = series(30)
  const fake = async url => {
    const p = Number(new URL(url).searchParams.get('pageNumber'))
    return { ok: true, json: async () => ({ success: true, result: { pages: 2, count: all.length, data: p === 1 ? all.slice(0, 20) : all.slice(20) } }) }
  }
  assert.equal((await fetchAllDays(fake)).length, 30)
  const short = async () => ({ ok: true, json: async () => ({ success: true, result: { pages: 1, count: 99, data: all } }) })
  await assert.rejects(fetchAllDays(short), /不完整/)
})

test('已提交的 public/data/cycle-hk-south.json 结构完整、月份连续', () => {
  const body = JSON.parse(readFileSync(new URL('../public/data/cycle-hk-south.json', import.meta.url), 'utf8'))
  assert.equal(body.months[0].month, '2014-11')
  assert.ok(body.months.length >= 140)
  for (let i = 1; i < body.months.length; i++) {
    const [y, m] = body.months[i - 1].month.split('-').map(Number)
    const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
    assert.equal(body.months[i].month, next, `月份连续：${body.months[i].month}`)
    assert.ok(body.months[i].turnover > 0 && body.months[i].days > 0)
  }
})
