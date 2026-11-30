import { test } from 'node:test'
import assert from 'node:assert/strict'
import { emKlineUrl, fetchDailyKline, fetchDailyKlineFromUrl, recordedKlineSources, resetRecordedKlineSources, tencentCanServe, tencentSymbolOf, tencentToEmKlines } from './lib/em-kline.mjs'

const TX_ROWS = [
  ['2026-11-26', '3490.140', '3476.880', '3497.810', '3455.040', '454062959.000'],
  ['2026-11-27', '3482.380', '3606.490', '3610.720', '3467.410', '634626966.000'],
  ['2026-11-30', '3600.540', '3674.490', '3674.490', '3592.510', '643970960.000'],
]
const txBody = (sym, key = 'day', rows = TX_ROWS) => ({ code: 0, msg: '', data: { [sym]: { [key]: rows } } })
const emDown = async () => { throw new Error('fetch failed') }

test('emKlineUrl：日期去横线、默认 end 20500101', () => {
  const u = new URL(emKlineUrl({ secid: '1.000001', fields2: 'f51,f53', fqt: 1, beg: '2026-11-25', lmt: 5 }))
  assert.equal(u.searchParams.get('beg'), '20261125')
  assert.equal(u.searchParams.get('end'), '20500101')
  assert.equal(u.searchParams.get('fqt'), '1')
  assert.equal(u.searchParams.get('lmt'), '5')
})

test('腾讯能补的范围：沪深京代码、日线、腾讯有的列', () => {
  assert.equal(tencentSymbolOf('1.000001'), 'sh000001')
  assert.equal(tencentSymbolOf('0.159915'), 'sz159915')
  assert.equal(tencentSymbolOf('0.920001'), 'bj920001')
  assert.equal(tencentSymbolOf('90.BK0475'), null) // 东财板块
  assert.equal(tencentSymbolOf('2.930955'), null) // 中证 CSI 指数
  assert.equal(tencentCanServe({ secid: '1.000001', fields2: 'f51,f53,f59' }), true)
  assert.equal(tencentCanServe({ secid: '1.000001', fields2: 'f51,f57' }), false) // 成交额腾讯没有
  assert.equal(tencentCanServe({ secid: '1.000001', fields2: 'f51,f53', klt: '102' }), false)
})

test('tencentToEmKlines：换算振幅、涨跌幅、涨跌额（与东财 11-30 同日值一致）', () => {
  const k = tencentToEmKlines(TX_ROWS, 'f51,f52,f53,f54,f55,f56,f58,f59,f60', { needPrev: true })
  assert.deepEqual(k, [
    '2026-11-27,3482.38,3606.49,3610.72,3467.41,634626966,4.12,3.73,129.61',
    '2026-11-30,3600.54,3674.49,3674.49,3592.51,643970960,2.27,1.89,68',
  ])
  assert.deepEqual(tencentToEmKlines(TX_ROWS, 'f51,f53'), ['2026-11-26,3476.88', '2026-11-27,3606.49', '2026-11-30,3674.49'])
})

test('fetchDailyKline：东财正常时不碰腾讯，来源记 eastmoney', async () => {
  resetRecordedKlineSources()
  const em = { rc: 0, data: { code: '000001', market: 1, klines: ['2026-11-30,3674.49'] } }
  const urls = []
  const r = await fetchDailyKline({ secid: '1.000001', fields2: 'f51,f53', lmt: 1 }, { get: async (url, opts) => { urls.push([url, opts.headers.referer]); return em } })
  assert.equal(r.source.id, 'eastmoney')
  assert.equal(r.body, em)
  assert.equal(urls.length, 1)
  assert.match(urls[0][1], /quote\.eastmoney\.com/)
  assert.deepEqual(recordedKlineSources(), { eastmoney: 1 })
})

test('fetchDailyKline：东财失败（或 rc≠0）时改取腾讯，前复权取 qfqday，涨跌类多取一根', async () => {
  resetRecordedKlineSources()
  const seen = []
  const get = async (url) => {
    if (url.includes('eastmoney')) return { rc: 102, data: null }
    seen.push(url)
    return txBody('sz000001', 'qfqday')
  }
  const r = await fetchDailyKline({ secid: '0.000001', fields2: 'f51,f53,f59', fqt: 1, lmt: 2 }, { get })
  assert.equal(r.source.id, 'tencent')
  assert.match(seen[0], /param=sz000001,day,,,3,qfq$/)
  assert.deepEqual(r.body.data.klines, ['2026-11-27,3606.49,3.73', '2026-11-30,3674.49,1.89'])
  assert.equal(r.body.rc, 0)
  assert.deepEqual(recordedKlineSources(), { tencent: 1 })
})

test('fetchDailyKline：腾讯给不出的列不回退，抛东财原错', async () => {
  let tencentCalled = false
  const get = async (url) => { if (url.includes('gtimg')) tencentCalled = true; throw new Error('fetch failed') }
  await assert.rejects(fetchDailyKline({ secid: '1.000001', fields2: 'f51,f57', lmt: 2 }, { get }), /fetch failed/)
  await assert.rejects(fetchDailyKline({ secid: '90.BK0475', fields2: 'f51,f53', lmt: 2 }, { get }), /fetch failed/)
  assert.equal(tencentCalled, false)
  await assert.rejects(fetchDailyKline({ secid: '1.000001', fields2: 'f51,f53', lmt: 2 }, { get: emDown, fallback: false }), /fetch failed/)
})

test('fetchDailyKline：两边都失败时错误信息带上腾讯的原因', async () => {
  const get = async (url) => (url.includes('gtimg') ? { code: -1 } : Promise.reject(new Error('HTTP 502')))
  await assert.rejects(fetchDailyKline({ secid: '1.000001', fields2: 'f51,f53', lmt: 2 }, { get }), /HTTP 502；腾讯备用也失败：腾讯日 K 返回异常/)
})

test('fetchDailyKline：区间请求按 beg/end 过滤', async () => {
  const get = async (url) => (url.includes('eastmoney') ? Promise.reject(new Error('x')) : txBody('sh000001'))
  const r = await fetchDailyKline({ secid: '1.000001', fields2: 'f51,f53', beg: '2026-11-27', end: '2026-11-27' }, { get })
  assert.deepEqual(r.body.data.klines, ['2026-11-27,3606.49'])
})

test('fetchDailyKlineFromUrl：从东财 URL 解析参数并走同一套备用', async () => {
  resetRecordedKlineSources()
  const url = emKlineUrl({ secid: '1.000001', fields2: 'f51,f53', lmt: 1 })
  const body = await fetchDailyKlineFromUrl(url, { get: async () => ({ rc: 0, data: { code: '000001', market: 1, klines: ['2026-11-30,3674.49'] } }) })
  assert.deepEqual(body.data.klines, ['2026-11-30,3674.49'])
  assert.equal(recordedKlineSources().eastmoney, 1)
})
