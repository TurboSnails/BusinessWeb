import { readFileSync } from 'node:fs'
import React from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DOMESTIC_CAPITAL, DOMESTIC_TIERS, SP500_FUNDS, domesticAmounts, parseCapital, spPick, spPremiums } from '../ownerPlanDomestic'
import { OwnerPlanDomestic, domesticPlain } from './OwnerPlanDomestic'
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

  it('溢价只取标普 500 场内基金，低的在前；缺价格、过期或文件坏了不报错', () => {
    expect(spPremiums(file(1.94)).map(p => p.code)).toEqual(['159655', '513500'])
    // LOF 没有参考净值，用收盘前最新一份净值；净值太旧或整只过期就不算
    const lof = (navDate: string, extra = {}) => ({ code: '161125', name: 'LOF', kind: 'lof', tracks: '标普 500', latest: { date: '2026-12-23', close: 3.128, iopv: null, nav: 2.9828, navDate }, ...extra })
    expect(spPremiums({ funds: [lof('2026-12-22')] })[0].premium).toBeCloseTo(0.0487, 4)
    expect(spPremiums({ funds: [lof('2026-12-10'), lof('2026-12-22', { stale: true }), lof('2026-12-24')] })).toEqual([])
    expect(spPremiums(null)).toEqual([])
    expect(spPremiums({ funds: 'x' })).toEqual([])
  })

  it('收起时的一句话：贵就写先不买，降到线内写可以买，没数据写没读到', () => {
    const at = (premium: number) => [{ code: '161125', name: '易方达标普 500 LOF', kind: 'lof' as const, date: '2026-12-23', premium }]
    expect(domesticPlain(at(0.049))).toBe('先不买标普 500 基金：最便宜的也贵了 4.9%，等降到 3% 以内。')
    expect(domesticPlain(at(0.02))).toBe('可以买标普 500 基金了，易方达标普 500 LOF只贵 2.0%。')
    expect(domesticPlain([])).toContain('没读到')
  })

  it('有 ETF 在 3% 以内就选 ETF；只有 LOF 在 3% 以内才选 LOF；都不到就给最低的', () => {
    const at = (code: string, kind: 'etf' | 'lof', premium: number) => ({ code, name: code, kind, date: '2026-12-23', premium })
    expect(spPick([at('161125', 'lof', 0.01), at('513650', 'etf', 0.025)])?.code).toBe('513650')
    expect(spPick([at('161125', 'lof', 0.02), at('513650', 'etf', 0.05)])?.code).toBe('161125')
    expect(spPick([at('161125', 'lof', 0.05), at('513650', 'etf', 0.09)])?.code).toBe('161125')
    expect(spPick([])).toBeUndefined()
  })

  it('页面盯的基金和每天抓价格的名单一致，一只不漏', () => {
    const source = readFileSync('scripts/lib/qdii-funds.mjs', 'utf8')
    const watched = [...source.matchAll(/code: '(\d{6})'[^\n]*kind: '(?:etf|lof)'[^\n]*tracks: '标普 500'/g)].map(m => m[1])
    expect(watched.sort()).toEqual(Object.keys(SP500_FUNDS).sort())
  })

  it('列出每一笔金额；溢价高于 3% 写先不买', async () => {
    render(<OwnerPlanDomestic readings={readings(0.85)} fetcher={fetcher(file(1.94))} />)
    const table = within(screen.getByTestId('ip-owner-plan-domestic-table'))
    expect(table.getAllByRole('row')).toHaveLength(7)
    for (const text of ['850,000 元', '50,000 元', '400,000 元', '340,000 元', '每只约 5,000 元，共 100,000 元']) expect(table.getByText(text)).toBeTruthy()
    expect(table.getByText('每只 12,500 元，共 50,000 元')).toBeTruthy()
    for (const code of ['510300', '510500', '512100', '159915']) expect(table.getByText(new RegExp(code))).toBeTruthy()
    expect(await screen.findByText(/先不买，继续等。2026-12-21 收盘，最便宜的是华夏标普 500 ETF（159655），溢价 8\.8%/)).toBeTruthy()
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
    expect(await screen.findByText(/^可以买了：华夏标普 500 ETF（159655）/)).toBeTruthy()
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
