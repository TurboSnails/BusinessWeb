import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createHostBreaker, createHostPacer, createTencentMirrors, fetchKlineFromUrl, fetchSinaRows, fetchTencentOverseasKline,
  klineQueryOf, loadSinaNode, parseSinaHkQuote, parseSinaKline, resetRecordedFallbacks, recordedFallbacks, sinaCanServe, sinaDatalen,
  tencentOverseasSymbolOf,
} from './cn-quotes-ths.mjs'

const EM = 'https://push2his.eastmoney.com/api/qt/stock/kline/get?'
const sinaRow = (day, close, open = close) => ({ day, open: String(open), high: String(close + 1), low: String(close - 1), close: String(close), volume: '100' })
const fail = (msg) => { throw new Error(msg) }

test('sinaCanServe：只补不复权日线、沪深京代码、能换算的列', () => {
  assert.equal(sinaCanServe({ secid: '0.399001', fields2: 'f51,f53', fqt: 0 }), true)
  assert.equal(sinaCanServe({ secid: '1.600000', fields2: 'f51,f52,f53,f59', fqt: 0 }), true)
  assert.equal(sinaCanServe({ secid: '1.600000', fields2: 'f51,f53', fqt: 1 }), false, '前复权新浪没有')
  assert.equal(sinaCanServe({ secid: '1.600000', fields2: 'f51,f53,f56', fqt: 0 }), false, '成交量单位不同')
  assert.equal(sinaCanServe({ secid: '100.HSI', fields2: 'f51,f53', fqt: 0 }), false)
  assert.equal(sinaCanServe({ secid: '1.600000', fields2: 'f51,f53', fqt: 0, klt: '102' }), false)
})

test('klineQueryOf：从东财 URL 取参数', () => {
  assert.deepEqual(klineQueryOf(`${EM}secid=0.399001&fields2=f51,f53&klt=101&fqt=0&beg=20261201&end=20261204`),
    { secid: '0.399001', fields2: 'f51,f53', fqt: 0, beg: '20261201', end: '20261204', lmt: undefined, klt: '101' })
})

test('parseSinaKline：升序、过滤无效行、乱序抛错', () => {
  assert.deepEqual(parseSinaKline([sinaRow('2026-12-03', 10), { day: 'x', close: '1' }, sinaRow('2026-12-04', 11)]).map(r => r[0]), ['2026-12-03', '2026-12-04'])
  assert.throws(() => parseSinaKline(null), /返回异常/)
  assert.throws(() => parseSinaKline([]), /没有数据/)
  assert.throws(() => parseSinaKline([sinaRow('2026-12-04', 1), sinaRow('2026-12-03', 1)]), /乱序/)
})

test('sinaDatalen：按日历日放宽，覆盖到今天', () => {
  assert.equal(sinaDatalen({ lmt: 5 }, '2026-12-04'), 10)
  assert.equal(sinaDatalen({ lmt: 5, end: '20261127' }, '2026-12-04'), 17)
  assert.equal(sinaDatalen({ beg: '20261201', end: '20261203' }, '2026-12-04'), 8)
})

