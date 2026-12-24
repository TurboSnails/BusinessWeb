import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RiskView } from '../features/invest-desk/riskModel'
import MoneyFreedom from './MoneyFreedom'

const risk = vi.hoisted(() => ({ view: { status: 'empty' } as RiskView }))
vi.mock('../features/invest-desk/riskModel', () => ({ buildRisk: () => risk.view }))

afterEach(() => { cleanup(); risk.view = { status: 'empty' } })

const wrap = () => render(<MemoryRouter><MoneyFreedom /></MemoryRouter>)
const field = (label: RegExp) => screen.getByLabelText(label) as HTMLInputElement

describe('MoneyFreedom', () => {
  it('公式随年数变化，4% 法则只和日常开销比并写明多或少', () => {
    wrap()
    fireEvent.change(field(/每月开销/), { target: { value: '10000' } })
    expect(screen.getByText(/日常生活按 480 个月算/)).toBeTruthy()
    expect(screen.getByText(/比上面按 480 个月算的少 180 万/)).toBeTruthy()
    fireEvent.change(field(/^还要花钱多少年/), { target: { value: '20' } })
    expect(screen.getByText(/日常生活按 240 个月算/)).toBeTruthy()
    expect(screen.getByText(/比上面按 240 个月算的多 60 万/)).toBeTruthy()
    fireEvent.change(field(/^还要花钱多少年/), { target: { value: '25' } })
    expect(screen.getByText(/和上面按 300 个月算的一样/)).toBeTruthy()
  })

  it('用收益账本填入现有储蓄：只在点击时读，换算成万元', () => {
    wrap()
    fireEvent.click(screen.getByRole('button', { name: '用收益账本的总值填入' }))
    expect(screen.getByRole('status').textContent).toContain('还没有收益账本')
    expect(field(/现有储蓄/).value).toBe('')
    risk.view = {
      status: 'ok', asOf: '2026-12-18', ageDays: 3, stale: false, total: 123456700n, securities: 0n, cash: 0n,
      top: [], topShare: 0, cashShare: 0, flows: [], twr: null, xirr: null, shocks: [],
    }
    fireEvent.click(screen.getByRole('button', { name: '用收益账本的总值填入' }))
    expect(field(/现有储蓄/).value).toBe('123.5')
    expect(screen.getByRole('status').textContent).toContain('2026-12-18')
  })
})
