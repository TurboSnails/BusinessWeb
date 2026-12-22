import React from 'react'
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { DOMESTIC_CAPITAL, DOMESTIC_TIERS, domesticAmounts, spPremiums } from '../ownerPlanDomestic'
import { OwnerPlanDomestic } from './OwnerPlanDomestic'

afterEach(() => cleanup())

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

  it('溢价在 3% 以内写可以买；本月读数过期时不给规则③金额', async () => {
    render(<OwnerPlanDomestic readings={readings(0.85, 'muted')} fetcher={fetcher(file(1.8))} />)
    expect(await screen.findByText(/在 3% 以内，可以买/)).toBeTruthy()
    expect(screen.getByText('等本月读数')).toBeTruthy()
    expect(screen.queryByText('340,000 元')).toBeNull()
  })
})
