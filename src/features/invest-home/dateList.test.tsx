import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { expect, it } from 'vitest'
import type { MonthEnd } from '../invest-desk/decisionMonthEnd'
import { longHoldProgress } from '../investment-plan/ownerPlanDomestic'
import { NextDates } from './NextDates'
import { nextDates } from './dateList'

const change: MonthEnd = { status: 'change', direction: 'down', from: 'lean-offense', to: 'neutral', asOf: '2026-12-24', remaining: 4, condition: '', likely: true }
const report = { code: 'TSM', name: '台积电', date: '2027-01-14', days: 19, estimate: false }
const base = { officialMonth: '2026-12', monthEnd: change, bought: [], capital: null, premiumReady: false, refillReady: true, bondSimulation: true, report } as const
const at = (time: string, over: Partial<Parameters<typeof nextDates>[0]> = {}) => nextDates({ ...base, now: new Date(time), ...over })
const lines = (...args: Parameters<typeof at>) => at(...args).map(r => `${r.when}｜${r.what}`)

it('什么都没买：按日子先后排，没有定日子的放最后', () => {
  expect(lines('2026-12-26T10:00:00+08:00')).toEqual([
    '12 月 28 日｜可以先买货币基金和红利低波',
    '1 月 2 日中午｜看股票比例，很可能从 85% 降到 70%',
    '1 月 4 日到 6 日｜模拟核对可转债估值和新名单',
    '1 月 14 日｜台积电出财报（模拟组合里有它）',
    '等它变便宜｜标普 500 基金的溢价降到 3% 以内再买长期那份，到了这里会提醒',
  ])
})

it('当天能做的写「今天」；最后一天说清楚；过了的日子不再列', () => {
  expect(lines('2026-12-28T10:00:00+08:00')[0]).toBe('今天｜可以先买货币基金和红利低波')
  expect(lines('2026-12-28T15:30:00+08:00')[0]).toBe('12 月 29 日｜可以先买货币基金和红利低波')
  expect(lines('2027-01-05T10:00:00+08:00', { bought: ['cash', 'lowvol'] })[0]).toBe('今天到 1 月 6 日｜模拟核对可转债估值和新名单')
  expect(lines('2027-01-06T10:00:00+08:00', { bought: ['cash', 'lowvol'] })[0]).toBe('今天收盘前｜模拟核对可转债估值和新名单')
  expect(lines('2027-01-03T10:00:00+08:00').join()).not.toContain('看股票比例')
})

it('买过的换成该做的事；钱不够一手的不提可转债；标普已经不贵时另有提醒', () => {
  const mine = lines('2026-12-28T10:00:00+08:00', { bought: ['cash', 'lowvol', 'cbond', 'hold', 'refill'] })
  expect(mine).toContain('1 月 4 日到 6 日｜核对已有可转债的持仓公告')
  expect(mine).toContain('1 月 5 日｜核对按月那份标普的新模拟配置')
  expect(mine.join()).not.toMatch(/先买|变便宜/)
  expect(lines('2026-12-28T10:00:00+08:00', { capital: 100_000 }).join()).not.toContain('可转债')
  expect(lines('2026-12-28T10:00:00+08:00', { premiumReady: true }).join()).not.toContain('变便宜')
})

it('缺少可用的前推证据时，只保留已有可转债的风险复核和独立的长期标普事项', () => {
  const blocked = { refillReady: false, bondSimulation: false }
  const mine = lines('2026-12-28T10:00:00+08:00', { ...blocked, bought: ['cbond', 'refill'] }).join()
  expect(mine).toContain('核对已有可转债的持仓公告')
  expect(mine).toContain('再买长期那份')
  expect(mine).not.toMatch(/新名单|新模拟配置/)
  expect(lines('2026-12-28T10:00:00+08:00', blocked).join()).not.toContain('可转债')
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
  expect(lines('2027-04-02T10:00:00+08:00', late)).toContain('每月一次｜等本月新报价。标普 500 基金贵 5% 以内，先复核后备办法的停用条件，再核对长期那份的 6 分之一')
  expect(lines('2027-04-02T10:00:00+08:00', { ...late, bought: ['hold'] }).join()).not.toContain('6 分之一')
  expect(lines('2026-12-28T10:00:00+08:00').join()).not.toContain('后备')
})

it('暂停组合配置时停掉买入日程，仍保留已有转债公告与财报日期', () => {
  expect(lines('2026-12-28T10:00:00+08:00', { planReady: false, bought: ['cbond', 'refill'] })).toEqual([
    '1 月 4 日到 6 日｜核对已有可转债的持仓公告',
    '1 月 14 日｜台积电出财报（模拟组合里有它）',
  ])
})

it('本月已分批买入或记录待核对时省略长期标普日程，次月只核对剩余份额', () => {
  const capital = 1_000_000
  const installments = [{ month: '2027-04', capital }]
  const plans = (day: string, total: number, paid: typeof installments | null) =>
    lines(day + 'T10:00:00+08:00', { holdProgress: longHoldProgress(day, false, total, paid) }).filter(line => line.includes('标普'))
  expect(plans('2027-04-02', capital, installments)).toEqual([])
  expect(plans('2027-05-12', capital * 2, installments)).toEqual([])
  expect(plans('2027-05-12', capital, null)).toEqual([])
  expect(plans('2027-05-12', capital, installments)).toEqual([
    '每月一次｜等本月新报价。标普 500 基金贵 5% 以内，先复核后备办法的停用条件，再核对本月的一份。长期还剩 5 份',
    '等它变便宜｜等本月新报价。标普 500 基金的溢价降到 3% 以内再核对长期余下的 5 份，到了这里会提醒',
  ])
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
