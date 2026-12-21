// 策略 K 线的纯计算：对账判定、区间、仓位查询、持仓带、逐笔文字。不碰 DOM。
import type { BarSeries, Day, PositionPoint, Reconcile, Segment, TradeEvent } from './types'

export type RangeKey = '1y' | '3y' | '10y' | 'all'
export const RANGES: Array<{ key: RangeKey; label: string }> = [
  { key: '1y', label: '1 年' }, { key: '3y', label: '3 年' }, { key: '10y', label: '10 年' }, { key: 'all', label: '全部' },
]

/** A 股、港股红涨绿跌；美股与加密绿涨红跌。按行情币种判断（CNY/HKD → 红涨）。 */
export const isRedUpCurrency = (currency: string | undefined): boolean => /^(CNY|CNH|RMB|HKD)$/i.test(currency ?? '')

export const pct = (v: number | null | undefined, digits = 1): string => (v == null || !Number.isFinite(v) ? '—' : `${(v * 100).toFixed(digits)}%`)
export const signedPct = (v: number | null | undefined, digits = 1): string => (v == null || !Number.isFinite(v) ? '—' : `${v > 0 ? '+' : ''}${(v * 100).toFixed(digits)}%`)
export const fmtPrice = (v: number | null | undefined): string => (v == null || !Number.isFinite(v) ? '—' : v.toLocaleString('zh-CN', { maximumFractionDigits: v >= 100 ? 2 : 4 }))

/** 对账不通过的原因；通过返回 null。超差时前端只显示文字降级条，不画图。 */
export function reconcileProblem(r: Reconcile): string | null {
  // readings-only（前推只有读数）没有收益，cagr/mdd 为 null：不比较数字，只核对起止日与逐项检查
  const numeric = r.mode !== 'readings-only' && r.expected.cagr != null && r.recomputed.cagr != null && r.expected.mdd != null && r.recomputed.mdd != null
  const dc = numeric ? Math.abs(r.recomputed.cagr! - r.expected.cagr!) : 0
  const dm = numeric ? Math.abs(r.recomputed.mdd! - r.expected.mdd!) : 0
  if (dc > r.tol) return `图形数据的年化与原研究相差 ${(dc * 100).toFixed(2)} 个百分点`
  if (dm > r.tol) return `图形数据的最大回撤与原研究相差 ${(dm * 100).toFixed(2)} 个百分点`
  if (r.recomputed.firstDay !== r.expected.firstDay || r.recomputed.lastDay !== r.expected.lastDay) return '图形数据的起止日与原研究不一致'
  const bad = r.checks.find(c => !c.ok)
  if (bad) return `逐项核对未通过：${bad.name}${bad.detail ? `（${bad.detail}）` : ''}`
  return null
}

const shiftYears = (day: Day, years: number): Day => `${Number(day.slice(0, 4)) - years}${day.slice(4)}`

/** 区间起点；all 返回 null（取全部） */
export function rangeStart(lastDay: Day, key: RangeKey): Day | null {
  if (key === 'all') return null
  return shiftYears(lastDay, key === '1y' ? 1 : key === '3y' ? 3 : 10)
}

/** 变更点序列在某天的取值（该日及之前最近一个变更点）；早于首个变更点返回 null */
export function positionAt(positions: PositionPoint[] | undefined, day: Day): number | null {
  if (!positions?.length) return null
  let lo = 0, hi = positions.length - 1, ans = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (positions[mid][0] <= day) { ans = mid; lo = mid + 1 } else hi = mid - 1
  }
  return ans < 0 ? null : positions[ans][1]
}

export interface HoldBand { from: Day; to: Day; weight: number }
/** 仓位 > 0 的区间（持仓带）；最后一段延伸到 lastDay */
export function holdBands(positions: PositionPoint[] | undefined, lastDay: Day): HoldBand[] {
  const out: HoldBand[] = []
  if (!positions?.length) return out
  positions.forEach(([day, w], i) => {
    if (w <= 0) return
    const to = positions[i + 1]?.[0] ?? lastDay
    out.push({ from: day, to, weight: w })
  })
  return out
}

