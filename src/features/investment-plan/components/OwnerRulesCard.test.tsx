import React from 'react'
import { MemoryRouter } from 'react-router-dom'
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { OwnerRulesCard, ownerTargetShares, postureAdvice } from './OwnerRulesCard'

afterEach(() => cleanup())

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
const POSTURE = {
  ruleVersion: 'v2.2', outer: [], backtest: {},
  tiers: [{ id: 'lean-offense', label: '偏进攻', equityShare: 0.85, range: '', meaning: '' }],
  current: { asOf: '2026-12-04', final: { tier: 'lean-offense', equityShare: 0.85 } },
}
const MARKET = { latest: { date: '2026-12-07', medPremium: 65.19, pctPremium: 99.31 } }

describe('我用的三条规则', () => {
  it('建仓目标：股票 87%、比特币 12%', () => {
    expect(ownerTargetShares()).toEqual({ stocks: 87, crypto: 12 })
  })

  it('股票比例和 v2.2 建议差 5 个百分点以内算一致，超出就说该降到多少', () => {
    expect(postureAdvice(87, 85)).toContain('基本一致')
    expect(postureAdvice(87, 70)).toContain('比建议多 17 个百分点；按规则该把股票降到约 70%')
    expect(postureAdvice(60, 100)).toContain('可以加回到约 100%')
  })

  it('读当前档位与转债溢价率，三条规则和「底部加仓不另设」都写清', async () => {
    const fetcher = vi.fn(async (url: string) => (String(url).includes('macro-posture') ? json(POSTURE) : json(MARKET))) as unknown as typeof fetch
    render(<MemoryRouter><OwnerRulesCard fetcher={fetcher} /></MemoryRouter>)
    const card = screen.getByRole('region', { name: '我用的三条规则' })
    expect(await within(card).findByText(/偏进攻/)).toBeTruthy()
    expect(within(card).getByTestId('ip-rule-posture').textContent).toContain('建议股票放 85%')
    expect(within(card).getByTestId('ip-rule-posture').textContent).toContain('基本一致，不用动')
    expect((await within(card).findByTestId('ip-rule-cbond')).textContent).toContain('65.2%')
    expect(within(card).getByRole('link', { name: '可转债双低' }).getAttribute('href')).toBe('/invest/cbond-double-low-guide')
    expect(within(card).getByText(/513530/)).toBeTruthy()
    expect(within(card).getByTestId('ip-rule-bottom').textContent).toContain('底部加仓不另设')
  })
})
