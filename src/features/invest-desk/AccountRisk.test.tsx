// @vitest-environment jsdom
import React from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { AccountRisk } from './AccountRisk'
import { emptyLedger, type Ledger } from '../return-attribution/types'
import { STORAGE_KEY, serializeBackup } from '../return-attribution/storage'

// 虚构夹具：A 持仓 5000、B 持仓 3000、现金 2000（共 10000 元，全人民币）
const d = { rate: '1', fee: '0.00', tax: '0.00' }
const fixture = (asOf: string): Ledger => ({
  ...emptyLedger(asOf),
  entries: [
    { ...d, id: 'a', date: '2026-01-02', kind: 'deposit', currency: 'CNY', amount: '9000.00' },
    { ...d, id: 'b', date: '2026-01-03', kind: 'buy', currency: 'CNY', symbol: 'AAA', shares: '10', amount: '4000.00' },
    { ...d, id: 'c', date: '2026-01-03', kind: 'buy', currency: 'CNY', symbol: 'BBB', shares: '10', amount: '3000.00' },
  ],
  marks: [
    { currency: 'CNY', symbol: 'AAA', shares: '10', amount: '5000.00' },
    { currency: 'CNY', symbol: 'BBB', shares: '10', amount: '3000.00' },
  ],
})
const mount = () => render(<MemoryRouter><AccountRisk /></MemoryRouter>)
const put = (l: Ledger) => localStorage.setItem(STORAGE_KEY, serializeBackup(l))

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 5, 10, 12)) })
afterEach(() => { cleanup(); localStorage.clear(); vi.useRealTimers() })

describe('AccountRisk', () => {
  it('无账本给行动链接，不用样例', () => {
    mount()
    expect(screen.getByText(/还没有本机账本/)).toBeTruthy()
    expect(screen.getByRole('link', { name: '去记账' }).getAttribute('href')).toBe('/invest/returns')
    expect(screen.queryByText('ABC')).toBeNull()
  })

  it('损坏账本给补全链接', () => {
    localStorage.setItem(STORAGE_KEY, '{坏')
    mount()
    expect(screen.getByText(/读取失败或已损坏/)).toBeTruthy()
    expect(screen.getByRole('link', { name: '去补全账本' }).getAttribute('href')).toBe('/invest/returns')
  })

  it('缺估值提示补全', () => {
    put({ ...fixture('2026-06-10'), marks: [] })
    mount()
    expect(screen.getByText(/缺少完整估值/)).toBeTruthy()
    expect(screen.getByRole('link', { name: '去补全账本' })).toBeTruthy()
  })

  it('首屏只给比例不给金额，展开后才有金额与假设', () => {
    put(fixture('2026-06-10'))
    const { container } = mount()
    expect(screen.getByText('80.0%')).toBeTruthy() // 前三大含现金分母：8000/10000
    expect(screen.getByText('20.0%')).toBeTruthy() // 现金
    expect(container.textContent).not.toMatch(/10,000\.00|5,000\.00/)
    expect(container.textContent).not.toMatch(/已过期/)
    const toggle = screen.getByRole('button', { name: '展开明细' })
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(container.textContent).toContain('10,000.00')
    expect(container.textContent).toContain('−1,600.00') // 证券 8000 跌 20%
    expect(container.textContent).toContain('−16.0%')
    expect(container.textContent).toContain('−2,400.00') // 30%
    expect(container.textContent).toMatch(/未计杠杆穿透和汇率/)
    expect(container.textContent).toMatch(/不是历史回撤/)
  })

  it('估值过期提示', () => {
    put(fixture('2026-05-20'))
    mount()
    expect(screen.getByRole('status').textContent).toMatch(/已过期 21 天/)
  })

  it('页面聚焦时重读账本', () => {
    mount()
    expect(screen.getByText(/还没有本机账本/)).toBeTruthy()
    put(fixture('2026-06-10'))
    act(() => { window.dispatchEvent(new Event('focus')) })
    expect(screen.getByText('现金比例')).toBeTruthy()
  })

  it('不改写本机账本', () => {
    put(fixture('2026-06-10'))
    const before = localStorage.getItem(STORAGE_KEY)
    mount()
    expect(localStorage.getItem(STORAGE_KEY)).toBe(before)
  })
})
