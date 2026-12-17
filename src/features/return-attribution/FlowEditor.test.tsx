// @vitest-environment jsdom
import React from 'react'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FlowEditor } from './FlowEditor'
import type { Entry, ExternalFlow, Ledger } from './types'
import { emptyLedger } from './types'

afterEach(() => cleanup())

const baseEntry = (over: Partial<Entry> & Pick<Entry, 'id' | 'date' | 'kind'>): Entry => ({
  currency: 'CNY',
  amount: '1000.00',
  rate: '1',
  fee: '0.00',
  tax: '0.00',
  ...over,
})

function renderEditor(props: Partial<React.ComponentProps<typeof FlowEditor>> = {}) {
  const onSave = props.onSave ?? vi.fn(() => null)
  const onCancel = props.onCancel ?? vi.fn()
  const ledger = props.ledger ?? emptyLedger('2026-12-17')
  const flows = props.flows ?? []
  const view = render(
    <FlowEditor
      ledger={ledger}
      flows={flows}
      onSave={onSave}
      onCancel={onCancel}
    />,
  )
  return { ...view, onSave, onCancel, ledger, flows }
}

describe('FlowEditor', () => {
  it('展示日期、同日顺序、类型、原币、备注与最低已知现金，仅 manual/missing 可编辑', () => {
    const ledger: Ledger = {
      version: 1,
      asOf: '2026-12-10',
      entries: [
        baseEntry({ id: 'a', date: '2026-12-01', kind: 'deposit', amount: '5000.00', note: '起始' }),
        baseEntry({
          id: 'b', date: '2026-12-05', kind: 'deposit', currency: 'USD', amount: '200.00',
          rate: '7.1', note: '补仓',
        }),
        baseEntry({ id: 'c', date: '2026-12-05', kind: 'withdraw', amount: '300.00' }),
      ],
      marks: [],
      rates: {},
      flowValues: [{ id: 'b', amount: '8000.00' }],
    }
    const flows: ExternalFlow[] = [
      {
        id: 'a', date: '2026-12-01', kind: 'deposit', amount: 500000n,
        before: 0n, source: 'initial', minimum: 0n,
      },
      {
        id: 'b', date: '2026-12-05', kind: 'deposit', amount: 142000n,
        before: 800000n, source: 'manual', minimum: 100000n,
      },
      {
        id: 'c', date: '2026-12-05', kind: 'withdraw', amount: -30000n,
        before: null, source: 'missing', minimum: 50000n,
      },
    ]
    renderEditor({ ledger, flows })

    expect(screen.getByText(/不含这一笔入金/)).toBeTruthy()
    expect(screen.getByText('2026-12-01')).toBeTruthy()
    expect(screen.getAllByText('当日第 1 笔').length).toBe(2)
    expect(screen.getByText('当日第 2 笔')).toBeTruthy()

    const rows = screen.getAllByRole('listitem')
    expect(within(rows[0]!).getByText('入金')).toBeTruthy()
    expect(within(rows[0]!).getByText(/原币 CNY 5000.00 · 起始$/)).toBeTruthy()
    expect(within(rows[0]!).getByText(/最低已知现金 0.00/)).toBeTruthy()
    expect(within(rows[0]!).getByText(/起始本金，无需填写/)).toBeTruthy()
    expect(within(rows[0]!).queryByLabelText(/进出前总资产/)).toBeNull()

    expect(within(rows[1]!).getByText('当日第 1 笔')).toBeTruthy()
    expect(within(rows[1]!).getByText(/原币 USD 200.00/)).toBeTruthy()
    expect(within(rows[1]!).getByText(/补仓/)).toBeTruthy()
    expect((within(rows[1]!).getByLabelText(/进出前总资产/) as HTMLInputElement).value).toBe('8000.00')

    expect(within(rows[2]!).getByText('当日第 2 笔')).toBeTruthy()
    expect(within(rows[2]!).getByText('出金')).toBeTruthy()
    expect(within(rows[2]!).getByText(/本次出金 300.00/)).toBeTruthy()
    expect(within(rows[2]!).getByLabelText(/进出前总资产/)).toBeTruthy()
  })

  it('保存规范化金额，保留其他账本字段，允许零与清空旧值', async () => {
    const user = userEvent.setup()
    const ledger: Ledger = {
      version: 1,
      asOf: '2026-12-10',
      entries: [
        baseEntry({ id: 'keep', date: '2026-12-01', kind: 'deposit' }),
        baseEntry({ id: 'm1', date: '2026-12-08', kind: 'deposit', amount: '100.00' }),
        baseEntry({ id: 'm2', date: '2026-12-09', kind: 'deposit', amount: '50.00' }),
      ],
      marks: [{ currency: 'CNY', symbol: 'X', shares: '1', amount: '10.00' }],
      rates: { USD: '7.2' },
      flowValues: [
        { id: 'm1', amount: '900.00' },
        { id: 'm2', amount: '1000.00' },
      ],
    }
    const flows: ExternalFlow[] = [
      {
        id: 'keep', date: '2026-12-01', kind: 'deposit', amount: 100000n,
        before: 0n, source: 'initial', minimum: 0n,
      },
      {
        id: 'm1', date: '2026-12-08', kind: 'deposit', amount: 10000n,
        before: 90000n, source: 'manual', minimum: 0n,
      },
      {
        id: 'm2', date: '2026-12-09', kind: 'deposit', amount: 5000n,
        before: 100000n, source: 'manual', minimum: 0n,
      },
    ]
    const { onSave } = renderEditor({ ledger, flows })

    const inputs = screen.getAllByLabelText(/进出前总资产/)
    await user.clear(inputs[0]!)
    await user.type(inputs[0]!, '0')
    await user.clear(inputs[1]!)
    await user.click(screen.getByRole('button', { name: '保存' }))

    expect(onSave).toHaveBeenCalledTimes(1)
    const next = (onSave as ReturnType<typeof vi.fn>).mock.calls[0][0] as Ledger
    expect(next.flowValues).toEqual([{ id: 'm1', amount: '0.00' }])
    expect(next.entries).toBe(ledger.entries)
    expect(next.marks).toBe(ledger.marks)
    expect(next.rates).toEqual({ USD: '7.2' })
    expect(next.asOf).toBe('2026-12-10')
    expect(next.version).toBe(1)
  })

  it('低于已知现金或出金金额时拦截，非法小数不调用 onSave', async () => {
    const user = userEvent.setup()
    const ledger: Ledger = {
      version: 1,
      asOf: '2026-12-10',
      entries: [
        baseEntry({ id: 'd1', date: '2026-12-08', kind: 'deposit' }),
        baseEntry({ id: 'w1', date: '2026-12-09', kind: 'withdraw', amount: '500.00' }),
      ],
      marks: [],
      rates: {},
    }
    const flows: ExternalFlow[] = [
      {
        id: 'd1', date: '2026-12-08', kind: 'deposit', amount: 100000n,
        before: null, source: 'missing', minimum: 20000n,
      },
      {
        id: 'w1', date: '2026-12-09', kind: 'withdraw', amount: -50000n,
        before: null, source: 'missing', minimum: 10000n,
      },
    ]
    const { onSave } = renderEditor({ ledger, flows })
    const inputs = screen.getAllByLabelText(/进出前总资产/)

    await user.type(inputs[0]!, '100')
    await user.click(screen.getByRole('button', { name: '保存' }))
    expect(onSave).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toMatch(/不能低于当时已知现金 200.00/)

    await user.clear(inputs[0]!)
    await user.type(inputs[0]!, '300')
    await user.type(inputs[1]!, '400')
    await user.click(screen.getByRole('button', { name: '保存' }))
    expect(onSave).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toMatch(/不能低于本次出金 500.00/)

    await user.clear(inputs[1]!)
    await user.type(inputs[1]!, '1e2')
    await user.click(screen.getByRole('button', { name: '保存' }))
    expect(onSave).not.toHaveBeenCalled()

    await user.clear(inputs[1]!)
    await user.type(inputs[1]!, '600.123')
    await user.click(screen.getByRole('button', { name: '保存' }))
    expect(onSave).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toMatch(/非负两位小数/)
  })

  it('缺项可暂存；父层错误原样展示；取消触发 onCancel', async () => {
    const user = userEvent.setup()
    const ledger: Ledger = {
      version: 1,
      asOf: '2026-12-10',
      entries: [baseEntry({ id: 'm1', date: '2026-12-08', kind: 'deposit' })],
      marks: [],
      rates: {},
    }
    const flows: ExternalFlow[] = [
      {
        id: 'm1', date: '2026-12-08', kind: 'deposit', amount: 100000n,
        before: null, source: 'missing', minimum: 0n,
      },
    ]
    const onSave = vi.fn<(next: Ledger) => string>(() => '账本冲突')
    const { onCancel } = renderEditor({ ledger, flows, onSave })

    expect(screen.getByRole('status').textContent).toMatch(/还可补充/)
    await user.click(screen.getByRole('button', { name: '保存' }))
    expect(onSave).toHaveBeenCalledTimes(1)
    const next = onSave.mock.calls[0]![0]
    expect(next.flowValues).toBeUndefined()
    expect(screen.getByRole('alert').textContent).toBe('账本冲突')

    await user.click(screen.getByRole('button', { name: '取消' }))
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('cash 来源只读展示推算值，不写入 flowValues', async () => {
    const user = userEvent.setup()
    const ledger: Ledger = {
      version: 1,
      asOf: '2026-12-10',
      entries: [
        baseEntry({ id: 'a', date: '2026-12-01', kind: 'deposit', amount: '1000.00' }),
        baseEntry({ id: 'b', date: '2026-12-05', kind: 'deposit', amount: '200.00' }),
      ],
      marks: [],
      rates: {},
      flowValues: [{ id: 'a', amount: '999.00' }],
    }
    const flows: ExternalFlow[] = [
      {
        id: 'a', date: '2026-12-01', kind: 'deposit', amount: 100000n,
        before: 0n, source: 'initial', minimum: 0n,
      },
      {
        id: 'b', date: '2026-12-05', kind: 'deposit', amount: 20000n,
        before: 100000n, source: 'cash', minimum: 100000n,
      },
    ]
    const { onSave } = renderEditor({ ledger, flows })

    expect(screen.queryByLabelText(/进出前总资产/)).toBeNull()
    expect(screen.getByText(/1000.00 元/)).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '保存' }))
    const next = (onSave as ReturnType<typeof vi.fn>).mock.calls[0][0] as Ledger
    expect(next.flowValues).toBeUndefined()
  })
})
