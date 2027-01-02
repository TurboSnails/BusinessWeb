// 仅声明健康度核对使用的冻结规则与汇总。
export const LEDGER: 'L-086'
export const SINCE: '2026-12'
export const START_READING: '2026-11'
export const PRE_FROM: '2026-06'
export const COST: number
export const SHARE: Record<string, number>
export function targets(weight: number, exposure: number): Record<'R2' | 'E1' | 'B', {eq: number; mf: number; cash: number}>
export const MF_MONTHS: number
export const REFILL_SEGMENTS: number
export const REFILL_FLOOR: number
export const REFILL_LO: number
export const REFILL_HI: number
export function addMonth(month: string, delta: number): string
type Verdict = 'accumulating' | 'confirmed' | 'rejected'
type Segment = { start: string; end: string; months: number; complete: boolean; ratio: number; r2: number; e1: number; spy: number }
export function summarize(readings: object[], months: object[]): {
  months: number
  stats: Record<string, Record<string, number | null>>
  mf: { months: number; target: number; stats: Record<string, Record<string, number | null>>; verdict: Verdict }
  refill: { segments: Segment[]; complete: number; target: number; floor: number; verdict: Verdict; latestDescribe: string }
}
