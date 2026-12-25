import React from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import EtfResearchListLab from './EtfResearchListLab'

const pool = { asOf: '2026-11-10', rule: '规则原文', items: [{ code: '512480', name: '示例ETF', annual: 33.56, drawdown: -23.46, calmar: 1.43 }] }

function renderPage(response: () => Promise<unknown>) {
  vi.stubGlobal('fetch', vi.fn(response))
  return render(<MemoryRouter><EtfResearchListLab kind="hs300-timing" /></MemoryRouter>)
}
const card = () => screen.getByTestId('etf-list-plain')

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('研究名单页', () => {
  it('结论卡直说别照着买，带停更日期', async () => {
    renderPage(async () => ({ ok: true, status: 200, json: async () => pool }))
    await screen.findByRole('table')
    expect(card().querySelector('h3')!.textContent).toBe('这张名单只是研究，别照着买')
    expect(card().textContent).toContain('停在 2026-11-10，不再更新')
    expect(card().textContent).toContain('看着会比实际好')
    expect(screen.getByRole('columnheader', { name: /最深跌过.*最大回撤/ })).toBeTruthy()
  })

  it('还没读到时只有提醒，不编日期和数量', () => {
    renderPage(() => new Promise(() => {}))
    expect(card().querySelectorAll('dl > div')).toHaveLength(0)
    expect(screen.queryByRole('table')).toBeNull()
  })

  it('读取失败时照常提示，提醒仍在', async () => {
    renderPage(async () => ({ ok: false, status: 404, json: async () => null }))
    expect(await screen.findByText('无法加载')).toBeTruthy()
    expect(card().querySelectorAll('dl > div')).toHaveLength(0)
  })
})
