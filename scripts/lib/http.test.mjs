import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_UA, fetchJson, fetchText, fetchWithRetry } from './http.mjs'

const res = (status, body = '', bytes) => ({
  ok: status >= 200 && status < 300,
  status,
  text: async () => body,
  arrayBuffer: async () => bytes ?? new TextEncoder().encode(body).buffer,
})
/** 按顺序返回预设响应；函数值可抛错或自定义 */
function seq(...steps) {
  const calls = []
  const fn = async (url, init) => {
    calls.push({ url, init })
    const s = steps[Math.min(calls.length - 1, steps.length - 1)]
    return typeof s === 'function' ? s(url, init) : s
  }
  fn.calls = calls
  return fn
}
const base = (fetchImpl, extra = {}) => ({ fetchImpl, sleepImpl: async () => {}, random: () => 0.5, ...extra })

test('成功：返回 JSON，只请求一次', async () => {
  const f = seq(res(200, '{"a":1}'))
  assert.deepEqual(await fetchJson('http://x/a', base(f)), { a: 1 })
  assert.equal(f.calls.length, 1)
})

test('5xx 重试后成功，退避为指数（random=0.5 时无抖动）', async () => {
  const f = seq(res(503), res(502), res(200, 'ok'))
  const waits = []
  const out = await fetchText('http://x/b', base(f, { retryDelayMs: 100, sleepImpl: async (ms) => waits.push(ms) }))
  assert.equal(out, 'ok')
  assert.deepEqual(waits, [100, 200])
})

test('抖动：random 0 / 1 给出 ±20% 边界', async () => {
  for (const [r, want] of [[0, 80], [1, 120]]) {
    const waits = []
    await fetchText('http://x', base(seq(res(500), res(200, 'ok')), { retryDelayMs: 100, random: () => r, sleepImpl: async (ms) => waits.push(ms) }))
    assert.deepEqual(waits, [want])
  }
})

test('429 重试', async () => {
  const f = seq(res(429), res(200, 'ok'))
  assert.equal(await fetchText('http://x/c', base(f)), 'ok')
  assert.equal(f.calls.length, 2)
})

test('404 不重试，直接抛并带 URL 与状态码', async () => {
  const f = seq(res(404))
  await assert.rejects(fetchText('http://x/d', base(f)), (e) => {
    assert.equal(e.status, 404)
    assert.equal(e.url, 'http://x/d')
    assert.match(e.message, /404.*http:\/\/x\/d/)
    return true
  })
  assert.equal(f.calls.length, 1)
})

test('网络错误会重试', async () => {
  const f = seq(() => { throw new TypeError('fetch failed') }, res(200, 'ok'))
  assert.equal(await fetchText('http://x/e', base(f)), 'ok')
})

test('超时：到点 abort，抛 timeout 错误；retries=0 不重试', async () => {
  const f = seq((url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))))
  await assert.rejects(fetchText('http://x/f', base(f, { timeoutMs: 20, retries: 0 })), (e) => {
    assert.equal(e.kind, 'timeout')
    assert.match(e.message, /http:\/\/x\/f/)
    return true
  })
  assert.equal(f.calls.length, 1)
})

test('重试耗尽：抛最后一次错误，带 URL 与状态码，共 retries+1 次', async () => {
  const f = seq(res(500))
  await assert.rejects(fetchJson('http://x/g', base(f, { retries: 2 })), (e) => e.status === 500 && e.message.includes('http://x/g'))
  assert.equal(f.calls.length, 3)
})

test('JSON 解析失败：报错含 URL，默认不重试，retryOn 可强制重试', async () => {
  const f = seq(res(200, '<html>blocked</html>'))
  await assert.rejects(fetchJson('http://x/h', base(f)), (e) => e.kind === 'parse' && /JSON 解析失败 http:\/\/x\/h/.test(e.message))
  assert.equal(f.calls.length, 1)
  const g = seq(res(200, '<html>'), res(200, '{"ok":true}'))
  assert.deepEqual(await fetchJson('http://x/h', base(g, { retryOn: () => true })), { ok: true })
})

test('retryOn 可让 404 也重试；retryDelayMs 可为函数', async () => {
  const f = seq(res(404), res(404), res(200, 'ok'))
  const waits = []
  const out = await fetchText('http://x', base(f, { retryOn: () => true, retryDelayMs: (n) => 2000 * (n + 1), sleepImpl: async (ms) => waits.push(ms) }))
  assert.equal(out, 'ok')
  assert.deepEqual(waits, [2000, 4000])
})

test('GBK 解码', async () => {
  const gbk = new Uint8Array([0xd6, 0xd0, 0xce, 0xc4]) // “中文”
  const f = seq(res(200, '', gbk.buffer))
  assert.equal(await fetchText('http://x/i', base(f, { encoding: 'gbk' })), '中文')
})

test('UA：默认值、userAgent 覆盖、headers 自带 user-agent 优先', async () => {
  const f = seq(res(200, 'ok'))
  await fetchText('http://x', base(f))
  assert.equal(f.calls[0].init.headers['User-Agent'], DEFAULT_UA)
  assert.ok(!/hassan|@/i.test(DEFAULT_UA))
  await fetchText('http://x', base(f, { userAgent: 'Mozilla/5.0' }))
  assert.equal(f.calls[1].init.headers['User-Agent'], 'Mozilla/5.0')
  await fetchText('http://x', base(f, { userAgent: 'A', headers: { 'user-agent': 'B', Referer: 'r' } }))
  assert.deepEqual(f.calls[2].init.headers, { 'user-agent': 'B', Referer: 'r' })
})

test('fetchWithRetry 返回 Response，init 透传', async () => {
  const f = seq(res(200, 'x'))
  const r = await fetchWithRetry('http://x', base(f, { init: { method: 'POST' } }))
  assert.equal(r.status, 200)
  assert.equal(f.calls[0].init.method, 'POST')
})
