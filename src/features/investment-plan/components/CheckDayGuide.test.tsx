import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CheckDayGuide, inCheckWindow } from './CheckDayGuide'

afterEach(cleanup)
const review = (over: object) => ({ next: '2027-01-05', daysToNext: 10, mode: null, ...over })

describe('检查日动线', () => {
  it('只在到期或前一天出现', () => {
    expect(inCheckWindow(review({}))).toBe(false)
    expect(inCheckWindow(review({ daysToNext: 1 }))).toBe(true)
    expect(inCheckWindow(review({ due: '2026-12-05' }))).toBe(true)
    expect(inCheckWindow(review({ next: null, daysToNext: null }))).toBe(false)
    const { container } = render(<MemoryRouter><CheckDayGuide review={review({})} openReview={() => {}} /></MemoryRouter>)
    expect(container.textContent).toBe('')
  })

  it('到期时按顺序给五步，第四步打开本页检查流程，不出现金额', () => {
    const openReview = vi.fn()
    const { container } = render(<MemoryRouter><CheckDayGuide review={review({ due: '2026-12-05' })} openReview={openReview} /></MemoryRouter>)
    expect(screen.getByText(/检查日 2026-12-05 已到/)).toBeTruthy()
    const hrefs = [...container.querySelectorAll('ol a')].map(a => a.getAttribute('href'))
    expect(hrefs).toEqual(['/invest/returns', '/invest/my-rules', '/invest/decision-quality?filter=due', '/life#weekly-review-title'])
    fireEvent.click(screen.getByRole('button', { name: /按计划检查并留痕/ }))
    expect(openReview).toHaveBeenCalled()
    expect(container.textContent).not.toMatch(/元|¥/)
  })
})