export const barsClose = (bars: BarSeries): Array<[Day, number]> =>
  bars.shape === 'ohlc'
    ? (bars.bars as Array<[Day, number, number, number, number, number?]>).map(b => [b[0], b[4]])
    : (bars.bars as Array<[Day, number]>).map(b => [b[0], b[1]])

/** 价格展示：缺 OHLC 退收盘线，不伪造 */
export const isCloseOnly = (bars: BarSeries): boolean => bars.shape === 'close'

/** 前推起点（第一个 forward 段的起始日）；没有则 null */
export const forwardStart = (segments: Segment[]): Day | null => segments.find(s => s.kind === 'forward')?.from ?? null

export const SEGMENT_LABEL: Record<Segment['kind'], string> = {
  warmup: '暖机', research: '原研究（回测）', lockbox: '锁箱', 'proxy-replay': '代理回放', forward: '正式前推', gap: '空档',
}
export const SIDE_LABEL: Record<TradeEvent['side'], string> = { buy: '买入', sell: '卖出', switch: '切换', adjust: '调仓' }
export const STATUS_LABEL: Record<TradeEvent['status'], string> = { filled: '已成交', pending: '待成交', cancelled: '已取消', delayed: '延迟成交' }
export const EXEC_AT_LABEL: Record<NonNullable<TradeEvent['execAt']>, string> = { open: '开盘价', close: '收盘价', 'month-model': '月度模型权重' }

/** 逐笔定位用的日期：成交日优先，没成交用信号日 */
export const tradeDay = (t: TradeEvent): Day => t.exec ?? t.signal

/** 逐笔白话：日期、动作、价格、仓位、原因 */
export function tradeSpeech(t: TradeEvent, weightAfter: number | null): string {
  const parts = [`${tradeDay(t)} ${SIDE_LABEL[t.side]}`]
  if (t.status !== 'filled') parts.push(STATUS_LABEL[t.status])
  if (t.price != null) parts.push(`成交价 ${fmtPrice(t.price)}`)
  const w = weightAfter ?? t.targetWeight
  if (w != null) parts.push(`${weightAfter == null && t.status !== 'filled' ? '目标仓位' : '仓位'} ${pct(w, 0)}`)
  parts.push(`原因：${t.reason}`)
  return parts.join('，')
}

/** 收益一行：这一段持有 vs 同窗口一直持有 */
export function retLine(t: TradeEvent): string {
  if (t.ret == null) return '这一笔没有给出收益'
  const base = `这一段 ${signedPct(t.ret)}`
  return t.benchRet == null ? base : `${base}，同期一直持有 ${signedPct(t.benchRet)}（${t.ret >= t.benchRet ? '多' : '少'}赚 ${(Math.abs(t.ret - t.benchRet) * 100).toFixed(1)} 个百分点）`
}

export interface MarkerSpec {
  /** 逐笔序号（trades 数组下标） */
  tradeIndex: number
  /** signal = 信号可知日（空心）；exec = 模拟成交日（实心） */
  kind: 'signal' | 'exec'
  hollow: boolean
  side: TradeEvent['side']
  /** 画在 K 线下方（买）还是上方（卖/换出）；信号与成交再错开一层，避免叠在 K 线和彼此身上 */
  below: boolean
  day: Day
  /** 锚点价位：买用当日最低价、卖用最高价（没有就用收盘/成交价） */
  anchor: number | null
  /** 调仓（adjust）的方向：成交后该腿权重相对上一次是升还是降；第一笔没有参照为 null */
  dir?: 'up' | 'down' | null
}

