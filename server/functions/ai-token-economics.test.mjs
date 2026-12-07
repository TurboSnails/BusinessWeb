// ai-token-economics：默认 Ramp + ?view=gpu-live
import assert from 'node:assert/strict'
import test from 'node:test'
import { createAiTokenEconomics, collectGpuLive } from './ai-token-economics.js'

const res = () => ({
  code: 200, body: null, headers: {},
  setHeader(k, v) { this.headers[k.toLowerCase()] = v },
  status(code) { this.code = code; return this },
  json(body) { this.body = body; return this },
  end() { return this },
})
const req = (query = {}, method = 'GET') => ({ method, query, headers: {} })

test('默认 view：转发 Ramp；非 GET 405', async () => {
  const ramp = { weekEnding: '2026-12-01', ok: true }
  const handler = createAiTokenEconomics({ fetchRamp: async () => ramp })
  const r = res()
  await handler(req(), r)
  assert.equal(r.code, 200)
  assert.deepEqual(r.body, ramp)
  assert.match(r.headers['cache-control'], /s-maxage=3600/)

  const bad = res()
  await handler(req({}, 'POST'), bad)
  assert.equal(bad.code, 405)
})

test('未知 view → 400', async () => {
  const handler = createAiTokenEconomics({ fetchRamp: async () => ({}) })
  const r = res()
  await handler(req({ view: 'nope' }), r)
  assert.equal(r.code, 400)
  assert.deepEqual(r.body.allowed, ['gpu-live'])
})

test('gpu-live：聚合轻量源；失败回 status:error；15 分钟缓存', async () => {
  let calls = 0
  const collectLive = async () => {
    calls += 1
    return {
      status: 'ok',
      asOf: '2026-12-07T12:00:00.000Z',
      sources: { runpod: { status: 'ok' }, vast: { status: 'ok' } },
      series: [{ id: 'runpod:H100:SXM:community:-', value: 2.69, source: 'runpod', model: 'H100' }],
    }
  }
  let store = { at: 0, body: null }
  const cache = { get: () => store, set: (v) => { store = v } }
  const now0 = new Date('2026-12-07T12:00:00.000Z')
  const handler = createAiTokenEconomics({
    collectLive,
    cache,
    now: () => now0,
  })

  const a = res()
  await handler(req({ view: 'gpu-live' }), a)
  assert.equal(a.code, 200)
  assert.equal(a.body.status, 'ok')
  assert.equal(a.body.series[0].value, 2.69)
  assert.equal(a.headers['x-gpu-live-cache'], 'miss')
  assert.equal(calls, 1)

  const b = res()
  await handler(req({ view: 'gpu-live' }), b)
  assert.equal(b.headers['x-gpu-live-cache'], 'hit')
  assert.equal(calls, 1)

  const failHandler = createAiTokenEconomics({
    collectLive: async () => ({ status: 'error', sources: {}, series: [] }),
    cache: { get: () => ({ at: 0, body: null }), set() {} },
    now: () => now0,
  })
  const c = res()
  await failHandler(req({ view: 'gpu-live' }), c)
  assert.equal(c.code, 200)
  assert.equal(c.body.status, 'error')
  assert.equal(c.headers['cache-control'], 'no-store')
})

test('collectGpuLive：四源并行，单源抛错或失败只记 error，不拖累其他源', async () => {
  const ok = { SOURCE: { label: 'OK 源' }, collect: async () => ({ status: 'ok', fetchedAt: 't', series: [{ id: 'a', value: 1 }] }) }
  const boom = { SOURCE: { label: '炸掉的源' }, collect: async () => { throw new Error('网络断了') } }
  const down = { SOURCE: { label: '返回失败的源' }, collect: async () => ({ status: 'error', fetchedAt: 't', note: 'HTTP 500', series: [] }) }
  const out = await collectGpuLive({ now: new Date('2026-12-07T12:00:00.000Z'), modules: { ok, boom, down } })
  assert.equal(out.status, 'ok')
  assert.deepEqual(out.series, [{ id: 'a', value: 1 }])
  assert.equal(out.sources.boom.status, 'error')
  assert.match(out.sources.boom.note, /网络断了/)
  assert.equal(out.sources.down.status, 'error')
  const allDown = await collectGpuLive({ now: new Date(), modules: { down } })
  assert.equal(allDown.status, 'error')
})

test('collectGpuLive：默认带上 RunPod、vast、OCI、Azure 四个源（静态打包）', async () => {
  const out = await collectGpuLive({ fetchImpl: async () => ({ ok: false, status: 500, json: async () => ({}), text: async () => '' }), now: new Date('2026-12-07T12:00:00.000Z') })
  assert.deepEqual(Object.keys(out.sources).sort(), ['azure', 'oci', 'runpod', 'vast'])
})
