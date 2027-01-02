import type { CandidateMarket } from '../candidates/validation'

/** 综合估值保留研究池分组（含 adr / ndx），页面按主键识别同一证券。 */
export const comprehensiveValuationLink = (market: CandidateMarket, code: string): string =>
  `/invest/comprehensive-valuation?${new URLSearchParams({ market, code })}`
