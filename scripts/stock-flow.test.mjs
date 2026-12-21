// 全市场个股资金：只收 A 股、缺失不当 0、带日期抽查、存档往返与保留天数、板块合计覆盖门槛、多日窗口
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  KEEP, boardMainNet, fetchStockFlow, isAShare, parseFlow, parseFlowList, parseFlowRow, parseStockHistory, readFlow, serializeFlow, stockNetWindow, writeFlow,
} from './lib/stock-flow.mjs'

const row = (symbol, over = {}) => ({ symbol, name: '测试', trade: '10.00', changeratio: '0.0123', amount: '100000000', netamount: '5000000', r0_net: '3000000', r0_ratio: '0.03', ...over })

test('只收沪深京 A 股：ETF、B 股排除', () => {
  for (const s of ['sh600519', 'sh688001', 'sz000001', 'sz300750', 'bj920953', 'bj430047', 'bj830799']) assert.ok(isAShare(s), s)
  for (const s of ['sh510300', 'sh900901', 'sz200002', 'sz159915']) assert.ok(!isAShare(s), s)
})

test('列表行：金额元取整、涨跌幅与主力占比换成 %；空值为 null', () => {
  assert.deepEqual(parseFlowRow(row('sz000001')), { code: '000001', name: '测试', price: 10, pct: 1.23, amount: 100000000, net: 5000000, main: 3000000, mainRatio: 3 })
  assert.equal(parseFlowRow(row('sh510300')), null)
  assert.equal(parseFlowRow(row('sz000001', { r0_net: '' })).main, null)
})

test('整张列表：A 股不足 4500 只报错', () => {
  assert.throws(() => parseFlowList([row('sz000001')]), /只有 1 只/)
})

test('单股历史：升序，成交额由净流入 ÷ 净流入率反推', () => {
  const h = parseStockHistory([
    { opendate: '2026-12-21', trade: '11.77', changeratio: '0.006', netamount: '247066182.54', ratioamount: '0.194451', r0_net: '128041664.84', r0_ratio: '0.10077372' },
    { opendate: '2026-12-18', trade: '11.7', changeratio: '-0.0068', netamount: '0', ratioamount: '0', r0_net: '5000000', r0_ratio: '0.05' },
  ])
  assert.deepEqual(h.map(d => d.date), ['2026-12-18', '2026-12-21'])
  assert.equal(h[0].amount, 100000000)
  assert.equal(Math.round(h[1].amount / 1e6), 1271)
})

test('取当日列表后用带日期历史抽查：一致不少于 4 只才接受', async () => {
  const list = Array.from({ length: 4600 }, (_, i) => row(`sz${String(i).padStart(6, '0')}`, { amount: String(1e8 + i), r0_net: String(1e8 + i) }))
  const history = (code, main) => [{ opendate: '2026-12-21', netamount: '1', ratioamount: '0.1', r0_net: String(main), r0_ratio: '0.1', changeratio: '0', trade: '1' }]
  const make = (match) => async (url) => {
    if (url.includes('ssl_bkzj_ssggzj')) return list
    const code = Number(url.slice(-6))
    return history(code, match ? 1e8 + code : 1)
  }
  assert.equal((await fetchStockFlow(make(true), '2026-12-21')).length, 4600)
  await assert.rejects(fetchStockFlow(make(true), '2026-12-22'), /不是 2026-12-22/)
  await assert.rejects(fetchStockFlow(make(false), '2026-12-21'), /核对 0\/5/)
})

test('存档往返、行业列、只保留最近 KEEP 个文件', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-'))
  try {
    const rows = [parseFlowRow(row('sz000001')), parseFlowRow(row('sh600000', { r0_net: '' }))]
    const back = parseFlow(serializeFlow('2026-12-21', rows, { industryOf: c => (c === '000001' ? '银行Ⅱ' : null) }))
    assert.equal(back.date, '2026-12-21')
    assert.equal(back.rows.get('000001').industry, '银行Ⅱ')
    assert.equal(back.rows.get('600000').main, null)
    assert.deepEqual([back.rows.get('000001').amount, back.rows.get('000001').main, back.rows.get('000001').mainRatio], [1e8, 3e6, 3])
    for (let i = 0; i < KEEP + 3; i++) writeFlow(`2026-10-${String(i + 1).padStart(2, '0')}`, rows, {}, dir)
    assert.equal(fs.readdirSync(dir).length, KEEP)
    assert.equal(readFlow('2026-10-01', dir), null)
    assert.ok(readFlow(`2026-10-${KEEP + 3}`, dir))
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('板块合计：停牌（无成交）不计；有成交的成员覆盖不足 90% 返回 null', () => {
  const flow = new Map([
    ['a', { main: 3e8, amount: 10e8 }], ['b', { main: -1e8, amount: 10e8 }], ['halt', { main: 0, amount: 0 }],
  ])
  assert.deepEqual(boardMainNet(['a', 'b', 'halt'], flow), { mainNet: 2e8, mainNetPct: 10 })
  assert.deepEqual(boardMainNet(['a', 'missing'], flow), { mainNet: null, mainNetPct: null })
})

test('多日窗口：逐日累加，缺任何一天的股票不出榜', () => {
  const day = (date, entries) => ({ date, rows: new Map(entries.map(([code, main]) => [code, { code, name: code, price: 1, pct: 1, amount: 1e8, main }])) })
  const out = stockNetWindow([day('d1', [['a', 1e8], ['b', -1e8], ['c', 5e8]]), day('d2', [['a', 2e8], ['b', -3e8]])])
  assert.deepEqual(out.inflow.map(r => [r.code, r.value, r.inflowDays]), [['a', 3e8, 2]])
  assert.deepEqual(out.outflow.map(r => [r.code, r.value]), [['b', -4e8]])
})
