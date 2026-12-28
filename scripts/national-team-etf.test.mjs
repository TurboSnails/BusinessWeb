import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildEtfDataset, classifyTheme, fetchEtfUniverse, fetchNationalTeamHolders, parseKlineLast, parseReportDates, parseSinaUniverseRow, parseSzseRow, parseUniverseRow, pickNationalTeam,
} from './lib/national-team-etf.mjs'

test('parseUniverseRow 还原价格小数位', () => {
  assert.deepEqual(parseUniverseRow({ f1: 3, f2: 1484, f12: '589990', f13: 1, f14: '科创综指ETF', f20: 169309560 }),
    { code: '589990', name: '科创综指ETF', market: 'sh', price: 1.484, scale: 169309560 })
  assert.equal(parseUniverseRow({ f12: '' }), null)
  assert.equal(parseUniverseRow({ f1: 3, f2: '-', f12: '159001', f13: 0, f14: 'x' }).price, null)
})

test('parseReportDates 去重并新到旧排序', () => {
  const html = '<option value="2024-12-31"><option value="2025-06-30"><option value="2025-06-30">'
  assert.deepEqual(parseReportDates(html), ['2025-06-30', '2024-12-31'])
})

test('pickNationalTeam 只留国家队，兼容新浪全角连字符', () => {
  const rows = [
    { cyrmc: '中央汇金资产管理有限责任公司', cyfe: '37858500000', zfeb: '42.62' },
    { cyrmc: '中央汇金投资有限责任公司', cyfe: '35654600000', zfeb: '40.14' },
    { cyrmc: '友邦人寿保险有限公司－传统', cyfe: '259346000', zfeb: '0.29' },
    { cyrmc: '', cyfe: '1', zfeb: '1' },
  ]
  const nt = pickNationalTeam(rows)
  assert.deepEqual(nt.map(r => r.g), ['汇金资管', '中央汇金'])
  assert.equal(nt[0].shares, 37858500000)
  assert.equal(nt[0].ratio, 42.62)
  assert.deepEqual(pickNationalTeam(undefined), [])
})

test('fetchNationalTeamHolders 解析接口返回', async () => {
  const fetchImpl = async () => ({ ok: true, json: async () => ({ result: { data: [{ cyrmc: '中国证券金融股份有限公司', cyfe: '100', zfeb: '1.5' }] } }) })
  const nt = await fetchNationalTeamHolders('510300', '2025-12-31', { fetchImpl })
  assert.equal(nt[0].g, '证金公司')
})

test('classifyTheme 按名称归主题', () => {
  const cases = {
    沪深300ETF华泰柏瑞: '宽基', 券商ETF: '证券保险', 银行ETF: '银行', 半导体ETF: '半导体电子', 创新药ETF: '医药生物',
    国债ETF: '债券货币', 黄金ETF: '黄金商品', 恒生科技ETF: '港股海外', 红利低波ETF: '红利价值', 光伏ETF: '新能源电力',
    军工ETF: '军工制造', 人工智能ETF: '人工智能软件', 城投ETF: '债券货币', 有色ETF: '黄金商品', 科创ETF: '宽基', '180ETF': '宽基', 某某ETF: '其他',
  }
  for (const [name, theme] of Object.entries(cases)) assert.equal(classifyTheme(name), theme, name)
})

test('buildEtfDataset 汇总在持/退出、持有市值与较上期', () => {
  const nt = (shares, ratio) => [{ g: '中央汇金', h: 'x', shares, ratio }]
  const universe = [
    { code: '510300', name: '沪深300ETF', price: 4, scale: 1e11 },
    { code: '510500', name: '中证500ETF', price: 6, scale: 5e10 },
    { code: '159001', name: '货币ETF', price: 100, scale: 1e9 },
  ]
  const cache = {
    510300: { '2025-06-30': nt(100, 40), '2025-12-31': nt(150, 42) },
    510500: { '2025-06-30': nt(50, 20), '2025-12-31': [] },
    159001: { '2025-12-31': [] },
  }
  const d = buildEtfDataset(universe, cache, { generatedAt: 't' })
  assert.equal(d.etfs.length, 2) // 159001 从没出现过国家队，不输出
  const a = d.etfs.find(e => e.c === '510300')
  assert.equal(a.status, 'hold')
  assert.equal(a.mv, 600)
  assert.equal(a.prev.shares, 100)
  assert.equal(d.etfs.find(e => e.c === '510500').status, 'exited')
  assert.equal(d.meta.numHolding, 1)
  assert.equal(d.meta.numExited, 1)
  assert.equal(d.meta.totalMv, 600)
  assert.deepEqual(d.meta.dates, ['2025-06-30', '2025-12-31'])
  assert.equal(d.meta.themes[0].theme, '宽基')
})

test('parseSzseRow 从深交所返回的 HTML 片段取代码与简称', () => {
  const row = {
    sys_key: "<a href='http://www.szse.cn/market/trend/index.html?code=158030'><u>158030</u></a>",
    kzjcurl: "<a href='x' title='点击简称查询公告'><u>航空航天ETF汇添富</u></a> <a href='y'><img/></a>",
  }
  assert.deepEqual(parseSzseRow(row), { code: '158030', name: '航空航天ETF汇添富', market: 'sz', price: null, scale: null })
  assert.equal(parseSzseRow({}), null)
})

test('parseKlineLast 取最后一根 K 线收盘价与日期', () => {
  const text = "/*<script>location.href='//sina.com';</script>*/\nvar _data=([{\"day\":\"2026-10-08\",\"close\":\"4.389\"},{\"day\":\"2026-10-09\",\"close\":\"4.385\"}]);"
  assert.deepEqual(parseKlineLast(text), { close: 4.385, date: '2026-10-09' })
  assert.equal(parseKlineLast('garbage'), null)
})

