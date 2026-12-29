import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { basketWeights, financials, indexRows, parseBasket, parseHoldings, parseSinaBonus, reconstructedValues, report, stockQuotes, weekEnds, weeklyValues } from './dividend-lowvol/sources.mjs'
import { memberWarning, mergeReports, refresh, stockCodes, validateStock } from './dividend-lowvol/fetch.mjs'

const page = (data, count, pages) => Response.json({ success: true, result: { data, count, pages } })

for (const fault of ['重复键', '行数不完整', '页为空', 'count 变化']) test(`现金流页边界${fault}，重取整批一次仍异常就报错`, async t => {
  const requests = []
  const row = code => ({ SECUCODE: code, REPORT_DATE: '2019-12-31' })
  t.mock.method(globalThis, 'fetch', async url => {
    const params = new URL(url).searchParams
    const n = Number(params.get('pageNumber'))
    requests.push(n)
    // 第一页末尾 B 出现在第二页开头，漏掉 C，但总条数仍是 4。
    if (n === 1) return page(['A', 'B'].map(row), 4, 2)
    if (fault === 'count 变化') return page(['C', 'D'].map(row), 5, 2)
    if (fault === '页为空') return page([], 4, 2)
    return page((fault === '重复键' ? ['B', 'D'] : ['D']).map(row), 4, 2)
  })
  await assert.rejects(report('RPT_F10_FINANCE_GCASHFLOW', 'SECUCODE,REPORT_DATE', '', 2), new RegExp(fault))
  assert.deepEqual(requests, [1, 2, 1, 2])
})

test('财报、现金流、分红与市值按唯一组合键排序，分红重取成功时保留同日不同报告期', async t => {
  const queries = []
  const dividend = period => ({ SECURITY_CODE: '600373', REPORT_DATE: period, PLAN_NOTICE_DATE: '2020-04-30', EX_DIVIDEND_DATE: null })
  t.mock.method(globalThis, 'fetch', async url => {
    const params = new URL(url).searchParams
    queries.push([params.get('sortColumns'), params.get('sortTypes')])
    if (params.get('reportName') === 'RPT_SHAREBONUS_DET') {
      return page([dividend('2019-12-31'), dividend(queries.length === 3 ? '2019-12-31' : '2020-03-31')], 2, 1)
    }
    return page([{ SECUCODE: '600373.SH', SECURITY_CODE: '600373', REPORT_DATE: '2019-12-31', TRADE_DATE: '2020-04-30' }], 1, 1)
  })
  await report('RPT_F10_FINANCE_MAINFINADATA', '*', '', 2)
  await report('RPT_F10_FINANCE_GCASHFLOW', '*', '', 2)
  const div = await report('RPT_SHAREBONUS_DET', '*', '', 2)
  await report('RPT_VALUEANALYSIS_DET', '*', '', 2)
  assert.deepEqual(div.map(r => r.REPORT_DATE), ['2019-12-31', '2020-03-31'])
  assert.deepEqual(queries, [
    ['SECUCODE,REPORT_DATE', '1,1'], ['SECUCODE,REPORT_DATE', '1,1'],
    ['SECURITY_CODE,PLAN_NOTICE_DATE,REPORT_DATE,EX_DIVIDEND_DATE', '1,1,1,1'],
    ['SECURITY_CODE,PLAN_NOTICE_DATE,REPORT_DATE,EX_DIVIDEND_DATE', '1,1,1,1'],
    ['SECURITY_CODE,TRADE_DATE', '1,1'],
  ])
})

test('601963 单股市值超时后重试，后续请求仍设 12 秒超时', async t => {
  const timeout = t.mock.method(AbortSignal, 'timeout')
  let calls = 0
  t.mock.method(globalThis, 'fetch', async () => {
    if (++calls === 1) throw new DOMException('请求超时', 'TimeoutError')
    return page([{ SECURITY_CODE: '601963', TRADE_DATE: '2026-12-29' }], 1, 1)
  })
  const rows = await stockQuotes('601963', '2021-02-05', '2026-12-29')
  assert.equal(rows[0].SECURITY_CODE, '601963')
  assert.deepEqual(timeout.mock.calls.map(call => call.arguments[0]), [12000, 12000])
})

