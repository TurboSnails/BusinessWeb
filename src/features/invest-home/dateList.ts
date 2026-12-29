// 「接下来几件事」：把散在各页的日子排成一张小表，哪天看什么、买什么。只排日子，不判断信号、不改比例。
import { addDays } from '../../../scripts/lib/trading-calendar.mjs'
import { sharesReadyDay, domesticAmounts, CBOND_LOT, FALLBACK, PREMIUM_LINE, fallbackOpen } from '../investment-plan/ownerPlanDomestic'
import { DOMESTIC_TABLE, PURCHASES, type Purchase } from '../investment-plan/domesticProgress'
import { beijingDate, nextDomesticWindow } from '../cbond-guide/model'
import { tierReadyDay } from '../combined-strategy/freshness'
import { TIER_EQUITY_SHARE } from '../combined-strategy/labels'
import { monthDay } from '../../utils/monthDay'
import { daysUntil } from '../investment-plan/ownerValuation'
import type { MonthEnd } from '../invest-desk/decisionMonthEnd'
import { startDay, type Report } from './ownerModel'

/** date 为 null：没有定日子，等条件到了再说。kind：start 可以开始买；change 股票比例可能要变（加粗显示） */
export type NextDate = { date: string | null; when: string; what: string; to: string; kind?: 'start' | 'change' }

/** 再远的先不列，免得把一张小表撑长 */
const HORIZON_DAYS = 35

export function nextDates({ now, officialMonth, monthEnd, bought, capital, premiumReady, report }: {
  now: Date
  /** 下一次（或正在等的）定档是哪个月的，如 2026-12 */
  officialMonth: string | null
  monthEnd: MonthEnd | null
  bought: readonly Purchase[]; capital: number | null
  /** 标普基金已经不贵：另有提醒，这里不再说「等变便宜」 */
  premiumReady: boolean
  /** 模拟组合里最近一份还没出的财报 */
  report: Report | null
}): NextDate[] {
  const today = beijingDate(now)
  const rows: NextDate[] = []
  const start = startDay(bought, now)
  if (start) rows.push({
    kind: 'start', date: start.day, when: start.day === today ? '今天' : monthDay(start.day), what: `可以先买${start.left.map(id => PURCHASES[id]).join('和')}`, to: DOMESTIC_TABLE,
  })

  if (officialMonth) {
    const { iso, text } = tierReadyDay(officialMonth)
    const pct = (tier: keyof typeof TIER_EQUITY_SHARE) => Math.round(TIER_EQUITY_SHARE[tier] * 100) + '%'
    const move = monthEnd?.status === 'change'
      ? `，${monthEnd.likely ? '很可能' : '可能'}从 ${pct(monthEnd.from)} ${monthEnd.direction === 'down' ? '降' : '升'}到 ${pct(monthEnd.to)}` : '变没变'
    rows.push({ kind: monthEnd?.status === 'change' ? 'change' : undefined, date: iso, when: text, what: `看股票比例${move}`, to: '/invest/strategy' })
    if (bought.includes('refill')) {
      const day = sharesReadyDay(lastDay(officialMonth))
      rows.push({ date: day, when: monthDay(day), what: '看按月那份标普要不要调', to: DOMESTIC_TABLE })
    }
  }

  const window = nextDomesticWindow(now)
  const mine = bought.includes('cbond')
  const affordable = !capital || domesticAmounts(1, capital).cbondEach >= CBOND_LOT
  if (window && (mine || affordable)) {
    const open = window.start <= today
    rows.push({
      date: open ? today : window.start,
      when: window.end === today ? '今天收盘前' : `${open ? '今天' : monthDay(window.start)}到 ${span(window.start, window.end, open)}`,
      what: mine ? '可转债换名单：不在新名单里的卖掉，换成新的' : `想买可转债，${window.end === today ? '今天是最后一天，' : '就在这几天'}按新名单买`,
      to: mine ? '/invest/cbond-double-low-guide' : DOMESTIC_TABLE,
    })
  }

  if (report) rows.push({
    date: report.date, when: `${monthDay(report.date)}${report.estimate ? '前后' : ''}`, what: `${report.name}出财报（模拟组合里有它）`, to: '/invest/my-plan#ip-owner-books-title',
  })

  const waiting = !premiumReady && !(bought.includes('hold') && bought.includes('refill'))
  const holdBought = bought.includes('hold')
  if (waiting && !holdBought) {
    const lastDayToWait = addDays(FALLBACK.from, -1)
    rows.push({ date: lastDayToWait, when: monthDay(lastDayToWait), what: `标普 500 基金还没降到 ${PREMIUM_LINE * 100}% 以内，就改用后备办法`, to: DOMESTIC_TABLE })
  }
  const listed = rows.filter(r => r.date! >= today && daysUntil(r.date!, today) <= HORIZON_DAYS).sort((a, b) => a.date!.localeCompare(b.date!))
  if (waiting && fallbackOpen(today, holdBought)) listed.push({
    date: null, when: '每月一次', what: `标普 500 基金贵 ${FALLBACK.line * 100}% 以内，就买长期那份的 ${FALLBACK.parts} 分之一`, to: DOMESTIC_TABLE,
  })
  if (waiting) listed.push({
    date: null, when: '等它变便宜', what: `标普 500 基金的溢价降到 ${PREMIUM_LINE * 100}% 以内再买，到了这里会提醒`, to: DOMESTIC_TABLE,
  })
  return listed
}

const lastDay = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10)
/** 同一个月只写「6 日」，跨月写全 */
const span = (start: string, end: string, open: boolean) => !open && start.slice(0, 7) === end.slice(0, 7) ? `${Number(end.slice(8))} 日` : monthDay(end)