// 2026-10 ~ 11 月国家队工作流 5 次失败 4 次：GitHub 运行器上 push2.eastmoney.com 清单接口 HTTP 502，
// 兜底的深交所 www.szse.cn 连接超时（ETIMEDOUT，ths-etf 同样记录「深交所不可达」），未捕获异常退出。
const emPage = rows => ({ ok: true, json: async () => ({ data: { total: rows.length, diff: rows } }) })
const emRow = (code, market) => ({ f1: 3, f2: 1000, f12: code, f13: market === 'sh' ? 1 : 0, f14: `ETF${code}`, f20: 1 })

test('fetchEtfUniverse：push2 返回 502 时换 push2delay 备用域名，仍带价格', async () => {
  const hits = []
  const fetchImpl = async url => {
    hits.push(new URL(url).host)
    if (new URL(url).host === 'push2.eastmoney.com') return { ok: false, status: 502 }
    return emPage([emRow('510300', 'sh'), emRow('159915', 'sz')])
  }
  const warn = console.warn
  console.warn = () => {}
  try {
    const { list, source } = await fetchEtfUniverse({ fetchImpl, retryDelayMs: 0 })
    assert.equal(source, '东方财富')
    assert.deepEqual(list.map(x => x.code), ['510300', '159915'])
    assert.equal(list[0].price, 1)
    assert.ok(hits.includes('push2delay.eastmoney.com'))
    assert.ok(!hits.some(h => h.includes('szse') || h.includes('sse.com')))
  } finally { console.warn = warn }
})

test('fetchEtfUniverse：东财各域名与深交所都不可达时给出可读错误（不发布半份清单）', async () => {
  const fetchImpl = async url => {
    const host = new URL(url).host
    if (host.endsWith('eastmoney.com')) return { ok: false, status: 502 }
    if (host === 'query.sse.com.cn') return { ok: true, json: async () => ({ result: [{ SEC_CODE: '510300', SEC_NAME: '沪深300ETF' }] }) }
    throw new TypeError('fetch failed', { cause: new Error('connect ETIMEDOUT 183.193.77.10:443') })
  }
  const warn = console.warn
  console.warn = () => {}
  try {
    await assert.rejects(fetchEtfUniverse({ fetchImpl, retryDelayMs: 0 }), /深交所/)
  } finally { console.warn = warn }
})

test('parseSinaUniverseRow：现价（未成交用昨收）；新浪 ETF 市值不可靠，规模记 null', () => {
  assert.deepEqual(parseSinaUniverseRow({ symbol: 'sh510010', code: '510010', name: '180治理ETF交银', trade: '1.754', settlement: '1.753', mktcap: 22367.7730948 }),
    { code: '510010', name: '180治理ETF交银', market: 'sh', price: 1.754, scale: null })
  assert.equal(parseSinaUniverseRow({ symbol: 'sz159001', code: '159001', name: 'x', trade: '0.000', settlement: '100.002', mktcap: 0 }).price, 100.002)
  assert.equal(parseSinaUniverseRow({ symbol: 'sz159001', code: '159001', name: 'x', trade: '0', settlement: '0' }).price, null)
  assert.equal(parseSinaUniverseRow({ symbol: 'bj920001', code: '920001' }), null)
})

test('fetchEtfUniverse：新浪 ETF + LOF 列表可用时不碰东方财富与交易所', async () => {
  const etf = Array.from({ length: 520 }, (_, i) => ({ symbol: `sh${510000 + i}`, code: String(510000 + i), name: `ETF${i}`, trade: '1.000', settlement: '1.000', mktcap: 1 }))
  const lof = Array.from({ length: 60 }, (_, i) => ({ symbol: `sz${160001 + i}`, code: String(160001 + i), name: `LOF${i}`, trade: '2.000', settlement: '2.000', mktcap: 2 }))
  const hosts = []
  const fetchImpl = async url => {
    const u = new URL(url)
    hosts.push(u.host)
    const node = u.searchParams.get('node')
    const list = node === 'etf_hq_fund' ? etf : lof
    if (u.pathname.endsWith('getHQNodeStockCount')) return { ok: true, json: async () => String(list.length) }
    const page = Number(u.searchParams.get('page'))
    return { ok: true, json: async () => list.slice((page - 1) * 100, page * 100) }
  }
  const { list, source } = await fetchEtfUniverse({ fetchImpl, retryDelayMs: 0 })
  assert.equal(source, '新浪')
  assert.equal(list.length, 580)
  assert.deepEqual(list.at(-1), { code: '160060', name: 'LOF59', market: 'sz', price: 2, scale: null })
  assert.ok(hosts.every(h => h === 'vip.stock.finance.sina.com.cn'))
})

test('buildEtfDataset 写出逐只报价日与 meta.priceAsOf，没有日期时不写', () => {
  const nt = [{ n: '中央汇金', g: '汇金', shares: 100, ratio: 10 }]
  const cache = { 510300: { '2025-12-31': nt }, 510050: { '2025-12-31': nt } }
  const u = (code, extra) => ({ code, name: 'ETF', market: 'sh', price: 2, scale: null, ...extra })
  const dated = buildEtfDataset([u('510300', { priceDate: '2026-12-28' }), u('510050')], cache)
  assert.equal(dated.meta.priceAsOf, '2026-12-28')
  assert.equal(dated.etfs.find(e => e.c === '510050').priceDate, undefined)
  assert.equal('priceAsOf' in buildEtfDataset([u('510300'), u('510050')], cache).meta, false)
})
