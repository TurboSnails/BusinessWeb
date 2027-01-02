// 仅声明健康度核对使用的冻结规则与汇总。
export const LEDGER: 'L-141'
export const SINCE: '2027-01'
export const START_READING: '2026-12'
export const TOP: number
export const SECTORS: string[]
export const COST: number
export const FIRST_JUDGE: number
export const FINAL_JUDGE: number
type Stage = {
  through: string; verdict: 'confirmed' | 'rejected' | 'uncertain'; P1: boolean; P2: boolean; S1: boolean;
  gainH: number; gainB: number; dCagrH: number; dMddH: number; dCagrB: number; dMddB: number;
}
export function summarize(months: object[]): {
  months: number
  progress: { months: number; first: number; final: number }
  judgement: { verdict: Stage['verdict'] | 'accumulating' | 'partial'; first: Stage | null; final: Stage | null }
}
