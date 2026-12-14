// 「两本账」：长线在前、波段在后，汇总两本账的目标合计，复查日读下次财报日，公司名带链接。
import React from 'react'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { OwnerBooksSection } from './OwnerBooksSection'

vi.mock('../ownerPortfolio', () => ({
  OWNER_LINES: [
    { code: 'SSS', name: '波段甲', theme: 't', tier: 5, target: 3, shares: '1', price: '1', costUsd: '1' },
    { code: 'LLL', name: '长线乙', theme: 't', tier: 1, target: 12, shares: '1', price: '1', costUsd: '1' },
    { code: 'NNN', name: '没写', theme: 't', tier: 5, target: 2, shares: '1', price: '1', costUsd: '1' },
  ],
}))
vi.mock('../ownerTheses', async importOriginal => {
  const actual = await importOriginal<typeof import('../ownerTheses')>()
  return {
    ...actual,
    OWNER_THESES: {
      SSS: { book: 'swing', thesis: '波段理由', check: '到 10 元卖' },
      LLL: { book: 'long', thesis: '长线理由', check: '营收下滑说明我错了' },
    },
  }
})
vi.mock('./useOwnerValuation', () => ({
  localToday: () => '2026-12-14',
  useOwnerValuation: () => ({ status: 'done', file: { schemaVersion: 1, generatedAt: '', asOf: '2026-12-14', spx: null, items: { LLL: { status: 'ok', nextEarnings: '2026-12-24' } } } }),
}))

afterEach(() => cleanup())

describe('OwnerBooksSection', () => {
  it('长线在前，汇总、复查日、链接和缺账本提示', () => {
    render(
      <MemoryRouter>
        <OwnerBooksSection linkFor={c => (c === 'LLL' ? { href: '/research-notes/us/LLL', title: 't' } : null)} />
      </MemoryRouter>,
    )
    const table = screen.getByTestId('ip-books-table')
    const heads = within(table).getAllByRole('rowheader').map(h => h.textContent)
    expect(heads).toEqual(['LLL长线乙', 'SSS波段甲'])
    const summary = screen.getByTestId('ip-books-summary').textContent ?? ''
    expect(summary).toContain('长线 1 只、目标合计 12%')
    expect(summary).toContain('波段 1 只、合计 3%（上限 15%）')
    const long = within(table).getAllByRole('row')[1]
    expect(long.textContent).toContain('营收下滑说明我错了')
    expect(long.textContent).toContain('2026-12-24 财报后 · 10 天')
    expect(within(table).getAllByRole('row')[2].textContent).toContain('财报日未公布')
    expect(within(table).getByRole('link', { name: /LLL/ }).getAttribute('href')).toBe('/research-notes/us/LLL')
    expect(screen.getByText(/还没定账本：NNN/)).toBeTruthy()
  })
})
