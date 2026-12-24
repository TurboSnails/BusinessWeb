import React from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DOMESTIC_CAPITAL, DOMESTIC_TIERS, domesticAmounts, parseCapital, spPremiums } from '../ownerPlanDomestic'
import { OwnerPlanDomestic } from './OwnerPlanDomestic'
import { OwnerPlanCard } from './OwnerPlanCard'
import { MemoryRouter } from 'react-router-dom'

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-24T08:00:00+08:00')) })
afterEach(() => { cleanup(); localStorage.clear(); vi.useRealTimers() })

const fund = (code: string, close: number | null, iopv: number, tracks = '标普 500', kind = 'etf') => ({ code, name: `基金${code}`, kind, tracks, latest: { date: '2026-12-21', close, iopv } })
const file = (close: number) => ({ funds: [fund('513500', 2.553, 2.3156), fund('159655', close, 1.7829), fund('513100', 1, 1, '纳斯达克 100'), fund('050025', 1, 1, '标普 500', 'otc'), fund('159612', null, 1.8)] })
const fetcher = (body: unknown) => (async () => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })) as unknown as typeof fetch
const readings = (eq: number, tone = 'good') => ({
  signals: [{ id: 'rule-refill', tone }],
  refill: { m: '2026-11', P: 0, D: 0, F: 0, T: 0, S: 0, next: { t: '2026-12', refill: 0, R2: { eq, mf: 0.15, cash: 0.85 - eq } } },
}) as unknown as React.ComponentProps<typeof OwnerPlanDomestic>['readings']

describe('100 万、只在境内买', () => {
  it('每个档位买齐后合计都是 100 万；开始那天的三笔也合计 100 万', () => {
    for (const t of DOMESTIC_TIERS) {
      const a = domesticAmounts(t / 100)
      expect(a.spTotal + a.refillCash + a.cbond + a.lowvol + a.broad).toBe(DOMESTIC_CAPITAL)
      expect(a.parked + a.cbond + a.lowvol).toBe(DOMESTIC_CAPITAL)
    }
    expect(DOMESTIC_TIERS.map(t => domesticAmounts(t / 100).spTotal)).toEqual([800_000, 740_000, 680_000, 600_000, 520_000])
  })

  it('溢价只取标普 500 场内 ETF，低的在前；缺价格或文件坏了不报错', () => {
    expect(spPremiums(file(1.94)).map(p => p.code)).toEqual(['159655', '513500'])
    expect(spPremiums(null)).toEqual([])
    expect(spPremiums({ funds: 'x' })).toEqual([])
  })

  it('列出每一笔金额；溢价高于 3% 写先不买', async () => {
    render(<OwnerPlanDomestic readings={readings(0.85)} fetcher={fetcher(file(1.94))} />)
    const table = within(screen.getByTestId('ip-owner-plan-domestic-table'))
    expect(table.getAllByRole('row')).toHaveLength(10)
    for (const text of ['850,000 元', '50,000 元', '400,000 元', '340,000 元', '每只约 5,000 元，共 100,000 元']) expect(table.getByText(text)).toBeTruthy()
    expect(table.getAllByText('12,500 元')).toHaveLength(4)
    expect(await screen.findByText(/基金159655（159655）8\.8%，高于 3%，先不买/)).toBeTruthy()
  })

  it('自己填金额：每一笔跟着变并记住；钱不够凑齐转债时说清楚；填错按 100 万算', () => {
    const { unmount } = render(<OwnerPlanDomestic readings={readings(0.85)} fetcher={fetcher(file(1.8))} />)
    const input = screen.getByLabelText('一共打算投') as HTMLInputElement
    expect(input.value).toBe('100')
    fireEvent.change(input, { target: { value: '30' } })
    const table = within(screen.getByTestId('ip-owner-plan-domestic-table'))
    expect(table.getByText('每只约 1,500 元，共 30,000 元')).toBeTruthy()
    expect(table.getByText('120,000 元')).toBeTruthy()
    fireEvent.change(input, { target: { value: '20' } })
    expect(table.getByText('先不买，20,000 元放货币基金')).toBeTruthy()
    expect(table.getByText(/不够买 1 手.*总共约 26 万以上才凑得齐 20 只/)).toBeTruthy()
    unmount()
    render(<OwnerPlanDomestic readings={readings(0.85)} fetcher={fetcher(file(1.8))} />)
    expect((screen.getByLabelText('一共打算投') as HTMLInputElement).value).toBe('20')
    fireEvent.change(screen.getByLabelText('一共打算投'), { target: { value: 'abc' } })
    expect(screen.getByRole('status').textContent).toContain('先按 100 万算')
    expect(screen.getByText('340,000 元')).toBeTruthy()
    expect([parseCapital('0'), parseCapital(''), parseCapital('1e9'), parseCapital(' 12.5 ')]).toEqual([null, null, null, 125_000])
  })

  it('溢价在 3% 以内写可以买；本月读数过期时不给规则③金额', async () => {
    render(<OwnerPlanDomestic readings={readings(0.85, 'muted')} fetcher={fetcher(file(1.8))} />)
    expect(await screen.findByText(/在 3% 以内，可以买/)).toBeTruthy()
    expect(screen.getByText('等本月读数')).toBeTruthy()
    expect(screen.queryByText('340,000 元')).toBeNull()
  })

  it('跨年过月：纽约 01-04 09:30 还是 12 月配置时，不算金额、写清是上次的', () => {
    vi.setSystemTime(new Date('2027-01-04T09:30:00-05:00'))
    render(<OwnerPlanDomestic readings={readings(0.85)} fetcher={fetcher(file(1.8))} />)
    expect(screen.getByText('等新配置')).toBeTruthy()
    expect(screen.getByText(/2027 年 1 月配置还没公布，上次是 2026 年 12 月的：股票 85%/)).toBeTruthy()
    expect(screen.queryByText('340,000 元')).toBeNull()
    cleanup()
    render(<MemoryRouter><OwnerPlanCard readings={{ ...readings(0.85), broad: null }} /></MemoryRouter>)
    expect(screen.getByText('2027 年 1 月配置还没公布，上次是 2026 年 12 月的：标普 500 34%、DBMF、KMLM 各 3%')).toBeTruthy()
  })
})
