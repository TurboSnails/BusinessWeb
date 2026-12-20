import { describe, expect, it, vi } from 'vitest'
import {
  createPlanSyncHandler,
  PLAN_PAYLOAD_LIMIT_V3_MIGRATION,
  PLAN_SCHEMA_MIGRATION,
  pgJsonbTextBytes,
  simulatePgJsonbText,
} from './plan-sync'
import { proposal, reviewPlan, reviewRecord } from '../src/features/investment-plan/reviewSimulation.fixture'
import { largeRawDocument } from '../src/features/investment-plan/largePlan.fixture'
import { createEmptyPlan, MAX_PLAN_V3_BYTES } from '../src/features/investment-plan/types'
import { parsePlanDocument } from '../src/features/investment-plan/validation'
import { parsePlanDocument as parseV1PlanDocument } from '../src/features/investment-plan/validation.v1.fixture'
import { parsePlanDocument as parseV2PlanDocument } from '../src/features/investment-plan/validation.v2.fixture'

const TOKEN = 'a'.repeat(32)
const ENV = {
  SUPABASE_URL: 'https://abc.supabase.co',
  SUPABASE_SECRET_KEY: 'sb_secret_test_key',
  PLAN_SYNC_TOKEN: TOKEN,
  PLAN_SYNC_ORIGIN: 'https://business-web-black.vercel.app',
}

const NOW = '2026-11-14T00:00:00.000Z'
const doc = createEmptyPlan(NOW, 'plan-test-1')

function makeV1Document(): Record<string, unknown> {
  const base = JSON.parse(JSON.stringify(doc)) as Record<string, unknown>
  const mark = { value: null, asOf: null, source: 'manual', verifiedAt: null }
  const core = [{ id: 'core-a', label: '股票类', targetBps: null, relativeBandBps: null, mark, riskTags: [] }]
  const research = [
    {
      id: 'research-a',
      label: '贵州茅台',
      mark,
      instrument: { market: 'cn', code: '600519' },
      candidateRef: { market: 'cn', code: '600519' },
      riskTags: [],
    },
  ]
  return {
    ...base,
    schemaVersion: 1,
    core,
    research,
    history: [
      {
        id: 'history-a',
        scheduleId: null,
        scheduledDate: null,
        checkedAt: NOW,
        asOf: '2026-11-14',
        outcome: 'no-action',
        note: '',
        snapshot: {
          funding: { core: null, research: null, reserve: null, confirmedAt: null },
          core,
          coreTotalOnly: null,
          research,
          researchTotalOnly: null,
          reserve: mark,
        },
      },
    ],
  }
}

function res() {
  return {
    code: 0,
    body: null as unknown,
    headers: {} as Record<string, string>,
    setHeader(k: string, v: string) {
      this.headers[k.toLowerCase()] = v
      return this
    },
    status(n: number) {
      this.code = n
      return this
    },
    json(b: unknown) {
      this.body = b
      return this
    },
  }
}

function req(over: {
  method?: string
  headers?: Record<string, string>
  body?: unknown
} = {}) {
  return {
    method: over.method ?? 'GET',
    headers: {
      authorization: `Bearer ${TOKEN}`,
      ...(over.headers ?? {}),
    },
    body: over.body,
  }
}

