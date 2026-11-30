import { timingSafeEqual } from 'node:crypto'
import { parseCandidatesPayload } from '../src/features/candidates/migrate.js'
import { validCandidatesPayloadV1, type CandidatesPayload } from '../src/features/candidates/validation.js'

type Request = { method?: string; headers: Record<string, string | string[] | undefined>; body?: unknown }
type Response = {
  setHeader(name: string, value: string): unknown
  status(code: number): Response
  json(body: unknown): unknown
}
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)

// 研究笔记候选池云同步：整份快照 + 版本号乐观并发。仅同源调用（不发 CORS 头），专用 token 鉴权，
// 服务端密钥只在 Vercel 环境变量中，数据库对 anon/authenticated 全部撤权（见迁移文件）。
//
// 版本（docs/TODO-投资工具优化.md 6.2）：读写一律以 v2 为准（规范代码、同一证券只一条，见 src/features/candidates/migrate.ts）。
// - GET：库里还是 v1 时升级成 v2 再返回（库里不改，下次写入时才落 v2）。旧客户端只认 v1，读到 v2 会报「云端数据无效」，拿不到版本号也就写不进来。
// - PUT：v2 照收；v1（旧客户端）先升级再存。If-Match 版本号保证旧客户端只能在它读到的那一版上写：
//   能写成功说明它读到的是当前版本，而当前版本既然能被旧客户端读出就还是 v1，所以 v1 覆盖 v1，不会冲掉 v2 才有的合并结果。
// - 数据库约束还没执行 202612010001_candidates_schema_v2.sql 时（只允许 schemaVersion 1），改存 v1 外壳（条目本身同时满足 v1 规则时），
//   读取时照样升级；条目超出 v1 上限（合并出的长备注等）则返回 503 提示执行迁移，本机数据不受影响。
export default async function handler(req: Request, res: Response): Promise<unknown> {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  if (req.method !== 'GET' && req.method !== 'PUT') {
    res.setHeader('Allow', 'GET, PUT')
    return res.status(405).json({ error: '只支持 GET 和 PUT 请求' })
  }
  const { SUPABASE_URL: base, SUPABASE_SECRET_KEY: key, PULSE_SYNC_TOKEN: token } = process.env
  let origin: string
  try {
    const url = new URL(base ?? '')
    if (url.protocol !== 'https:' || !url.hostname.endsWith('.supabase.co') || url.username || url.password || url.pathname !== '/' || url.search || url.hash || url.port) throw new Error()
    origin = url.origin
  } catch {
    return res.status(503).json({ error: '候选池同步服务尚未配置' })
  }
  if (!key || !token || token.length < 32) return res.status(503).json({ error: '候选池同步服务尚未配置' })
  const received = typeof req.headers.authorization === 'string' ? req.headers.authorization : ''
  const expected = `Bearer ${token}`
  if (Buffer.byteLength(received) !== Buffer.byteLength(expected) || !timingSafeEqual(Buffer.from(received), Buffer.from(expected))) {
    return res.status(401).json({ error: '同步 token 无效' })
  }

  let payload = req.body
  let revision = 0
  if (req.method === 'PUT') {
    const match = typeof req.headers['if-match'] === 'string' && /^"(\d+)"$/.exec(req.headers['if-match'])
    if (!match || !Number.isSafeInteger(Number(match[1]))) return res.status(428).json({ error: '请先读取云端版本后再同步' })
    revision = Number(match[1])
    try {
      const serialized = typeof payload === 'string' ? payload : JSON.stringify(payload)
      if (!serialized || Buffer.byteLength(serialized) > 1_000_000) return res.status(413).json({ error: '同步数据过大' })
      if (typeof payload === 'string') payload = JSON.parse(payload)
    } catch {
      return res.status(400).json({ error: '同步数据必须为有效 JSON' })
    }
    const parsed = parseCandidatesPayload(payload)
    if (!parsed) return res.status(400).json({ error: '候选池结构无效（最多 2000 条，不可重复）' })
    payload = parsed
  }

  const headers: Record<string, string> = { apikey: key, 'content-type': 'application/json' }
  if (!key.startsWith('sb_secret_')) headers.authorization = `Bearer ${key}`
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 6_000)
  try {
    const read = req.method === 'GET'
    const put = (next: unknown) => fetch(`${origin}/rest/v1/rpc/businessweb_put_candidates_snapshot`, {
      method: 'POST', headers, signal: controller.signal, redirect: 'error', body: JSON.stringify({ expected_revision: revision, next_payload: next }),
    })
    let upstream = read
      ? await fetch(`${origin}/rest/v1/businessweb_candidates_snapshot?id=eq.1&select=revision,payload`, { method: 'GET', headers, signal: controller.signal, redirect: 'error' })
      : await put(payload)
    if (!read && !upstream.ok && await checkViolation(upstream)) {
      // 数据库约束仍只允许 schemaVersion 1（v2 迁移未执行）：条目同时满足 v1 规则时改存 v1 外壳
      const v1 = { schemaVersion: 1, items: (payload as CandidatesPayload).items }
      if (!validCandidatesPayloadV1(v1)) return res.status(503).json({ error: '数据库迁移未执行（supabase/migrations/202612010001_candidates_schema_v2.sql），本次合并后的候选池暂存本机' })
      upstream = await put(v1)
    }
    if (!upstream.ok) return res.status(502).json({ error: '数据库暂时不可用，请检查服务配置' })
    const data: unknown = await upstream.json()
    if (read) {
      const snapshot = Array.isArray(data) && data.length === 1 ? data[0] : null
      const stored = object(snapshot) ? parseCandidatesPayload(snapshot.payload) : null
      if (!object(snapshot) || !Number.isSafeInteger(snapshot.revision) || Number(snapshot.revision) < 0 || !stored) {
        return res.status(502).json({ error: '云端数据结构无效，请检查数据库迁移' })
      }
      res.setHeader('ETag', `"${snapshot.revision}"`)
      res.setHeader('X-Revision', String(snapshot.revision))
      return res.status(200).json(stored)
    }
    if (data === 'conflict') return res.status(409).json({ error: '其他设备已更新候选池，请刷新后重试' })
    if (data !== 'ok') return res.status(502).json({ error: '云端写入响应无效' })
    return res.status(200).json({ ok: true })
  } catch {
    return res.status(controller.signal.aborted ? 504 : 502).json({ error: '数据库请求失败，请稍后重试' })
  } finally {
    clearTimeout(timer)
  }
}

/** PostgREST 报检查约束失败（23514）：库里的约束还没放开 schemaVersion 2 */
async function checkViolation(upstream: { status: number; json(): Promise<unknown> }): Promise<boolean> {
  if (upstream.status !== 400) return false
  try { return ((await upstream.json()) as { code?: unknown } | null)?.code === '23514' } catch { return false }
}
