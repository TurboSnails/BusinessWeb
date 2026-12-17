import type { Company } from './companies'
import type { CompanyValuation } from '../features/company-valuation/model'
import { PAUSED_SCENARIO_CHANGE } from './scenarioPrice'

export function valuationHoldsHorizon(valuation?: CompanyValuation | null): boolean {
  return valuation?.status === 'insufficient'
    && valuation.methods.some(m => m.name === 'PE' && m.inputs.horizonHold === true)
}

/** 在全量、分片与列表投影前统一停用失效的原研究价格。保留原稿和独立专题笔记。 */
export function attachValuation(company: Company, valuation?: CompanyValuation): Company {
  if (!valuationHoldsHorizon(valuation) || !company.scenarios?.length) return { ...company, valuation }
  return {
    ...company, valuation,
    scenarios: company.scenarios.map(s => ({ ...s, change: PAUSED_SCENARIO_CHANGE })),
  }
}
