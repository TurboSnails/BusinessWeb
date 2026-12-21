// 板块资金流向（/sector-rotation#sector-flow）：读 public/data/kpl-sector-flow.json，按区间汇总净流入、排名与趋势。
// 数据口径见 scripts/kpl-sector-flow-lib.mjs：净流入 = 流入资金 − 流出资金；占比 = 净流入 ÷ 板块成交额（新浪「净流入率」）。

export type FlowKind = 'industry' | 'concept'
export type FlowLeader = { code: string; name: string; pct: number | null }
export type FlowBoard = {
  code: string
  name: string
  /** 最新一天的流入、流出资金（亿元）；当日列表与历史对不上时为 null */
  in: number | null
  out: number | null
  leader: FlowLeader | null
  /** 与 dates 对齐：净流入（亿元）、成交额（亿元）、等权涨跌幅（%） */
  net: Array<number | null>
  amt: Array<number | null>
  pct: Array<number | null>
}
export type FlowSource = { id?: string; label?: string; url: string }
export type SectorFlowData = {
  asOf: string
  generatedAt: string
  dates: string[]
  note: string
  industry: FlowBoard[]
  concept: FlowBoard[]
  sources: FlowSource[]
}

const ISO = /^\d{4}-\d{2}-\d{2}$/
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const numOrNull = (v: unknown): boolean => v === null || isNum(v)
const series = (v: unknown, n: number): boolean => Array.isArray(v) && v.length === n && v.every(numOrNull)

function asBoard(x: unknown, n: number): FlowBoard | null {
  if (!x || typeof x !== 'object') return null
  const b = x as Record<string, unknown>
  if (typeof b.code !== 'string' || typeof b.name !== 'string' || !numOrNull(b.in) || !numOrNull(b.out)) return null
  if (!series(b.net, n) || !series(b.amt, n) || !series(b.pct, n)) return null
  const l = b.leader as Record<string, unknown> | null | undefined
  const leader = l && typeof l === 'object' && typeof l.code === 'string' && typeof l.name === 'string' ? { code: l.code, name: l.name, pct: isNum(l.pct) ? l.pct : null } : null
  return { code: b.code, name: b.name, in: b.in as number | null, out: b.out as number | null, leader, net: b.net as Array<number | null>, amt: b.amt as Array<number | null>, pct: b.pct as Array<number | null> }
}

/** 校验数据文件；结构不对返回 null（页面显示「暂不可用」而不是错的排名） */
export function asSectorFlow(x: unknown): SectorFlowData | null {
  if (!x || typeof x !== 'object') return null
  const d = x as Record<string, unknown>
  if (typeof d.asOf !== 'string' || !ISO.test(d.asOf) || typeof d.generatedAt !== 'string') return null
  if (!Array.isArray(d.dates) || !d.dates.length || !d.dates.every(v => typeof v === 'string' && ISO.test(v)) || d.dates.at(-1) !== d.asOf) return null
  const n = d.dates.length
  const kinds = (['industry', 'concept'] as const).map(k => Array.isArray(d[k]) ? (d[k] as unknown[]).map(b => asBoard(b, n)) : null)
  if (kinds.some(list => !list || list.some(b => !b))) return null
  const sources = Array.isArray(d.sources) ? (d.sources as unknown[]).filter((s): s is FlowSource => !!s && typeof s === 'object' && typeof (s as FlowSource).url === 'string') : []
  return {
    asOf: d.asOf, generatedAt: d.generatedAt, dates: d.dates as string[], note: typeof d.note === 'string' ? d.note : '',
    industry: kinds[0] as FlowBoard[], concept: kinds[1] as FlowBoard[], sources,
  }
}

export type WindowRow = {
  code: string
  name: string
  /** 区间净流入合计（亿元） */
  net: number
  /** 区间成交额合计（亿元） */
  amount: number | null
  /** 区间净流入 ÷ 区间成交额（%） */
  ratio: number | null
  /** 区间涨跌幅（%，按日等权涨跌幅复利） */
  pct: number | null
  /** 区间内净流入为正的天数 / 有数据的天数 */
  inDays: number
  days: number
  /** 截至区间末日连续同向的天数：正数为连续净流入，负数为连续净流出 */
  streak: number
  board: FlowBoard
}

