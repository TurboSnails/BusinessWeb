// @vitest-environment jsdom
import React from 'react'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CANDIDATES_KEY } from '../candidates/store'
import { EntryEditor } from './EntryEditor'
import type { Entry } from './types'

afterEach(() => {
  cleanup()
  localStorage.removeItem(CANDIDATES_KEY)
})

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

  it('买入下拉同证券优先、其余按时间倒序，改成非买卖会清掉关联', async () => {
    const user = userEvent.setup()
    localStorage.setItem(CANDIDATES_KEY, JSON.stringify([
      {
        market: 'us', code: 'MSFT', addedAt: '2026-12-01T00:00:00.000Z',
        decisions: [{ at: '2026-12-10T04:00:00.000Z', action: 'buy', why: '云业务利润率继续扩张而且订单可见', wrong: '云增速掉到两成以下', nextCheck: '2026-12-20' }],
      },
      {
        market: 'ndx', code: 'AAPL', addedAt: '2026-12-01T00:00:00.000Z',
        decisions: [{ at: '2026-12-03T04:00:00.000Z', action: 'plan-buy', why: '服务收入能对冲硬件周期', wrong: '服务增速转负', nextCheck: '2026-12-20' }],
      },
      {
        market: 'us', code: 'NVDA', addedAt: '2026-12-01T00:00:00.000Z',
        decisions: [{ at: '2026-12-08T04:00:00.000Z', action: 'sell', why: '估值已经透支两年增长', wrong: '数据中心订单继续加速', nextCheck: '2026-12-20' }],
      },
    ]))
    const { onSave } = renderEditor()
    await user.selectOptions(el('类型'), 'buy')
    await user.selectOptions(el('币种'), 'USD')
    await user.type(el('证券代码'), 'AAPL')
    const select = el<HTMLSelectElement>('关联判断（可选）')
    const labels = within(select).getAllByRole('option').map(o => o.textContent)
    expect(labels[0]).toBe('不关联')
    expect(labels[1]).toMatch(/准备买入 · NDX AAPL · 服务收入能对冲硬件周期/)
    expect(labels[2]).toMatch(/买入 · US MSFT · 云业务利润率继续扩张而且订单可见/)
    expect(labels.some(text => text?.includes('卖出'))).toBe(false)

    await user.selectOptions(select, select.options[1].value)
    await user.type(el(/买入毛额/), '100')
    await user.type(el('份额'), '1')
    await user.clear(el(/^汇率/))
    await user.type(el(/^汇率/), '7.2')
    await user.click(screen.getByRole('button', { name: '保存' }))
    const saved = (onSave as ReturnType<typeof vi.fn>).mock.calls[0][0] as Entry
    expect(saved.decision).toEqual({ market: 'ndx', code: 'AAPL', at: '2026-12-03T04:00:00.000Z' })

    await user.selectOptions(el('类型'), 'deposit')
    expect(screen.queryByLabelText('关联判断（可选）')).toBeNull()
    await user.selectOptions(el('类型'), 'buy')
    expect(el<HTMLSelectElement>('关联判断（可选）').value).toBe('')
  })

  it('编辑回显关联判断；候选池为空时提示可以不关联', async () => {
    const user = userEvent.setup()
    const initial: Entry = {
      id: 'keep-link',
      date: '2026-12-05',
      kind: 'buy',
      currency: 'USD',
      amount: '100.00',
      rate: '7.2',
      fee: '0.00',
      tax: '0.00',
      symbol: 'AAPL',
      shares: '1',
      decision: { market: 'us', code: 'AAPL', at: '2026-12-03T04:00:00.000Z' },
    }
    localStorage.setItem(CANDIDATES_KEY, JSON.stringify([
      {
        market: 'us', code: 'AAPL', addedAt: '2026-12-01T00:00:00.000Z',
        decisions: [{ at: '2026-12-03T04:00:00.000Z', action: 'buy', why: '服务收入能对冲硬件周期', wrong: '服务增速转负', nextCheck: '2026-12-20' }],
      },
    ]))
    const first = renderEditor({ initial })
    expect(el<HTMLSelectElement>('关联判断（可选）').value).toBe(JSON.stringify(initial.decision))
    first.unmount()

    localStorage.removeItem(CANDIDATES_KEY)
    renderEditor()
    await user.selectOptions(el('类型'), 'buy')
    expect(screen.getByText('候选池里还没有决策记录，可以不关联')).toBeTruthy()
  })

  it('改证券代码后清掉不匹配的关联，保存时拒绝把成交挂到另一只', async () => {
    const user = userEvent.setup()
    localStorage.setItem(CANDIDATES_KEY, JSON.stringify([
      {
        market: 'us', code: 'AAPL', addedAt: '2026-12-01T00:00:00.000Z',
        decisions: [{ at: '2026-12-03T04:00:00.000Z', action: 'buy', why: '服务收入能对冲硬件周期', wrong: '服务增速转负', nextCheck: '2026-12-20' }],
      },
    ]))
    const { onSave } = renderEditor()
    await user.selectOptions(el('类型'), 'buy')
    await user.selectOptions(el('币种'), 'USD')
    await user.type(el('证券代码'), 'AAPL')
    const select = el<HTMLSelectElement>('关联判断（可选）')
    await user.selectOptions(select, select.options[1].value)
    await user.clear(el('证券代码'))
    await user.type(el('证券代码'), 'MSFT')
    expect(el<HTMLSelectElement>('关联判断（可选）').value).toBe('')

    await user.selectOptions(el<HTMLSelectElement>('关联判断（可选）'), el<HTMLSelectElement>('关联判断（可选）').options[1].value)
    await user.type(el(/买入毛额/), '100')
    await user.type(el('份额'), '1')
    await user.clear(el(/^汇率/))
    await user.type(el(/^汇率/), '7.2')
    await user.click(screen.getByRole('button', { name: '保存' }))
    expect(onSave).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toBe('关联的判断是 us AAPL，与证券代码 MSFT 不是同一只')
  })

  it('^GSPC 候选可选；时区不同的 at 回显为同一条；CNY+00700 时港股判断置顶且不被 30 条截断', async () => {
    const user = userEvent.setup()
    const others = Array.from({ length: 30 }, (_, i) => ({
      market: 'us' as const,
      code: 'T' + String(i).padStart(2, '0'),
      addedAt: '2026-12-01T00:00:00.000Z',
      decisions: [{ at: `2026-12-${String(10 + (i % 10)).padStart(2, '0')}T04:00:00.000Z`, action: 'buy' as const, why: '占位理由用来挤掉旧判断', wrong: '占位证伪', nextCheck: '2026-12-20' }],
    }))
    localStorage.setItem(CANDIDATES_KEY, JSON.stringify([
      ...others,
      {
        market: 'hk', code: '00700', addedAt: '2026-11-01T00:00:00.000Z',
        decisions: [{ at: '2026-11-02T04:00:00.000Z', action: 'buy', why: '游戏流水恢复并且广告回暖', wrong: '月活连续下滑', nextCheck: '2026-12-20' }],
      },
      {
        market: 'adr', code: '^GSPC', addedAt: '2026-12-01T00:00:00.000Z',
        decisions: [{ at: '2026-12-03T02:00:00.000Z', action: 'plan-buy', why: '指数估值回到十年中枢下方', wrong: '盈利预测再度下修', nextCheck: '2026-12-20' }],
      },
    ]))
    const first = renderEditor()
    await user.selectOptions(el('类型'), 'buy')
    await user.selectOptions(el('币种'), 'CNY')
    await user.type(el('证券代码'), '00700')
    const labels = within(el<HTMLSelectElement>('关联判断（可选）')).getAllByRole('option').map(o => o.textContent)
    expect(labels[1]).toMatch(/买入 · HK 00700 · 游戏流水恢复并且广告回暖/)
    expect(labels).toHaveLength(31)
    first.unmount()

    const initial: Entry = {
      id: 'tz-link',
      date: '2026-12-05',
      kind: 'buy',
      currency: 'USD',
      amount: '100.00',
      rate: '7.2',
      fee: '0.00',
      tax: '0.00',
      symbol: 'GSPC',
      shares: '1',
      decision: { market: 'adr', code: '^GSPC', at: '2026-12-03T10:00:00+08:00' },
    }
    renderEditor({ initial })
    const echoed = el<HTMLSelectElement>('关联判断（可选）')
    expect(echoed.value).toBe(JSON.stringify({ market: 'adr', code: '^GSPC', at: '2026-12-03T02:00:00.000Z' }))
    expect(echoed.selectedOptions[0].textContent).toMatch(/准备买入 · ADR \^GSPC · 指数估值回到十年中枢下方/)
    expect(within(echoed).getAllByRole('option').some(o => o.textContent?.includes('^GSPC'))).toBe(true)
  })
})
