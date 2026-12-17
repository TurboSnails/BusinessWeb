import test from 'node:test'
import assert from 'node:assert/strict'
import { parseShares, parseGrowth, FUND_TITLES, GROWTH_FUNDS } from './lib/stress-ishares.mjs'

const cell = (text, type = 'String') => `<ss:Cell><ss:Data ss:Type="${type}">${text}</ss:Data></ss:Cell>`
const row = (...cells) => `<ss:Row>${cells.join('')}</ss:Row>`
const book = ({ title = FUND_TITLES.EEM, rows = [], header = ['As Of', 'NAV per Share', 'Ex-Dividends', 'Shares Outstanding'] } = {}) => `<?xml version="1.0"?>
<ss:Workbook xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
<ss:Worksheet ss:Name="Holdings"><ss:Table>${row(cell('12/16/2026'))}${row(cell(title))}${row(cell('Apple Inc'))}</ss:Table></ss:Worksheet>
<ss:Worksheet ss:Name="Historical"><ss:Table>${row(...header.map(h => cell(h)))}${rows.join('')}</ss:Table></ss:Worksheet>
</ss:Workbook>`
const data = (date, shares, type = 'Number') => row(cell(date), cell('55.1', 'Number'), cell('--'), cell(shares, type))

test('升序、去重，只取 As Of 与 Shares Outstanding', () => {
  const xml = book({ rows: [data('Dec 16, 2026', '300'), data('Dec 15, 2026', '200'), data('Dec 15, 2026', '200'), data('Dec 14, 2026', '100')] })
  assert.deepEqual(parseShares(xml, 'EEM'), { d: ['2026-12-14', '2026-12-15', '2026-12-16'], v: [100, 200, 300] })
})

test('缺省份额跳过，不转 0', () => {
  const xml = book({ rows: [data('Dec 16, 2026', '300'), data('Dec 15, 2026', '--', 'String'), row(cell('Dec 14, 2026'), cell('1', 'Number'))] })
  assert.deepEqual(parseShares(xml, 'EEM'), { d: ['2026-12-16'], v: [300] })
})

test('同日冲突、非法值、非法日期拒绝', () => {
  assert.throws(() => parseShares(book({ rows: [data('Dec 15, 2026', '1'), data('Dec 15, 2026', '2')] }), 'EEM'), /冲突/)
  for (const bad of ['0', '-5', 'abc', '1e3']) {
    assert.throws(() => parseShares(book({ rows: [data('Dec 15, 2026', bad)] }), 'EEM'), /无效/, bad)
  }
  assert.throws(() => parseShares(book({ rows: [data('Dec 15, 2026', '5', 'String')] }), 'EEM'), /无效/)
  assert.throws(() => parseShares(book({ rows: [data('Feb 30, 2026', '5')] }), 'EEM'), /日期无效/)
  assert.throws(() => parseShares(book({ rows: [data('2026-12-15', '5')] }), 'EEM'), /日期无效/)
})

test('基金身份看标题，不看持仓，也不接受别的基金', () => {
  const xml = book({ title: FUND_TITLES.HYG, rows: [data('Dec 16, 2026', '300')] })
  assert.throws(() => parseShares(xml, 'EEM'), /基金身份不符/)
  assert.deepEqual(parseShares(xml, 'HYG'), { d: ['2026-12-16'], v: [300] })
  assert.throws(() => parseShares(xml, 'SPY'), /不支持/)
})

test('错表、HTML、无历史、缺列拒绝', () => {
  assert.throws(() => parseShares('<html><body>403</body></html>', 'EEM'), /不是 SpreadsheetML/)
  assert.throws(() => parseShares('', 'EEM'), /不是 SpreadsheetML/)
  assert.throws(() => parseShares(null, 'EEM'), /不是 SpreadsheetML/)
  assert.throws(() => parseShares('<ss:Workbook><ss:Worksheet ss:Name="Disclaimers"></ss:Worksheet></ss:Workbook>', 'EEM'), /缺少工作表/)
  assert.throws(() => parseShares(book({ rows: [] }), 'EEM'), /没有有效份额/)
  assert.throws(() => parseShares(book({ header: ['As Of', 'NAV per Share'], rows: [data('Dec 16, 2026', '1')] }), 'EEM'), /缺少 As Of/)
  assert.throws(() => parseShares(book({ rows: [row(cell('--'), cell('1'), cell('--'), cell('5', 'Number'))] }), 'EEM'), /日期无效/)
})

test('Cell 带 ss:Index 时按列号对齐', () => {
  const sparse = row(cell('Dec 16, 2026'), '<ss:Cell ss:Index="4"><ss:Data ss:Type="Number">42</ss:Data></ss:Cell>')
  assert.deepEqual(parseShares(book({ rows: [sparse] }), 'EEM'), { d: ['2026-12-16'], v: [42] })
})

// ---- parseGrowth
const gBook = ({ title = GROWTH_FUNDS.IEAC, currency = 'EUR 117.95', cols = [title, 'BBG Euro Corporate Index (EUR)'], rows = [] } = {}) => `<?xml version="1.0"?>
<ss:Workbook xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
<ss:Worksheet ss:Name="Fund Header"><ss:Table>${row(cell(title))}${row(cell(''))}${row(cell('NAV as of 16/Dec/2026'))}${row(cell(currency))}</ss:Table></ss:Worksheet>
<ss:Worksheet ss:Name="Historical NAVs"><ss:Table>${row(cell(''), cell('NAV'))}${row(cell('Wed, 16 Dec 2026'), cell('999.00'))}</ss:Table></ss:Worksheet>
<ss:Worksheet ss:Name="Growth of Hypothetical 10,000"><ss:Table>${row(cell(''), ...cols.map(c => cell(c)))}${rows.join('')}</ss:Table></ss:Worksheet>
</ss:Workbook>`
const g = (date, fund, bench = '99,999.99') => row(cell(date), cell(fund), cell(bench))

