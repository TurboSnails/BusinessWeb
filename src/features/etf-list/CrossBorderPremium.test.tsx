import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import CrossBorderPremium from './CrossBorderPremium'

const fund = {
  code: '513500', name: '标普500ETF博时', kind: 'etf',
  latest: { navDate: '2026-12-15', purchase: '暂停申购', date: '2026-12-16', close: 2.511, iopv: 2.186, premiumIopv: 0.148673, navPremium: 0.148673 },
  history: [['2026-12-15', 2.54, 2.186, 0.16194, null], ['2026-12-16', 2.511, null, null, 2.186]],
}
function open() {
  const { container } = render(<CrossBorderPremium />)
  fireEvent.click(screen.getByText(/跨境 ETF 折溢价/))
  return container
}
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('跨境基金同日折溢价', () => {
  it('展开后才加载，分列两组分子和分母，排除场外与 LOF', async () => {
    const fetch = vi.fn(async () => Response.json({ funds: [fund, { ...fund, name: '场外', kind: 'otc' }, { ...fund, name: '混合', kind: 'lof' }] }))
    vi.stubGlobal('fetch', fetch)
    const { container } = render(<CrossBorderPremium />)
    expect(fetch).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText(/跨境 ETF 折溢价/))
    await screen.findByText('+16.19%')
    expect(container.textContent).toContain('2026-12-15 · 2.54 ÷ 2.186')
    expect(container.textContent).toContain('2026-12-16 · 2.511 ÷ 2.186')
    expect(screen.getByText('2026-12-15 净值记录标注暂停申购')).toBeTruthy()
    expect(screen.getByText('+14.87%')).toBeTruthy()
    expect(container.textContent).not.toMatch(/混合|场外/)
  })
  it('没有对应日净值或参考净值就不代入旧净值，保留过期及核对提醒', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ funds: [{ ...fund, stale: true, history: [fund.history[1]], latest: { ...fund.latest, iopv: null } }], navCheck: { unavailable: ['513500'], mismatches: [] } }))
    const c = open()
    await screen.findByText('缺同日净值')
    expect(c.textContent).toMatch(/缺参考净值/)
    expect(c.textContent).not.toContain('14.87%')
    expect(c.textContent).toContain('收盘数据滞后')
    expect(c.textContent).toContain('未能交叉核对')
  })
  it('净值有分歧时提示，折价保留负号，平价保留零', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ funds: [{ ...fund, latest: { date: '2026-12-16', close: 2, iopv: 2 }, history: [['2026-12-16', 2, 2.5, -0.2, 2]] }], navCheck: { mismatches: [{ code: '513500', date: '2026-12-16' }], unavailable: [] } }))
    const c = open()
    await screen.findByText('−20.00%')
    expect(screen.getByText('0.00%')).toBeTruthy()
    expect(c.textContent).toContain('净值有分歧')
  })
  it('坏文件可重新获取，空样本不显示为零折溢价', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json({})).mockResolvedValueOnce(Response.json({ funds: [] })))
    open()
    fireEvent.click(await screen.findByRole('button', { name: '重试' }))
    expect(await screen.findByText(/暂无跨境 ETF/)).toBeTruthy()
  })
})
