// L-153 补充展示，不加入历史复算候选，也不改变原研究分档。
import supplemental from '../../../../docs/research/overview-backtests-2026-12-16/results.json'
import type { ObjCandidate } from './objective-rescore'

type Supplement = Pick<ObjCandidate, 'window' | 'cagr' | 'mdd' | 'hold'> & { source: string; note: string }
const rows: Partial<Record<string, Supplement>> = supplemental

export function additionalBacktest(id: string, cn = false): Supplement | undefined {
  return id === 'factors' && cn ? supplemental.factors.cn : rows[id]
}
