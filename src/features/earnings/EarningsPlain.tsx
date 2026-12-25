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

/** 同一天的几家并在一起：「甲、乙，1 月 6 日」 */
function firstOf(events: EarningsItem[]): string | null {
  const sorted = [...events].sort(byDate)
  const first = sorted[0]
  if (!first) return null
  const names = [...new Set(sorted.filter(e => e.date === first.date).map(e => e.name))]
  const shown = names.slice(0, 3).join('、') + (names.length > 3 ? ` 等 ${names.length} 家` : '')
  return `${shown}，${dayCn(first.date)}${first.confirmed ? '' : '（日期还没确认）'}`
}

/** 结论：这周还有没有财报要发，不受下面筛选影响。周末看的是下一周 */
function headline(data: EarningsCalendar, now: Date): string {
  const today = exchangeDay('us', now)
  const local = exchangeDays(now)
  const days = weekDays(today, 0)
  const week = [0, 6].includes(new Date(`${today}T00:00:00Z`).getUTCDay()) ? '下周' : '这周'
  const ahead = data.items.filter(i => !hasReported(i) && i.date >= local[venueOf(i.market)])
  const inWeek = ahead.filter(i => days.includes(i.date)).sort(byDate)
  if (inWeek.length) return `${week}有 ${inWeek.length} 家要发财报，最早是 ${dayCn(inWeek[0].date)}的${inWeek[0].name}`
  const none = data.items.some(i => days.includes(i.date)) ? `${week}剩下几天没有公司要发财报` : `${week}没有公司发财报`
  const later = ahead.filter(i => i.date > days[4]).sort(byDate)[0]
  return later ? `${none}，最近一批在 ${dayCn(later.date)}` : `${none}，后面的日期还没排出来`
}

export default function EarningsPlain({ data, now, reportedCount }: { data: EarningsCalendar; now: Date; reportedCount: number }): JSX.Element {
  const gates = useReviewedGates()
  const holding = firstOf(OWNER_LINES.flatMap(l => nextCompanyEvent(data, 'us', l.code, now) ?? []))
  const cheap = firstOf(nearCheap(gates ?? [], { limit: Infinity }).flatMap(r => nextCompanyEvent(data, r.market as EarningsMarket, r.code, now) ?? []))
  const rows: PlainRow[] = [
    ...(holding ? [{ id: 'holding', label: '模拟持仓最早发', word: holding, tone: 'mid' as const }] : []),
    ...(cheap ? [{ id: 'cheap', label: '便宜价附近最早发', word: cheap, tone: 'mid' as const }] : []),
    { id: 'reported', label: '近两周已经公布', word: `${reportedCount} 家`, tone: 'mid' },
  ]
  return (
    <PlainCard testId="earnings-plain" title={headline(data, now)}
      action="发财报前后股价容易大跳，不要赌结果，等结果出来再看公司页。"
      rows={rows}
      note={holding ? <Link to="/invest/daily">看每日决策</Link> : undefined} />
  )
}