test('parseGrowth 读基金自己的列，处理 Sept 与千分符，升序去重', () => {
  const xml = gBook({ rows: [g('Wed, 16 Dec 2026', '17,717.78'), g('Fri, 03 Sept 2010', '10,000.00'), g('Fri, 03 Sept 2010', '10,000.00'), g('Tue, 15 Dec 2026', '9,999.5')] })
  assert.deepEqual(parseGrowth(xml, 'IEAC'), { d: ['2010-09-03', '2026-12-15', '2026-12-16'], v: [10000, 9999.5, 17717.78] })
})

test('parseGrowth 基金列不在第二列时仍按标题取，不读基准列和 NAV 表', () => {
  const title = GROWTH_FUNDS.IHYG
  const xml = gBook({ title, currency: 'EUR 88.30', cols: ['iBoxx Euro Liquid High Yield Index (EUR)', title], rows: [row(cell('Wed, 16 Dec 2026'), cell('1.00'), cell('19,305.55'))] })
  assert.deepEqual(parseGrowth(xml, 'IHYG'), { d: ['2026-12-16'], v: [19305.55] })
})

test('parseGrowth 只有基准值的行与缺省基金值跳过，不转 0', () => {
  const xml = gBook({ rows: [g('Wed, 16 Dec 2026', '100'), row(cell(''), cell(''), cell('18,032.06')), g('Tue, 15 Dec 2026', '--'), row(cell('Mon, 14 Dec 2026'))] })
  assert.deepEqual(parseGrowth(xml, 'IEAC'), { d: ['2026-12-16'], v: [100] })
})

test('parseGrowth 拒绝无效值、无日期的基金值、冲突、坏日期', () => {
  for (const bad of ['0', '-5', 'abc', '1,23.4', '1e3', '12,34,567']) {
    assert.throws(() => parseGrowth(gBook({ rows: [g('Wed, 16 Dec 2026', bad)] }), 'IEAC'), /增长值无效/, bad)
  }
  assert.throws(() => parseGrowth(gBook({ rows: [row(cell(''), cell('10,000.00'), cell('1'))] }), 'IEAC'), /日期无效/)
  assert.throws(() => parseGrowth(gBook({ rows: [g('Wed, 16 Dec 2026', '1'), g('Wed, 16 Dec 2026', '2')] }), 'IEAC'), /冲突/)
  assert.throws(() => parseGrowth(gBook({ rows: [g('Wed, 30 Feb 2026', '1')] }), 'IEAC'), /日期无效/)
  assert.throws(() => parseGrowth(gBook({ rows: [g('Wed, 16 Xyz 2026', '1')] }), 'IEAC'), /日期无效/)
  assert.throws(() => parseGrowth(gBook({ rows: [g('Dec 16, 2026 ', '1')] }), 'IEAC'), /日期无效/)
})

test('parseGrowth 身份、币种、代码与列标题检查', () => {
  const ok = [g('Wed, 16 Dec 2026', '1')]
  assert.throws(() => parseGrowth(gBook({ rows: ok }), 'IHYG'), /基金身份不符/)
  assert.throws(() => parseGrowth(gBook({ rows: ok, currency: 'USD 117.95' }), 'IEAC'), /币种不是 EUR/)
  assert.throws(() => parseGrowth(gBook({ rows: ok, currency: 'no price' }), 'IEAC'), /币种不是 EUR/)
  assert.throws(() => parseGrowth(gBook({ rows: ok, cols: ['Other fund', 'BBG Euro Corporate Index (EUR)'] }), 'IEAC'), /找不到唯一的基金列/)
  assert.throws(() => parseGrowth(gBook({ rows: ok, cols: [GROWTH_FUNDS.IEAC, GROWTH_FUNDS.IEAC] }), 'IEAC'), /找不到唯一的基金列/)
  for (const t of ['EEM', 'HYG', 'SPY', '', undefined, '__proto__', 'toString']) assert.throws(() => parseGrowth(gBook({ rows: ok }), t), /不支持/, String(t))
  assert.throws(() => parseGrowth(gBook({ rows: [] }), 'IEAC'), /没有有效读数/)
})

test('parseGrowth 拒绝 HTML、空、缺表，以及美股基金工作簿', () => {
  assert.throws(() => parseGrowth('<html></html>', 'IEAC'), /不是 SpreadsheetML/)
  assert.throws(() => parseGrowth(null, 'IEAC'), /不是 SpreadsheetML/)
  assert.throws(() => parseGrowth(book({ rows: [data('Dec 16, 2026', '300')] }), 'IEAC'), /缺少工作表/)
  const noGrowth = gBook({ rows: [g('Wed, 16 Dec 2026', '1')] }).replace('Growth of Hypothetical 10,000', 'Other')
  assert.throws(() => parseGrowth(noGrowth, 'IEAC'), /缺少工作表/)
})

test('parseShares 也接受 Sept 缩写', () => {
  assert.deepEqual(parseShares(book({ rows: [data('Sept 03, 2010', '5')] }), 'EEM'), { d: ['2010-09-03'], v: [5] })
})
