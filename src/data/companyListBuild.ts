// 构建期生成公司库列表载荷（只给 vite-plugins/companyList.mjs 与测试用，前端不要引用：会把 companyCore 拉进包）。
// 合并与估值挂载和 companies.ts 的 loadCompaniesResult 完全同一套：resolveMarket(m).merge(补全 JSON) + parseValuationDocument。
import type { Company, Market } from './companies'
import type { ScenarioCurrency } from './scenarioPrice'
import { attachValuation } from './attachValuation'
import { resolveMarket } from './companyCore'
import { parseValuationDocument } from '../features/company-valuation/model'
import { noteOverrideFor } from './noteOverrides'
import { LIST_SCHEMA_VERSION, toListCompany, type CompanyListPayload } from './companyList'
import { unwrapDataset, type DatasetMeta } from '../utils/datasetEnvelope'

export const LIST_MARKETS: readonly Market[] = ['us', 'cn', 'hk', 'adr', 'ndx']
/** 与 companies.ts 的 HAS_GENERATED 一致：纳指新增全部是手工研究页，没有 public/data/ndx.json */
const HAS_GENERATED: Record<Market, boolean> = { us: true, cn: true, hk: true, adr: true, ndx: false }

/** readJson 读 public/data 下的相对路径；文件缺失返回 undefined */
export type ReadPublicJson = (relativePath: string) => Promise<unknown>

/** 公司页有专题笔记情景时用笔记三档（resolvePageScenarios 同一条件）；名单也用同一套，不然会按旧情景把贵的列成便宜的 */
export function withNoteScenarios(c: Company): Company {
  const o = noteOverrideFor(c.market, c.code)
  if (!o?.rating || !o.scenarios) return c
  const names = ['悲观', '基准', '乐观'] as const
  // 估值层已经写入同一套数的保留原条目（带口径备注）
  if (names.every((n, i) => Math.abs((c.scenarios?.find(s => s.name === n)?.price.value ?? NaN) - o.scenarios![i]) < 0.005)) return c
  const currency = o.currency as ScenarioCurrency
  return { ...c, scenarios: names.map((name, i) => ({ name, assumption: '', change: '', trigger: '', price: { status: 'ok' as const, value: o.scenarios![i], currency } })) }
}

export async function buildCompanyListPayload(market: Market, readJson: ReadPublicJson): Promise<CompanyListPayload> {
  const core = await resolveMarket(market)
  let generated: unknown = []
  let datasetMeta: DatasetMeta | null = null
  if (HAS_GENERATED[market]) {
    // 统一外壳（data 里是公司数组）与旧数组文件都能读
    const unwrapped = unwrapDataset(await readJson(`${market}.json`))
    generated = unwrapped.data
    datasetMeta = unwrapped.meta
    // 构建期补全 JSON 不可用要直接失败，不能写出缺公司的列表（运行时的 partial 由全量回退路径负责）
    if (!Array.isArray(generated)) throw new Error(`public/data/${market}.json 不是公司数组`)
  }
  const valuations = parseValuationDocument(await readJson(`company-valuations/${market}.json`), market)
  const companies = core.merge(generated as Parameters<typeof core.merge>[0])
    .map(c => toListCompany(withNoteScenarios(attachValuation(c, valuations.get(c.code)))))
  return { schemaVersion: LIST_SCHEMA_VERSION, market, datasetMeta, companies }
}
