import React from 'react'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { createEmptyPlan } from '../types'
import { ContributionEditor } from './ContributionEditor'

afterEach(() => { cleanup(); localStorage.clear() })

const plan = () => {
  const doc = createEmptyPlan('2026-12-21T12:00:00.000Z', 'local-one')
  doc.contributions = [{ id: 'c1', label: '工资定投', amount: { currency: 'CNY', amount: '5000.00' }, intervalMonths: 1, anchor: '2026-12-10', enabled: true, acknowledgedDates: [] }]
  return doc
}
const show = (doc = plan()) => render(<MemoryRouter><ContributionEditor doc={doc} today="2026-12-21" onPatch={async () => ({ ok: true })} /></MemoryRouter>)

describe('定投核对表', () => {
  it('没有账本时实到写「待补」，不写 0', () => {
    show()
    const table = screen.getByRole('table')
    const dec = within(table).getByRole('row', { name: /2026-12/ })
    expect(dec.textContent).toContain('5,000 元')
    expect(dec.textContent).toContain('待补')
    expect(screen.getByText(/还没有收益账本/)).toBeTruthy()
  })

  it('没有启用的定投时不显示核对表', () => {
    const doc = plan()
    doc.contributions[0].enabled = false
    show(doc)
    expect(screen.queryByRole('table')).toBeNull()
  })
})
