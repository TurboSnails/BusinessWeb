// 构建期算出详情分片里的「合并后公司」（只给 vite-plugins/companyShards.mjs 与测试用，前端不要引用：会把 companyCore 拉进包）。
// 合并与 companies.ts 详情页回退路径同一套：resolveMarket(m).merge(补全 JSON)，补全行先过 withScenarioPrices 同款的情景价结构化。
// 详情页命中带 resolved 的分片后直接用，不再下载 companyCore、A 股研究分册、港股 / ADR 详情包。
import type { Company, Market } from './companies'
import { resolveMarket } from './companyCore'
import { normalizeScenarioList } from './scenarioPrice'
import { datasetPayload } from '../utils/datasetEnvelope'
import type { ReadPublicJson } from './companyListBuild'

/** 与 companies.ts 的 HAS_GENERATED 一致：纳指新增全部是手工研究页，没有 public/data/ndx.json */
const HAS_GENERATED: Record<Market, boolean> = { us: true, cn: true, hk: true, adr: true, ndx: false }

const withScenarioPrices = (c: Company, market: Market): Company =>
  c.scenarios?.some(s => typeof s.price === 'string') ? { ...c, scenarios: normalizeScenarioList(c.scenarios, market) } : c

/**
 * 某市场合并后的公司（键为代码）。codes 不传：整市场一次算完（构建）；传入：只算这些代码（dev 中间件、测试对照）。
 * 结果不含 valuation：估值仍由分片里的 valuationDoc 挂上，和运行时一致。
 */
export async function buildResolvedCompanies(market: Market, readJson: ReadPublicJson, codes?: readonly string[]): Promise<Map<string, Company>> {
  const want = codes ? new Set(codes) : null
  const core = await resolveMarket(market, codes ? { codes } : undefined)
  let generated: Company[] = []
  if (HAS_GENERATED[market]) {
    const data = datasetPayload(await readJson(`${market}.json`))
    // 构建期补全 JSON 不可用要直接失败，不能写出缺公司的分片
    if (!Array.isArray(data)) throw new Error(`public/data/${market}.json 不是公司数组`)
    generated = (data as Company[]).filter(c => !want || want.has(c.code)).map(c => withScenarioPrices(c, market))
  }
  const out = new Map<string, Company>()
  for (const c of core.merge(generated)) if (!want || want.has(c.code)) out.set(c.code, c)
  return out
}
