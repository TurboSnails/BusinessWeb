// 三地股市现在开没开。交易日和提前收盘日用全站共用的交易日历；时刻按交易所当地时间算，再换成访客本机时间显示。
import { addDays, isHkHalfDay, isTradingDay, localParts, MARKETS, usCloseTime, type Market } from '../../../scripts/lib/trading-calendar.mjs'

export type { Market }
export const MARKET_NAME: Record<Market, string> = { cn: 'A 股', hk: '港股', us: '美股' }

const DAY = 86_400_000

/** 某时区「日期 + HH:MM」对应的时刻 */
export function zonedTime(date: string, time: string, tz: string): Date {
  const wall = Date.parse(`${date}T${time}:00Z`)
  const seen = localParts(new Date(wall), tz)
  const offset = Date.parse(`${seen.date}T${seen.time}:00Z`) - wall
  const first = new Date(wall - offset)
  // 夏令时切换当天偏移可能不同，用算出来的时刻再校一次
  const again = localParts(first, tz)
  return new Date(first.getTime() - (Date.parse(`${again.date}T${again.time}:00Z`) - wall))
}

/** 这一天的交易时段（交易所当地日期）；休市日为空 */
export function sessionsOn(market: Market, date: string): Array<[Date, Date]> {
  if (!isTradingDay(market, date)) return []
  const at = (time: string) => zonedTime(date, time, MARKETS[market].tz)
  if (market === 'cn') return [[at('09:30'), at('11:30')], [at('13:00'), at('15:00')]]
  if (market === 'hk') return isHkHalfDay(date) ? [[at('09:30'), at('12:00')]] : [[at('09:30'), at('12:00')], [at('13:00'), at('16:00')]]
  return [[at('09:30'), at(usCloseTime(date))]]
}

const hm = (d: Date): string => `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`

export function lasting(ms: number): string {
  const min = Math.max(1, Math.round(ms / 60_000))
  if (min < 60) return `${min} 分钟`
  const h = Math.floor(min / 60)
  return min % 60 && h < 10 ? `${h} 小时 ${min % 60} 分` : `${Math.round(min / 60)} 小时`
}

/** 「今天 17:30」「明天 5:30」「周一 5:30」，按访客本机时间 */
function when(at: Date, now: Date): string {
  const days = Math.round((new Date(at).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / DAY)
  const day = days === 0 ? '今天' : days === 1 ? '明天' : days < 7 ? `周${'日一二三四五六'[at.getDay()]}` : `${at.getMonth() + 1} 月 ${at.getDate()} 日`
  return `${day} ${hm(at)}`
}

export interface MarketState {
  market: Market
  name: string
  state: 'open' | 'break' | 'closed'
  /** 两个字的状态 */
  label: string
  /** 接下来会怎样 */
  next: string
  /** 下一次开盘或收盘 */
  changesAt: Date
}

export function marketState(market: Market, now: Date): MarketState {
  const name = MARKET_NAME[market]
  const today = localParts(now, MARKETS[market].tz).date
  for (let i = 0; i < 20; i++) {
    const sessions = sessionsOn(market, addDays(today, i))
    for (let k = 0; k < sessions.length; k++) {
      const [open, close] = sessions[k]
      if (now >= close) continue
      if (now >= open) {
        const lunch = k < sessions.length - 1
        return { market, name, state: 'open', label: '开盘中', next: `${lasting(+close - +now)}后${lunch ? '午休' : '收盘'}`, changesAt: close }
      }
      if (k > 0) return { market, name, state: 'break', label: '午休', next: `${lasting(+open - +now)}后接着开`, changesAt: open }
      const soon = +open - +now < 10 * 3_600_000
      return { market, name, state: 'closed', label: '没开盘', next: soon ? `${lasting(+open - +now)}后开盘` : `${when(open, now)} 开盘`, changesAt: open }
    }
  }
  return { market, name, state: 'closed', label: '休市', next: '开盘时间待定', changesAt: new Date(+now + DAY) }
}

export const allMarkets = (now: Date): MarketState[] => (['cn', 'hk', 'us'] as const).map(m => marketState(m, now))

/** 顶栏那一句：有开盘的先说开盘的，都没开就说最近要开的 */
export function headline(now: Date): { text: string; open: boolean } {
  const states = allMarkets(now)
  const open = states.filter(s => s.state === 'open')
  if (open.length) return { text: `${open.map(s => s.name).join('、')}开盘中`, open: true }
  const next = [...states].sort((a, b) => +a.changesAt - +b.changesAt)[0]
  return { text: `${next.name} ${next.next}`, open: false }
}

/** 访客本机这一天里，各市场开盘的时段（占全天的百分比），给日轨画条 */
export function dayBands(market: Market, now: Date): Array<{ from: number; to: number; label: string }> {
  const start = new Date(now).setHours(0, 0, 0, 0)
  const end = new Date(start).setHours(24, 0, 0, 0)
  const base = localParts(new Date(start), MARKETS[market].tz).date
  const out: Array<{ from: number; to: number; label: string }> = []
  for (let i = -1; i <= 1; i++) for (const [open, close] of sessionsOn(market, addDays(base, i))) {
    const a = Math.max(+open, start), b = Math.min(+close, end)
    if (b > a) out.push({ from: (a - start) / (end - start) * 100, to: (b - start) / (end - start) * 100, label: `${hm(open)}–${hm(close)}` })
  }
  return out
}
