import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import MainlandInvestmentTargets from './MainlandInvestmentTargets'

afterEach(cleanup)

describe('A 股观察池', () => {
  it('最上面先说这是旧名单和要做什么，各块收起、点开能看', () => {
    render(<MemoryRouter><MainlandInvestmentTargets /></MemoryRouter>)
    const card = screen.getByTestId('ml-plain').textContent ?? ''
    expect(card).toContain('2026 年 1 月 9 日')
    expect(card).toContain('不要照着它买卖')
    const folds = [...document.querySelectorAll<HTMLDetailsElement>('details.pf-fold')]
    expect(folds).toHaveLength(8)
    expect(folds.every(d => !d.open)).toBe(true)
    fireEvent.click(folds[1]!.querySelector('summary')!)
    expect(folds[1]!.open).toBe(true)
    expect(folds[1]!.textContent).toContain('英维克')
  })

  it('卡片与各块里写的只数和表格行数一致', () => {
    render(<MemoryRouter><MainlandInvestmentTargets /></MemoryRouter>)
    const rows = (id: string) => document.querySelectorAll(`#${id} tbody tr`).length
    expect([rows('ml-infra'), rows('ml-device'), rows('ml-app'), rows('ml-hard')]).toEqual([5, 9, 5, 9])
  })
})
