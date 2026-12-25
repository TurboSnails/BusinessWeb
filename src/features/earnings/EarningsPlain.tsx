import React from 'react'
import { Link } from 'react-router-dom'
import PlainCard, { type PlainRow } from '../../components/PlainCard'
import { venueOf } from '../candidates/markets'
import { OWNER_LINES } from '../investment-plan/ownerPortfolio'
import { nearCheap, useReviewedGates } from '../research/reviewedGates'
import { weekDays, type EarningsCalendar, type EarningsItem, type EarningsMarket } from './model'
import { exchangeDay, exchangeDays, hasReported, nextCompanyEvent } from './nextCompanyEvent'

const dayCn = (d: string): string => `${Number(d.slice(5, 7))} 月 ${Number(d.slice(8, 10))} 日`
const byDate = (a: EarningsItem, b: EarningsItem): number => a.date.localeCompare(b.date)

/** 同日公布的公司合在一起，日期未确认时单独提醒。 */
function firstOf(events: EarningsItem[]): string | null {
  const sorted = [...events].sort(byDate)
  const first = sorted[0]
  if (!first) return null
  const sameDay = sorted.filter(e => e.date === first.date)
  const names = [...new Set(sameDay.map(e => e.name.replace(/-[A-Z]$/, '')))] // 「星座品牌-A」这种股份类别尾巴不念出来，也免得拆成两行
  const namesText = names.join('、')
  const shown = names.length > 3 || (names.length > 1 && namesText.length > 22) ? `${names[0]}等 ${names.length} 家` : namesText
  return `${shown}，${sameDay.every(e => e.confirmed) ? '' : '日期待确认，预计 '}${dayCn(first.date)}公布`
}

/** 结论：这周还有没有财报要发，不受下面筛选影响。周末看的是下一周 */
function headline(data: EarningsCalendar, now: Date): string {
  const today = exchangeDay('us', now)
  const local = exchangeDays(now)
  const days = weekDays(today, 0)
  const week = [0, 6].includes(new Date(`${today}T00:00:00Z`).getUTCDay()) ? '下周' : '本周'
  const ahead = data.items.filter(i => !hasReported(i) && i.date >= local[venueOf(i.market)])
  const inWeek = ahead.filter(i => days.includes(i.date))
  if (inWeek.length) return `${week}有 ${inWeek.length} 家要发财报。最早的是${firstOf(inWeek)}。`
  const none = `本站收录的公司中，${week}已没有待公布的财报。`
  const later = firstOf(ahead.filter(i => i.date > days[4]))
  return later ? `${none}接下来是${later}。` : `${none}后面的日期还没排出来。`
}

export default function EarningsPlain({ data, now, reportedCount }: { data: EarningsCalendar; now: Date; reportedCount: number }): JSX.Element {
  const gates = useReviewedGates()
  const holding = firstOf(OWNER_LINES.flatMap(l => nextCompanyEvent(data, 'us', l.code, now) ?? []))
  const cheap = firstOf(nearCheap(gates ?? [], { limit: Infinity }).flatMap(r => nextCompanyEvent(data, r.market as EarningsMarket, r.code, now) ?? []))
  const rows: PlainRow[] = [
    ...(holding ? [{ id: 'holding', label: '本站模拟持仓中，最早公布的是', word: holding, tone: 'mid' as const }] : []),
    ...(cheap ? [{ id: 'cheap', label: '便宜价附近最早发', word: cheap, tone: 'mid' as const }] : []),
    { id: 'reported', label: '近两周已经公布', word: `${reportedCount} 家`, tone: 'mid' },
  ]
  return (
    <PlainCard testId="earnings-plain" title={headline(data, now)}
      action="发财报前后，股价可能大涨大跌。不要赌结果。等结果出来再看公司页。"
      rows={rows}
      note={holding ? <Link to="/invest/daily">看每日决策</Link> : undefined} />
  )
}
