// 公司库列表（/research-notes 公司库）的精简载荷：data/list/{market}.json。
// 构建时（vite-plugins/companyList.mjs）用与前端相同的 companyCore 合并 + 估值校验算出完整公司，再投影成列表要读的字段；
// 列表因此不再下载 public/data/{market}.json 全量公司与 company-valuations/{market}.json 全量估值。
// 本文件只放类型、投影与载荷校验，不引用 companyCore，避免把重数据带进列表页的包。
import type { Company, Market } from './companies'
import type { CompanyValuation, ValuationCore } from '../features/company-valuation/model'
import type { DatasetMeta } from '../utils/datasetEnvelope'
import { isScenarioPrice, scenarioPriceForCalc, type ScenarioPrice } from './scenarioPrice'

/** 列表行情锚点：估值格子（price/priceDate/currency/tradability）、「行情日期」（checkedAt/priceDate）、候选池价位提醒（source） */
export type ListMarketRefresh = Pick<NonNullable<Company['marketRefresh']>, 'checkedAt' | 'priceDate' | 'price' | 'currency' | 'tradability' | 'source'>

/**
 * 公司库列表读到的全部字段：
 * - 展示 / 搜索 / 链接：code、name、market、headline、plainLead、rating
 * - 筛选与计数：sector、theme、region（分组）、rating（评级归档）、batch（覆盖说明里的成分补入计数）
 * - 成熟度（researchStage）：auto、reviewed、researchReport、scenarios（price）
 * - 估值格子与估值筛选：valuation（ValuationCore）、marketRefresh
 * - 候选池（/candidates：价位提醒、本周变化、评级冲突）与大师持仓（优中选优门槛价）：
 *   scenarios[].name、marketRefresh.source、valuation.asOf
 * - 综合筛选视图的导出：asOf
 * 完整 Company 结构上兼容它，所以全量回退路径的结果可以直接当列表用。
 */
export type ListCompany = Pick<Company, 'code' | 'name' | 'market' | 'sector' | 'batch' | 'theme' | 'region' | 'rating' | 'headline' | 'plainLead' | 'asOf' | 'auto' | 'reviewed' | 'researchReport'> & {
  scenarios?: { name: string; price: ScenarioPrice }[]
  marketRefresh?: ListMarketRefresh
  valuation?: ValuationCore
}

/**
 * v2：情景价由展示文本改为结构化对象（3.6）。
 * v3：加 scenarios[].name、marketRefresh.source、valuation.asOf 与 datasetMeta，候选池与大师持仓改读列表载荷；
 *     旧版载荷校验不过，回退全量路径。
 * v4：投影剥离暂停情景（change 为暂停标记）的价格，列表不带 change 也不泄漏；v3 旧载荷（可能带暂停价）校验不过。
 */
export const LIST_SCHEMA_VERSION = 4

export interface CompanyListPayload {
  schemaVersion: typeof LIST_SCHEMA_VERSION
  market: Market
  /** 补全 JSON（public/data/{market}.json）的统一外壳：页面据此显示公司库行情的数据日期与是否过期；纳指等没有补全 JSON 时为 null */
  datasetMeta: DatasetMeta | null
  companies: ListCompany[]
}

const LIST_KEYS = ['code', 'name', 'market', 'sector', 'batch', 'theme', 'region', 'rating', 'headline', 'plainLead', 'asOf', 'auto', 'reviewed', 'researchReport'] as const

/** 只保留 PE 可信度判定需要的盈利输入和旧提醒锚点失效标记 */
const PE_INPUTS = ['epsForward', 'epsTrailingTwelveMonths', 'retiredResearchAnchor'] as const

export function toListValuation(v: CompanyValuation | ValuationCore): ValuationCore {
  return {
    currency: v.currency,
    asOf: v.asOf,
    status: v.status,
    price: v.price,
    value: v.value,
    missing: v.missing,
    methods: v.methods.filter(m => m.name === 'PE').map(m => {
      const inputs: Record<string, unknown> = {}
      for (const k of PE_INPUTS) if (k in m.inputs) inputs[k] = m.inputs[k]
      const research = m.inputs.researchScenarioEPS
      if (isRecord(research) && typeof research.base === 'number') inputs.researchScenarioEPS = { base: research.base }
      return { name: m.name, inputs }
    }),
  }
}

/** 完整公司 → 列表行；缺省字段不写出，JSON 更小 */
export function toListCompany(c: Company | ListCompany): ListCompany {
  const out: Record<string, unknown> = {}
  for (const k of LIST_KEYS) if (c[k] !== undefined) out[k] = c[k]
  if (c.scenarios?.length) out.scenarios = c.scenarios.map(s => ({ name: s.name, price: scenarioPriceForCalc(s) }))
  if (c.marketRefresh) {
    const { checkedAt, priceDate, price, currency, tradability, source } = c.marketRefresh
    const refresh: Record<string, unknown> = { checkedAt, priceDate, price, source }
    if (currency !== undefined) refresh.currency = currency
    if (tradability !== undefined) refresh.tradability = tradability
    out.marketRefresh = refresh
  }
  if (c.valuation) out.valuation = toListValuation(c.valuation)
  return out as ListCompany
}

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

/**
 * 校验列表载荷。线上缺文件时 Vercel/Pages 可能回退成应用壳 HTML（200），测试或旧部署也可能给出别的 JSON，
 * 都返回 null，由调用方回退到全量路径。
 */
export function parseCompanyListPayload(raw: unknown, market: Market): ListCompany[] | null {
  if (!isRecord(raw) || raw.schemaVersion !== LIST_SCHEMA_VERSION || raw.market !== market || !Array.isArray(raw.companies)) return null
  for (const c of raw.companies) {
    if (!isRecord(c) || typeof c.code !== 'string' || typeof c.name !== 'string' || typeof c.market !== 'string'
      || typeof c.sector !== 'string' || typeof c.rating !== 'string' || typeof c.headline !== 'string' || typeof c.batch !== 'string') return null
    if (c.scenarios !== undefined && (!Array.isArray(c.scenarios) || !c.scenarios.every(s => isRecord(s) && typeof s.name === 'string' && isScenarioPrice(s.price)))) return null
  }
  return raw.companies as ListCompany[]
}

/** 载荷里补全 JSON（{market}.json）的统一外壳；旧载荷或没有外壳时为 null */
export function listPayloadDatasetMeta(raw: unknown): DatasetMeta | null {
  return isRecord(raw) && isRecord(raw.datasetMeta) ? raw.datasetMeta as unknown as DatasetMeta : null
}
