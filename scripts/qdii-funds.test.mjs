// QDII / 跨境基金日更：名单引用核对、腾讯字段位置、净值解析、新浪第二读数（日线备用、净值核对）、同日溢价、历史合并与生产脚本端到端（假 fetch）。
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { QDII_UNIVERSE, buildFundEntry, crossCheckNavs, dropUnsettledBar, mergeFundHistory, parseEastmoneyNav, parseSinaKline, parseSinaNav, parseTencentKline, parseTencentQuote, settleSessionQuote } from './lib/qdii-funds.mjs'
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

test('新浪日线解析：升序、过滤非 ISO 日期与非正数；格式不对抛错', () => {
  const rows = [
    { day: '2026-12-03', open: '2.568', high: '2.590', low: '2.568', close: '2.589', volume: '91728200' },
    { day: '2026-12-02', close: '2.570' },
    { day: '2026/12/01', close: '2.5' },
    { day: '2026-11-30', close: '0' },
    { day: '2026-11-27', close: '' },
  ]
  assert.deepEqual(parseSinaKline(rows), [['2026-12-02', 2.57], ['2026-12-03', 2.589]])
  assert.deepEqual(parseSinaKline([]), [])
  // 新浪查不到的代码返回 null
  assert.throws(() => parseSinaKline(null), /新浪日线返回格式不对/)
  assert.throws(() => parseSinaKline({ result: [] }), /格式不对/)
})

test('备用日线：北京时间 15:00 前剔除当天未收盘的那根，收盘后保留', () => {
  const daily = [['2026-12-03', 2.589], ['2026-12-04', 2.6]]
  assert.deepEqual(dropUnsettledBar(daily, new Date('2026-12-04T03:00:00Z')), [['2026-12-03', 2.589]]) // 北京 11:00
  assert.deepEqual(dropUnsettledBar(daily, new Date('2026-12-04T07:05:00Z')), daily) // 北京 15:05
  assert.deepEqual(dropUnsettledBar(daily, new Date('2026-12-04T22:00:00Z')), daily) // 北京次日 06:00
  assert.deepEqual(dropUnsettledBar([], new Date('2026-12-04T03:00:00Z')), [])
})

test('盘中与未来日线全部剔除，末行是未来日期时也不漏掉今天的盘中条目', () => {
  const bars = [['2026-11-27', 1], ['2026-11-30', 2], ['2026-12-01', 3]]
  assert.deepEqual(dropUnsettledBar(bars, new Date('2026-11-30T06:59:59Z')), bars.slice(0, 1))
  assert.deepEqual(dropUnsettledBar(bars, new Date('2026-11-30T07:00:00Z')), bars.slice(0, 2))
})

