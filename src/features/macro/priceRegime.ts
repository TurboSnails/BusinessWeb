// 按价格规则划分的牛熊段（只描述，不预测）。
// 规则：Lunde & Timmermann (2004, JBES) 的 20% 规则——上行段从低点起算，收盘较本段最高点回落 20% 即记为转入下行段（高点为转折点）；
// 下行段收盘较本段最低点上涨 20% 即记为转入上行段（低点为转折点）。用完整周收盘，不用日内高低点。
// 这类规则只能事后确认：转折点要等价格走出 20% 才被认出来（Kole & van Dijk 2013），页面须写明这一点。

export type Close = { date: string; close: number }
export type Regime = 'up' | 'down'
/** 转折点：date 为价格极值所在周，confirmedAt 为规则第一次能认出它的那一周（价格走出 20%） */
export interface RegimeTurn { date: string; close: number; kind: 'peak' | 'trough'; confirmedAt: string }
export interface PriceRegime {
  regime: Regime
  /** 本段起点（上行段为低点，下行段为高点） */
  start: RegimeTurn
  /** 本段内的极值：上行段为最高收盘，下行段为最低收盘 */
  extreme: { date: string; close: number }
  last: { date: string; close: number }
  /** 自起点以来的涨跌幅（%） */
  sinceStart: number
  /** 距本段极值（%）：上行段为距最高点的回撤（≤0），下行段为距最低点的反弹（≥0） */
  fromExtreme: number
  /** 规则上转段的价位：上行段收盘跌破它即转下行；下行段收盘高于它即转上行 */
  flipLevel: number
  /** 已确认的历史转折点（不含尚未确认的最新极值） */
  turns: RegimeTurn[]
  /** 本段已持续的周数（自起点） */
  weeks: number
}

const pct = (a: number, b: number) => (a / b - 1) * 100

/**
 * threshold 默认 0.2。序列开头方向未定时：先涨 20% 记为上行（起点为此前最低点），先跌 20% 记为下行（起点为此前最高点）。
 * 返回 null：点数不足或整个序列还没走出过一次 20% 的波动。
 */
export function priceRegime(points: Close[], threshold = 0.2): PriceRegime | null {
  const pts = points.filter(p => Number.isFinite(p.close) && p.close > 0)
  if (pts.length < 2) return null
  let regime: Regime | null = null
  let hi = 0, lo = 0 // 下标
  let startIdx = 0
  const turns: RegimeTurn[] = []
  for (let i = 1; i < pts.length; i++) {
    const c = pts[i].close
    if (regime === null) {
      if (c > pts[hi].close) hi = i
      if (c < pts[lo].close) lo = i
      if (c >= pts[lo].close * (1 + threshold)) { regime = 'up'; startIdx = lo; turns.push({ date: pts[lo].date, close: pts[lo].close, kind: 'trough', confirmedAt: pts[i].date }); hi = i }
      else if (c <= pts[hi].close * (1 - threshold)) { regime = 'down'; startIdx = hi; turns.push({ date: pts[hi].date, close: pts[hi].close, kind: 'peak', confirmedAt: pts[i].date }); lo = i }
      continue
    }
    if (regime === 'up') {
      if (c > pts[hi].close) hi = i
      else if (c <= pts[hi].close * (1 - threshold)) { regime = 'down'; startIdx = hi; turns.push({ date: pts[hi].date, close: pts[hi].close, kind: 'peak', confirmedAt: pts[i].date }); lo = i }
    } else {
      if (c < pts[lo].close) lo = i
      else if (c >= pts[lo].close * (1 + threshold)) { regime = 'up'; startIdx = lo; turns.push({ date: pts[lo].date, close: pts[lo].close, kind: 'trough', confirmedAt: pts[i].date }); hi = i }
    }
  }
  if (regime === null) return null
  const last = pts[pts.length - 1]
  const start = turns[turns.length - 1]
  const ext = regime === 'up' ? pts[hi] : pts[lo]
  return {
    regime,
    start,
    extreme: { date: ext.date, close: ext.close },
    last: { date: last.date, close: last.close },
    sinceStart: pct(last.close, start.close),
    fromExtreme: pct(last.close, ext.close),
    flipLevel: regime === 'up' ? ext.close * (1 - threshold) : ext.close * (1 + threshold),
    turns,
    weeks: pts.length - 1 - startIdx,
  }
}
