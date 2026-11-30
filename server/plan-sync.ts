// 站长计划云同步：鉴权 / 校验 / ETag CAS。可注入 env/fetch；禁止日志输出 body/金额/token。
import { timingSafeEqual } from 'node:crypto'
import {
  downgradePlanDocumentToV1,
  downgradePlanDocumentToV2,
  parsePlanDocument,
} from '../src/features/investment-plan/validation.js'
import { MAX_PLAN_V3_BYTES, type PlanDocument } from '../src/features/investment-plan/types.js'

type HeaderValue = string | string[] | undefined
type Request = {
  method?: string
  headers: Record<string, HeaderValue>
  body?: unknown
}
type Response = {
  setHeader(name: string, value: string): unknown
  status(code: number): Response
  json(body: unknown): unknown
}

export type PlanSyncEnv = Record<string, string | undefined>
export type PlanSyncFetch = typeof fetch

export interface PlanSyncDeps {
  env: PlanSyncEnv
  fetch: PlanSyncFetch
  now?: () => Date
}

const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const DEFAULT_ORIGIN = 'https://business-web-black.vercel.app'
/** document 使用 v3 上限，另留 1 KiB 包装开销。 */
const MAX_WRAPPER_BYTES = MAX_PLAN_V3_BYTES + 1024
/** 0002 仍沿用的旧库大小上限（octet_length）；超过则需 0003。 */
const LEGACY_DB_PAYLOAD_BYTES = 524_288
/** 放开 schemaVersion 1/2/3（大小仍 512 KiB） */
export const PLAN_SCHEMA_MIGRATION = 'supabase/migrations/202612010002_plan_payload_schema_v1_v3.sql'
/** 只提高大小上限；schema 判断沿用 0002 */
export const PLAN_PAYLOAD_LIMIT_V3_MIGRATION = 'supabase/migrations/202612010003_plan_payload_limit_v3.sql'

/**
 * 模拟 PostgreSQL `jsonb::text`：对象键排序，值前 `: `、元素间 `, `。
 * 服务端 compact JSON 比这更短；库侧 octet_length 以本格式为准。
 */
