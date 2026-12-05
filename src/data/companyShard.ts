import { parseValuationDocument, type CompanyValuation } from '../features/company-valuation/model'
import type { Company, LynchInfo, Market } from './companies'
import { normalizeScenarioList } from './scenarioPrice'

export interface CompanyShardPayload {
  market: Market
  code: string
  company: Company | null
  valuationDoc: { schemaVersion: number; asOf: string; records: unknown[] } | null
  lynch: LynchInfo | null
  /** 构建期按 companyCore 合并好的最终公司（不含 valuation）；详情页有它就直接用，不再加载 companyCore。旧分片没有此字段 */
  resolved?: Company | null
}

export interface CompanyShardResult {
  company: Company | null
  /** 构建期合并好的最终公司（不含 valuation）；没有时由调用方用 companyCore 合并 company */
  resolved: Company | null
  valuation: CompanyValuation | undefined
  lynch: LynchInfo | null
  lynchKey: string
}

const shardCache = new Map<string, Promise<CompanyShardResult | null>>()

const isRecord = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v)

/** Vercel/Pages 对缺失 JSON 常回退 index.html 且 200：必须校验解析与字段，不能只看状态码 */
export function parseCompanyShardPayload(raw: unknown, market: Market, code: string): CompanyShardPayload | null {
  if (!isRecord(raw)) return null
  if (raw.market !== market || raw.code !== code) return null
  if (!('company' in raw) || !('valuationDoc' in raw) || !('lynch' in raw)) return null
  if (raw.company !== null && !isRecord(raw.company)) return null
  if (raw.valuationDoc !== null) {
    if (!isRecord(raw.valuationDoc) || !Array.isArray(raw.valuationDoc.records)) return null
  }
  if (raw.lynch !== null && !isRecord(raw.lynch)) return null
  if (raw.resolved != null && (!isRecord(raw.resolved) || raw.resolved.code !== code)) return null
  return raw as unknown as CompanyShardPayload
}

function valuationFromDoc(doc: CompanyShardPayload['valuationDoc'], market: Market, code: string): CompanyValuation | undefined {
  if (!doc) return undefined
  return parseValuationDocument(doc, market).get(code)
}

async function fetchCompanyShard(market: Market, code: string): Promise<CompanyShardResult | null> {
  let response: Response
  try {
    response = await fetch(`${import.meta.env.BASE_URL}data/company/${market}/${encodeURIComponent(code)}.json`)
  } catch {
    return null
  }
  const contentType = response.headers.get('content-type') || ''
  let text: string
  try {
    text = await response.text()
  } catch {
    return null
  }
  // SPA 回退：200 + HTML / 非 JSON
  if (/text\/html/i.test(contentType) || /^\s*</.test(text)) return null
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return null
  }
  const payload = parseCompanyShardPayload(raw, market, code)
  if (!payload) return null
  // 旧分片（情景价仍是字符串）当场转成结构化情景价
  const company = payload.company && payload.company.scenarios?.some(s => typeof s.price === 'string')
    ? { ...payload.company, scenarios: normalizeScenarioList(payload.company.scenarios, market) }
    : payload.company
  return {
    company,
    resolved: payload.resolved ?? null,
    valuation: valuationFromDoc(payload.valuationDoc, market, code),
    lynch: payload.lynch,
    lynchKey: `${market}:${code}`,
  }
}

/** 详情页优先拉分片；失败返回 null，由调用方回退全量。VITE_DISABLE_COMPANY_SHARD=1 时强制回退（测速对照）。 */
export const loadCompanyShard = (market: Market, code: string): Promise<CompanyShardResult | null> => {
  if (import.meta.env.VITE_DISABLE_COMPANY_SHARD === '1') return Promise.resolve(null)
  const key = `${market}:${code}`
  const cached = shardCache.get(key)
  if (cached) return cached
  const pending = fetchCompanyShard(market, code).then(result => {
    if (!result && shardCache.get(key) === pending) shardCache.delete(key)
    return result
  })
  shardCache.set(key, pending)
  return pending
}

/** 测试或强制回退时清缓存 */
export const clearCompanyShardCache = (): void => { shardCache.clear() }