test('腾讯盘中日线缺报价、报价滞后或时间错误时，不能覆盖上一交易日收盘和历史', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'qdii-intraday-'))
  const universe = QDII_UNIVERSE.filter(f => f.code === '513500')
  try {
    for (const time of [null, '20261127160100', '', '20261130160100']) {
      const out = join(dir, 'qdii-funds.json')
      const fallback = fakeFetch()
      const fetchImpl = async url => {
        if (!String(url).includes('param=sh513500')) return fallback(url)
        const data = { sh513500: {
          day: [['2026-11-27', '1', '2.543'], ['2026-11-30', '1', '2.558']],
          qt: time === null ? {} : { sh513500: qtFields({ time }) },
        } }
        return { ok: true, status: 200, text: async () => JSON.stringify({ data }) }
      }
      const result = await run({ out, fetchImpl, universe, now: () => new Date('2026-11-30T06:59:59Z'),
        log: () => {}, sleep: async () => {} })
      assert.equal(result.ok, true)
      const env = JSON.parse(readFileSync(out, 'utf8'))
      assert.equal(env.asOf, '2026-11-27', String(time))
      assert.equal(env.funds[0].latest.date, '2026-11-27')
      assert.equal(env.funds[0].history.some(row => row[0] === '2026-11-30'), false)
    }
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('新浪基金净值解析：fbrq 取前 10 位、升序；status 非 0 或格式不对抛错', () => {
  const body = { result: { status: { code: 0 }, data: { data: [
    { fbrq: '2026-12-03 00:00:00', jjjz: '2.348', ljjz: '4.696' },
    { fbrq: '2026-12-02 00:00:00', jjjz: '2.3477', ljjz: '4.6954' },
    { fbrq: '2026-12-01 00:00:00', jjjz: '', ljjz: '' },
    { fbrq: '', jjjz: '2.3' },
  ] } } }
  assert.deepEqual(parseSinaNav(body), [{ date: '2026-12-02', nav: 2.3477 }, { date: '2026-12-03', nav: 2.348 }])
  assert.deepEqual(parseSinaNav({ result: { status: { code: 0 }, data: { data: [], total_num: '0' } } }), [])
  assert.throws(() => parseSinaNav({ result: { status: { code: 1, msg: 'err' } } }), /status\.code=1/)
  assert.throws(() => parseSinaNav({ result: { status: { code: 0 }, data: {} } }), /格式不对/)
  assert.throws(() => parseSinaNav(null), /status\.code=缺失/)
})

test('净值核对：舍入差算一致、超 0.05% 记不一致、没有共同日期 noOverlap；最多核对最近 5 个共同日', () => {
  const east = [['2026-11-26', 2.2787], ['2026-11-27', 2.3144], ['2026-11-30', 2.3168], ['2026-12-01', 2.3483], ['2026-12-02', 2.3477], ['2026-12-03', 2.348]].map(([date, nav]) => ({ date, nav }))
  const same = east.map(n => ({ date: n.date, nav: Number(n.nav.toFixed(3)) })) // 新浪有时少一位小数
  const ok = crossCheckNavs(east, same)
  assert.deepEqual(ok, { checked: 5, mismatches: [], noOverlap: false })
  const bad = crossCheckNavs(east, same.map(n => (n.date === '2026-12-02' ? { ...n, nav: 2.3577 } : n)))
  assert.equal(bad.checked, 5)
  assert.deepEqual(bad.mismatches, [{ date: '2026-12-02', primary: 2.3477, secondary: 2.3577 }])
  // 最早一天（不在最近 5 个共同日里）不一致不报
  assert.deepEqual(crossCheckNavs(east, same.map(n => (n.date === '2026-11-26' ? { ...n, nav: 9 } : n))).mismatches, [])
  assert.deepEqual(crossCheckNavs(east, [{ date: '2026-10-01', nav: 2.1 }]), { checked: 0, mismatches: [], noOverlap: true })
  assert.deepEqual(crossCheckNavs(east, []), { checked: 0, mismatches: [], noOverlap: true })
  // 容差可调
  assert.equal(crossCheckNavs([{ date: '2026-12-03', nav: 2 }], [{ date: '2026-12-03', nav: 2.002 }], { tol: 0.0005 }).mismatches.length, 1)
  assert.equal(crossCheckNavs([{ date: '2026-12-03', nav: 2 }], [{ date: '2026-12-03', nav: 2.0009 }], { tol: 0.0005 }).mismatches.length, 0)
})

const notFound = { ok: false, status: 404, text: async () => '' }

/** 新浪 URL：sinaKline / sinaNav 是 code → body 的映射，没写的返回 404 */
function sinaRoute(u, { sinaKline = {}, sinaNav = {} } = {}) {
  const ok = body => ({ ok: true, status: 200, text: async () => JSON.stringify(body) })
  const k = /getKLineData\?symbol=(?:sh|sz)(\d{6})/.exec(u)
  if (k) return k[1] in sinaKline ? ok(sinaKline[k[1]]) : notFound
  const n = /getNav\?symbol=(\d{6})/.exec(u)
  if (n) return n[1] in sinaNav ? ok(sinaNav[n[1]]) : notFound
  return null
}

function fakeFetch({ failCode = null, tencentFail = [], sinaKline = {}, sinaNav = {}, calls = null } = {}) {
  return async url => {
    const u = String(url)
    calls?.push(u)
    const ok = body => ({ ok: true, status: 200, text: async () => JSON.stringify(body) })
    const sina = sinaRoute(u, { sinaKline, sinaNav })
    if (sina) return sina
    const m = /param=(sh|sz)(\d{6})/.exec(u)
    if (m) {
      if (m[2] === failCode || m[2] === '160213' || tencentFail.includes(m[2])) return { ok: false, status: 500, text: async () => '' }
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
    const sina = sinaRoute(u)
    if (sina) return sina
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

const sinaNavBody = rows => ({ result: { status: { code: 0 }, data: { data: rows.map(([d, v]) => ({ fbrq: `${d} 00:00:00`, jjjz: String(v), ljjz: '4.6' })) } } })

test('腾讯行情失败→新浪日线顶上：closeSource=sina、收盘取新浪、没有 IOPV、不算失败；腾讯成功的条目不带 closeSource', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'qdii-sina-'))
  const universe = QDII_UNIVERSE.filter(f => ['513500', '159941'].includes(f.code))
  try {
    const out = join(dir, 'qdii-funds.json')
    const logs = []
    const r = await run({
      fetchImpl: fakeFetch({ tencentFail: ['159941'], sinaKline: { 159941: [{ day: '2026-11-27', close: '1.600' }, { day: '2026-11-30', close: '1.604' }] } }),
      out, log: m => logs.push(m), sleep: async () => {}, universe,
    })
    assert.equal(r.status, 'complete')
    assert.deepEqual(r.failures, [])
    const env = JSON.parse(readFileSync(out, 'utf8'))
    const f = env.funds.find(x => x.code === '159941')
    assert.equal(f.closeSource, 'sina')
    assert.equal(f.latest.close, 1.604)
    assert.equal(f.latest.date, '2026-11-30')
    assert.equal(f.latest.iopv, null)
    assert.equal(f.latest.premiumIopv, null)
    assert.equal(f.latest.quoteSource, 'daily')
    assert.equal(f.latest.premium, Math.round((1.6 / 2.3144 - 1) * 1e6) / 1e6)
    assert.equal(f.stale, undefined)
    assert.equal('closeSource' in env.funds.find(x => x.code === '513500'), false)
    assert.ok(env.source.some(s => s.id === 'sina-kline' && s.fetchedAt))
    assert.ok(logs.some(l => /159941 腾讯行情：HTTP 500，收盘价改用新浪日线/.test(l)))
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('腾讯与新浪日线都失败的 ETF 仍算失败、保留旧条目；没用到备用时 source 里没有 sina-kline', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'qdii-sina-fail-'))
  const universe = QDII_UNIVERSE.filter(f => ['513500', '159941'].includes(f.code))
  try {
    const out = join(dir, 'qdii-funds.json')
    await run({ fetchImpl: fakeFetch(), out, log: () => {}, sleep: async () => {}, universe })
    const first = JSON.parse(readFileSync(out, 'utf8'))
    assert.equal(first.source.some(s => s.id === 'sina-kline'), false)
    assert.ok(first.source.some(s => s.id === 'sina-fund-nav'))

    const calls = []
    const r = await run({ fetchImpl: fakeFetch({ failCode: '159941', calls }), out, log: () => {}, sleep: async () => {}, universe })
    assert.equal(r.status, 'partial')
    assert.ok(calls.some(u => /getKLineData\?symbol=sz159941/.test(u)), '腾讯失败后要试新浪日线')
    const env = JSON.parse(readFileSync(out, 'utf8'))
    assert.match(env.failures[0], /^159941：腾讯行情：HTTP 500；新浪日线：HTTP 404$/)
    const kept = env.funds.find(f => f.code === '159941')
    assert.deepEqual(kept, first.funds.find(f => f.code === '159941'))
    assert.equal(kept.closeSource, undefined)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('净值核对：不一致写进 navCheck 并打警告，净值仍用天天基金、status 不因此变 partial；新浪取不到只进 unavailable', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'qdii-navcheck-'))
  const universe = QDII_UNIVERSE.filter(f => ['513500', '159941', '050025'].includes(f.code))
  try {
    const out = join(dir, 'qdii-funds.json')
    const logs = []
    const r = await run({
      fetchImpl: fakeFetch({ sinaNav: { 513500: sinaNavBody([['2026-11-27', '2.3144']]), 159941: sinaNavBody([['2026-11-27', '2.4144']]) } }),
      out, log: m => logs.push(m), sleep: async () => {}, universe,
    })
    assert.equal(r.status, 'complete')
    const env = JSON.parse(readFileSync(out, 'utf8'))
    assert.equal(env.status, 'complete')
    assert.deepEqual(env.navCheck, {
      checkedFunds: 2,
      mismatches: [{ code: '159941', date: '2026-11-27', eastmoney: 2.3144, sina: 2.4144 }],
      unavailable: ['050025'],
    })
    assert.equal(env.funds.find(f => f.code === '159941').latest.nav, 2.3144)
    assert.ok(env.definitions.navCheck)
    assert.ok(logs.some(l => /^::warning title=QDII 净值核对::1 只基金/.test(l)))
    assert.ok(logs.some(l => /050025 新浪净值取不到/.test(l)))

    // 全部一致：mismatches 为空数组、不打警告；没有共同估值日也只进 unavailable
    const logs2 = []
    await run({
      fetchImpl: fakeFetch({ sinaNav: { 513500: sinaNavBody([['2026-11-27', '2.3144']]), 159941: sinaNavBody([['2026-11-27', '2.314']]), '050025': sinaNavBody([['2026-10-01', '5']]) } }),
      out, log: m => logs2.push(m), sleep: async () => {}, universe,
    })
    const env2 = JSON.parse(readFileSync(out, 'utf8'))
    assert.deepEqual(env2.navCheck, { checkedFunds: 2, mismatches: [], unavailable: ['050025'] })
    assert.equal(logs2.some(l => l.startsWith('::warning')), false)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