/** 区间汇总：end 为区间最后一天在 dates 中的下标，window 为天数；区间内没有净流入数据的板块不列入 */
export function windowRows(boards: FlowBoard[], window: number, end: number): WindowRow[] {
  const from = Math.max(0, end - window + 1)
  const rows: WindowRow[] = []
  for (const b of boards) {
    let net = 0, amount = 0, amountOk = true, growth = 1, pctOk = true, inDays = 0, days = 0
    for (let i = from; i <= end; i++) {
      const v = b.net[i]
      if (v === null) continue
      days++
      net += v
      if (v > 0) inDays++
      const a = b.amt[i]
      if (a === null) amountOk = false
      else amount += a
      const p = b.pct[i]
      if (p === null) pctOk = false
      else growth *= 1 + p / 100
    }
    if (!days) continue
    rows.push({
      code: b.code, name: b.name, net, amount: amountOk && amount > 0 ? amount : null,
      ratio: amountOk && amount > 0 ? (net / amount) * 100 : null, pct: pctOk ? (growth - 1) * 100 : null,
      inDays, days, streak: streakAt(b.net, end), board: b,
    })
  }
  return rows
}

/** 截至 end 连续同号的天数（正 = 连续净流入，负 = 连续净流出；遇到缺失或 0 停止） */
export function streakAt(net: Array<number | null>, end: number): number {
  const first = net[end]
  if (first === null || first === undefined || first === 0) return 0
  const sign = Math.sign(first)
  let n = 0
  for (let i = end; i >= 0; i--) {
    const v = net[i]
    if (v === null || v === undefined || Math.sign(v) !== sign) break
    n++
  }
  return sign * n
}

export type SortKey = 'net' | 'ratio'

/**
 * 净流入、净流出两张排行：净流入榜只收区间净流入 > 0 的板块，从大到小；净流出榜只收 < 0 的，按流出从大到小。
 * 按占比排序时，成交额太小的板块占比容易极端，过滤掉区间成交额低于全部板块中位数 20% 的。
 */
export function rankings(rows: WindowRow[], sort: SortKey, limit: number): { inflow: WindowRow[]; outflow: WindowRow[] } {
  let pool = rows
  if (sort === 'ratio') {
    const amounts = rows.map(r => r.amount).filter((a): a is number => a !== null).sort((a, b) => a - b)
    const median = amounts.length ? amounts[Math.floor(amounts.length / 2)] : 0
    pool = rows.filter(r => r.ratio !== null && r.amount !== null && r.amount >= median * 0.2)
  }
  const key = (r: WindowRow): number => (sort === 'ratio' ? r.ratio ?? 0 : r.net)
  return {
    inflow: pool.filter(r => r.net > 0).sort((a, b) => key(b) - key(a)).slice(0, limit),
    outflow: pool.filter(r => r.net < 0).sort((a, b) => key(a) - key(b)).slice(0, limit),
  }
}

/** 某一天按净流入从大到小的名次（1 = 净流入最多）；当天没有数据的板块不排名 */
export function dayRanks(boards: FlowBoard[], index: number): Map<string, number> {
  const sorted = boards.filter(b => b.net[index] !== null).sort((a, b) => (b.net[index] as number) - (a.net[index] as number))
  return new Map(sorted.map((b, i) => [b.code, i + 1]))
}

/** 区间内逐日累计净流入（亿元），缺失日沿用前值（首日缺失为 null） */
export function cumulative(net: Array<number | null>): Array<number | null> {
  let sum: number | null = null
  return net.map(v => {
    if (v !== null) sum = (sum ?? 0) + v
    return sum
  })
}

/** 单日净流入占成交额（%） */
export function dayRatio(b: FlowBoard, i: number): number | null {
  const net = b.net[i], amt = b.amt[i]
  return net === null || amt === null || amt <= 0 ? null : (net / amt) * 100
}

export const yiText = (v: number | null, signed = true): string => v === null ? '—' : `${signed && v > 0 ? '+' : ''}${v.toFixed(2).replace('-', '−')} 亿`
export const pctText = (v: number | null): string => v === null ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(2).replace('-', '−')}%`
export const toneOf = (v: number | null): string => v === null || v === 0 ? '' : v > 0 ? 'sf-up' : 'sf-down'
