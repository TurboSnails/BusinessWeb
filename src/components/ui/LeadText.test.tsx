import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import LeadText from './LeadText'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function mockOverflow(overflowing: boolean): void {
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(overflowing ? 200 : 80)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(80)
}

describe('LeadText', () => {
  it('没被截断时只渲染段落，不出按钮；类名与 testid 照旧', () => {
    mockOverflow(false)
    render(<LeadText className="cs-head__lead" data-testid="lead">导语全文</LeadText>)
    const p = screen.getByTestId('lead')
    expect(p.tagName).toBe('P')
    expect(p.className).toBe('lead-clamp cs-head__lead')
    expect(p.textContent).toBe('导语全文')
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('被截断时出现「展开」按钮，键盘可用，aria-expanded / aria-controls 指向段落', () => {
    mockOverflow(true)
    render(<LeadText className="cs-head__lead" data-testid="lead">很长的导语</LeadText>)
    const p = screen.getByTestId('lead')
    const btn = screen.getByRole('button', { name: '展开' })
    expect(btn.getAttribute('type')).toBe('button')
    expect(btn.getAttribute('aria-expanded')).toBe('false')
    expect(btn.getAttribute('aria-controls')).toBe(p.id)
    // 截断时全文仍在 DOM，读屏可读
    expect(p.textContent).toBe('很长的导语')

    fireEvent.click(btn)
    expect(p.className).toContain('is-expanded')
    const collapse = screen.getByRole('button', { name: '收起' })
    expect(collapse.getAttribute('aria-expanded')).toBe('true')

    fireEvent.click(collapse)
    expect(p.className).not.toContain('is-expanded')
    expect(screen.getByRole('button', { name: '展开' })).toBeTruthy()
  })
})
