const BEIJING = 'Asia/Shanghai'

export function beijingParts(iso: string): { day: string; monthDay: string; time: string; dateTime: string } {
  const date = new Date(iso)
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: BEIJING, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)
  const monthDay = new Intl.DateTimeFormat('en-CA', { timeZone: BEIJING, month: '2-digit', day: '2-digit' }).format(date)
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: BEIJING, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(date)
  return { day, monthDay, time, dateTime: `${monthDay} ${time}` }
}

export function dayHeading(day: string): string {
  const weekday = new Intl.DateTimeFormat('zh-CN', {
    timeZone: BEIJING, weekday: 'short',
  }).format(new Date(`${day}T00:00:00+08:00`))
  return `${Number(day.slice(5, 7))} 月 ${Number(day.slice(8, 10))} 日 ${weekday}`
}

export function previousDay(day: string): string {
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() - 1)
  return date.toISOString().slice(0, 10)
}

export function shortDay(day: string): string {
  return `${Number(day.slice(5, 7))} 月 ${Number(day.slice(8, 10))} 日`
}
