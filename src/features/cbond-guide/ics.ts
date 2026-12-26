import { CBOND_SWITCH_DAYS } from '../investment-plan/ownerPlan'
import { beijingDate, beijingTime, monthSchedule } from './model'

export function calendarEvents(now: Date) {
  const month = new Date(`${beijingDate(now).slice(0, 7)}-01T00:00:00Z`)
  // The prior month's execution can still be upcoming during a New Year break.
  month.setUTCMonth(month.getUTCMonth() - 1)
  const pairs = []
  for (let i = 0; i < 14 && pairs.length < 12; i += 1) {
    const pair = monthSchedule(month.toISOString().slice(0, 7))
    if (pair && beijingTime(pair.execDate, '09:30') >= now.getTime()) pairs.push(pair)
    month.setUTCMonth(month.getUTCMonth() + 1)
  }
  return pairs
}

const icsInstant = (time: number): string => new Date(time).toISOString().replace(/[-:]|\.\d{3}/g, '')

export function guideCalendar(now: Date): string {
  const stamp = icsInstant(now.getTime())
  const events = calendarEvents(now).flatMap(({ rankDate, execDate }) => [
    { date: rankDate, time: '17:00', label: '转债名单今天收盘后更新' },
    { date: execDate, time: '09:30', label: `转债开始换仓，最晚第 ${CBOND_SWITCH_DAYS} 个交易日收盘前换完` },
  ]).flatMap(({ date, time, label }) => [
    'BEGIN:VEVENT', `UID:cbond-guide-${date}-${time.replace(':', '')}@u1s1.biz`,
    `DTSTAMP:${stamp}`, `DTSTART:${icsInstant(beijingTime(date, time))}`, `SUMMARY:${label}`, 'END:VEVENT',
  ])
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//BusinessWeb//Cbond Guide//ZH', ...events, 'END:VCALENDAR', ''].join('\r\n')
}

export function downloadCalendar(now: Date): void {
  const url = URL.createObjectURL(new Blob([guideCalendar(now)], { type: 'text/calendar;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'cbond-double-low.ics'
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
