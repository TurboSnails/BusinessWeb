import type { Quote } from './types'

const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const preciseDollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 4 })
const beijing = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Shanghai', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})

export const usd = (value: number) => dollars.format(value)
export const preciseUsd = (value: number) => preciseDollars.format(value)

export function priceRange(quotes: readonly Quote[]) {
  if (!quotes.length) return '暂无公开报价'
  const values = quotes.map(quote => quote.value)
  const low = usd(Math.min(...values)), high = usd(Math.max(...values))
  return low === high ? low : `${low}–${high}`
}

export function beijingTime(stamp: string, now = Date.now()) {
  const date = new Date(stamp)
  if (!Number.isFinite(date.getTime())) return stamp
  const fields = Object.fromEntries(beijing.formatToParts(date).map(part => [part.type, part.value]))
  const day = `${Number(fields.month)} 月 ${Number(fields.day)} 日`
  if (/^\d{4}-\d{2}-\d{2}$/.test(stamp)) return day
  const hours = Math.floor(Math.max(0, now - date.getTime()) / 3_600_000)
  const age = hours ? `${hours} 小时前` : '不到 1 小时前'
  return `${day} ${fields.hour}:${fields.minute}（${age}）`
}

export const safeSourceUrl = (url?: string | null) => url && /^https?:\/\//i.test(url) ? url : undefined