export function simulatePgJsonbText(value: unknown): string {
  if (value === null) return 'null'
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'null'
  if (typeof value === 'string') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(simulatePgJsonbText).join(', ')}]`
  if (typeof value === 'object') {
    const keys = Object.keys(value as object).sort()
    return `{${keys.map(k => `${JSON.stringify(k)}: ${simulatePgJsonbText((value as Record<string, unknown>)[k])}`).join(', ')}}`
  }
  return 'null'
}

export function pgJsonbTextBytes(value: unknown): number {
  return Buffer.byteLength(simulatePgJsonbText(value), 'utf8')
}

function header(req: Request, name: string): string {
  const v = req.headers[name] ?? req.headers[name.toLowerCase()]
  return typeof v === 'string' ? v : Array.isArray(v) ? (v[0] ?? '') : ''
}

function requestedMaxSchemaVersion(req: Request): number | null {
  const raw = header(req, 'x-plan-max-schema-version').trim()
  if (raw === '') return 1
  if (!/^\d+$/.test(raw)) return null
  const version = Number(raw)
  return isSafeNonNegInt(version) && version >= 1 ? version : null
}

function secureEqualBearer(received: string, token: string): boolean {
  const expected = `Bearer ${token}`
  const a = Buffer.from(received)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

function parseTrustedHttpsRoot(raw: string | undefined): string | null {
  try {
    const url = new URL(raw ?? '')
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.pathname !== '/' ||
      url.search ||
      url.hash ||
      url.port
    ) {
      return null
    }
    return url.origin
  } catch {
    return null
  }
}

function parseSupabaseOrigin(raw: string | undefined): string | null {
  const origin = parseTrustedHttpsRoot(raw)
  if (!origin) return null
  try {
    const host = new URL(origin).hostname
    if (!host.endsWith('.supabase.co')) return null
    return origin
  } catch {
    return null
  }
}

function supabaseHeaders(key: string): Record<string, string> {
  const headers: Record<string, string> = { apikey: key, 'content-type': 'application/json' }
  if (!key.startsWith('sb_secret_')) headers.authorization = `Bearer ${key}`
  return headers
}

function noStore(res: Response): void {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
}

function setRevisionHeaders(res: Response, revision: number): void {
  res.setHeader('ETag', `"${revision}"`)
  res.setHeader('X-Revision', String(revision))
}

function isSafeNonNegInt(n: number): boolean {
  return Number.isSafeInteger(n) && n >= 0
}

function parseIfMatch(raw: string): number | null {
  const m = /^"(\d+)"$/.exec(raw.trim())
  if (!m) return null
  const n = Number(m[1])
  return isSafeNonNegInt(n) ? n : null
}

function documentBytes(doc: unknown): number {
  return Buffer.byteLength(JSON.stringify(doc), 'utf8')
}

/** PostgREST 把 RPC 里 raise exception 'invalid plan payload' 转成 4xx，消息在 JSON 的 message 字段 */
async function isInvalidPayloadError(response: {
  text?: () => Promise<string>
  json?: () => Promise<unknown>
}): Promise<boolean> {
  try {
    let text = ''
    if (typeof response.text === 'function') text = await response.text()
    else if (typeof response.json === 'function') text = JSON.stringify(await response.json())
    return text.includes('invalid plan payload')
  } catch {
    return false
  }
}

function needsDbMigrationResponse(
  res: Response,
  nextDocument: Record<string, unknown> | null,
  couldNotLosslessDowngrade: boolean,
) {
  const missing: string[] = []
  const schemaVersion = nextDocument ? Number(nextDocument.schemaVersion) : 1
  const overLegacy =
    nextDocument != null
    && (documentBytes(nextDocument) > LEGACY_DB_PAYLOAD_BYTES
      || pgJsonbTextBytes(nextDocument) > LEGACY_DB_PAYLOAD_BYTES)
  // 高版本且无法无损降成 v1 → 缺 0002；超旧上限 → 缺 0003。两者可同时缺。
  if (schemaVersion > 1 && couldNotLosslessDowngrade) missing.push(PLAN_SCHEMA_MIGRATION)
  if (overLegacy) missing.push(PLAN_PAYLOAD_LIMIT_V3_MIGRATION)
  if (missing.length === 0) {
    // 仍是 invalid plan payload：优先提示 schema 迁移（旧库只收 v1 时最常见）
    missing.push(schemaVersion > 1 ? PLAN_SCHEMA_MIGRATION : PLAN_PAYLOAD_LIMIT_V3_MIGRATION)
  }
  const list = missing.join('、')
  return res.status(503).json({
    error: `云端数据库计划快照约束不足，请在 Supabase 执行 ${list} 后再保存`,
    code: 'needs-db-migration',
    migrations: missing,
  })
}

function validateCloudDocument(payload: unknown): { raw: Record<string, unknown>; value: PlanDocument } | null {
  if (!object(payload)) return null
  const parsed = parsePlanDocument(payload)
  return parsed.ok ? { raw: payload, value: parsed.value } : null
}

export function createPlanSyncHandler(deps: PlanSyncDeps) {
  return async function handler(req: Request, res: Response): Promise<unknown> {
    noStore(res)
    res.setHeader('Vary', 'X-Plan-Max-Schema-Version')
    const method = (req.method ?? 'GET').toUpperCase()
    if (method !== 'GET' && method !== 'PUT') {
      res.setHeader('Allow', 'GET, PUT')
      return res.status(405).json({ error: '只支持 GET 和 PUT 请求' })
    }

    const { SUPABASE_URL: base, SUPABASE_SECRET_KEY: key, PLAN_SYNC_TOKEN: token } = deps.env
    const supabaseOrigin = parseSupabaseOrigin(base)
    if (!supabaseOrigin || !key || !token || token.length < 32) {
      return res.status(503).json({ error: '计划同步服务尚未配置' })
    }

    const received = header(req, 'authorization')
    if (!secureEqualBearer(received, token)) {
      return res.status(401).json({ error: '同步 token 无效' })
    }

    const trustedOrigin =
      parseTrustedHttpsRoot(deps.env.PLAN_SYNC_ORIGIN) ?? DEFAULT_ORIGIN
    const originHeader = header(req, 'origin')
    if (originHeader) {
      let requestOrigin = ''
      try {
        const u = new URL(originHeader)
        if (
          u.protocol !== 'https:' ||
          u.username ||
          u.password ||
          u.search ||
          u.hash ||
          u.port
        ) {
          return res.status(403).json({ error: '不允许的来源' })
        }
        requestOrigin = u.origin
      } catch {
        return res.status(403).json({ error: '不允许的来源' })
      }
      if (requestOrigin !== trustedOrigin) {
        return res.status(403).json({ error: '不允许的来源' })
      }
    }

    const maxSchemaVersion = requestedMaxSchemaVersion(req)
    if (maxSchemaVersion === null) {
      return res.status(400).json({ error: '客户端计划 schema 版本无效' })
    }

    let expectedRevision = 0
    let nextDocument: Record<string, unknown> | null = null

    if (method === 'PUT') {
      const contentType = header(req, 'content-type')
      if (!contentType.toLowerCase().includes('application/json')) {
        return res.status(415).json({ error: '请使用 application/json' })
      }
      const matchRaw = header(req, 'if-match')
      if (!matchRaw) return res.status(428).json({ error: '请先读取云端版本后再同步' })
      if (matchRaw.includes(',') || matchRaw.trim() === '*') {
        return res.status(428).json({ error: '请先读取云端版本后再同步' })
      }
      const matched = parseIfMatch(matchRaw)
      if (matched === null) return res.status(428).json({ error: '请先读取云端版本后再同步' })
      expectedRevision = matched

      let payload: unknown = req.body
      let serialized: string
      try {
        serialized = typeof payload === 'string' ? payload : JSON.stringify(payload)
        if (!serialized) return res.status(400).json({ error: '同步数据必须为有效 JSON' })
        if (Buffer.byteLength(serialized, 'utf8') > MAX_WRAPPER_BYTES) {
          return res.status(413).json({ error: '同步数据过大' })
        }
        if (typeof payload === 'string') payload = JSON.parse(payload)
      } catch {
        return res.status(400).json({ error: '同步数据必须为有效 JSON' })
      }
      if (!object(payload) || payload.schemaVersion !== 1 || !('document' in payload)) {
        return res.status(400).json({ error: '计划包装无效' })
      }
      const documentPayload = payload.document
      if (!object(documentPayload)) {
        return res.status(400).json({ error: '计划文档无效' })
      }
      if (documentBytes(documentPayload) > MAX_PLAN_V3_BYTES) {
        return res.status(413).json({ error: '同步数据过大' })
      }
      const parsed = parsePlanDocument(documentPayload)
      if (!parsed.ok) return res.status(400).json({ error: '计划文档无效' })
      nextDocument = documentPayload
    }

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 6_000)
    try {
      const headers = supabaseHeaders(key)
      if (method === 'GET') {
        const upstream = await deps.fetch(
          `${supabaseOrigin}/rest/v1/businessweb_plan_snapshot?id=eq.1&select=revision,payload`,
          { method: 'GET', headers, signal: controller.signal, redirect: 'error' },
        )
        if (!upstream.ok) return res.status(502).json({ error: '数据库暂时不可用，请检查服务配置' })
        const data: unknown = await upstream.json()
        const row = Array.isArray(data) && data.length === 1 ? data[0] : null
        if (!object(row) || !isSafeNonNegInt(Number(row.revision))) {
          return res.status(502).json({ error: '云端数据结构无效，请检查数据库迁移' })
        }
        const revision = Number(row.revision)
        if (row.payload === null || row.payload === undefined) {
          setRevisionHeaders(res, revision)
          return res.status(200).json({ schemaVersion: 1, document: null })
        }
        const stored = validateCloudDocument(row.payload)
        if (!stored) return res.status(502).json({ error: '云端数据结构无效，请检查数据库迁移' })
        let responseDocument = stored.raw
        const storedVersion = Number(stored.raw.schemaVersion)
        if (Number.isFinite(storedVersion) && storedVersion > maxSchemaVersion) {
          if (maxSchemaVersion < 2) {
            const downgraded = downgradePlanDocumentToV1(stored.value)
            if (!downgraded.ok) {
              return res.status(426).json({
                error: '云端计划需要新版客户端才能读取',
                code: 'needs-newer-client',
                requiredSchemaVersion: downgraded.reason === 'v3-only-data' ? 3 : 2,
              })
            }
            responseDocument = downgraded.value
          } else {
            const downgraded = downgradePlanDocumentToV2(stored.value)
            if (!downgraded.ok) {
              return res.status(426).json({
                error: '云端计划需要新版客户端才能读取',
                code: 'needs-newer-client',
                requiredSchemaVersion: 3,
              })
            }
            responseDocument = downgraded.value
          }
        }
        setRevisionHeaders(res, revision)
        return res.status(200).json({ schemaVersion: 1, document: responseDocument })
      }

      // PUT
      const putSnapshot = (doc: Record<string, unknown> | null) =>
        deps.fetch(`${supabaseOrigin}/rest/v1/rpc/businessweb_put_plan_snapshot`, {
          method: 'POST',
          headers,
          signal: controller.signal,
          redirect: 'error',
          body: JSON.stringify({ expected_revision: expectedRevision, next_payload: doc }),
        })
      let upstream = await putSnapshot(nextDocument)
      // invalid plan payload：先尝试无损降成 v1（兼容未跑 0002 的旧库）；仍拒绝则提示缺 0002 / 0003，不报泛化 502。
      if (!upstream.ok && nextDocument && (await isInvalidPayloadError(upstream))) {
        if (nextDocument.schemaVersion !== 1) {
          const parsedNext = parsePlanDocument(nextDocument)
          const downgraded = parsedNext.ok ? downgradePlanDocumentToV1(parsedNext.value) : null
          if (!downgraded?.ok) return needsDbMigrationResponse(res, nextDocument, true)
          upstream = await putSnapshot(downgraded.value)
          if (!upstream.ok && (await isInvalidPayloadError(upstream))) {
            return needsDbMigrationResponse(res, nextDocument, false)
          }
        } else {
          return needsDbMigrationResponse(res, nextDocument, false)
        }
      }
      if (!upstream.ok) return res.status(502).json({ error: '数据库暂时不可用，请检查服务配置' })
      const data: unknown = await upstream.json()
      if (data === null) {
        // CAS 冲突：再读当前 revision，不回显金额
        let latestRevision = expectedRevision
        try {
          const read = await deps.fetch(
            `${supabaseOrigin}/rest/v1/businessweb_plan_snapshot?id=eq.1&select=revision`,
            { method: 'GET', headers, signal: controller.signal, redirect: 'error' },
          )
          if (read.ok) {
            const rows: unknown = await read.json()
            const row = Array.isArray(rows) && rows[0] && object(rows[0]) ? rows[0] : null
            if (row && isSafeNonNegInt(Number(row.revision))) latestRevision = Number(row.revision)
          }
        } catch {
          /* 固定错误即可 */
        }
        return res.status(409).json({ error: '云端版本已变化，请重新读取后比较', latestRevision })
      }
      if (!isSafeNonNegInt(Number(data))) {
        return res.status(502).json({ error: '云端写入响应无效' })
      }
      const newRevision = Number(data)
      setRevisionHeaders(res, newRevision)
      return res.status(200).json({ ok: true, revision: newRevision })
    } catch {
      return res.status(controller.signal.aborted ? 504 : 502).json({
        error: controller.signal.aborted ? '数据库请求超时' : '数据库请求失败，请稍后重试',
      })
    } finally {
      clearTimeout(timer)
    }
  }
}

const production = createPlanSyncHandler({
  env: process.env as PlanSyncEnv,
  fetch: globalThis.fetch.bind(globalThis),
})

export default production
