import assert from 'node:assert/strict'
import test from 'node:test'
import { monitor } from './lib/theme-monitor.mjs'

const primary = { code: 'TEST', currency: 'USD', value: 25, date: '2026-12-17', source: 'feed', url: 'https://example.org' }
const item = { primary, others: [{ code: '0981.HK', currency: 'HKD' }], model: { bear: 10, threshold: 20, base: 40 } }
const baseline = '2026-12-18'
const run = (opts = {}) => monitor({
  day: '2026-12-23', baseline, records: [{ topic: 'ai', code: 'TEST / 0981.HK', item }], prices: {},
  disclosures: { disclosure: { items: [] }, risk: { st: { list: [] } } }, actions: { securities: {} },
  earnings: { events: [] }, news: { items: [] }, deadlines: [], ...opts,
})
const prices = (value, day = baseline, currency = 'USD') => ({ TEST: { value, day, currency, source: 'feed' } })

test('跨线按两次有效报价比较，同区间不重复，再次跨越要产生新编号', () => {
  const first = run({ prices: prices(20) })
  assert.equal(first.alerts[0].title, '进入 2∶1 区间')
  const second = run({ prices: prices(17, '2026-12-21'), previous: first })
  assert.deepEqual(second.alerts, first.alerts)
  const third = run({ prices: prices(21, '2026-12-22'), previous: second })
  const last = run({ prices: prices(20, '2026-12-23'), previous: third })
  assert.equal(new Set(last.alerts.map(a => a.id)).size, 3)
  assert.deepEqual(run({ previous: last }).alerts, last.alerts)
  assert.deepEqual(run({ previous: last, baseline: '2026-12-23' }).alerts, [])
})
test('报价异常、错币种、时间倒退时保留原日期，已知拆并股暂停比较', () => {
  const previous = run({ prices: prices(41) })
  for (const bad of [prices(0), prices(NaN), prices(17, baseline, 'CNY'), prices(13,'2026-12-17'), prices(19,'2026-12-24')]) {
    const result = run({ previous, prices: bad })
    assert.deepEqual(result.quotes, previous.quotes)
    assert.deepEqual(result.missing, ['TEST'])
    assert.deepEqual(result.alerts, previous.alerts)
  }
  const split = run({ previous, prices: prices(15,'2026-12-21'), actions: { securities: { 'US.TEST': { s: [[baseline,2,1]] } } } })
  assert.deepEqual(split.alerts.map(a => a.rule), ['split'])
})
test('逼近或跌破悲观价，仅提示模型风险，恶化时独立提示', () => {
  const first = run({ prices: prices(10.3) })
  const second = run({ prices: prices(10.1, '2026-12-21'), previous: first })
  assert.equal(second.alerts[0].id, first.alerts[0].id)
  const third = run({ prices: prices(10, '2026-12-22'), previous: second })
  assert.equal(third.alerts[0].kind, 'risk')
  assert.notEqual(third.alerts[0].id, second.alerts[0].id)
})
test('只收实际业绩，关联同一公司的其他上市地，排除未来和历史回填并去重', () => {
  const report = { date: baseline, market: 'hk', code: '00981', period: 'FY26Q4', result: { asOf: baseline, epsActual: 0 } }
  const events = [report, report, { ...report, period: 'old', date: '2026-11-01' },
    { ...report, code: '00001', period: 'other' }, { ...report, period: 'forecast', result: null },
    { ...report, period: 'future', result: { asOf: '2026-12-30', epsActual: 1 } }]
  const result = run({ earnings: { events } })
  assert.deepEqual(result.alerts.map(a => a.kind), ['report'])
  assert.match(result.alerts[0].detail, /每股收益 0/)
})
test('关联新闻只作风险线索，计划日到达不能验证事件，过期提醒退出', () => {
  const n = { id: 'a', title: 'Company cuts guidance', tickers: ['TEST'], url: 'https://example.org', time: baseline }
  const news = { items: [n, { ...n, tickers: ['OTHER'], id: 'b' }, { ...n, title: 'Guidance reaffirmed', id: 'c' }] }
  const deadlines = [baseline, '2026-12-25', null].map((date,index) => ({ topic: 'ai', date, index, event: { what: '发布会', watch: '核对' } }))
  const result = run({ news, deadlines })
  assert.deepEqual(result.alerts.map(a => a.rule), ['news', 'deadline'])
  assert.deepEqual(run({ day: '2027-04-01', previous: result }).alerts, [])
})
