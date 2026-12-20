import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FRED_USER_AGENT, alfredToFredCsv, alfredUrl, fredApiUrl, isFredUrl, observationsToCsv, withFredUserAgent } from './fred-user-agent.mjs'

test('只识别 stlouisfed.org 及其子域', () => {
  assert.equal(isFredUrl('https://fred.stlouisfed.org/graph/fredgraph.csv?id=DGS10'), true)
  assert.equal(isFredUrl(new URL('https://alfred.stlouisfed.org/series?seid=GDP')), true)
  assert.equal(isFredUrl('https://evilstlouisfed.org/x'), false)
  assert.equal(isFredUrl('https://query1.finance.yahoo.com/v8/finance/chart/SPY'), false)
  assert.equal(isFredUrl('not a url'), false)
})

test('FRED 请求强制换成自定义 UA，保留其他请求头；其他站点原样放行', async () => {
  const calls = []
  const fake = async (input, init) => { calls.push([input, init]); return { ok: true } }
  const wrapped = withFredUserAgent(fake, { gapMs: 0, apiKey: '' })
  await wrapped('https://fred.stlouisfed.org/graph/fredgraph.csv?id=X', { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'text/csv' } })
  const headers = calls[0][1].headers
  assert.equal(headers.get('user-agent'), FRED_USER_AGENT)
  assert.equal(headers.get('accept'), 'text/csv')
  const other = { headers: { 'User-Agent': 'Mozilla/5.0' } }
  await wrapped('https://example.com/', other)
  assert.equal(calls[1][1], other)
  assert.equal(withFredUserAgent(wrapped), wrapped, '重复包装只包一次')
})

test('FRED 请求逐个发出、其间留间隔；其他站点不排队', async () => {
  const log = []
  let open = 0
  const fake = async (input) => {
    open += 1; log.push(['start', String(input), open])
    await new Promise(r => setTimeout(r, 5))
    open -= 1; return { ok: true }
  }
  const sleeps = []
  const wrapped = withFredUserAgent(fake, { gapMs: 30, sleep: async ms => { sleeps.push(ms) } })
  await Promise.all([
    wrapped('https://fred.stlouisfed.org/a'), wrapped('https://fred.stlouisfed.org/b'),
    wrapped('https://example.com/c'), wrapped('https://fred.stlouisfed.org/d'),
  ])
  const fred = log.filter(([, url]) => url.includes('stlouisfed'))
  assert.deepEqual(fred.map(([, , n]) => n <= 2), [true, true, true], 'FRED 同时最多一个在途（另加一个非 FRED）')
  assert.equal(log.find(([, url]) => url.includes('example'))[2] >= 1, true)
  assert.ok(sleeps.length >= 2 && sleeps.every(ms => ms === 30))
  const failing = withFredUserAgent(async () => { throw new Error('boom') }, { gapMs: 0 })
  await assert.rejects(failing('https://fred.stlouisfed.org/x'))
  await assert.rejects(failing('https://fred.stlouisfed.org/y'), /boom/, '前一个失败不卡住队列')
})

test('排队等待不消耗调用方的超时；调用方主动取消仍然生效', async () => {
  let release
  const gate = new Promise(r => { release = r })
  const seen = []
  const fake = async (input, init) => {
    seen.push(init.signal)
    if (String(input).endsWith('/first')) await gate
    return { ok: true }
  }
  const wrapped = withFredUserAgent(fake, { gapMs: 0, timeoutMs: 1000 })
  const first = wrapped('https://fred.stlouisfed.org/first')
  const second = wrapped('https://fred.stlouisfed.org/second', { signal: AbortSignal.timeout(5) })
  await new Promise(r => setTimeout(r, 30))
  release()
  await first
  assert.deepEqual(await second, { ok: true }, '调用方的 5ms 超时在排队期间到期，不算失败')
  assert.equal(seen[1].aborted, false)
  const controller = new AbortController()
  controller.abort(new Error('用户取消'))
  await assert.rejects(wrapped('https://fred.stlouisfed.org/third', { signal: controller.signal }), /用户取消/)
})