test('单股查询连续超时后按不重叠的日期范围取全，查重异常直接报错', async () => {
  const ranges = []
  const query = async (name, columns, filter, size, base, order) => {
    assert.deepEqual(order, ['TRADE_DATE'])
    ranges.push(filter)
    if (ranges.length === 1) throw new Error('超时', { cause: new DOMException('超时', 'TimeoutError') })
    return [ranges.length === 2 ? '前段' : '后段']
  }
  assert.deepEqual(await stockQuotes('601166', null, '2026-12-01', query), ['前段', '后段'])
  const stock = '(SECURITY_CODE="601166")'
  assert.deepEqual(ranges, [
    stock + "(TRADE_DATE>='2018-12-01')",
    stock + "(TRADE_DATE>='2018-12-01')(TRADE_DATE<'2022-12-01')",
    stock + "(TRADE_DATE>='2022-12-01')",
  ])
  await assert.rejects(stockQuotes('601166', null, '2026-12-01', () => { throw new Error('重复键') }), /重复键/)
})

test('上市后自 2015 年起逐年核对非金融股年报，历史数据按具体记录核对', () => {
  const fin = ['2014-12-31', '2015-12-31', '2016-12-31', '2017-03-31'].map(period => ({ period }))
  const div = [{ period: '2015-12-31', planNotice: '2016-04-18', exDate: null }]
  const stock = { fin, div, board: '电力', mv: [['2026-12-29', 1, 1]], cash: [fin[2]] }
  assert.throws(() => validateStock(stock, null, '2014-01-01'), /缺现金流年报 2015/)
  assert.doesNotThrow(() => validateStock(stock, null, '2016-04-01'))
  assert.doesNotThrow(() => validateStock({ ...stock, board: '多元金融' }))
  const filled = { ...stock, cash: [fin[1], fin[2]] }
  assert.doesNotThrow(() => validateStock(filled))
  assert.throws(() => validateStock(filled, { fin: [{ period: '2015-03-31' }] }), /丢失历史记录 2015/)
  assert.throws(() => validateStock(filled, { cash: [fin[0]] }), /丢失历史记录 2014/)
  assert.throws(() => validateStock(filled, { div: [{ ...div[0], planNotice: '2016-04-01' }] }), /div 丢失/)
  assert.doesNotThrow(() => validateStock({ ...filled, div: [{ ...div[0], exDate: '2016-06-01' }] }, filled))
})

test('512890 只留半年报和年报，识别百分数并剔除星号重复披露', () => {
  const table = date => `截止至：<font class='px12'>${date}</font><table><tbody>
    <tr><td>1</td><td><a>000001</a></td><td>平安银行</td><td>股吧</td><td>2.41%</td></tr>
    <tr><td>2*</td><td>000001</td><td>平安银行</td><td>股吧</td><td>---</td></tr>
    </tbody></table>`
  const reports = parseHoldings(['2025-12-31', '2025-09-30', '2025-06-30', '2025-03-31'].map(table).join(''))
  assert.deepEqual(reports.map(r => r.date), ['2025-12-31', '2025-06-30'])
  assert.deepEqual(reports[0].rows, [{ code: '000001', name: '平安银行', weight: 2.41 }])
  assert.throws(() => parseHoldings(table('2025-12-31').replace('2.41%', '---')), /持仓异常/)
})

