import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FRED_USER_AGENT, isFredUrl, withFredUserAgent } from './fred-user-agent.mjs'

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
  const wrapped = withFredUserAgent(fake, { gapMs: 0 })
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
