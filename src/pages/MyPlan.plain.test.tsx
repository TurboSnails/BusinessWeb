// 「我的持仓」首屏的大白话结论：有报价才下结论，没报价或读取失败时不出现。
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ownerMarks } from '../features/investment-plan/ownerMarks'
import { OWNER_ENTRY } from '../features/investment-plan/ownerPortfolio'
import MyPlan from './MyPlan'

const quote = vi.hoisted(() => ({ marks: undefined as unknown }))
vi.mock('../features/investment-plan/components/useOwnerMarks', () => ({ useOwnerMarks: () => quote.marks }))

const renderPage = () => render(<MemoryRouter initialEntries={['/invest/my-plan']}><MyPlan /></MemoryRouter>)
beforeEach(() => { vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline')))) })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('MyPlan 大白话结论', () => {
  it('有报价：说赚亏多少、和纳指基金比怎样、不用做事', () => {
    const day = new Date(Date.parse(OWNER_ENTRY.asOf.slice(0, 10)) + 86_400_000).toISOString().slice(0, 10)
    const prices = Object.fromEntries(Object.entries(OWNER_ENTRY.prices).map(([code, price]) => [code, ['QQQ', 'SPY'].includes(code) ? price : price * 1.1]))
    quote.marks = ownerMarks(OWNER_ENTRY, {}, { asOf: day + ' 15:00:00', prices, previousClose: OWNER_ENTRY.prices })
    renderPage()
    const card = screen.getByTestId('mp-plain')
    expect(card.textContent).toMatch(/模拟组合到现在赚了 \d+\.\d\d%，比只买纳指基金（QQQ）多 \d+\.\d\d 个百分点/)
    expect(card.textContent).toContain('不用做任何事')
    expect(document.querySelector('#ip-holdings-summary > details:not([open]) > summary')!.textContent).toContain('当天帮忙最多的是')
  })

  it.each([['还没有报价', ownerMarks(OWNER_ENTRY, {}, null)], ['报价读取失败', undefined]])('%s：不下结论', (_, marks) => {
    quote.marks = marks
    renderPage()
    expect(screen.queryByTestId('mp-plain')).toBeNull()
  })
})
