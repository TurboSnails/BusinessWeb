// 库存周期（基钦周期）的逐月读法：同一个月的制造业 PMI（需求代理）与 PPI 同比（价格代理）配对，
// 组合成四个阶段。两项发布日不同（PMI 月末、PPI 次月中旬），所以最新一个月常常只有 PMI：
// 不拿本月 PMI 去配上月 PPI，只用两项都有的月份；中间缺月时，阶段持续月数在缺口处停止计数。
// 只描述，不预测；阈值 PMI ≥ 50、PPI ≥ 0 是常用的经验划分，本站口径、未经检验。
import { inventoryPhase, type InventoryPhase } from './cycles'

export type MonthPoint = [string, number]

export interface InventoryMonth { month: string; pmi: number; ppi: number; phase: InventoryPhase }
export interface InventoryRun { phase: InventoryPhase; from: string; to: string; months: number }
export interface InventoryReading {
  /** 两项都有的最新月份的读数 */
  latest: InventoryMonth
  /** 当前阶段已持续的月数（遇到阶段变化或缺月即停） */
  months: number
  /** 当前阶段的起始月 */
  since: string
  /** 计数是否因缺月中断（而不是因阶段变化） */
  stoppedByGap: boolean
  /** 比 latest 更新、但另一项还没公布的月份（例如本月 PMI 已出、PPI 未出） */
  pending: { month: string; pmi?: number; ppi?: number }[]
}

const toMonth = (date: string): string => date.slice(0, 7)

/** YYYY-MM 的下一个月 */
export function nextMonth(month: string): string {
  const [y, m] = month.split('-').map(Number)
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
}

const byMonth = (rows: MonthPoint[]): Map<string, number> => {
  const out = new Map<string, number>()
  for (const [d, v] of rows) if (typeof d === 'string' && Number.isFinite(v)) out.set(toMonth(d), v)
  return out
}

/** 按月份配对：只保留 PMI 与 PPI 同一个月都有读数的月份，升序 */
export function pairSameMonth(pmi: MonthPoint[], ppi: MonthPoint[]): InventoryMonth[] {
  const a = byMonth(pmi), b = byMonth(ppi)
  return [...a.keys()].filter(m => b.has(m)).sort().map(month => {
    const p = a.get(month)!, q = b.get(month)!
    return { month, pmi: p, ppi: q, phase: inventoryPhase(p, q).phase }
  })
}

/** 相邻月份阶段相同就并成一段；中间缺月（不连续）另起一段 */
export function phaseRuns(months: InventoryMonth[]): InventoryRun[] {
  const runs: InventoryRun[] = []
  for (const m of months) {
    const last = runs.at(-1)
    if (last && last.phase === m.phase && nextMonth(last.to) === m.month) { last.to = m.month; last.months += 1 }
    else runs.push({ phase: m.phase, from: m.month, to: m.month, months: 1 })
  }
  return runs
}

/** 当前读数：取两项都有的最新月份，往回数同一阶段的连续月份 */
export function inventoryReading(pmi: MonthPoint[], ppi: MonthPoint[]): InventoryReading | null {
  const months = pairSameMonth(pmi, ppi)
  const latest = months.at(-1)
  if (!latest) return null
  let n = 1, stoppedByGap = false
  for (let i = months.length - 2; i >= 0; i--) {
    if (nextMonth(months[i].month) !== months[i + 1].month) { stoppedByGap = true; break }
    if (months[i].phase !== latest.phase) break
    n += 1
  }
  const since = months[months.length - n].month
  const a = byMonth(pmi), b = byMonth(ppi)
  const pending = [...new Set([...a.keys(), ...b.keys()])].filter(m => m > latest.month).sort()
    .map(month => ({ month, ...(a.has(month) ? { pmi: a.get(month) } : {}), ...(b.has(month) ? { ppi: b.get(month) } : {}) }))
  return { latest, months: n, since, stoppedByGap, pending }
}

export interface PhaseStat { phase: InventoryPhase; runs: number; median: number; longest: number; share: number }

/** 各阶段出现过几段、每段持续月数的中位数与最长值、占全部月份的比例（只描述历史，不代表下一段会持续多久） */
export function phaseStats(months: InventoryMonth[]): PhaseStat[] {
  const runs = phaseRuns(months)
  const order: InventoryPhase[] = ['被动去库', '主动补库', '被动补库', '主动去库']
  return order.map(phase => {
    const lens = runs.filter(r => r.phase === phase).map(r => r.months).sort((x, y) => x - y)
    const mid = lens.length ? (lens.length % 2 ? lens[(lens.length - 1) / 2] : (lens[lens.length / 2 - 1] + lens[lens.length / 2]) / 2) : 0
    const total = lens.reduce((s, x) => s + x, 0)
    return { phase, runs: lens.length, median: mid, longest: lens.at(-1) ?? 0, share: months.length ? total / months.length : 0 }
  })
}

/** 只持续 1–2 个月就切换的段数：PMI 贴着 50 来回时，阶段会频繁跳变 */
export const shortRuns = (months: InventoryMonth[], max = 2): number => phaseRuns(months).filter(r => r.months <= max).length
