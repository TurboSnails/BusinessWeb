import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import handler from '../../../api/candidates-sync'

const TOKEN = 't'.repeat(32)
const res = () => { const r = { code: 200, body: null as unknown, headers: {} as Record<string, string>, setHeader(k: string, v: string) { r.headers[k] = v }, status(c: number) { r.code = c; return r }, json(b: unknown) { r.body = b; return r } }; return r }
const item = { market: 'us', code: 'AAPL', addedAt: '2026-10-02T00:00:00.000Z' }

const KEYS = ['SUPABASE_URL', 'SUPABASE_SECRET_KEY', 'PULSE_SYNC_TOKEN'] as const
const saved: Record<string, string | undefined> = {}

describe('api/candidates-sync', () => {
  beforeEach(() => { for (const k of KEYS) saved[k] = process.env[k]; process.env.SUPABASE_URL = 'https://abc.supabase.co'; process.env.SUPABASE_SECRET_KEY = 'sb_secret_x'; process.env.PULSE_SYNC_TOKEN = TOKEN })
  afterEach(() => { vi.unstubAllGlobals(); for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k] } })

  it('rejects wrong token, bad payload and missing If-Match', async () => {
    const f = vi.fn(); vi.stubGlobal('fetch', f)
    let r = res(); await handler({ method: 'GET', headers: { authorization: 'Bearer nope' } }, r); expect(r.code).toBe(401)
    r = res(); await handler({ method: 'PUT', headers: { authorization: `Bearer ${TOKEN}` }, body: { schemaVersion: 1, items: [] } }, r); expect(r.code).toBe(428)
    r = res(); await handler({ method: 'PUT', headers: { authorization: `Bearer ${TOKEN}`, 'if-match': '"0"' }, body: { schemaVersion: 1, items: [item, item] } }, r); expect(r.code).toBe(400)
    expect(f).not.toHaveBeenCalled()
  })
  it('reads snapshot with ETag and maps conflict to 409', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify([{ revision: 2, payload: { schemaVersion: 1, items: [item] } }]), { status: 200 })))
    let r = res(); await handler({ method: 'GET', headers: { authorization: `Bearer ${TOKEN}` } }, r)
    expect(r.code).toBe(200); expect(r.headers.ETag).toBe('"2"')
    vi.stubGlobal('fetch', vi.fn(async () => new Response('"conflict"', { status: 200 })))
    r = res(); await handler({ method: 'PUT', headers: { authorization: `Bearer ${TOKEN}`, 'if-match': '"1"' }, body: { schemaVersion: 1, items: [item] } }, r)
    expect(r.code).toBe(409)
    vi.stubGlobal('fetch', vi.fn(async () => new Response('"ok"', { status: 200 })))
    r = res(); await handler({ method: 'PUT', headers: { authorization: `Bearer ${TOKEN}`, 'if-match': '"2"' }, body: { schemaVersion: 1, items: [item] } }, r)
    expect(r.code).toBe(200)
  })
  it('GET：库里是 v1（含重复）时升级成 v2 返回', async () => {
    const dup = [item, { ...item, market: 'ndx' }, { market: 'hk', code: '700', addedAt: item.addedAt }]
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify([{ revision: 5, payload: { schemaVersion: 1, items: dup } }]), { status: 200 })))
    const r = res(); await handler({ method: 'GET', headers: { authorization: `Bearer ${TOKEN}` } }, r)
    expect(r.code).toBe(200)
    expect(r.body).toEqual({ schemaVersion: 2, items: [item, { market: 'hk', code: '00700', addedAt: item.addedAt }] })
  })
  it('PUT：旧客户端写 v1 照收，升级合并后再存；v2 原样存', async () => {
    const f = vi.fn(async () => new Response('"ok"', { status: 200 })); vi.stubGlobal('fetch', f)
    let r = res(); await handler({ method: 'PUT', headers: { authorization: `Bearer ${TOKEN}`, 'if-match': '"4"' }, body: { schemaVersion: 1, items: [item, { ...item, market: 'ndx', note: '纳指' }] } }, r)
    expect(r.code).toBe(200)
    expect(JSON.parse(String(((f.mock.calls[0] as unknown[])[1] as RequestInit).body))).toEqual({ expected_revision: 4, next_payload: { schemaVersion: 2, items: [{ ...item, note: '纳指' }] } })
    r = res(); await handler({ method: 'PUT', headers: { authorization: `Bearer ${TOKEN}`, 'if-match': '"5"' }, body: { schemaVersion: 2, items: [item] } }, r)
    expect(r.code).toBe(200)
    // v2 不允许非规范代码与同一证券重复
    r = res(); await handler({ method: 'PUT', headers: { authorization: `Bearer ${TOKEN}`, 'if-match': '"5"' }, body: { schemaVersion: 2, items: [item, { ...item, market: 'ndx' }] } }, r)
    expect(r.code).toBe(400)
  })
  it('数据库约束还只允许 v1（迁移未执行）：改存 v1 外壳；条目超出 v1 上限时 503', async () => {
    const bodies: unknown[] = []
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as { next_payload: { schemaVersion: number } }
      bodies.push(body.next_payload)
      return body.next_payload.schemaVersion === 2 ? new Response(JSON.stringify({ code: '23514', message: 'check' }), { status: 400 }) : new Response('"ok"', { status: 200 })
    }))
    let r = res(); await handler({ method: 'PUT', headers: { authorization: `Bearer ${TOKEN}`, 'if-match': '"1"' }, body: { schemaVersion: 2, items: [item] } }, r)
    expect(r.code).toBe(200)
    expect(bodies).toEqual([{ schemaVersion: 2, items: [item] }, { schemaVersion: 1, items: [item] }])
    r = res(); await handler({ method: 'PUT', headers: { authorization: `Bearer ${TOKEN}`, 'if-match': '"2"' }, body: { schemaVersion: 2, items: [{ ...item, note: 'x'.repeat(800) }] } }, r)
    expect(r.code).toBe(503)
  })
})
