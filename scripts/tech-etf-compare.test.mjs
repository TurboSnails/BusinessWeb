// 科技 ETF 对比：各基金公司持仓文件解析（scripts/lib/etf-holdings.mjs）、持仓缓存沿用、外壳规则与工作流接线。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { deflateSync } from 'node:zlib'
import {
  FUNDS, ISSUER_OF, csvFields, parseFidelityPdf, parseInvesco, parseIshares, parseIssuerDate, parseNport, parseSchwab, parseSsga,
  parseVaneck, parseVanguard, xlsxRows,
} from './lib/etf-holdings.mjs'
import { envelopeFor } from './lib/dataset-specs.mjs'
import { mergeHoldings } from './tech-etf-compare.mjs'

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`)

test('基金公司日期写法', () => {
  assert.equal(parseIssuerDate('As of 27-Nov-2026'), '2026-11-27')
  assert.equal(parseIssuerDate('Holding as of:     27-NOV-26'), '2026-11-27')
  assert.equal(parseIssuerDate('Fund Holdings as of,"Nov 27, 2026"'), '2026-11-27')
  assert.equal(parseIssuerDate('Daily Holdings (%)  11/27/2026'), '2026-11-27')
  assert.equal(parseIssuerDate('2026-10-31T00:00:00-04:00'), '2026-10-31')
  assert.equal(parseIssuerDate('n/a'), null)
  assert.deepEqual(csvFields('"A, B","1,234.5",x,""'), ['A, B', '1,234.5', 'x', ''])
})

test('每只基金都登记了持仓来源', () => {
  for (const f of FUNDS) assert.ok(ISSUER_OF[f.symbol], f.symbol)
})

test('State Street：表头后到第一个非数字权重为止，跳过现金', () => {
  const rows = [
    ['Fund Name:', 'X'], ['Holdings:', 'As of 27-Nov-2026'], [],
    ['Name', 'Ticker', 'Identifier', 'SEDOL', 'Weight', 'Sector'],
    ['APPLE INC', 'AAPL', '1', '2', '17.5', '-'], ['MICROSOFT', 'MSFT', '1', '2', '12.5', '-'], ['US DOLLAR', '-', '', '', '0.1', '-'],
    [], ['The information contained herein…'],
  ]
  const got = parseSsga(rows)
  assert.equal(got.asOf, '2026-11-27')
  assert.deepEqual(got.holdings.map(h => h.ticker), ['AAPL', 'MSFT'])
  close(got.holdings[0].weight, 0.175)
  assert.equal(got.holdings[0].sector, undefined)
})

test('iShares：只取股票行，带行业', () => {
  const csv = [
    'iShares U.S. Technology ETF', 'Fund Holdings as of,"Nov 27, 2026"', '',
    'Ticker,Name,Sector,Asset Class,Market Value,Weight (%),Notional Value',
    '"AAPL","APPLE","Information Technology","Equity","4,349,215,689.00","20.03","1"',
    '"META","META","Communication","Equity","1","3.58","1"',
    '"XTSLA","BLK CSH FND","Cash and/or Derivatives","Money Market","1","0.30","1"',
    '', '"The content…"',
  ].join('\n')
  const got = parseIshares(csv)
  assert.equal(got.asOf, '2026-11-27')
  assert.deepEqual(got.holdings.map(h => [h.ticker, h.sector]), [['AAPL', 'Information Technology'], ['META', 'Communication']])
  close(got.holdings[0].weight, 0.2003)
})

test('Vanguard / Schwab / Invesco / N-PORT', () => {
  const v = parseVanguard({ asOfDate: '2026-10-31T00:00:00-04:00', fund: { entity: [{ ticker: 'AAPL', longName: 'Apple Inc.', percentWeight: '17.69' }, { ticker: 'NVDA', longName: 'NVIDIA', percentWeight: '16.93' }] } })
  assert.equal(v.asOf, '2026-10-31')
  close(v.holdings[1].weight, 0.1693)

  const s = parseSchwab('As-Of-Date,Symbol,Quantity,Percent of Assets,Name,BBG FIGI,Country,Currency,Exchange,Exchange (fx) Rate,Market Currency,Sector\n2026-11-30,AAPL,1,12.9,APPLE,x,US,USD,XNGS,1,USD,Information Technology\n2026-11-30,USD,1,0.2,US DOLLAR,x,US,USD,,1,USD,\n\nDisclaimer')
  assert.equal(s.asOf, '2026-11-30')
  assert.deepEqual(s.holdings.map(h => h.ticker), ['AAPL'])

  const body = { effectiveBusinessDate: '2026-11-27', holdings: [
    { ticker: 'AAPL', issuerName: 'Apple', units: 10, securityTypeCode: 'COM' },
    { ticker: 'ASML', issuerName: 'ASML', units: 5, securityTypeCode: 'DRNY' },
    { ticker: 'NQZ6', issuerName: 'future', units: 3, securityTypeCode: 'IFUT' },
  ] }
  const q = parseInvesco(body, t => ({ AAPL: 30, ASML: 40 })[t])
  assert.equal(q.asOf, '2026-11-27')
  assert.deepEqual(q.holdings.map(h => h.ticker), ['AAPL', 'ASML'])
  close(q.holdings[1].weight, 0.4) // 200 / 500
  assert.throws(() => parseInvesco(body, () => undefined), /取不到价格/)

  const xml = `<repPdDate>2026-09-30</repPdDate>
    <invstOrSec><name>META PLATFORMS</name><identifiers><ticker value="META"/></identifiers><pctVal>11.08</pctVal><assetCat>EC</assetCat></invstOrSec>
    <invstOrSec><name>MONEY FUND</name><identifiers><ticker value="FGXX"/></identifiers><pctVal>0.2</pctVal><assetCat>STIV</assetCat></invstOrSec>`
  const n = parseNport(xml)
  assert.equal(n.asOf, '2026-09-30')
  assert.deepEqual(n.holdings.map(h => h.ticker), ['META'])
})

/** 最小 zip（stored，不压缩），给 xlsxRows 用 */
function zip(files) {
  const locals = [], centrals = []
  let offset = 0
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text, 'utf8'), nameBuf = Buffer.from(name)
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(nameBuf.length, 26)
    const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt32LE(data.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(nameBuf.length, 28); central.writeUInt32LE(offset, 42)
    locals.push(local, nameBuf, data); centrals.push(central, nameBuf)
    offset += 30 + nameBuf.length + data.length
  }
  const cd = Buffer.concat(centrals)
  const eocd = Buffer.alloc(22); eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(Object.keys(files).length, 8); eocd.writeUInt16LE(Object.keys(files).length, 10); eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, cd, eocd])
}

test('xlsx 读取兼容 x: 命名空间前缀；VanEck 解析跳过现金', () => {
  const sheet = '<x:worksheet><x:sheetData>'
    + '<x:row r="1"><x:c r="A1" t="s"><x:v>0</x:v></x:c></x:row>'
    + '<x:row r="3"><x:c r="A3" t="s"><x:v>1</x:v></x:c><x:c r="B3" t="s"><x:v>2</x:v></x:c><x:c r="C3" t="s"><x:v>3</x:v></x:c><x:c r="D3" t="s"><x:v>4</x:v></x:c></x:row>'
    + '<x:row r="4"><x:c r="A4"><x:v>1</x:v></x:c><x:c r="B4" t="s"><x:v>5</x:v></x:c><x:c r="C4" t="s"><x:v>6</x:v></x:c><x:c r="D4" t="s"><x:v>7</x:v></x:c></x:row>'
    + '<x:row r="5"><x:c r="A5"><x:v>2</x:v></x:c><x:c r="B5" t="s"><x:v>8</x:v></x:c><x:c r="C5" t="s"><x:v>9</x:v></x:c><x:c r="D5" t="s"><x:v>10</x:v></x:c></x:row>'
    + '</x:sheetData></x:worksheet>'
  const strings = ['Daily Holdings (%)  11/27/2026', 'Number', 'Ticker', 'Holding Name', '% of Net Assets', 'NVDA', 'Nvidia Corp', '17.67%', '-USD CASH-', 'Cash', '0.05%']
  const sst = `<x:sst>${strings.map(t => `<x:si><x:t>${t}</x:t></x:si>`).join('')}</x:sst>`
  const rows = xlsxRows(zip({ 'xl/worksheets/sheet1.xml': sheet, 'xl/sharedStrings.xml': sst }))
  assert.equal(rows[0][0], strings[0])
  const got = parseVaneck(rows)
  assert.equal(got.asOf, '2026-11-27')
  assert.deepEqual(got.holdings.map(h => h.ticker), ['NVDA'])
  close(got.holdings[0].weight, 0.1767)
})

test('Fidelity PDF：按证券类型列定位名称（境外注册公司没有 CUSIP 时列会前移）', () => {
  const content = [
    'BT (Holding as of:     27-NOV-26)Tj ET',
    'BT [(AAPL)-2989(037833100)-980(US0378331005)-1441(2046251)-1900(APPLE INC)-13452(Common Stock)-1429(US Dollar)]TJ',
    '[(10822357)-8219($)-600(3,880,247,878.78)-4276(20.53%)]TJ',
    '[(ACN)(IE00B4BNMY34)(B4BNMY3)(ACCENTURE PLC CL A)(Common Stock)(US Dollar)]TJ',
    '[(549150)($)(132,806,436.00)(0.70%)]TJ',
    '[(31635A303)(US31635A3032)(SECURITIES LENDING CF)(Central Fund)(US Dollar)]TJ',
    '[(129807200)($)(129,820,184.50)(0.69%)]TJ ET',
  ].join('\n')
  const stream = deflateSync(Buffer.from(content, 'latin1'))
  const pdf = Buffer.concat([Buffer.from(`%PDF-1.4\n1 0 obj\n<</Length ${stream.length}/Filter /FlateDecode>>\nstream\n`, 'latin1'), stream, Buffer.from('\nendstream\nendobj\n%%EOF', 'latin1')])
  const got = parseFidelityPdf(pdf)
  assert.equal(got.asOf, '2026-11-27')
  assert.deepEqual(got.holdings.map(h => [h.ticker, h.name]), [['AAPL', 'APPLE INC'], ['ACN', 'ACCENTURE PLC CL A']])
  close(got.holdings[1].weight, 0.007)
})

test('持仓缓存：本次取到的写入，取不到的沿用上次并标 stale', () => {
  const cache = { funds: { XLK: { asOf: '2026-11-26', source: 'State Street 每日持仓', sourceUrl: null, rows: [['AAPL', 0.2, 'Apple'], ['MSFT', 0.1, 'Microsoft']] } } }
  const fresh = {
    XLK: { error: 'HTTP 503' },
    QQQ: { asOf: '2026-11-27', source: 'Invesco', sourceUrl: 'u', fetchedAt: 't', holdings: [{ ticker: 'AAPL', name: 'Apple', weight: 0.09 }] },
  }
  const { summary, full, cache: next } = mergeHoldings(fresh, cache, '2026-12-04')
  assert.equal(summary.XLK.stale, true)
  assert.equal(summary.XLK.staleReason, 'HTTP 503')
  assert.equal(summary.XLK.asOf, '2026-11-26')
  assert.equal(summary.QQQ.stale, false)
  assert.equal(summary.VGT, null)
  assert.equal(full.XLK.length, 2)
  assert.deepEqual(next.funds.QQQ.rows, [['AAPL', 0.09, 'Apple']])
  assert.deepEqual(next.funds.XLK, cache.funds.XLK)
})

test('一次没取到：月末才公布的持仓在下一期出来前不算旧，每天公布的过 5 天才算旧', () => {
  const row = { sourceUrl: 'u', fetchedAt: 't', rows: [['AAPL', 0.2, 'Apple']] }
  const cache = { funds: { VGT: { ...row, asOf: '2026-11-30', source: 'Vanguard 持仓（月末）' }, XLK: { ...row, asOf: '2026-12-23', source: 'State Street 每日持仓' } } }
  const failed = { VGT: { error: 'HTTP 403' }, XLK: { error: 'HTTP 503' } }
  const at = today => { const { summary } = mergeHoldings(failed, cache, today); return [summary.VGT.stale, summary.XLK.stale] }
  assert.deepEqual(at('2026-12-24'), [false, false])
  assert.deepEqual(at('2026-12-31'), [false, true])
  assert.deepEqual(at('2027-01-25'), [true, true])
  assert.equal(mergeHoldings(failed, cache, '2026-12-24').summary.VGT.staleReason, undefined)
})

test('外壳：有价格失败或持仓沿用时 partial；工作流接线与其余快照同一次提交', () => {
  const base = { schemaVersion: 1, asOf: '2026-11-30', fetchedAt: '2026-11-30T22:30:00.000Z', funds: [], priceFailures: [], holdingFailures: [] }
  assert.equal(envelopeFor('tech-etf-compare.json', base).status, 'complete')
  assert.equal(envelopeFor('tech-etf-compare.json', { ...base, holdingFailures: ['VGT'] }).status, 'partial')
  assert.equal(envelopeFor('tech-etf-compare.json', base).asOf, '2026-11-30')
  const yml = readFileSync(new URL('../.github/workflows/us-data-center-daily.yml', import.meta.url), 'utf8')
  assert.match(yml, /run: node scripts\/tech-etf-compare\.mjs/)
  // 与其余美股快照同一次提交（每次推送触发一次 Vercel 部署）
  assert.match(yml, /git add -- [^\n]*public\/data\/tech-etf-compare\.json data-raw\/tech-etf-compare\/holdings\.json\n/)
  assert.equal(yml.match(/git commit /g)?.length, 1)
  assert.match(yml, /steps\.techetf\.outcome == 'failure'/)
})

test('已提交的数据：17 只基金都有价格与持仓，SMH 从 VanEck 产品成立日算起', () => {
  const body = JSON.parse(readFileSync(new URL('../public/data/tech-etf-compare.json', import.meta.url), 'utf8'))
  assert.deepEqual(body.funds.map(f => f.symbol), FUNDS.map(f => f.symbol))
  assert.ok(body.funds.find(f => f.symbol === 'SMH').first >= '2011-12-20')
  for (const f of FUNDS) assert.ok(body.holdings[f.symbol]?.top?.length >= 10, `${f.symbol} 持仓`)
  assert.equal(body.overlapQqq.QQQ, 1)
})
