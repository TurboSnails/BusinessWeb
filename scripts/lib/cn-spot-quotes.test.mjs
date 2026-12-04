import test from 'node:test'
import assert from 'node:assert/strict'
import { loadSinaMarket, loadSinaBoards, loadTencentQuotes } from './cn-spot-quotes.mjs'

const sample = (code, pct = 2) => ({ symbol: `sz${code}`, code, name: code, trade: '10', open: '9', high: '11', low: '8', settlement: '9.80', changepercent: pct, amount: 100_000_000, ticktime: '15:00:00' })

test('新浪以代码稳定分页，保留成交额的元口径，拒绝缺页或重复', async () => {
  const rows = Array.from({ length: 101 }, (_, i) => sample(String(i + 1).padStart(6, '0')))
  const get = async url => {
    const u = new URL(url)
    if (u.pathname.endsWith('Count')) return '"101"'
    assert.equal(u.searchParams.get('sort'), 'symbol')
    return rows.slice(u.searchParams.get('page') === '1' ? 0 : 100, u.searchParams.get('page') === '1' ? 100 : 101)
  }
  const market = await loadSinaMarket(get, { min: 2 })
  assert.deepEqual(market[0], { ...rows[0], market: 0 })
  rows[100] = rows[0]
  await assert.rejects(loadSinaMarket(get, { min: 2 }), /重复/)
  rows.pop()
  await assert.rejects(loadSinaMarket(get, { min: 2 }), /第 2 页/)
})

test('板块成分按新浪代码聚合，不生成主力资金或伪造报价时间', async () => {
  const rows = [sample('000001'), sample('000002', -4)]
  const get = async url => url.endsWith('getHQNodes')
    ? ['行情中心', [['A股', [['申万二级', [['银行', '', 'sw2_0100']]]]]]]
    : rows
  const boards = await loadSinaBoards(get, new Map(rows.map(r => [r.code, r])), { industry: '申万二级' })
  assert.deepEqual(boards.industry[0], {
    code: 'sw2_0100', name: '银行', codes: ['000001', '000002'], pct: -1, amount: 2, up: 1, down: 1, members: 2,
    leader: { code: '000001', name: '000001', pct: 2 }, mainNet: null, mainNetPct: null,
  })
})

test('腾讯报价只收目标交易日收盘后的名称、价格和涨跌幅', async () => {
  const line = (code, stamp) => {
    const row = Array(35).fill('')
    Object.assign(row, { 1: '样本', 2: code, 3: '10.1', 30: stamp, 32: '2.0' })
    return `v_sz${code}="${row.join('~')}";`
  }
  const get = async (url, options) => {
    assert.equal(new URL(url).host, 'qt.gtimg.cn')
    assert.equal(options.kind, 'gbk')
    return [line('000001', '20261204150100'), line('000002', '20261203150100'), line('000003', '20261204145959')].join('\n')
  }
  assert.deepEqual(await loadTencentQuotes(['000001', '000002', '000003'], '2026-12-04', get), new Map([['000001', { name: '样本', price: 10.1, pct: 2 }]]))
})