export interface BarInfo { high: number; low: number; close: number }
/** 把逐笔拆成「信号空心 + 成交实心」两类标记；待成交/取消只有空心 */
export function markerSpecs(trades: TradeEvent[], barOn: (day: Day) => BarInfo | null): MarkerSpec[] {
  const out: MarkerSpec[] = []
  let prevW: number | null = null
  trades.forEach((t, tradeIndex) => {
    // 调仓看这一笔成交后第一条腿的权重相对上一笔的升降（l087 半仓/满仓、l110 底仓 30/50/70%）：升 = 加仓，降 = 减仓
    const w = t.legs?.[0]?.weight ?? t.targetWeight ?? null
    const dir: MarkerSpec['dir'] = t.side === 'adjust' ? (w == null || prevW == null ? null : w >= prevW ? 'up' : 'down') : undefined
    if (t.status === 'filled' && w != null) prevW = w
    const below = t.side === 'adjust' ? dir === 'up' : t.side === 'buy'
    const at = (day: Day): number | null => { const b = barOn(day); return b ? (below ? b.low : b.high) : null }
    out.push({ tradeIndex, kind: 'signal', hollow: true, side: t.side, below, day: t.signal, anchor: at(t.signal), dir })
    if (t.exec && t.status !== 'cancelled') out.push({ tradeIndex, kind: 'exec', hollow: false, side: t.side, below, day: t.exec, anchor: at(t.exec) ?? t.price ?? null, dir })
  })
  return out
}

export interface SegmentLine { day: Day; label: string; kind: Segment['kind'] }
/** 分段竖线：锁箱 / 代理回放 / 前推的起点（暖机、原研究、空档不画） */
export function segmentLines(segments: Segment[]): SegmentLine[] {
  return segments.filter(s => s.kind === 'forward' || s.kind === 'lockbox' || s.kind === 'proxy-replay').map(s => ({ day: s.from, label: `${SEGMENT_LABEL[s.kind]}起点`, kind: s.kind }))
}

/** 按步长抽稀到不超过 max 个点（保留首尾），给净值小图用 */
export function decimate<T>(rows: T[], max: number): T[] {
  if (rows.length <= max) return rows
  const step = (rows.length - 1) / (max - 1)
  const out: T[] = []
  for (let i = 0; i < max; i++) out.push(rows[Math.round(i * step)])
  return out
}

/** 逐笔配对成「持有窗口」。
 *  给了 code 且逐笔带 legs：按该标的是否在目标持仓里配对（SLV 进出；换回 SPY 即平仓），不凭 side/targetWeight 判开仓。
 *  没有 legs（如 buy/sell 或 targetWeight 1/0 的切换）：买入/切换开仓，卖出/切换平仓。 */
export interface TradeWindow { open: TradeEvent; close: TradeEvent | null; from: Day; to: Day | null }
export function tradeWindows(trades: TradeEvent[], code?: string): TradeWindow[] {
  const out: TradeWindow[] = []
  let open: TradeEvent | null = null
  if (code && trades.some(t => t.legs?.length)) {
    const held = (t: TradeEvent): boolean => (t.legs ? t.legs.some(l => l.code === code && l.weight > 0) : (t.targetWeight ?? 0) > 0)
    for (const t of trades) {
      if (t.status === 'cancelled' || t.status === 'pending') continue
      const h = held(t)
      if (!open && h) open = t
      else if (open && !h) { out.push({ open, close: t, from: tradeDay(open), to: tradeDay(t) }); open = null }
    }
    if (open) out.push({ open, close: null, from: tradeDay(open), to: null })
    return out
  }
  for (const t of trades) {
    if (!open) {
      if (t.side === 'buy' || t.side === 'switch') open = t
      continue
    }
    if (t.side === 'sell' || t.side === 'switch') {
      out.push({ open, close: t, from: tradeDay(open), to: tradeDay(t) })
      open = t.side === 'switch' && (t.targetWeight ?? 1) > 0 ? t : null
    }
  }
  if (open) out.push({ open, close: null, from: tradeDay(open), to: null })
  return out
}

