import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { fetchHoldings } from './southbound-holdings.mjs'

const date = '2027-01-04'
const clock = () => new Date(date + 'T13:00:00Z')
const row = i => ({
  MUTUAL_TYPE: '002', INTERVAL_TYPE: '1', SECURITY_CODE: String(i + 1).padStart(5, '0'), TRADE_DATE: date + ' 00:00:00', HOLD_DATE: date + ' 00:00:00',
  HOLD_SHARES: 400 + i, HOLD_SHARES_RATIO: i ? i / 100 : null,
})

function source(change = () => {}) {
  const urls = []
  const fetchImpl = async url => {
    const params = new URL(url).searchParams
    urls.push(params)
    const page = Number(params.get('pageNumber'))
    const result = { count: 401, pages: 3, data: Array.from({ length: page === 3 ? 1 : 200 }, (_, i) => row(200 * (page - 1) + i)) }
    change(result, page)
    return Response.json({ success: true, result })
  }
  return { fetchImpl, clock, urls }
}

test('只取当日合计持股，稳定分页，保留原始比例、缺失值、前导零和每页证据', async () => {
  const api = source()
  const got = await fetchHoldings(date, api)
  assert.equal(got.rows.length, 401)
  assert.deepEqual(got.rows[0], { code: '00001', shares: 400, ratioPct: null })
  assert.deepEqual(got.rows.at(-1), { code: '00401', shares: 800, ratioPct: 4 })
  assert.equal(got.asOf, date)
  assert.equal(got.responses.length, 3)
  for (const [i, p] of api.urls.entries()) {
    assert.equal(p.get('sortColumns'), 'SECURITY_CODE')
    assert.equal(p.get('sortTypes'), '1')
    assert.equal(p.get('pageSize'), '200')
    assert.equal(p.get('pageNumber'), String(i + 1))
    assert.equal(p.get('filter'), `(MUTUAL_TYPE="002")(INTERVAL_TYPE="1")(HOLD_DATE='${date}')`)
    assert.doesNotMatch(p.get('columns'), /PRICE|RATE|CAP|ALL/)
    const raw = got.responses[i]
    const data = Buffer.from(raw.bodyBase64, 'base64')
    assert.equal(raw.bytes, data.length)
    assert.equal(raw.sha256, createHash('sha256').update(data).digest('hex'))
    assert.equal(raw.fetchedAt, clock().toISOString())
  }
})

test('拒绝多页时的总数变化、重复、倒序、缺列、截断、混期和非法比例', async () => {
  for (const change of [
    r => { r.data[0].MUTUAL_TYPE = '004' }, r => { r.data[0].INTERVAL_TYPE = '2' },
    r => r.count++, r => r.pages++, r => r.data.pop(), r => r.data.reverse(), r => { r.data[0] = row(199) },
    r => { r.data[1].SECURITY_CODE = 201 }, r => { r.data[0].HOLD_DATE = '2026-12-31' },
    r => { r.data[1].TRADE_DATE = '2027-01-05' }, r => { delete r.data[0].HOLD_SHARES_RATIO },
    r => { r.data[0].HOLD_SHARES_RATIO = -1 }, r => { r.data[0].HOLD_SHARES_RATIO = 101 },
    r => { r.data[0].HOLD_SHARES = 0.7 }, r => { r.data[0].HOLD_SHARES = null },
    r => { r.data[0].HOLD_SHARES_RATIO = '3,2.1' }, r => { r.data[0].HOLD_SHARES_RATIO = true },
  ]) {
    const api = source((r, p) => { if (p === 2) change(r) })
    await assert.rejects(fetchHoldings(date, api), /持股|分页|日期|股数|代码|比例/)
    assert.equal(api.urls.length, 2)
  }
})

test('超大或部分应答、接口拒绝访问均立即停止，无价格或历史回退', async () => {
  for (const bad of [new Response('no', { status: 403 }), new Response('<html/>'), Response.json({ success: false }),
    Response.json({ success: true, result: { count: 1e8, pages: 500000, data: [] } })]) {
    let calls = 0
    await assert.rejects(fetchHoldings(date, { clock, fetchImpl: async () => { calls++; return bad } }))
    assert.equal(calls, 1)
  }
})
