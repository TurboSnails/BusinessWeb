// L-140 读取侧复用冻结的信号及判定公式。
export const BASE: string
export const FIRST_DECISION: string
export const FINAL_DECISION: string
export const ERP_CHEAP: number
export function nextTradingDay(day: string): string
export function isMonthEnd(day: string): boolean
export function round(value: number | null, digits: number): number | null
export function rsrsSeries(high: number[], low: number[]): {beta: number[]; r2: number[]; score: (number | null)[]}
export function stepState(prev: number, score: number | null): number
type Warmup = typeof import('../research/erp-rsrs-forward/warmup.json')
type RecordHeader = {
  study: string; since: string; basePoint: string; warmupEnd: string; warmupState: Warmup['state']
  params: Record<string, unknown>; columns: string[]
}
type RecordBody = {
  days: unknown[][]; erp: Record<string, unknown>[]
}
export function emptyRecord(warmup: Warmup): RecordHeader & RecordBody
export function derive(input: {days: unknown[][]; warmupState: Warmup['state']}): {
  decision: null | {kind: 'first' | 'final'; date: string; verdict: string; first?: {date: string; verdict: string}}
  nav: {dates: string[]; E9: number[]; HOLD: number[]; K: number[]; RSRS: number[]}
  summary: Record<string, unknown> | null
  state: Record<string, unknown>
  current: Record<string, unknown> | null
}
export function buildRecord(input: {
  warmup: Warmup; bars: Map<string, {high: number; low: number; close: number}>; h00300: Map<string, number>
  l057: Map<string, unknown>; closedDay: string; nowMs: number
}): {record: RecordHeader & RecordBody & ReturnType<typeof derive>}