/** 同一标的按年代拆成多个分片：合并、按日期去重（先出现的留下）、排序，并裁到条目窗口（research/锁箱/代理回放/前推段，暖机与空档不算） */
export function mergeBars(parts: BarSeries[], segments: Segment[]): BarSeries {
  const first = parts[0]
  if (parts.length === 1 && !segments.length) return first
  const allOhlc = parts.every(p => p.shape === 'ohlc')
  const seen = new Set<Day>()
  const rows: Array<[Day, number, number, number, number, number?] | [Day, number]> = []
  for (const p of parts) {
    for (const b of p.bars as Array<Array<number | string>>) {
      const d = b[0] as Day
      if (seen.has(d)) continue
      seen.add(d)
      if (allOhlc) rows.push(b as [Day, number, number, number, number, number?])
      else rows.push([d, (p.shape === 'ohlc' ? b[4] : b[1]) as number])
    }
  }
  rows.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
  const win = segments.filter(g => g.kind === 'research' || g.kind === 'lockbox' || g.kind === 'proxy-replay' || g.kind === 'forward')
  const from = win.length ? win.map(g => g.from).sort()[0] : null
  // 末端：没有进行中的段 → 取各段结束日的最大值；有进行中的段（to=null）但行情还没到它的起点（如研究窗口后是空档、前推尚未开始）→ 只画到已结束的段，不把空档画进去
  const openSeg = win.find(g => !g.to)
  const closedTo = win.filter(g => g.to).map(g => g.to as Day).sort().at(-1) ?? null
  const to = win.length && (!openSeg || (closedTo && !rows.some(r => r[0] >= openSeg.from))) ? closedTo : null
  const gaps = segments.filter(g => g.kind === 'gap')
  const clipped = rows.filter(r => (!from || r[0] >= from) && (!to || r[0] <= to) && !gaps.some(g => r[0] >= g.from && (!g.to || r[0] <= g.to)))
  return {
    ...first,
    seriesId: parts.map(p => p.seriesId).join('+'),
    shape: allOhlc ? 'ohlc' : 'close',
    bars: clipped as BarSeries['bars'],
    source: [...new Set(parts.map(p => p.source))].join('；'),
    frozen: parts.length === 1 ? first.frozen : undefined,
  }
}

/** 往返笔：一次买入配一次卖出（没卖出的是持有中）；调仓（adjust）不算往返。导航、统计、收益都按往返笔 */
export interface RoundTrip { open: number; close: number | null }
export function roundTrips(trades: TradeEvent[]): RoundTrip[] {
  const out: RoundTrip[] = []
  let open: number | null = null
  trades.forEach((t, i) => {
    if (t.status === 'cancelled' || t.side === 'adjust') return // 调仓（底仓比例变化）不是买卖往返，不占步进和计数
    if (t.side === 'buy') { if (open != null) out.push({ open, close: null }); open = i }
    else if (t.side === 'sell' && open != null) { out.push({ open, close: i }); open = null }
    else out.push({ open: i, close: null })
  })
  if (open != null) out.push({ open, close: null })
  return out.sort((a, b) => a.open - b.open)
}

/** 某日各副图读数：「MACD DIF 1.23、DEA 0.98」 */
export function readingsAt(overlays: Array<{ label: string; points: Array<[Day, number]> }> | undefined, day: Day): string {
  return (overlays ?? []).flatMap(o => { const p = o.points.find(q => q[0] === day); return p ? [`${o.label} ${Number(p[1].toFixed(4))}`] : [] }).join('，')
}

/** 窄屏（手机）：只在挂载时取一次，用来决定图例、小图默认折叠 */
export const isNarrowScreen = (): boolean => typeof window !== 'undefined' && !!window.matchMedia?.('(max-width: 480px)').matches

/** 月度日期 'YYYY-MM' 补成当月 1 日，供图表库使用（它只认 YYYY-MM-DD）；已是日日期原样返回 */
export const chartDay = (d: Day): Day => (d.length === 7 ? `${d}-01` : d)

/** 档位背景色的九个等级（0–8，四舍五入到 12.5%）：满配越低越暖、越高越深，中间（4）为中性；100% / 85% / 70% 落在不同等级 */
export const tierBucket = (equityShare: number): number => Math.max(0, Math.min(8, Math.round(equityShare * 8)))

/** 某日生效的档位下标（该日及之前最近一次变更）；早于首次变更为 -1。tiers 须按日期升序 */
export function tierIndexAt(tiers: Array<{ date: Day }>, day: Day): number {
  let lo = 0, hi = tiers.length - 1, ans = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (chartDay(tiers[mid].date) <= day) { ans = mid; lo = mid + 1 } else hi = mid - 1
  }
  return ans
}