test('申赎权重用前交易日，替代金额为零或缺省时用数量乘收盘价', () => {
  const row = (code, amount) => `<Component><InstrumentID>${code}</InstrumentID><InstrumentName>样本</InstrumentName>
    <Quantity>100</Quantity>${amount == null ? '' : '<SubstitutionCashAmount>' + amount + '</SubstitutionCashAmount>'}</Component>`
  const { date, rows } = parseBasket(`<PreTradingDay>20261228</PreTradingDay><RecordNumber>3</RecordNumber>
    ${row('000001', 1000)}${row('600015', 0)}${row('600016')}`)
  assert.equal(date, '2026-12-28')
  assert.throws(() => basketWeights(date, rows, []), /600015/)
  const basket = basketWeights(date, rows, [{ SECURITY_CODE: '600015', CLOSE_PRICE: 5 }, { SECURITY_CODE: '600016', CLOSE_PRICE: 10 }])
  assert.deepEqual(basket.rows.map(x => x.weight), [40, 20, 40])
  assert.match(memberWarning(['000001', '600015', '600036'], basket), /缺 600036，多 600016/)
})

test('指数按日期对齐全收益；周末和休市日不单列，停牌取最近市值，上市前不回填', () => {
  const index = ['20181201', '20181207', '20181213', '20181214', '20181221', '20181225'].map(tradeDate => ({ tradeDate, close: 10, peg: 7 }))
  const tr = index.map((r, i) => ({ ...r, close: 50 + i })).reverse()
  const daily = indexRows(index, tr)
  assert.deepEqual(daily.rows[0], ['2018-12-07', 10, 7, 51])
  assert.throws(() => indexRows(index, tr.slice(1)), /全收益/)
  const dates = weekEnds(daily)
  assert.deepEqual(dates, ['2018-12-07', '2018-12-14', '2018-12-21', '2018-12-25'])
  const quotes = [
    { TRADE_DATE: '2018-12-13 00:00:00', TOTAL_MARKET_CAP: 120, CLOSE_PRICE: 3 },
    { TRADE_DATE: '2018-12-14', TOTAL_MARKET_CAP: null, CLOSE_PRICE: null },
    { TRADE_DATE: '2018-12-25', TOTAL_MARKET_CAP: 160, CLOSE_PRICE: 4 },
  ]
  assert.deepEqual(weeklyValues(quotes, dates), {
    mv: [['2018-12-14', 120, 3], ['2018-12-21', 120, 3], ['2018-12-25', 160, 4]],
    carried: ['2018-12-14', '2018-12-21'],
    carriedFrom: { '2018-12-14': '2018-12-13', '2018-12-21': '2018-12-13' },
  })
})

test('财报保留重述公告日、百分数与原始单位，非银行不填贷款三项、核心一级资本及息差', () => {
  const rows = [{ REPORT_DATE: '2019-03-31 00:00:00', NOTICE_DATE: '2024-04-20', EPSJB: 0.5, BPS: 4, TOTAL_SHARE: 1000,
    PARENTNETPROFIT: 500, ROEJQ: 12.5, GROSSLOANS: 50000, NONPERLOAN: 1.3, BLDKBBL: 223, HXYJBCZL: 13, NET_INTEREST_MARGIN: 1.2 }]
  assert.deepEqual(financials(rows, true)[0], { period: '2019-03-31', notice: '2024-04-20', epsBasic: 0.5, bps: 4, shares: 1000,
    profit: 500, roe: 12.5, grossLoans: 50000, npl: 1.3, coverage: 223, cet1: 13, nim: 1.2 })
  for (const key of ['grossLoans', 'npl', 'coverage', 'cet1', 'nim']) assert.equal(financials(rows, false)[0][key], null)
})

test('全量并入两份名单和达标持仓，默认只更新当前成分', () => {
  const holdings = { reports: [{ rows: [{ code: 'a', weight: 0.2 }, { code: 'b', weight: 0.19 }] }] }
  const official = { date: '2026-11-30', rows: [{ code: 'c' }] }
  const basket = { date: '2026-12-28', rows: [{ code: 'd' }, { code: 'e' }] }
  assert.deepEqual(stockCodes(holdings, official, basket, true).sort(), ['a', 'c', 'd', 'e'])
  assert.deepEqual(stockCodes(holdings, official, basket, false), ['d', 'e'])
})

