// @vitest-environment jsdom
import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ClosingMarks } from './ClosingMarks'
import type { Entry, Ledger, Report } from './types'
import { emptyLedger } from './types'

afterEach(() => cleanup())

const TODAY = '2026-12-17'

const baseEntry = (over: Partial<Entry> & Pick<Entry, 'id' | 'date' | 'kind'>): Entry => ({
  currency: 'CNY',
  amount: '1000.00',
  rate: '1',
  fee: '0.00',
  tax: '0.00',
  ...over,
})

function emptyReport(over: Partial<Report> = {}): Report {
  return {
    errors: [],
    missing: [],
    positions: [],
    cash: [],
    totals: null,
    ...over,
  }
}

function renderMarks(props: Partial<React.ComponentProps<typeof ClosingMarks>> = {}) {
  const onSave = props.onSave ?? vi.fn(() => null)
  const onCancel = props.onCancel ?? vi.fn()
  const ledger = props.ledger ?? emptyLedger(TODAY)
  const report = props.report ?? emptyReport()
  const view = render(
    <ClosingMarks
      ledger={ledger}
      report={report}
      today={props.today ?? TODAY}
      onSave={onSave}
      onCancel={onCancel}
    />,
  )
  return { ...view, onSave, onCancel, ledger, report }
}

