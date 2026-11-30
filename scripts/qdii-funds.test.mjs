// QDII / 跨境基金日更：名单引用核对、腾讯字段位置、净值解析、同日溢价、历史合并与生产脚本端到端（假 fetch）。
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { QDII_UNIVERSE, buildFundEntry, mergeFundHistory, parseEastmoneyNav, parseTencentKline, parseTencentQuote, settleSessionQuote } from './lib/qdii-funds.mjs'
import { run } from './qdii-funds.mjs'

const ROOT = new URL('..', import.meta.url).pathname

test('名单里每只基金都确实被站内引用（refs 文件里有这个代码），代码不重复', () => {
  const codes = QDII_UNIVERSE.map(f => f.code)
  assert.equal(new Set(codes).size, codes.length)
  for (const f of QDII_UNIVERSE) {
    assert.ok(f.refs.length, `${f.code} 没写引用位置`)
    for (const ref of f.refs) {
      assert.ok(existsSync(join(ROOT, ref)), `${f.code} 的引用文件不存在：${ref}`)
      assert.ok(readFileSync(join(ROOT, ref), 'utf8').includes(f.code), `${ref} 里找不到 ${f.code}`)
    }
    assert.ok(f.kind === 'otc' || /^(sh|sz)$/.test(f.exchange), `${f.code} 场内基金要写交易所`)
  }
})

/** 腾讯行情字段：只填用到的位置（1 名称、3 现价、30 时间、77 溢价率 %、78 IOPV、81 最新净值） */
function qtFields({ name = '标普500ETF博时', close = '2.558', time = '20261130161447', pct = '10.55', iopv = '2.3139', nav = '2.3144' } = {}) {
  const f = Array(88).fill('')
  Object.assign(f, { 1: name, 2: '513500', 3: close, 30: time, 77: pct, 78: iopv, 81: nav })
  return f
}

test('腾讯行情字段位置：IOPV 是第 78 项、最新净值是第 81 项；字段 30 带时分秒', () => {
  const q = parseTencentQuote(qtFields())
  assert.deepEqual(q, {
    name: '标普500ETF博时', date: '2026-11-30', hhmmss: 161447, last: 2.558, close: 2.558,
    iopv: 2.3139, vendorPremiumPct: 10.55, latestNav: 2.3144,
  })
  assert.throws(() => parseTencentQuote(['1', 'x']), /字段不足/)
})

test('收盘后且与日线同日才采信行情最新价；盘中剔除当日未收盘日线改用前一交易日', () => {
  const daily = [['2026-11-27', 2.543], ['2026-11-30', 2.558]]
  const afterClose = settleSessionQuote(parseTencentQuote(qtFields({ time: '20261130150100' })), daily)
  assert.deepEqual(afterClose, { date: '2026-11-30', close: 2.558, iopv: 2.3139, source: 'quote' })
  // 盘中：最新日线就是当日未收盘 bar（即使报价与日线同值），剔除后用 11-27
  const midday = settleSessionQuote(parseTencentQuote(qtFields({ time: '20261130103000', close: '2.558' })), daily)
  assert.deepEqual(midday, { date: '2026-11-27', close: 2.543, iopv: null, source: 'daily' })
  const mismatch = settleSessionQuote(parseTencentQuote(qtFields({ time: '20261129160100', close: '2.500' })), daily)
  assert.deepEqual(mismatch, { date: '2026-11-30', close: 2.558, iopv: null, source: 'daily' })
})

test('日线与净值解析', () => {
  const body = { data: { sh513500: { day: [['2026-11-27', '2.505', '2.543', '2.543', '2.503', '1'], ['2026-11-30', '2.549', '2.558', '2.558', '2.530', '1']], qt: { sh513500: qtFields() } } } }
  const k = parseTencentKline(body, 'sh513500')
  assert.deepEqual(k.daily, [['2026-11-27', 2.543], ['2026-11-30', 2.558]])
  assert.equal(k.quote.iopv, 2.3139)
  const navs = parseEastmoneyNav({ Data: { LSJZList: [
    { FSRQ: '2026-11-27', DWJZ: '2.3144', LJJZ: '4.6288', SGZT: '暂停申购', SHZT: '场内卖出', FHSP: '' },
    { FSRQ: '2026-11-26', DWJZ: '2.2787', LJJZ: '4.5574', SGZT: '暂停申购', SHZT: '暂停赎回', FHSP: '' },
    { FSRQ: '2026-11-25', DWJZ: '', LJJZ: '', SGZT: '', SHZT: '' },
  ] } })
  assert.deepEqual(navs.map(n => [n.date, n.nav, n.purchase]), [['2026-11-26', 2.2787, '暂停申购'], ['2026-11-27', 2.3144, '暂停申购']])
})

