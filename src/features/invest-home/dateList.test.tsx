import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { expect, it } from 'vitest'
import type { MonthEnd } from '../invest-desk/decisionMonthEnd'
import { NextDates } from './NextDates'
import { nextDates } from './dateList'

const change: MonthEnd = { status: 'change', direction: 'down', from: 'lean-offense', to: 'neutral', asOf: '2026-12-24', remaining: 4, condition: '', likely: true }
const report = { code: 'TSM', name: '台积电', date: '2027-01-14', days: 19, estimate: false }
const base = { officialMonth: '2026-12', monthEnd: change, bought: [], capital: null, premiumReady: false, report } as const
const at = (time: string, over: Partial<Parameters<typeof nextDates>[0]> = {}) => nextDates({ ...base, now: new Date(time), ...over })
const lines = (...args: Parameters<typeof at>) => at(...args).map(r => `${r.when}｜${r.what}`)

it('什么都没买：按日子先后排，没有定日子的放最后', () => {
  expect(lines('2026-12-26T10:00:00+08:00')).toEqual([
    '12 月 28 日｜可以先买货币基金和红利低波',
    '1 月 2 日中午｜看股票比例，很可能从 85% 降到 70%',
    '1 月 4 日到 6 日｜想买可转债，就在这几天按新名单买',
    '1 月 14 日｜台积电出财报（模拟组合里有它）',
    '等它变便宜｜标普 500 基金的溢价降到 3% 以内再买，到了这里会提醒',
  ])
})

it('当天能做的写「今天」；最后一天说清楚；过了的日子不再列', () => {
  expect(lines('2026-12-28T10:00:00+08:00')[0]).toBe('今天｜可以先买货币基金和红利低波')
  expect(lines('2026-12-28T15:30:00+08:00')[0]).toBe('12 月 29 日｜可以先买货币基金和红利低波')
  expect(lines('2027-01-05T10:00:00+08:00', { bought: ['cash', 'lowvol'] })[0]).toBe('今天到 1 月 6 日｜想买可转债，就在这几天按新名单买')
  expect(lines('2027-01-06T10:00:00+08:00', { bought: ['cash', 'lowvol'] })[0]).toBe('今天收盘前｜想买可转债，今天是最后一天，按新名单买')
  expect(lines('2027-01-03T10:00:00+08:00').join()).not.toContain('看股票比例')
})

it('买过的换成该做的事；钱不够一手的不提可转债；标普已经不贵时另有提醒', () => {
  const mine = lines('2026-12-28T10:00:00+08:00', { bought: ['cash', 'lowvol', 'cbond', 'hold', 'refill'] })
  expect(mine).toContain('1 月 4 日到 6 日｜可转债换名单：不在新名单里的卖掉，换成新的')
  expect(mine).toContain('1 月 5 日｜看按月那份标普要不要调')
  expect(mine.join()).not.toMatch(/先买|变便宜/)
  expect(lines('2026-12-28T10:00:00+08:00', { capital: 100_000 }).join()).not.toContain('可转债')
  expect(lines('2026-12-28T10:00:00+08:00', { premiumReady: true }).join()).not.toContain('变便宜')
})

it('没有换档迹象就问变没变；太远的财报先不列；日期没定死写「前后」', () => {
  const quiet = lines('2026-12-28T10:00:00+08:00', { monthEnd: null, report: { ...report, date: '2027-02-10', estimate: true } })
  expect(quiet).toContain('1 月 2 日中午｜看股票比例变没变')
  expect(quiet.join()).not.toContain('台积电')
  expect(lines('2026-12-28T10:00:00+08:00', { report: { ...report, estimate: true } })).toContain('1 月 14 日前后｜台积电出财报（模拟组合里有它）')
  expect(lines('2026-12-28T10:00:00+08:00', { officialMonth: null }).join()).not.toContain('股票比例')
})

it('标普一直等不到：3 月底那天列出来，4 月起改成每月一次；长期那份买齐了就不提', () => {
  const late = { officialMonth: null, monthEnd: null, report: null }
  expect(lines('2027-03-10T10:00:00+08:00', late)).toContain('3 月 31 日｜标普 500 基金还没降到 3% 以内，就改用后备办法')
  expect(lines('2027-04-02T10:00:00+08:00', late)).toContain('每月一次｜标普 500 基金贵 5% 以内，就买长期那份的 6 分之一')
  expect(lines('2027-04-02T10:00:00+08:00', { ...late, bought: ['hold'] }).join()).not.toContain('6 分之一')
  expect(lines('2026-12-28T10:00:00+08:00').join()).not.toContain('后备')
})

it('最上面已经在说今天买什么，列表里不重复；还在核对时先占位置', () => {
  const dates = at('2026-12-28T10:00:00+08:00')
  const show = (starting: boolean, list: typeof dates | null = dates) => render(<MemoryRouter><NextDates dates={list} starting={starting}/></MemoryRouter>)
  const { unmount } = show(true)
  expect(screen.queryByText('今天')).toBeNull()
  expect(screen.getAllByRole('listitem')).toHaveLength(dates.length - 1)
  unmount()
  const again = show(false)
  expect(screen.getByText('今天').closest('a')?.getAttribute('href')).toBe('/invest/my-rules#ip-owner-plan-domestic-title')
  again.unmount()
  show(false, null)
  expect(screen.getByLabelText('接下来几件事').className).toContain('hold-height')
})