test('引入模块后全局 fetch 已包装', async () => {
  const before = globalThis.fetch
  await import('./fred-user-agent.mjs')
  assert.equal(globalThis.fetch, before)
  assert.equal(withFredUserAgent(globalThis.fetch), globalThis.fetch)
})

test('有 key 时单序列 fredgraph.csv 改写为官方 API；批量、其他参数、ALFRED 不改写', () => {
  const got = fredApiUrl('https://fred.stlouisfed.org/graph/fredgraph.csv?id=DGS10&cosd=1989-01-01', 'k')
  assert.equal(got.id, 'DGS10')
  const api = new URL(got.api)
  assert.equal(api.origin + api.pathname, 'https://api.stlouisfed.org/fred/series/observations')
  assert.deepEqual(Object.fromEntries(api.searchParams), { series_id: 'DGS10', api_key: 'k', file_type: 'json', observation_start: '1989-01-01' })
  assert.equal(fredApiUrl('https://fred.stlouisfed.org/graph/fredgraph.csv?id=DGS10', ''), null)
  assert.equal(fredApiUrl('https://fred.stlouisfed.org/graph/fredgraph.csv?id=A,B', 'k'), null)
  assert.equal(fredApiUrl('https://fred.stlouisfed.org/graph/fredgraph.csv?id=A&fq=Monthly', 'k'), null)
  assert.equal(fredApiUrl('https://alfred.stlouisfed.org/graph/alfredgraph.csv?id=GDP', 'k'), null)
})

test('API JSON 拼回 fredgraph.csv 格式，缺值留空', () => {
  const csv = observationsToCsv('UNRATE', { observations: [{ date: '2026-10-01', value: '4.3' }, { date: '2026-11-01', value: '.' }, { date: 'bad', value: '1' }] })
  assert.equal(csv, 'observation_date,UNRATE\n2026-10-01,4.3\n2026-11-01,\n')
  assert.throws(() => observationsToCsv('X', {}), /observations/)
})

test('走 API 成功返回 CSV；API 失败退回原地址；日志不含 key', async () => {
  const seen = []
  const warns = []
  const origWarn = console.warn
  console.warn = msg => warns.push(String(msg))
  try {
    const ok = withFredUserAgent(async url => {
      seen.push(String(url))
      return new Response(JSON.stringify({ observations: [{ date: '2026-12-01', value: '1.5' }] }), { status: 200 })
    }, { gapMs: 0, apiKey: 'secret-key' })
    const res = await ok('https://fred.stlouisfed.org/graph/fredgraph.csv?id=DGS10')
    assert.equal(await res.text(), 'observation_date,DGS10\n2026-12-01,1.5\n')
    assert.ok(seen[0].startsWith('https://api.stlouisfed.org/'))

    const calls = []
    const fallback = withFredUserAgent(async url => {
      calls.push(String(url))
      return String(url).includes('api.stlouisfed.org') ? new Response('', { status: 500 }) : new Response('observation_date,X\n', { status: 200 })
    }, { gapMs: 0, apiKey: 'secret-key' })
    const back = await fallback('https://fred.stlouisfed.org/graph/fredgraph.csv?id=X')
    assert.equal(await back.text(), 'observation_date,X\n')
    assert.equal(calls.length, 2)
    assert.ok(calls[1].startsWith('https://fred.stlouisfed.org/'))
    assert.ok(warns.length > 0 && warns.every(w => !w.includes('secret-key')))
  } finally {
    console.warn = origWarn
  }
})

