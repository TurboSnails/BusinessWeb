import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import CrossBorderPremium from './CrossBorderPremium'
import { premiumList, usePremiumFile } from './premium'

const fund = {
  code: '513500', name: '标普500ETF博时', kind: 'etf',
  latest: { navDate: '2026-12-15', purchase: '暂停申购', date: '2026-12-16', close: 2.511, iopv: 2.186, premiumIopv: 0.148673, navPremium: 0.148673 },
  history: [['2026-12-15', 2.54, 2.186, 0.16194, null], ['2026-12-16', 2.511, null, null, 2.186]],
}
const Card = () => <CrossBorderPremium state={usePremiumFile()} />
const stub = (body: unknown) => vi.stubGlobal('fetch', async () => Response.json(body))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('海外基金有没有加价', () => {
  it('先说几只在加价、最贵的多花多少，再分成两组；场外基金不算', async () => {
    stub({ funds: [
      fund,
      { ...fund, code: '513660', name: '恒生ETF华夏', latest: { date: '2026-12-16', close: 1.001, iopv: 1 } },
      { ...fund, code: '050025', name: '场外联接', kind: 'otc' },
    ] })
    const { container } = render(<Card />)
    await screen.findByText('加价明显，先别买（1 只）')
    expect(container.textContent).toContain('2 只里有 1 只在加价卖。最贵的是标普500ETF博时，值 100 元的东西要花 115 元买')
    expect(screen.getByText('+14.9%')).toBeTruthy()
    expect(screen.getByText('价格正常（1 只）')).toBeTruthy()
    expect(container.textContent).not.toContain('场外联接')
    expect(container.querySelector('.pf-plain')?.textContent).toBe('2 只里 1 只在加价卖，这些先别买。')
  })

  it('没有加价时直接说都正常，不出现「先别买」', async () => {
    stub({ funds: [{ ...fund, latest: { date: '2026-12-16', close: 1.03, iopv: 1.01 } }] })
    const { container } = render(<Card />)
    await screen.findByText('价格正常（1 只）')
    expect(container.textContent).toContain('都没有明显加价')
    expect(container.textContent).not.toContain('先别买')
  })

  it('逐只依据里分列两组分子和分母，不含 LOF 与场外', async () => {
    stub({ funds: [fund, { ...fund, code: '161125', name: '混合', kind: 'lof' }] })
    render(<Card />)
    const details = (await screen.findByText('每只是怎么算的')).closest('details')!
    expect(details.textContent).toContain('+16.19%')
    expect(details.textContent).toContain('2026-12-15 · 2.54 ÷ 2.186')
    expect(details.textContent).toContain('2026-12-16 · 2.511 ÷ 2.186')
    expect(details.textContent).toContain('2026-12-15 净值记录标注暂停申购')
    expect(details.textContent).toContain('+14.87%')
    expect(details.textContent).not.toContain('混合')
  })

  it('净值有分歧、未核对时写明；缺净值写缺，不当成 0', async () => {
    stub({
      funds: [{ ...fund, history: [fund.history[1]], latest: { ...fund.latest, iopv: null } }],
      navCheck: { unavailable: ['513500'], mismatches: [{ code: '513500', date: '2026-12-16' }] },
    })
    const { container } = render(<Card />)
    await screen.findByText('缺同日净值')
    expect(container.textContent).toMatch(/缺参考净值/)
    expect(container.textContent).toContain('暂无可用的价格和净值')
    expect(container.textContent).toContain('未能交叉核对')
    expect(container.textContent).toContain('净值有分歧')
  })

  it('坏文件可重新获取', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json({})).mockResolvedValueOnce(Response.json({ funds: [] })))
    render(<Card />)
    fireEvent.click(await screen.findByRole('button', { name: '重试' }))
    expect(await screen.findByText(/暂无跨境 ETF/)).toBeTruthy()
  })
})

describe('premiumList', () => {
  const at = (latest: object, extra: object = {}) => premiumList({ funds: [{ code: '161125', name: 'LOF', kind: 'lof', history: [], latest: latest as never, ...extra }] })
  it('没有参考净值时用收盘前最新净值，净值太旧或数据滞后就跳过', () => {
    expect(at({ date: '2026-12-23', close: 1.05, nav: 1, navDate: '2026-12-22' })[0].premium).toBeCloseTo(0.05)
    expect(at({ date: '2026-12-23', close: 1.05, nav: 1, navDate: '2026-12-10' })).toEqual([])
    expect(at({ date: '2026-12-23', close: 1.05, iopv: 1 }, { stale: true })).toEqual([])
    expect(premiumList(undefined)).toEqual([])
  })
})
