import { relativeTime } from '../../us-data-center/feeds'
import { formatSignedPct, moneyPlain } from './model'

const beijing = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})

export const usd = (value: number): string => `$${moneyPlain(value)}`

export const changeText = (pct: number | null): string => (pct === null ? '—' : formatSignedPct(pct))

/** 北京时间 + 相对「x 天前」 */
export function beijingFetched(iso: string, now = Date.now()): string {
  const date = new Date(iso)
  if (!Number.isFinite(date.getTime())) return '时间待核对'
  return `${beijing.format(date)}（北京时间，${relativeTime(iso, now)}）`
}

export const idx = (v: number): string => (v >= 1000 ? `${(v / 1000).toFixed(v >= 1e4 ? 0 : 1)}k` : v >= 10 ? v.toFixed(0) : v.toFixed(1))
