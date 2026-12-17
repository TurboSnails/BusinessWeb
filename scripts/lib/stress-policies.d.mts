export const COST_BP: 10
export const POLICY_IDS: string[]
export function policyWeights(peak: number, trendOk: boolean): Record<'half' | 'dynamic' | 'trend' | 'both', number> | null
export function countVotes(base: {n: number; hits: number}, extra: string): {n: number; hits: number; share: number}
export function simulatePath(
  rows: readonly {close: number; gap: boolean; weights: Record<string, number> | null}[],
  id: string, fee?: number, fixed?: number | null,
): { total: number; maxDD: number; exposure: number; turnover: number; trades: number; weight: number; missedUp: number; avoidedDown: number } | null
