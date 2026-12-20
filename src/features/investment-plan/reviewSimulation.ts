import { isDay } from '../invest-start/validation.js'

type Coverage = { unknownBps: number; unclassifiedBps: number }
type Trigger = { kind: '公司' | '行业'; name: string; status: '超限' | '到上限'; weightBps: number; capBps: number }
type Change = { currency: 'USD' | 'HKD' | 'CNY'; symbol: string; beforeBps: number; targetBps: number }
export const simulationAssumptions = 'fixed-fx-no-tax-fees-or-lots' as const
export type ReviewSimulation = {
  source: 'plan-research'
  asOf: string
  disclosure: 'summary' | 'full'
  partialData: boolean
  beforeCoverage: Coverage
  afterCoverage: Coverage
  limits: { company: number | null; sector: number | null }
  triggers: Trigger[]
  changes: Change[]
  assumptions: typeof simulationAssumptions
}

// Shared with the standalone plan-sync function. No browser APIs or runtime package dependencies.
function fields(v: unknown, allowed: readonly string[]): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).every(key => allowed.includes(key))
}
function bps(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 10000
}
function coverage(v: unknown): v is Coverage {
  return fields(v, ['unknownBps', 'unclassifiedBps']) && bps(v.unknownBps) && bps(v.unclassifiedBps)
}
function trigger(v: unknown): v is Trigger {
  return fields(v, ['kind', 'name', 'status', 'weightBps', 'capBps']) &&
    (v.kind === '公司' || v.kind === '行业') && typeof v.name === 'string' && !!v.name.trim() && v.name.length <= 160 &&
    (v.status === '超限' || v.status === '到上限') && bps(v.weightBps) && bps(v.capBps)
}
function change(v: unknown): v is Change {
  return fields(v, ['currency', 'symbol', 'beforeBps', 'targetBps']) &&
    (v.currency === 'USD' || v.currency === 'CNY' || v.currency === 'HKD') &&
    typeof v.symbol === 'string' && /^[A-Z0-9.-]{1,24}$/.test(v.symbol) &&
    bps(v.beforeBps) && bps(v.targetBps) && v.beforeBps !== v.targetBps
}
export function isReviewSimulation(v: unknown): v is ReviewSimulation {
  if (!fields(v, ['source', 'asOf', 'disclosure', 'partialData', 'beforeCoverage', 'afterCoverage', 'limits', 'triggers', 'changes', 'assumptions'])) return false
  if (v.source !== 'plan-research' || !isDay(v.asOf) || v.assumptions !== simulationAssumptions ||
      (v.disclosure !== 'summary' && v.disclosure !== 'full') || typeof v.partialData !== 'boolean' ||
      !coverage(v.beforeCoverage) || !coverage(v.afterCoverage) || !fields(v.limits, ['company', 'sector'])) return false
  const { company, sector } = v.limits
  if ((company !== null && !bps(company)) || (sector !== null && !bps(sector))) return false
  if (!Array.isArray(v.triggers) || v.triggers.length > 200 || !v.triggers.every(trigger) ||
      !v.triggers.every(row => row.capBps === (row.kind === '公司' ? company : sector))) return false
  if (!Array.isArray(v.changes) || !v.changes.length || v.changes.length > 200 || !v.changes.every(change)) return false
  return new Set(v.changes.map(row => row.currency + ':' + row.symbol)).size === v.changes.length &&
    v.changes.reduce((total, row) => total + row.targetBps, 0) <= 10000
}