test('fetchSinaRows：按 beg/end 切片，lmt 取末尾，停更代码抛错', async () => {
  const rows = ['2026-11-27', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'].map((d, i) => sinaRow(d, 10 + i))
  const get = async () => rows
  assert.deepEqual((await fetchSinaRows({ secid: '0.399001', beg: '20261201', end: '20261203' }, { get, today: '2026-12-04' })).map(r => r[0]), ['2026-12-01', '2026-12-02', '2026-12-03'])
  assert.deepEqual((await fetchSinaRows({ secid: '0.399001', beg: '20261201', end: '20261203', extra: 1 }, { get, today: '2026-12-04' })).map(r => r[0]), ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03'])
  assert.deepEqual((await fetchSinaRows({ secid: '0.399001', lmt: 2 }, { get, today: '2026-12-04' })).map(r => r[0]), ['2026-12-03', '2026-12-04'])
  const stale = async () => [sinaRow('2018-12-24', 280), sinaRow('2018-12-25', 279)]
  await assert.rejects(fetchSinaRows({ secid: '1.000832', lmt: 2 }, { get: stale, today: '2026-12-04' }), /停更/)
})

test('fetchKlineFromUrl：东财、腾讯都失败时换新浪，输出东财形状并记来源', async () => {
  resetRecordedFallbacks()
  const hits = []
  const get = async (url) => {
    hits.push(new URL(url).host)
    if (url.includes('eastmoney') || url.includes('gtimg') || url.includes('qq.com')) fail('fetch failed')
    return [sinaRow('2026-12-02', 100), sinaRow('2026-12-03', 110), sinaRow('2026-12-04', 99)]
  }
  const body = await fetchKlineFromUrl(`${EM}secid=0.399001&fields1=f1&fields2=f51,f53,f59&klt=101&fqt=0&end=20500101&lmt=2`, { get, today: '2026-12-04' })
  assert.equal(body.rc, 0)
  assert.equal(body.fallback, 'sina')
  assert.deepEqual(body.data.klines, ['2026-12-03,110,10', '2026-12-04,99,-10'])
  assert.equal(recordedFallbacks().sina, 1)
  assert.ok(hits.includes('money.finance.sina.com.cn'))
  assert.ok(hits.includes('ifzq.gtimg.cn') && hits.includes('proxy.finance.qq.com'), '腾讯镜像都试过')
})

test('fetchKlineFromUrl：东财成功就不走备用；前复权请求不走新浪', async () => {
  const em = { rc: 0, data: { code: '600000', klines: ['2026-12-04,10.41'] } }
  assert.deepEqual(await fetchKlineFromUrl(`${EM}secid=1.600000&fields2=f51,f53&fqt=0&lmt=1`, { get: async () => em }), em)
  let sina = 0
  const get = async (url) => { if (url.includes('sina')) sina++; fail('down') }
  await assert.rejects(fetchKlineFromUrl(`${EM}secid=1.600000&fields2=f51,f53&fqt=1&lmt=1`, { get }), /down/)
  assert.equal(sina, 0)
})

test('createTencentMirrors：主域名 501 时换镜像，之后直接用成功的镜像', async () => {
  const hits = []
  const get = async (url) => { hits.push(url); if (url.startsWith('https://web.ifzq.gtimg.cn')) fail('HTTP 501'); return { code: 0 } }
  const wrap = createTencentMirrors()(get)
  await wrap('https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=sh600000,day,,,5,')
  await wrap('https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=sz000001,day,,,5,')
  assert.deepEqual(hits, [
    'https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=sh600000,day,,,5,',
    'https://ifzq.gtimg.cn/appstock/app/fqkline/get?param=sh600000,day,,,5,',
    'https://ifzq.gtimg.cn/appstock/app/fqkline/get?param=sz000001,day,,,5,',
  ])
  await wrap('https://qt.gtimg.cn/q=sh600000')
  assert.equal(hits.at(-1), 'https://qt.gtimg.cn/q=sh600000', '非日 K 地址原样透传')
})

test('createHostBreaker：连续失败后冷却期内直接抛错，冷却后放行探测', async () => {
  let t = 0, calls = 0
  const logs = []
  const wrap = createHostBreaker({ threshold: 2, cooldownMs: 1000, now: () => t, log: m => logs.push(m) })
  const get = wrap(async () => { calls++; fail('timeout') })
  await assert.rejects(get('https://push2his.eastmoney.com/a'), /timeout/)
  await assert.rejects(get('https://push2his.eastmoney.com/b'), /timeout/)
  await assert.rejects(get('https://push2his.eastmoney.com/c'), /暂停请求/)
  assert.equal(calls, 2)
  assert.equal(logs.length, 1)
  t = 1001
  await assert.rejects(get('https://push2his.eastmoney.com/d'), /timeout/)
  await assert.rejects(get('https://push2his.eastmoney.com/e'), /暂停请求/, '探测失败立刻重新熔断')
  assert.equal(calls, 3)
  const ok = wrap(async () => 'ok')
  assert.equal(await ok('https://other.example.com/x'), 'ok', '按域名分开计')
  assert.deepEqual(wrap.tripped(), ['push2his.eastmoney.com'])
})

test('createHostPacer：同域名请求间隔不少于设定值', async () => {
  let t = 0
  const waits = []
  const wrap = createHostPacer({ 'a.example.com': 100 }, { now: () => t, sleep: async ms => { waits.push(ms); t += ms } })
  const get = wrap(async () => t)
  await Promise.all([get('https://a.example.com/1'), get('https://a.example.com/2'), get('https://b.example.com/1')])
  assert.deepEqual(waits, [100])
})

test('tencentOverseasSymbolOf：美股带交易所后缀、美股指数、港股；腾讯没有的返回 null', () => {
  assert.equal(tencentOverseasSymbolOf('105.NVDA'), 'usNVDA.OQ')
  assert.equal(tencentOverseasSymbolOf('106.BRK_B'), 'usBRK.B.N')
  assert.equal(tencentOverseasSymbolOf('107.KWEB'), 'usKWEB.AM')
  assert.equal(tencentOverseasSymbolOf('100.NDX'), 'us.IXIC')
  assert.equal(tencentOverseasSymbolOf('100.HSI'), 'hkHSI')
  assert.equal(tencentOverseasSymbolOf('116.00700'), 'hk00700')
  assert.equal(tencentOverseasSymbolOf('251.SOX'), null)
  assert.equal(tencentOverseasSymbolOf('100.HSAHP'), null)
})

test('fetchTencentOverseasKline：前复权行 → 东财 f51,f53,f59（多取一根算涨跌）', async () => {
  let asked
  const get = async (url) => {
    asked = url
    return { code: 0, data: { 'usNVDA.OQ': { qfqday: [['2026-12-01', '1', '100', '1', '1', '9'], ['2026-12-02', '1', '110', '1', '1', '9', { FHcontent: 'x' }], ['2026-12-03', '1', '99', '1', '1', '9']] } } }
  }
  const body = await fetchTencentOverseasKline({ secid: '105.NVDA', lmt: 2, fqt: 1, fields2: 'f51,f53,f59' }, { get })
  assert.match(asked, /param=usNVDA\.OQ,day,,,3,qfq$/)
  assert.deepEqual(body.data.klines, ['2026-12-02,110,10', '2026-12-03,99,-10'])
  await assert.rejects(fetchTencentOverseasKline({ secid: '251.SOX' }, { get }), /没有腾讯/)
})

test('parseSinaHkQuote：日期、收盘、昨收', () => {
  const text = 'var hq_str_rt_hkHSAHP="HSAHP,HSAHP,137.3100,136.9100,138.4500,136.2300,138.1800,1.2700,0.9276,0.0000,0.0000,0.0000,0,0.0000,0.0000,0.0000,0.0000,2026/12/04,16:08:36,,,,,,";'
  assert.deepEqual(parseSinaHkQuote(text, 'hkHSAHP'), { date: '2026-12-04', time: '16:08:36', close: 138.18, prevClose: 136.91 })
  assert.throws(() => parseSinaHkQuote('var hq_str_rt_hkHSAHP="";', 'hkHSAHP'), /无效/)
  assert.throws(() => parseSinaHkQuote('', 'hkHSAHP'), /缺/)
})

test('loadSinaNode：分页拼全、总数核对', async () => {
  const all = Array.from({ length: 150 }, (_, i) => ({ symbol: `sh${510000 + i}`, code: String(510000 + i), name: `ETF${i}` }))
  const get = async (url) => {
    if (url.includes('getHQNodeStockCount')) return '150'
    const page = Number(new URL(url).searchParams.get('page'))
    return all.slice((page - 1) * 100, page * 100)
  }
  assert.equal((await loadSinaNode(get, { node: 'etf_hq_fund' })).length, 150)
  const short = async (url) => (url.includes('Count') ? '150' : all.slice(0, 99))
  await assert.rejects(loadSinaNode(short, { node: 'etf_hq_fund' }), /不完整/)
  await assert.rejects(loadSinaNode(async () => '3', { node: 'hs_a', min: 4000 }), /总数异常/)
  // 计数虚高（新浪 LOF 计数 375、实际 359 行）：exact=false 时取到短页为止，≥ 90% 即接受
  const inflated = async (url) => (url.includes('Count') ? '160' : all.slice((Number(new URL(url).searchParams.get('page')) - 1) * 100, Number(new URL(url).searchParams.get('page')) * 100))
  assert.equal((await loadSinaNode(inflated, { node: 'lof_hq_fund', exact: false })).length, 150)
  await assert.rejects(loadSinaNode(inflated, { node: 'lof_hq_fund' }), /不完整/)
  const tooFew = async (url) => (url.includes('Count') ? '300' : all.slice(0, 50))
  await assert.rejects(loadSinaNode(tooFew, { node: 'lof_hq_fund', exact: false }), /只取到/)
})

