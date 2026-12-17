import { datasetFreshness, isCalendarDate } from '../../utils/datasetEnvelope'

export const proxies = ['eem','hyg','ieac','ihyg'] as const
const ids = [...proxies,'de','cash','swap'] as const
type Id = typeof ids[number]
export interface EvidenceRow {
  id: Id
  date: string | null
  start: string | null
  value: number | null
  stale: boolean
  carried: boolean
}

// 单项异常不影响主信号。观察期用数据自身日期，周频余额允许跨周末。
export function evidenceRows(raw: unknown, asOf: string, now = new Date()): EvidenceRow[] {
  const data = raw as { rows?: Partial<EvidenceRow>[]; asOf?: string } | undefined
  const rows = data?.asOf === asOf && Array.isArray(data?.rows) ? data.rows : []
  return ids.map(id => {
    const empty = { id, date:null, start:null, value:null, stale:false, carried:false }
    const matches = rows.filter(row=>row?.id===id)
    if (matches.length !== 1) return empty
    const {date,start,value,carried} = matches[0]
    if (!isCalendarDate(date) || date > asOf || typeof value !== 'number' || !Number.isFinite(value) || typeof carried !== 'boolean') return empty
    if (proxies.some(key=>key===id) ? !isCalendarDate(start) || start >= date : start !== null) return empty
    const {stale} = datasetFreshness({asOf:date, calendar:'days', expectedLagDays:id==='swap'?12:7}, now)
    return { id, date, start:start ?? null, value, stale, carried }
  })
}
