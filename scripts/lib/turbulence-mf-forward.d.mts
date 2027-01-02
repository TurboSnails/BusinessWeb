// 仅声明健康度核对使用的冻结规则与汇总。
export const LEDGER: 'L-138'
export const SINCE: '2027-01'
export const START_READING: '2026-12'
export const COST: number
export const FIRST_JUDGE: number
export const FINAL_JUDGE: number
type Stage = { through: string; verdict: 'confirmed' | 'rejected' | 'uncertain'; D1: boolean; D2: boolean; D3: boolean; dCagr: number; dMdd: number; cagrBs: number }
export function summarize(months: object[]): {
  months: number
  progress: { months: number; first: number; final: number }
  judgement: { verdict: Stage['verdict'] | 'accumulating' | 'partial'; first: Stage | null; final: Stage | null }
}