describe('ClosingMarks', () => {
  it('展示未平仓市值与所需外币汇率，CNY 不出现汇率框', () => {
    const ledger: Ledger = {
      version: 1,
      asOf: '2026-12-10',
      entries: [
        baseEntry({ id: 'e1', date: '2026-12-01', kind: 'deposit' }),
        baseEntry({
          id: 'e2', date: '2026-12-05', kind: 'buy', currency: 'USD', amount: '100.00',
          rate: '7.1', fee: '1.00', tax: '0.00', symbol: 'AAPL', shares: '2',
        }),
      ],
      marks: [{ currency: 'USD', symbol: 'AAPL', shares: '2', amount: '220.00' }],
      rates: { USD: '7.2' },
    }
    const report = emptyReport({
      positions: [{
        currency: 'USD', symbol: 'AAPL', shares: '2', cost: 10000n,
        value: 22000n, valueCny: null, realized: 0n, unrealized: null, fx: null,
        dividends: 0n, fees: 0n, taxes: 0n, profit: null,
      }],
      cash: [
        { currency: 'USD', balance: 50000n, valueCny: null, fx: null },
        { currency: 'CNY', balance: 10000n, valueCny: 10000n, fx: 0n },
      ],
    })
    renderMarks({ ledger, report })

    expect(screen.getByLabelText('估值日')).toBeTruthy()
    expect((screen.getByLabelText('估值日') as HTMLInputElement).value).toBe('2026-12-10')
    expect((screen.getByLabelText('估值日') as HTMLInputElement).min).toBe('2026-12-05')
    expect((screen.getByLabelText('估值日') as HTMLInputElement).max).toBe(TODAY)
    expect(screen.getByText('AAPL')).toBeTruthy()
    expect(screen.getByText('份额 2')).toBeTruthy()
    expect((screen.getByLabelText(/期末总市值/) as HTMLInputElement).value).toBe('220.00')
    expect(screen.getByLabelText('USD 兑人民币')).toBeTruthy()
    expect((screen.getByLabelText('USD 兑人民币') as HTMLInputElement).value).toBe('7.2')
    expect(screen.queryByLabelText(/CNY 兑人民币/)).toBeNull()
    expect(screen.getByText(/非零外币现金：USD 500.00/)).toBeTruthy()
  })

  it('缺项可保存；只写入已填 mark/rate，并更新 asOf', async () => {
    const user = userEvent.setup()
    const ledger: Ledger = {
      version: 1,
      asOf: '2026-12-05',
      entries: [
        baseEntry({
          id: 'e1', date: '2026-12-01', kind: 'buy', currency: 'USD', amount: '100.00',
          rate: '7', fee: '0.00', tax: '0.00', symbol: 'AAPL', shares: '1',
        }),
        baseEntry({
          id: 'e2', date: '2026-12-01', kind: 'buy', currency: 'HKD', amount: '50.00',
          rate: '0.9', fee: '0.00', tax: '0.00', symbol: '00700', shares: '10',
        }),
      ],
      marks: [],
      rates: {},
    }
    const report = emptyReport({
      positions: [
        {
          currency: 'USD', symbol: 'AAPL', shares: '1', cost: 10000n,
          value: null, valueCny: null, realized: 0n, unrealized: null, fx: null,
          dividends: 0n, fees: 0n, taxes: 0n, profit: null,
        },
        {
          currency: 'HKD', symbol: '00700', shares: '10', cost: 5000n,
          value: null, valueCny: null, realized: 0n, unrealized: null, fx: null,
          dividends: 0n, fees: 0n, taxes: 0n, profit: null,
        },
      ],
      cash: [{ currency: 'USD', balance: 1n, valueCny: null, fx: null }],
      missing: ['USD AAPL 缺少期末市值'],
    })
    const { onSave } = renderMarks({ ledger, report })

    const markInputs = screen.getAllByLabelText(/期末总市值/)
    await user.type(markInputs[0]!, '150')
    await user.type(screen.getByLabelText('USD 兑人民币'), '7.15')
    await user.click(screen.getByRole('button', { name: '保存' }))

    expect(onSave).toHaveBeenCalledTimes(1)
    const next = (onSave as ReturnType<typeof vi.fn>).mock.calls[0][0] as Ledger
    expect(next.asOf).toBe('2026-12-05')
    expect(next.marks).toEqual([
      { currency: 'USD', symbol: 'AAPL', shares: '1', amount: '150.00' },
    ])
    expect(next.rates).toEqual({ USD: '7.15' })
    expect(next.entries).toBe(ledger.entries)
  })

  it('改估值日清空全部输入，不沿用旧值', () => {
    const ledger: Ledger = {
      version: 1,
      asOf: '2026-12-05',
      entries: [
        baseEntry({
          id: 'e1', date: '2026-12-01', kind: 'buy', currency: 'USD', amount: '100.00',
          rate: '7', fee: '0.00', tax: '0.00', symbol: 'AAPL', shares: '1',
        }),
      ],
      marks: [{ currency: 'USD', symbol: 'AAPL', shares: '1', amount: '130.00' }],
      rates: { USD: '7.1' },
    }
    const report = emptyReport({
      positions: [{
        currency: 'USD', symbol: 'AAPL', shares: '1', cost: 10000n,
        value: null, valueCny: null, realized: 0n, unrealized: null, fx: null,
        dividends: 0n, fees: 0n, taxes: 0n, profit: null,
      }],
      cash: [{ currency: 'USD', balance: 10n, valueCny: null, fx: null }],
    })
    renderMarks({ ledger, report })

    expect((screen.getByLabelText(/期末总市值/) as HTMLInputElement).value).toBe('130.00')
    expect((screen.getByLabelText('USD 兑人民币') as HTMLInputElement).value).toBe('7.1')

    fireEvent.change(screen.getByLabelText('估值日'), { target: { value: TODAY } })

    expect((screen.getByLabelText('估值日') as HTMLInputElement).value).toBe(TODAY)
    expect((screen.getByLabelText(/期末总市值/) as HTMLInputElement).value).toBe('')
    expect((screen.getByLabelText('USD 兑人民币') as HTMLInputElement).value).toBe('')
  })

  it('非法金额/汇率拦截 onSave；父层错误可见；取消触发 onCancel', async () => {
    const user = userEvent.setup()
    const onSave = vi.fn(() => '估值日冲突')
    const ledger: Ledger = {
      version: 1,
      asOf: TODAY,
      entries: [
        baseEntry({
          id: 'e1', date: '2026-12-01', kind: 'buy', currency: 'USD', amount: '100.00',
          rate: '7', fee: '0.00', tax: '0.00', symbol: 'AAPL', shares: '1',
        }),
      ],
      marks: [],
      rates: {},
    }
    const report = emptyReport({
      positions: [{
        currency: 'USD', symbol: 'AAPL', shares: '1', cost: 10000n,
        value: null, valueCny: null, realized: 0n, unrealized: null, fx: null,
        dividends: 0n, fees: 0n, taxes: 0n, profit: null,
      }],
      cash: [],
    })
    const { onCancel } = renderMarks({ ledger, report, onSave })

    await user.type(screen.getByLabelText(/期末总市值/), '1.234')
    await user.click(screen.getByRole('button', { name: '保存' }))
    expect(onSave).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toMatch(/两位小数/)

    await user.clear(screen.getByLabelText(/期末总市值/))
    await user.type(screen.getByLabelText(/期末总市值/), '10')
    await user.type(screen.getByLabelText('USD 兑人民币'), '0')
    await user.click(screen.getByRole('button', { name: '保存' }))
    expect(onSave).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toMatch(/汇率/)

    await user.clear(screen.getByLabelText('USD 兑人民币'))
    await user.type(screen.getByLabelText('USD 兑人民币'), '7.1')
    await user.click(screen.getByRole('button', { name: '保存' }))
    expect(onSave).toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toBe('估值日冲突')

    await user.click(screen.getByRole('button', { name: '取消' }))
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('允许市值 0.00；平仓与零外币现金不要求输入', async () => {
    const user = userEvent.setup()
    const ledger: Ledger = {
      version: 1,
      asOf: TODAY,
      entries: [baseEntry({ id: 'e1', date: '2026-12-01', kind: 'deposit' })],
      marks: [],
      rates: {},
    }
    const report = emptyReport({
      positions: [
        {
          currency: 'CNY', symbol: '600519', shares: '5', cost: 10000n,
          value: null, valueCny: null, realized: 0n, unrealized: null, fx: null,
          dividends: 0n, fees: 0n, taxes: 0n, profit: null,
        },
        {
          currency: 'USD', symbol: 'CLOSED', shares: '0', cost: 0n,
          value: 0n, valueCny: 0n, realized: 1n, unrealized: 0n, fx: 0n,
          dividends: 0n, fees: 0n, taxes: 0n, profit: 1n,
        },
      ],
      cash: [
        { currency: 'USD', balance: 0n, valueCny: 0n, fx: 0n },
        { currency: 'CNY', balance: 100n, valueCny: 100n, fx: 0n },
      ],
    })
    const { onSave } = renderMarks({ ledger, report })

    expect(screen.queryByText('CLOSED')).toBeNull()
    expect(screen.queryByLabelText(/USD 兑人民币/)).toBeNull()
    expect(screen.getByText(/无需外币期末汇率/)).toBeTruthy()

    await user.type(screen.getByLabelText(/期末总市值/), '0')
    await user.click(screen.getByRole('button', { name: '保存' }))
    const next = (onSave as ReturnType<typeof vi.fn>).mock.calls[0][0] as Ledger
    expect(next.marks).toEqual([
      { currency: 'CNY', symbol: '600519', shares: '5', amount: '0.00' },
    ])
    expect(next.rates).toEqual({})
  })

  it('展示 report.errors；无流水时估值日锁定今天', () => {
    const ledger = emptyLedger('2020-01-01')
    const report = emptyReport({
      errors: [{ message: '流水日期乱序', entryId: 'x' }],
    })
    renderMarks({ ledger, report })
    expect(screen.getByLabelText('账本错误').textContent).toMatch(/流水日期乱序/)
    const asOf = screen.getByLabelText('估值日') as HTMLInputElement
    expect(asOf.value).toBe(TODAY)
    expect(asOf.min).toBe(TODAY)
    expect(asOf.max).toBe(TODAY)
  })
})
