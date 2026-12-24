import type { Company } from './companies'
import type { CompanyValuation } from '../features/company-valuation/model'
import { plainLeadOf } from './plainLead'
import { PAUSED_SCENARIO_CHANGE } from './scenarioPrice'

export function valuationHoldsHorizon(valuation?: CompanyValuation | null): boolean {
  return valuation?.status === 'insufficient'
    && valuation.methods.some(m => m.name === 'PE' && m.inputs.horizonHold === true)
}

/** 在全量、分片与列表投影前统一停用失效的原研究价格。保留原稿和独立专题笔记。 */
export function attachValuation(company: Company, valuation?: CompanyValuation): Company {
  if (!valuationHoldsHorizon(valuation) || !company.scenarios?.length) return { ...company, valuation }
  const held: Company = {
    ...company, valuation,
    scenarios: company.scenarios.map(s => ({ ...s, change: PAUSED_SCENARIO_CHANGE })),
  }
  // 大白话结论是按旧估价写的，旧估价停用了就要重写，不能还说「往上约 30%」
  return company.plainLead ? { ...held, plainLead: plainLeadOf(held) } : held
}