test('同日溢价 = 收盘 ÷ 同一估值日净值 − 1；净值未公布的日子为 null；IOPV 逐日积累', () => {
  const prev = [['2026-11-26', 2.489, 2.2787, null, 2.27]]
  const h = mergeFundHistory(prev, { daily: [['2026-11-26', 2.489], ['2026-11-27', 2.543], ['2026-11-30', 2.558]], navs: [{ date: '2026-11-27', nav: 2.3144 }], quote: { date: '2026-11-30', close: 2.558, iopv: 2.3139 } })
  assert.deepEqual(h[0], ['2026-11-26', 2.489, 2.2787, Math.round((2.489 / 2.2787 - 1) * 1e6) / 1e6, 2.27])
  assert.deepEqual(h[1], ['2026-11-27', 2.543, 2.3144, Math.round((2.543 / 2.3144 - 1) * 1e6) / 1e6, null])
  assert.deepEqual(h[2], ['2026-11-30', 2.558, null, null, 2.3139])
  const spec = QDII_UNIVERSE.find(f => f.code === '513500')
  const e = buildFundEntry(spec, {
    daily: [['2026-11-27', 2.543], ['2026-11-30', 2.558]],
    navs: [{ date: '2026-11-27', nav: 2.3144, purchase: '暂停申购', redeem: '场内卖出' }],
    quote: parseTencentQuote(qtFields({ time: '20261130160100' })),
    previous: { history: prev },
  })
  assert.equal(e.latest.premiumDate, '2026-11-27')
  assert.equal(e.latest.premium, Math.round((2.543 / 2.3144 - 1) * 1e6) / 1e6)
  assert.equal(e.latest.premiumIopv, Math.round((2.558 / 2.3139 - 1) * 1e6) / 1e6)
  assert.equal(e.latest.navDate, '2026-11-27')
  assert.equal(e.latest.purchase, '暂停申购')
  assert.equal(e.latest.quoteSource, 'quote')
  const otc = buildFundEntry(QDII_UNIVERSE.find(f => f.code === '050025'), { navs: [{ date: '2026-11-27', nav: 5.2846, purchase: '暂停申购', redeem: '开放赎回' }] })
  assert.deepEqual(otc.latest, { nav: 5.2846, navDate: '2026-11-27', purchase: '暂停申购', redeem: '开放赎回' })
  assert.equal(otc.name, '博时标普500ETF联接A')
})

function fakeFetch({ failCode = null } = {}) {
  return async url => {
    const u = String(url)
    const ok = body => ({ ok: true, status: 200, text: async () => JSON.stringify(body) })
    const m = /param=(sh|sz)(\d{6})/.exec(u)
    if (m) {
      if (m[2] === failCode || m[2] === '160213') return { ok: false, status: 500, text: async () => '' }
      const sym = m[1] + m[2]
      return ok({ data: { [sym]: { day: [['2026-11-27', '1', '2.543', '1', '1', '1'], ['2026-11-30', '1', '2.558', '1', '1', '1']], qt: { [sym]: qtFields({ time: '20261130160100' }) } } } })
    }
    const n = /fundCode=(\d{6})/.exec(u)
    if (n) return ok({ Data: { LSJZList: [{ FSRQ: '2026-11-27', DWJZ: '2.3144', LJJZ: '4.6', SGZT: '暂停申购', SHZT: '场内卖出' }] } })
    throw new Error(`unexpected ${u}`)
  }
}

test('生产脚本：写带外壳的 qdii-funds.json；单只失败保留旧条目并标 partial', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'qdii-'))
  const universe = QDII_UNIVERSE.filter(f => ['513500', '159941', '050025', '160213'].includes(f.code))
  try {
    const out = join(dir, 'qdii-funds.json')
    const r = await run({ fetchImpl: fakeFetch(), out, log: () => {}, sleep: async () => {}, universe })
    assert.equal(r.status, 'complete')
    const env = JSON.parse(readFileSync(out, 'utf8'))
    assert.deepEqual([env.asOf, env.calendar, env.frequency, env.status], ['2026-11-30', 'cn', 'daily', 'complete'])
    assert.equal(env.funds.length, 4)
    // LOF 没有场内行情：只记净值，不算失败
    assert.deepEqual(Object.keys(env.funds.find(f => f.code === '160213').latest), ['nav', 'navDate', 'purchase', 'redeem'])

    const p = await run({ fetchImpl: fakeFetch({ failCode: '159941' }), out, log: () => {}, sleep: async () => {}, universe })
    assert.equal(p.status, 'partial')
    const env2 = JSON.parse(readFileSync(out, 'utf8'))
    assert.equal(env2.status, 'partial')
    assert.equal(env2.funds.find(f => f.code === '159941').latest.close, 2.558)
    assert.match(env2.failures[0], /^159941：腾讯行情/)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

function fakeFetchLagOne({ lagCode }) {
  return async url => {
    const u = String(url)
    const ok = body => ({ ok: true, status: 200, text: async () => JSON.stringify(body) })
    const m = /param=(sh|sz)(\d{6})/.exec(u)
    if (m) {
      const sym = m[1] + m[2]
      const day = m[2] === lagCode
        ? [['2026-11-27', '1', '2.543', '1', '1', '1']]
        : [['2026-11-27', '1', '2.543', '1', '1', '1'], ['2026-11-30', '1', '2.558', '1', '1', '1']]
      const time = m[2] === lagCode ? '20261127160100' : '20261130160100'
      return ok({ data: { [sym]: { day, qt: { [sym]: qtFields({ time, close: m[2] === lagCode ? '2.543' : '2.558' }) } } } })
    }
    const n = /fundCode=(\d{6})/.exec(u)
    if (n) return ok({ Data: { LSJZList: [{ FSRQ: '2026-11-27', DWJZ: '2.3144', LJJZ: '4.6', SGZT: '暂停申购', SHZT: '场内卖出' }] } })
    throw new Error(`unexpected ${u}`)
  }
}

test('落后应到交易日的单只标 stale，整份 status=partial', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'qdii-stale-'))
  const universe = QDII_UNIVERSE.filter(f => ['513500', '159941'].includes(f.code))
  try {
    const out = join(dir, 'qdii-funds.json')
    const r = await run({
      fetchImpl: fakeFetchLagOne({ lagCode: '159941' }),
      out,
      log: () => {},
      sleep: async () => {},
      universe,
    })
    assert.equal(r.status, 'partial')
    assert.equal(r.staleCount, 1)
    const env = JSON.parse(readFileSync(out, 'utf8'))
    assert.equal(env.status, 'partial')
    assert.equal(env.asOf, '2026-11-30')
    assert.equal(env.funds.find(f => f.code === '159941').stale, true)
    assert.equal(env.funds.find(f => f.code === '513500').stale, undefined)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
