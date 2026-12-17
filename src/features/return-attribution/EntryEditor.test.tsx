// @vitest-environment jsdom
import React from 'react'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EntryEditor } from './EntryEditor'
import type { Entry } from './types'

afterEach(() => cleanup())

const TODAY = '2026-12-17'

function el<T extends HTMLElement>(label: string | RegExp): T {
  return screen.getByLabelText(label) as T
}

function renderEditor(props: Partial<React.ComponentProps<typeof EntryEditor>> = {}) {
  const onSave = props.onSave ?? vi.fn(() => null)
  const onCancel = props.onCancel ?? vi.fn()
  const view = render(
    <EntryEditor
      today={props.today ?? TODAY}
      initial={props.initial}
      onSave={onSave}
      onCancel={onCancel}
    />,
  )
  return { ...view, onSave, onCancel }
}

describe('EntryEditor', () => {
  it('新建默认入金，保存生成 id 并规范化金额/汇率', async () => {
    const user = userEvent.setup()
    const { onSave } = renderEditor()

    expect(el<HTMLSelectElement>('类型').value).toBe('deposit')
    expect(el<HTMLSelectElement>('币种').value).toBe('CNY')
    expect(el<HTMLInputElement>(/汇率/).value).toBe('1')
    expect(el<HTMLInputElement>(/汇率/).disabled).toBe(true)
    expect(screen.queryByLabelText('证券代码')).toBeNull()

    await user.type(el(/入金毛额/), '1000.5')
    await user.click(screen.getByRole('button', { name: '保存' }))

    expect(onSave).toHaveBeenCalledTimes(1)
    const entry = (onSave as ReturnType<typeof vi.fn>).mock.calls[0][0] as Entry
    expect(entry.kind).toBe('deposit')
    expect(entry.amount).toBe('1000.50')
    expect(entry.rate).toBe('1')
    expect(entry.fee).toBe('0.00')
    expect(entry.tax).toBe('0.00')
    expect(entry.symbol).toBeUndefined()
    expect(entry.shares).toBeUndefined()
    expect(entry.id).toMatch(/^[0-9a-f-]{36}$|^e_/)
    expect(entry.date).toBe(TODAY)
  })

  it('编辑保留 id，切换类型按需显隐字段', async () => {
    const user = userEvent.setup()
    const initial: Entry = {
      id: 'keep-me',
      date: '2026-11-01',
      kind: 'deposit',
      currency: 'USD',
      amount: '200.00',
      rate: '7.1',
      fee: '0.00',
      tax: '0.00',
    }
    const { onSave } = renderEditor({ initial })

    expect(screen.getByRole('heading', { name: '编辑流水' })).toBeTruthy()
    await user.selectOptions(el('类型'), 'buy')
    expect(screen.getByLabelText('证券代码')).toBeTruthy()
    expect(screen.getByLabelText('份额')).toBeTruthy()
    expect(screen.getByLabelText('手续费（同币，可 0）')).toBeTruthy()
    expect(screen.getByLabelText('税费（同币，可 0）')).toBeTruthy()
    expect(screen.getByText(/不计入上方毛额/)).toBeTruthy()

    await user.clear(el(/买入毛额/))
    await user.type(el(/买入毛额/), '1500')
    await user.clear(el(/^汇率/))
    await user.type(el(/^汇率/), '7.25000001')
    await user.type(el('证券代码'), 'aapl')
    await user.type(el('份额'), '10.5')
    await user.clear(el('手续费（同币，可 0）'))
    await user.type(el('手续费（同币，可 0）'), '1.2')
    await user.clear(el('税费（同币，可 0）'))
    await user.type(el('税费（同币，可 0）'), '0')
    await user.click(screen.getByRole('button', { name: '保存' }))

    const entry = (onSave as ReturnType<typeof vi.fn>).mock.calls[0][0] as Entry
    expect(entry.id).toBe('keep-me')
    expect(entry.kind).toBe('buy')
    expect(entry.amount).toBe('1500.00')
    expect(entry.rate).toBe('7.25000001')
    expect(entry.symbol).toBe('AAPL')
    expect(entry.shares).toBe('10.5')
    expect(entry.fee).toBe('1.20')
    expect(entry.tax).toBe('0.00')
  })

  it('换汇要求两币两汇率，转入转出不同', async () => {
    const user = userEvent.setup()
    const { onSave } = renderEditor()

    await user.selectOptions(el('类型'), 'exchange')
    await user.selectOptions(el('转出币种'), 'USD')
    await user.type(el(/转出金额/), '100')
    await user.type(el(/转出汇率/), '7.2')
    expect(el<HTMLSelectElement>('转入币种').value).toBe('CNY')
    expect(el<HTMLInputElement>(/转入汇率/).disabled).toBe(true)
    expect(el<HTMLInputElement>(/转入汇率/).value).toBe('1')
    await user.type(el('转入金额'), '720')
    await user.click(screen.getByRole('button', { name: '保存' }))

    const entry = (onSave as ReturnType<typeof vi.fn>).mock.calls[0][0] as Entry
    expect(entry.kind).toBe('exchange')
    expect(entry.currency).toBe('USD')
    expect(entry.amount).toBe('100.00')
    expect(entry.rate).toBe('7.2')
    expect(entry.toCurrency).toBe('CNY')
    expect(entry.toAmount).toBe('720.00')
    expect(entry.toRate).toBe('1')
    expect(entry.fee).toBe('0.00')
  })

  it('期初持仓要求代码与份额，提示不动现金', async () => {
    const user = userEvent.setup()
    const { onSave } = renderEditor()

    await user.selectOptions(el('类型'), 'opening')
    expect(screen.getByText(/不动现金/)).toBeTruthy()
    await user.type(el(/期初市值/), '50000')
    await user.type(el('证券代码'), '00700')
    await user.type(el('份额'), '100')
    await user.click(screen.getByRole('button', { name: '保存' }))

    const entry = (onSave as ReturnType<typeof vi.fn>).mock.calls[0][0] as Entry
    expect(entry.kind).toBe('opening')
    expect(entry.symbol).toBe('00700')
    expect(entry.shares).toBe('100')
    expect(entry.fee).toBe('0.00')
    expect(entry.tax).toBe('0.00')
  })

  it('分红必填代码、无份额', async () => {
    const user = userEvent.setup()
    const { onSave } = renderEditor()

    await user.selectOptions(el('类型'), 'dividend')
    expect(screen.getByLabelText('证券代码')).toBeTruthy()
    expect(screen.queryByLabelText('份额')).toBeNull()
    await user.type(el(/分红毛额/), '12.34')
    await user.type(el('证券代码'), 'MSFT')
    await user.clear(el('税费（同币，可 0）'))
    await user.type(el('税费（同币，可 0）'), '1.23')
    await user.click(screen.getByRole('button', { name: '保存' }))
    const entry = (onSave as ReturnType<typeof vi.fn>).mock.calls[0][0] as Entry
    expect(entry.kind).toBe('dividend')
    expect(entry.symbol).toBe('MSFT')
    expect(entry.tax).toBe('1.23')
    expect(entry.shares).toBeUndefined()
  })

  it('手续费/税费单独类型用 amount，附带 fee/tax 固定 0.00', async () => {
    const user = userEvent.setup()
    const { onSave } = renderEditor()

    await user.selectOptions(el('类型'), 'fee')
    expect(screen.queryByLabelText('手续费（同币，可 0）')).toBeNull()
    await user.type(el(/手续费金额/), '3.5')
    await user.click(screen.getByRole('button', { name: '保存' }))
    const entry = (onSave as ReturnType<typeof vi.fn>).mock.calls[0][0] as Entry
    expect(entry.kind).toBe('fee')
    expect(entry.amount).toBe('3.50')
    expect(entry.fee).toBe('0.00')
    expect(entry.tax).toBe('0.00')
  })

  it('本地校验失败不调用 onSave；父层错误原样展示', async () => {
    const user = userEvent.setup()
    const onSave = vi.fn(() => '账本日期冲突')
    renderEditor({ onSave })

    await user.click(screen.getByRole('button', { name: '保存' }))
    expect(onSave).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toMatch(/正数/)

    await user.type(el(/入金毛额/), '10')
    await user.click(screen.getByRole('button', { name: '保存' }))
    expect(onSave).toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toBe('账本日期冲突')
  })

  it('拒绝科学计数与超额小数；备注 maxlength；取消触发 onCancel', async () => {
    const user = userEvent.setup()
    const { onSave, onCancel } = renderEditor()

    await user.type(el(/入金毛额/), '1e2')
    await user.click(screen.getByRole('button', { name: '保存' }))
    expect(onSave).not.toHaveBeenCalled()

    await user.clear(el(/入金毛额/))
    await user.type(el(/入金毛额/), '1.234')
    await user.click(screen.getByRole('button', { name: '保存' }))
    expect(onSave).not.toHaveBeenCalled()

    expect(el<HTMLInputElement>(/备注/).maxLength).toBe(100)

    await user.clear(el(/入金毛额/))
    await user.type(el(/入金毛额/), '10')
    await user.click(screen.getByRole('button', { name: '取消' }))
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('提供全部交易类型选项', () => {
    renderEditor()
    const select = el<HTMLSelectElement>('类型')
    const values = within(select).getAllByRole('option').map(o => (o as HTMLOptionElement).value)
    expect(values).toEqual([
      'deposit', 'withdraw', 'opening', 'buy', 'sell', 'dividend', 'exchange', 'fee', 'tax',
    ])
  })
})