test('fredgraph 403 时改用 ALFRED 最新版本并改回列名；ALFRED 也失败时原样返回 403', async () => {
  assert.deepEqual(alfredUrl('https://fred.stlouisfed.org/graph/fredgraph.csv?id=DGS10&cosd=2000-01-01'),
    { url: 'https://alfred.stlouisfed.org/graph/alfredgraph.csv?id=DGS10&cosd=2000-01-01', id: 'DGS10' })
  assert.equal(alfredToFredCsv('DGS10', 'observation_date,DGS10_20261218\n2026-12-17,4.99\n'), 'observation_date,DGS10\n2026-12-17,4.99\n')
  assert.throws(() => alfredToFredCsv('DGS10', '<html>'), /表头异常/)

  const warn = console.warn
  console.warn = () => {}
  try {
    const ok = withFredUserAgent(async url => String(url).includes('alfred')
      ? new Response('observation_date,UNRATE_20261207\n2026-11-01,4.0\n', { status: 200 })
      : new Response('', { status: 403 }), { gapMs: 0, apiKey: '' })
    assert.equal(await (await ok('https://fred.stlouisfed.org/graph/fredgraph.csv?id=UNRATE')).text(), 'observation_date,UNRATE\n2026-11-01,4.0\n')

    const both = withFredUserAgent(async () => new Response('', { status: 403 }), { gapMs: 0, apiKey: '' })
    assert.equal((await both('https://fred.stlouisfed.org/graph/fredgraph.csv?id=SP500')).status, 403)

    const other = withFredUserAgent(async () => new Response('', { status: 500 }), { gapMs: 0, apiKey: '' })
    assert.equal((await other('https://fred.stlouisfed.org/graph/fredgraph.csv?id=X')).status, 500, '只有 403 才转 ALFRED')
  } finally {
    console.warn = warn
  }
})

test('SP500：FRED 403、ALFRED 也没有时退到 Yahoo ^GSPC 收盘；其他序列不走 Yahoo', async () => {
  const { yahooFallbackUrl, yahooToFredCsv } = await import('./fred-user-agent.mjs')
  const now = Date.parse('2026-12-21T00:00:00Z')
  const got = yahooFallbackUrl('https://fred.stlouisfed.org/graph/fredgraph.csv?id=SP500&cosd=2020-01-01', now)
  assert.equal(got.symbol, '^GSPC')
  assert.ok(got.url.includes('%5EGSPC') && got.url.includes(`period1=${Date.parse('2020-01-01T00:00:00Z') / 1000}`))
  assert.equal(yahooFallbackUrl('https://fred.stlouisfed.org/graph/fredgraph.csv?id=DGS10', now), null)

  const meta = { exchangeTimezoneName: 'America/New_York' }
  const ts = [Date.parse('2026-12-17T14:30:00Z') / 1000, Date.parse('2026-12-18T14:30:00Z') / 1000]
  assert.equal(yahooToFredCsv('SP500', { chart: { result: [{ meta, timestamp: ts, indicators: { quote: [{ close: [7197.123, null] }] } }] } }),
    'observation_date,SP500\n2026-12-17,7197.12\n')
  assert.throws(() => yahooToFredCsv('SP500', {}), /Yahoo/)

  const warn = console.warn
  console.warn = () => {}
  try {
    const calls = []
    const wrapped = withFredUserAgent(async url => {
      calls.push(String(url))
      if (String(url).includes('yahoo')) {
        return new Response(JSON.stringify({ chart: { result: [{ meta, timestamp: ts.slice(0, 1), indicators: { quote: [{ close: [7197.12] }] } }] } }), { status: 200 })
      }
      return new Response('', { status: 403 })
    }, { gapMs: 0, apiKey: '' })
    const res = await wrapped('https://fred.stlouisfed.org/graph/fredgraph.csv?id=SP500')
    assert.equal(await res.text(), 'observation_date,SP500\n2026-12-17,7197.12\n')
    assert.deepEqual(calls.map(u => new URL(u).hostname), ['fred.stlouisfed.org', 'alfred.stlouisfed.org', 'query1.finance.yahoo.com'])
  } finally {
    console.warn = warn
  }
})
