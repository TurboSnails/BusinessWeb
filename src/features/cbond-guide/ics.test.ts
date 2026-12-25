import { expect, it } from 'vitest'
import { calendarEvents, guideCalendar } from './ics'

it('导出未来 12 组北京时间事件，跨年应用共享休市日历', () => {
  const now = new Date('2026-12-07T08:45:00Z')
  expect(calendarEvents(now)).toHaveLength(12)
  const result = guideCalendar(now)
  expect(result.match(/BEGIN:VEVENT/g)).toHaveLength(24)
  expect(result).toContain('DTSTART:20261231T090000Z\r\nSUMMARY:转债名单今天收盘后更新')
  expect(result).toContain('DTSTART:20270104T013000Z\r\nSUMMARY:转债开始换仓，最晚第 3 个交易日收盘前换完')
  expect(calendarEvents(new Date('2028-01-01T08:45:00Z'))).toEqual([])
})