describe('plan-sync', () => {
  it('PUT 接受 v3 检查记录的模拟比例并完整转交数据库，拒收带成交金额的扩展字段', async () => {
    const plan = reviewPlan()
    plan.history = [{ ...reviewRecord(plan), simulation: proposal }]
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response('1'))
    const handler = createPlanSyncHandler({ env: ENV, fetch: fetchImpl })
    const put = async (document: unknown) => {
      const response = res()
      await handler(req({ method: 'PUT', headers: { 'content-type': 'application/json', 'if-match': '"0"' },
        body: { schemaVersion: 1, document } }), response)
      return response.code
    }
    expect(await put(plan)).toBe(200)
    const rpc = JSON.parse(String(fetchImpl.mock.calls[0][1]?.body))
    expect(rpc.next_payload.history[0].simulation).toEqual(proposal)
    expect(await put({ ...plan, history: [{ ...plan.history[0], simulation: { ...proposal, amount: 100 } }] })).toBe(400)
    expect(fetchImpl).toHaveBeenCalledOnce()
  })

  it('405 / 503 / 未鉴权零 DB / no-store', async () => {
    const fetchImpl = vi.fn()
    const h = createPlanSyncHandler({ env: ENV, fetch: fetchImpl as unknown as typeof fetch })
    const r1 = res()
    await h(req({ method: 'POST' }), r1)
    expect(r1.code).toBe(405)
    expect(r1.headers['cache-control']).toBe('no-store')
    expect(r1.headers['access-control-allow-origin']).toBeUndefined()
    expect(fetchImpl).not.toHaveBeenCalled()

    const h2 = createPlanSyncHandler({
      env: { ...ENV, PLAN_SYNC_TOKEN: '' },
      fetch: fetchImpl as unknown as typeof fetch,
    })
    const r2 = res()
    await h2(req(), r2)
    expect(r2.code).toBe(503)
    expect(fetchImpl).not.toHaveBeenCalled()

    const r3 = res()
    await h(req({ headers: { authorization: 'Bearer wrong' } }), r3)
    expect(r3.code).toBe(401)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('403 非受信 Origin；无 Origin 的 CLI 允许', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => [{ revision: 0, payload: null }],
    }))
    const h = createPlanSyncHandler({ env: ENV, fetch: fetchImpl as unknown as typeof fetch })
    const bad = res()
    await h(req({ headers: { origin: 'https://evil.example.com' } }), bad)
    expect(bad.code).toBe(403)
    expect(fetchImpl).not.toHaveBeenCalled()

    const ok = res()
    await h(req(), ok)
    expect(ok.code).toBe(200)
    expect(fetchImpl).toHaveBeenCalledOnce()
  })

  it('GET 空云 revision0；成功带 ETag', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => [{ revision: 0, payload: null }],
    }))
    const h = createPlanSyncHandler({ env: ENV, fetch: fetchImpl as unknown as typeof fetch })
    const r = res()
    await h(req({ headers: { origin: ENV.PLAN_SYNC_ORIGIN } }), r)
    expect(r.code).toBe(200)
    expect(r.body).toEqual({ schemaVersion: 1, document: null })
    expect(r.headers.etag).toBe('"0"')
    expect(r.headers['x-revision']).toBe('0')
  })

  it('PUT 428/415/400/413；成功新 ETag；409 仅 latestRevision', async () => {
    const fetchImpl = vi.fn()
    const h = createPlanSyncHandler({ env: ENV, fetch: fetchImpl as unknown as typeof fetch })

    const noMatch = res()
    await h(
      req({
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: { schemaVersion: 1, document: doc },
      }),
      noMatch,
    )
    expect(noMatch.code).toBe(428)
    expect(fetchImpl).not.toHaveBeenCalled()

    const badCt = res()
    await h(
      req({
        method: 'PUT',
        headers: { 'content-type': 'text/plain', 'if-match': '"0"' },
        body: { schemaVersion: 1, document: doc },
      }),
      badCt,
    )
    expect(badCt.code).toBe(415)

    const badDoc = res()
    await h(
      req({
        method: 'PUT',
        headers: { 'content-type': 'application/json', 'if-match': '"0"' },
        body: { schemaVersion: 1, document: { schemaVersion: 1 } },
      }),
      badDoc,
    )
    expect(badDoc.code).toBe(400)

    fetchImpl.mockImplementationOnce(async () => ({ ok: true, json: async () => 1 }))
    const ok = res()
    await h(
      req({
        method: 'PUT',
        headers: { 'content-type': 'application/json', 'if-match': '"0"' },
        body: { schemaVersion: 1, document: doc },
      }),
      ok,
    )
    expect(ok.code).toBe(200)
    expect(ok.body).toEqual({ ok: true, revision: 1 })
    expect(ok.headers.etag).toBe('"1"')

    fetchImpl
      .mockImplementationOnce(async () => ({ ok: true, json: async () => null }))
      .mockImplementationOnce(async () => ({ ok: true, json: async () => [{ revision: 7 }] }))
    const conflict = res()
    await h(
      req({
        method: 'PUT',
        headers: { 'content-type': 'application/json', 'if-match': '"0"' },
        body: { schemaVersion: 1, document: doc },
      }),
      conflict,
    )
    expect(conflict.code).toBe(409)
    expect(conflict.body).toEqual({ error: '云端版本已变化，请重新读取后比较', latestRevision: 7 })
    expect(JSON.stringify(conflict.body)).not.toMatch(/amount|fen|token|Bearer/i)
  })

  it('DB 坏 schema → 502；超时 → 504', async () => {
    const bad = vi.fn(async () => ({
      ok: true,
      json: async () => [{ revision: 1, payload: { nope: true } }],
    }))
    const h = createPlanSyncHandler({ env: ENV, fetch: bad as unknown as typeof fetch })
    const r = res()
    await h(req(), r)
    expect(r.code).toBe(502)

    vi.useFakeTimers()
    const slow = vi.fn((_u: string, init?: { signal?: AbortSignal }) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
      }),
    )
    const h3 = createPlanSyncHandler({ env: ENV, fetch: slow as unknown as typeof fetch })
    const out = res()
    const p2 = h3(req(), out)
    await vi.advanceTimersByTimeAsync(6001)
    await p2
    expect(out.code).toBe(504)
    vi.useRealTimers()
  })

  it('错误响应不含 payload / token', async () => {
    const fetchImpl = vi.fn(async () => ({ ok: false, status: 500, json: async () => ({ secret: TOKEN }) }))
    const h = createPlanSyncHandler({ env: ENV, fetch: fetchImpl as unknown as typeof fetch })
    const r = res()
    await h(req(), r)
    expect(r.code).toBe(502)
    expect(JSON.stringify(r.body)).not.toContain(TOKEN)
    expect(JSON.stringify(r.body)).not.toContain('secret')
  })

  it('最大 v3 在 jsonb::text 口径下仍低于 2 MiB 库上限；旧库拒大计划 → 503 提示 0003', async () => {
    const raw = largeRawDocument(3, MAX_PLAN_V3_BYTES, 200)
    const parsed = parsePlanDocument(JSON.stringify(raw))
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    const compact = Buffer.byteLength(JSON.stringify(parsed.value), 'utf8')
    const pg = pgJsonbTextBytes(parsed.value)
    expect(compact).toBe(MAX_PLAN_V3_BYTES)
    expect(pg).toBeGreaterThan(compact)
    expect(pg).toBeLessThanOrEqual(2_097_152)
    expect(simulatePgJsonbText({ a: 1, b: [2, 3] })).toBe('{"a": 1, "b": [2, 3]}')

    const fetchImpl = vi.fn(async () => ({
      ok: false,
      status: 400,
      text: async () => JSON.stringify({ code: 'P0001', message: 'invalid plan payload' }),
    }))
    const h = createPlanSyncHandler({ env: ENV, fetch: fetchImpl as unknown as typeof fetch })
    const r = res()
    await h(
      req({
        method: 'PUT',
        headers: { 'content-type': 'application/json', 'if-match': '"0"', 'x-plan-max-schema-version': '3' },
        body: { schemaVersion: 1, document: parsed.value },
      }),
      r,
    )
    // 大文档可无损降成 v1，但降级后再拒 → 提示容量迁移（也可能同时缺 schema）
    expect(r.code).toBe(503)
    expect((r.body as { code: string }).code).toBe('needs-db-migration')
    expect((r.body as { migrations: string[] }).migrations).toContain(PLAN_PAYLOAD_LIMIT_V3_MIGRATION)
    expect((r.body as { error: string }).error).toContain(PLAN_PAYLOAD_LIMIT_V3_MIGRATION)
  })

  it('旧客户端用原 v1 parser 完成 GET → PUT → GET；云端原样保存 v1', async () => {
    let stored: unknown = makeV1Document()
    let revision = 4
    const fetchImpl = vi.fn(async (_url: string, init?: { method?: string; body?: string }) => {
      if (init?.method === 'POST') {
        const payload = JSON.parse(init.body ?? '{}') as { next_payload: unknown }
        stored = payload.next_payload
        revision += 1
        return { ok: true, json: async () => revision }
      }
      return { ok: true, json: async () => [{ revision, payload: stored }] }
    })
    const handler = createPlanSyncHandler({ env: ENV, fetch: fetchImpl as unknown as typeof fetch })

    const first = res()
    await handler(req(), first)
    expect(first.code).toBe(200)
    const firstBody = first.body as { document: unknown }
    const oldRead = parseV1PlanDocument(firstBody.document)
    expect(oldRead.ok).toBe(true)
    if (!oldRead.ok) return
    expect(oldRead.value.schemaVersion).toBe(1)

    const put = res()
    await handler(
      req({
        method: 'PUT',
        headers: { 'content-type': 'application/json', 'if-match': '"4"' },
        body: { schemaVersion: 1, document: oldRead.value },
      }),
      put,
    )
    expect(put.code).toBe(200)
    expect(stored).toEqual(oldRead.value)
    expect((stored as { schemaVersion: number }).schemaVersion).toBe(1)

    const second = res()
    await handler(req(), second)
    expect(second.code).toBe(200)
    const oldReread = parseV1PlanDocument((second.body as { document: unknown }).document)
    expect(oldReread.ok).toBe(true)
    if (oldReread.ok) expect(oldReread.value).toEqual(oldRead.value)

    const current = res()
    await handler(req({ headers: { 'x-plan-max-schema-version': '3' } }), current)
    expect(current.code).toBe(200)
    expect((current.body as { document: { schemaVersion: number } }).document.schemaVersion).toBe(1)
  })

  it('数据库约束仍只收 v1（未执行迁移）：可无损时存 v1，不可无损时 503 提示 0002', async () => {
    const upgraded = parsePlanDocument(makeV1Document())
    expect(upgraded.ok).toBe(true)
    if (!upgraded.ok) return
    const withExposure = JSON.parse(JSON.stringify(upgraded.value)) as typeof upgraded.value
    withExposure.core[0].exposure.currency = 'USD'
    for (const [payload, lossless] of [[upgraded.value, true], [withExposure, false]] as const) {
      const posts: unknown[] = []
      const fetchImpl = vi.fn(async (_url: string, init?: { method?: string; body?: string }) => {
        if (init?.method === 'POST') {
          const next = (JSON.parse(init.body ?? '{}') as { next_payload: { schemaVersion: number } }).next_payload
          posts.push(next)
          if (next.schemaVersion !== 1) {
            return { ok: false, status: 400, json: async () => ({}), text: async () => '{"code":"P0001","message":"invalid plan payload"}' }
          }
          return { ok: true, json: async () => 5 }
        }
        return { ok: true, json: async () => [{ revision: 4, payload: null }] }
      })
      const handler = createPlanSyncHandler({ env: ENV, fetch: fetchImpl as unknown as typeof fetch })
      const put = res()
      await handler(
        req({
          method: 'PUT',
          headers: { 'content-type': 'application/json', 'if-match': '"4"', 'x-plan-max-schema-version': '3' },
          body: { schemaVersion: 1, document: payload },
        }),
        put,
      )
      if (lossless) {
        expect(put.code).toBe(200)
        expect(posts).toHaveLength(2)
        expect((posts[1] as { schemaVersion: number }).schemaVersion).toBe(1)
        expect(parseV1PlanDocument(posts[1]).ok).toBe(true)
      } else {
        expect(put.code).toBe(503)
        expect(posts).toHaveLength(1)
        expect((put.body as { code: string }).code).toBe('needs-db-migration')
        expect((put.body as { migrations: string[] }).migrations).toContain(PLAN_SCHEMA_MIGRATION)
        expect((put.body as { error: string }).error).toContain('202612010002_plan_payload_schema_v1_v3.sql')
      }
    }
  })

  it('v3 只有空新增字段时向 v1 / v2 客户端无损降级；v3 客户端仍读原文档', async () => {
    const upgraded = parsePlanDocument(makeV1Document())
    expect(upgraded.ok).toBe(true)
    if (!upgraded.ok) return
    const fetchImpl = vi.fn(async () => ({ ok: true, json: async () => [{ revision: 8, payload: upgraded.value }] }))
    const handler = createPlanSyncHandler({ env: ENV, fetch: fetchImpl as unknown as typeof fetch })

    const v1Response = res()
    await handler(req(), v1Response)
    expect(v1Response.code).toBe(200)
    const v1Document = (v1Response.body as { document: unknown }).document
    const v1Parsed = parseV1PlanDocument(v1Document)
    expect(v1Parsed.ok).toBe(true)
    if (v1Parsed.ok) expect(v1Parsed.value).toEqual(makeV1Document())
    expect(JSON.stringify(v1Document)).not.toContain('exposure')
    expect(JSON.stringify(v1Document)).not.toContain('holding')

    const v2Response = res()
    await handler(req({ headers: { 'x-plan-max-schema-version': '2' } }), v2Response)
    expect(v2Response.code).toBe(200)
    const v2Document = (v2Response.body as { document: unknown }).document
    const v2Parsed = parseV2PlanDocument(v2Document)
    expect(v2Parsed.ok).toBe(true)
    if (v2Parsed.ok) {
      expect(v2Parsed.value.schemaVersion).toBe(2)
      expect(v2Parsed.value.core[0]).not.toHaveProperty('holding')
      expect(v2Parsed.value.core[0].exposure).not.toHaveProperty('sector')
    }

    const v3Response = res()
    await handler(req({ headers: { 'x-plan-max-schema-version': '3' } }), v3Response)
    expect(v3Response.code).toBe(200)
    expect((v3Response.body as { document: unknown }).document).toEqual(upgraded.value)
  })

  it('v3 行业 / 原币持仓或 v2 敞口不能降级时返回 426，不静默删字段', async () => {
    const upgraded = parsePlanDocument(makeV1Document())
    expect(upgraded.ok).toBe(true)
    if (!upgraded.ok) return
    const withExposure = JSON.parse(JSON.stringify(upgraded.value)) as typeof upgraded.value
    withExposure.history[0].snapshot.core[0].exposure.currency = 'USD'
    const withCandidate = JSON.parse(JSON.stringify(upgraded.value)) as typeof upgraded.value
    withCandidate.research[0].candidateRef = { market: 'adr', code: 'PDD' }
    const withSector = JSON.parse(JSON.stringify(upgraded.value)) as typeof upgraded.value
    withSector.core[0].exposure.sector = '消费'
    const withHolding = JSON.parse(JSON.stringify(upgraded.value)) as typeof upgraded.value
    withHolding.research[0].holding = {
      currency: 'CNY',
      amount: '100.00',
      cost: null,
      shares: null,
      fx: null,
    }

    for (const [payload, required, maxHeader] of [
      [withExposure, 2, undefined],
      [withCandidate, 2, undefined],
      [withSector, 3, '2'],
      [withHolding, 3, '2'],
    ] as const) {
      const fetchImpl = vi.fn(async () => ({ ok: true, json: async () => [{ revision: 9, payload }] }))
      const handler = createPlanSyncHandler({ env: ENV, fetch: fetchImpl as unknown as typeof fetch })
      const oldResponse = res()
      await handler(req(maxHeader ? { headers: { 'x-plan-max-schema-version': maxHeader } } : {}), oldResponse)
      expect(oldResponse.code).toBe(426)
      expect(oldResponse.body).toEqual({
        error: '云端计划需要新版客户端才能读取',
        code: 'needs-newer-client',
        requiredSchemaVersion: required,
      })
      expect(JSON.stringify(oldResponse.body)).not.toContain('document')

      const newResponse = res()
      await handler(req({ headers: { 'x-plan-max-schema-version': '3' } }), newResponse)
      expect(newResponse.code).toBe(200)
      expect((newResponse.body as { document: unknown }).document).toEqual(payload)
    }
  })

  it('拒绝无效的客户端 schema 上限，不访问数据库', async () => {
    const fetchImpl = vi.fn()
    const handler = createPlanSyncHandler({ env: ENV, fetch: fetchImpl as unknown as typeof fetch })
    const r = res()
    await handler(req({ headers: { 'x-plan-max-schema-version': '2,1' } }), r)
    expect(r.code).toBe(400)
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})