test('跨年刷新不覆写旧期、不把前十名当完整持仓、不允许中间缺期', () => {
  const rows = Array.from({ length: 50 }, (_, i) => ({ code: String(i).padStart(6, '0'), weight: 2 }))
  const prior = [{ date: '2025-06-30', rows }, { date: '2025-12-31', rows }]
  const partial = { date: '2026-06-30', rows: rows.slice(0, 10) }
  assert.deepEqual(mergeReports(prior, [{ date: '2025-06-30', rows: rows.slice(0, 30) }, partial]), prior)
  assert.throws(() => mergeReports(prior, [{ date: '2026-12-31', rows }]), /缺期/)
})

function mockRefresh(t, weight = 2) {
  const dir = mkdtempSync(join(tmpdir(), 'dividend-lowvol-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  mkdirSync(join(dir, 'stocks'))
  const old = { reports: [{ date: '2026-06-30', rows: [] }] }
  writeFileSync(join(dir, 'holdings.json'), JSON.stringify(old))
  for (const code of ['000001', '000099']) writeFileSync(join(dir, 'stocks', code + '.json'), '{"old":true}')
  const rows = Array.from({ length: 50 }, (_, i) => ({ code: String(i + 1).padStart(6, '0'), weight: i ? (100 - weight) / 49 : weight }))
  const api = {
    getDaily: () => ({ rows: [['2026-12-25', 30, 8, 50]] }), getBonds: () => ({ rows: [['2026-12-25', 1.5]] }),
    getWeights: () => ({ date: '2026-11-30', rows }), getBasket: () => ({ date: '2026-12-24', rows }),
    getMembers: () => rows.map(r => r.code), getHoldings: () => [], preload: () => new Map(),
    getStock: code => ({ code, board: '电力', mv: [['2026-12-25', 100, 10]], fin: [{ period: '2026-09-30' }] }),
  }
  return { dir, api, rows, today: '2026-12-26' }
}

test('刷新发现年报缺现金流或旧分红消失时，保留对应股票的旧文件', async t => {
  const opts = mockRefresh(t)
  const get = opts.api.getStock
  const file = code => join(opts.dir, 'stocks', code + '.json')
  const old = { div: [{ period: '2019-12-31', planNotice: '2020-04-20', exDate: '2020-06-01' }] }
  writeFileSync(file('000002'), JSON.stringify(old))
  opts.api.getStock = code => code === '000001'
    ? { ...get(code), fin: [{ period: '2019-12-31' }], cash: [], listed: '2018-01-01' }
    : get(code)
  const warnings = t.mock.method(console, 'warn', () => {})
  await refresh(opts)
  assert.equal(readFileSync(file('000001'), 'utf8'), '{"old":true}')
  assert.deepEqual(JSON.parse(readFileSync(file('000002'), 'utf8')), old)
  assert.match(readFileSync(file('000003'), 'utf8'), /电力/)
  const messages = warnings.mock.calls.map(call => call.arguments[0]).join('\n')
  assert.match(messages, /000001.*缺现金流年报 2019/)
  assert.match(messages, /000002.*div 丢失历史记录 2019/)
})

for (const weight of [5, 5.01]) test(`刷新缺 ${weight}% 时保留旧文件，超过 5% 整批不写`, async t => {
  const { dir, api } = mockRefresh(t, weight)
  const get = api.getStock
  api.getStock = code => {
    if (code === '000001') throw new Error('超时')
    return get(code)
  }
  const run = refresh({ dir, today: '2026-12-26', api })
  if (weight > 5) await assert.rejects(run, /未写入/)
  else await run
  assert.equal(readdirSync(join(dir, 'stocks')).length, weight > 5 ? 2 : 51)
  for (const code of ['000001', '000099']) assert.equal(readFileSync(join(dir, 'stocks', code + '.json'), 'utf8'), '{"old":true}')
  if (weight > 5) assert.deepEqual(readdirSync(dir).sort(), ['holdings.json', 'stocks'])
})

for (const valid of [true, false]) test(`申赎清单与名单不符，官方权重${valid ? '一致时警告并采集官方成分' : '也不一致时整批不写'}`, async t => {
  const opts = mockRefresh(t)
  const wrong = [...opts.rows.slice(1), { code: '999999', weight: 2 }]
  opts.api.getBasket = () => ({ date: '2026-12-24', rows: wrong })
  opts.api.getWeights = () => ({ date: valid ? '2026-12-18' : '2026-11-30', rows: valid ? opts.rows : wrong })
  if (!valid) {
    await assert.rejects(refresh(opts), /缺 000001，多 999999/)
    assert.deepEqual(readdirSync(opts.dir).sort(), ['holdings.json', 'stocks'])
    return
  }
  const warn = t.mock.method(console, 'warn', () => {})
  await refresh(opts)
  assert.match(warn.mock.calls[0].arguments[0], /缺 000001，多 999999/)
  const files = readdirSync(join(opts.dir, 'stocks'))
  assert.ok(!files.includes('999999.json'))
  assert.match(readFileSync(join(opts.dir, 'stocks/000001.json'), 'utf8'), /电力/)
})

test('采集列出所有未登记行业并拒绝写入，即使涉及权重低于 5%', async t => {
  const opts = mockRefresh(t)
  const get = opts.api.getStock
  opts.api.getStock = code => code > '000002' ? get(code) :
    { ...get(code), name: '样本' + code, board: '新增板块', em2016: '甲-乙-丙' }
  await assert.rejects(refresh(opts), error => {
    for (const code of ['000001', '000002']) assert.match(error.message, new RegExp(code + '.*样本' + code + '.*新增板块.*甲-乙-丙'))
    return true
  })
  assert.deepEqual(readdirSync(opts.dir).sort(), ['holdings.json', 'stocks'])
})

test('新浪年度分红以财年股本计，预案不伪造除息日，未分配不入表', () => {
  const row = cells => '<tr>' + cells.map(v => '<td>' + v + '</td>').join('') + '</tr>'
  const html = '<table id="sharebonus_1">' +
    row(['2022-03-11', 0, 0, 0, '不分配', '--']) +
    row(['2021-04-12', 0, 0, 0.85, '预案', '--']) +
    row(['2020-06-30', 1, 3, 2.87, '实施', '2020-07-06']) + '</table>'
  const fin = [{ period: '2019-12-31', shares: 100 }, { period: '2020-12-31', shares: 140 }]
  assert.deepEqual(parseSinaBonus(html, fin), {
    div: [
      { period: '2019-12-31', planNotice: '2020-06-30', exDate: '2020-07-06', per10: 2.87, shares: 100 },
      { period: '2020-12-31', planNotice: '2021-04-12', exDate: null, per10: 0.85, shares: 140 },
    ],
    splits: [{ exDate: '2020-07-06', extra: 0.4 }],
  })
})

test('退市股股本按可用日取，送转在除权后只算一次，报价结束后不延用', () => {
  const dates = ['2020-04-24', '2020-04-30', '2020-07-03', '2020-07-10', '2020-10-30', '2020-11-06']
  const daily = dates.slice(0, -1).map(date => [date, '9', '10'])
  const fin = [
    { period: '2019-12-31', notice: '2020-03-03', shares: 100 },
    { period: '2020-03-31', notice: '2023-04-22', shares: 110 },
    { period: '2020-09-30', notice: '2020-10-25', shares: 155 },
  ]
  const { mv } = reconstructedValues(daily, dates, fin, [{ exDate: '2020-07-06', extra: 0.4 }])
  assert.deepEqual(mv.map(r => r[1]), [1000, 1100, 1100, 1540, 1550])
})
