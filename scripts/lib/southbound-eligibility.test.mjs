import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { fetchEligibility } from './southbound-eligibility.mjs'

const DAY = '2027-01-04'
const NOW = '2027-01-04T00:15:00.000Z'
const clock = () => new Date(NOW)

const shRow = (code, type = '股票') => ({
  SECURITY_CODE: code, UPDATE_DATE: DAY, ABBR_CN: ' 合成证券　', ABBR_EN: 'Synthetic', SECURITY_TYPE: type, TRADE_FLAG: '1',
})

const shBody = (...rows) => ({
  sqlId: 'COMMON_SSE_JYFW_HGT_XXPL_BDZQQD_L',
  pageHelp: { total: rows.length, pageCount: 1, pageSize: 1000, pageNo: 1 },
  result: rows,
})

function szBody(page, { code = page === 1 ? '03011' : '00002', asOf = DAY, total = 2 } = {}) {
  return [{
    metadata: {
      catalogid: 'SGT_GGTBDQD', tabkey: 'tab1', subname: asOf, pageno: page, pagesize: 1,
      pagecount: total, recordcount: total, cols: { zqdm: '证券代码' },
    },
    error: null,
    data: [{ zqdm: code, zqjc: '合成证券', zqywjc: 'Synthetic' }],
  }]
}

function fakeFetch({ sh = shBody(shRow('01234')), sz = szBody } = {}) {
  return async (url, options) => {
    const request = new URL(url)
    if (request.hostname === 'query.sse.com.cn') {
      assert.match(options.headers.referer, /^https:\/\/www\.sse\.com\.cn\//)
      assert.equal(request.searchParams.get('sqlId'), 'COMMON_SSE_JYFW_HGT_XXPL_BDZQQD_L')
      return new Response(JSON.stringify(sh))
    }
    assert.equal(request.hostname, 'www.szse.cn')
    assert.equal(request.searchParams.get('CATALOGID'), 'SGT_GGTBDQD')
    const value = sz(Number(request.searchParams.get('PAGENO')))
    return value instanceof Response ? value : new Response(JSON.stringify(value))
  }
}

test('保留独立官方日期、证券类型、五位代码和每页原始字节', async () => {
  const raw = shBody(shRow('03011', 'ETF'), shRow('00001'))
  const result = await fetchEligibility({ fetchImpl: fakeFetch({ sh: raw }), clock })
  assert.equal(result.sh.status, 'ok')
  assert.equal(result.sh.asOf, DAY)
  assert.equal(result.sh.fetchedAt, NOW)
  assert.deepEqual(result.sh.rows.map(row => [row.code, row.nameZh, row.securityType, row.tradeFlag]), [
    ['00001', '合成证券', '股票', '1'], ['03011', '合成证券', 'ETF', '1'],
  ])
  const [first] = result.sh.responses
  assert.equal(Buffer.from(first.bodyBase64, 'base64').toString(), JSON.stringify(raw))
  assert.equal(first.bytes, Buffer.byteLength(JSON.stringify(raw)))
  assert.equal(first.sha256, createHash('sha256').update(JSON.stringify(raw)).digest('hex'))
  assert.equal(result.sz.asOf, DAY)
  assert.equal(result.sz.responses.length, 2)
  assert.deepEqual(result.sz.rows.map(row => [row.code, row.securityType]), [['00002', null], ['03011', null]])
})

test('来源没提供日期时不以采集日期替代', async () => {
  const { sz } = await fetchEligibility({
    fetchImpl: fakeFetch({ sz: page => szBody(page, { asOf: '' }) }), clock,
  })
  assert.equal(sz.status, 'ok')
  assert.equal(sz.asOf, null)
  assert.equal(sz.fetchedAt, NOW)
})

test('一通道拒绝访问时另一通道独立返回，拒绝后不再请求该通道', async () => {
  const seen = []
  const { sh, sz } = await fetchEligibility({
    fetchImpl: fakeFetch({
      sz: page => {
        seen.push(page)
        return page === 2 ? new Response('不应保留的正文', { status: 403 }) : szBody(page, { total: 3 })
      },
    }),
    clock,
  })
  assert.deepEqual(seen, [1, 2])
  assert.equal(sh.status, 'ok')
  assert.equal(sz.status, 'failed')
  assert.match(sz.error, /第 2 页 HTTP 403/)
  assert.deepEqual(sz.rows, [])
  assert.deepEqual(sz.responses, [])
})

test('分页间日期变化、代码重复和未验证交易标志均拒绝写入名单', async () => {
  const { sh, sz } = await fetchEligibility({
    fetchImpl: fakeFetch({
      sh: shBody({ ...shRow('01234'), TRADE_FLAG: '0' }),
      sz: page => szBody(page, { asOf: page === 1 ? DAY : '2027-01-05' }),
    }),
    clock,
  })
  assert.match(sh.error, /交易标志/)
  assert.match(sz.error, /分页元数据/)
  const { sz: duplicate } = await fetchEligibility({
    fetchImpl: fakeFetch({ sz: page => szBody(page, { code: '00123' }) }), clock,
  })
  assert.match(duplicate.error, /代码重复/)
  assert.deepEqual(duplicate.rows, [])
})

test('拒绝 Code 位数错误和不满足官方分页计数的响应', async () => {
  const truncated = shBody(shRow('00001'))
  truncated.pageHelp.total = 2
  const { sh, sz } = await fetchEligibility({
    fetchImpl: fakeFetch({ sh: truncated, sz: page => szBody(page, { code: '123' }) }), clock,
  })
  assert.match(sh.error, /分页元数据/)
  assert.match(sz.error, /代码无效/)
})
