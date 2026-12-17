// @vitest-environment jsdom
import React from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import InvestmentReturns from '../../pages/InvestmentReturns'
import { emptyLedger, type Ledger } from './types'
import { STORAGE_KEY, parseBackup } from './storage'
import { loadBenchmark } from './benchmarkData'

vi.mock('./benchmarkData', async importOriginal => ({
  ...await importOriginal<typeof import('./benchmarkData')>(), loadBenchmark: vi.fn(),
}))

const ledger: Ledger = {
  ...emptyLedger('2025-01-01'),
  entries: [
    { id: 'a', kind: 'opening', currency: 'CNY', symbol: 'ABC', amount: '1000.00', shares: '10', rate: '1', fee: '0.00', tax: '0.00', date: '2023-01-01' },
    { id: 'b', kind: 'deposit', currency: 'CNY', amount: '1000.00', rate: '1', fee: '0.00', tax: '0.00', date: '2024-01-01' },
  ],
  marks: [{ currency: 'CNY', symbol: 'ABC', shares: '10', amount: '1310.00' }],
}

const mount = () => render(<MemoryRouter><InvestmentReturns /></MemoryRouter>)
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const row = (label: string) => within(screen.getByText(label).closest('tr')!)
afterEach(() => { cleanup(); vi.resetAllMocks(); localStorage.removeItem(STORAGE_KEY) })

describe('收益率与基准联调', () => {
  it('分别匹配累计与年化，补足外部资金前估值后持久化，切换时旧基准不泄漏', async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ledger))
    vi.mocked(loadBenchmark).mockResolvedValueOnce({
      prices: [['2022-12-30', 100], ['2023-12-29', 100], ['2024-12-31', 105]], fx: [], source: '测试指数',
    }).mockRejectedValueOnce(new Error('offline'))
    mount()
    await screen.findByText('+5.00%')
    expect(row('累计 TWR').getAllByText('—')).toHaveLength(2)
    expect(row('年化 XIRR').getByText('+9.98%')).toBeTruthy()
    expect(row('净收益（元）').getByText('+210.00')).toBeTruthy()
    click('补充资金变动前估值')
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '1100' } })
    click('保存')
    expect(parseBackup(localStorage.getItem(STORAGE_KEY)!).flowValues).toEqual([{ id: 'b', amount: '1100.00' }])
    expect(row('累计 TWR').getByText('+21.00%')).toBeTruthy()
    await screen.findByText(/基准数据暂不可用/)
    vi.mocked(loadBenchmark).mockResolvedValueOnce({ prices: [['2022-12-30', 100], ['2023-12-29', 100], ['2024-12-31', 110]], fx: [], source: '测试指数' })
    click('重试')
    await screen.findByText('+11.00 个百分点')
    vi.mocked(loadBenchmark).mockRejectedValue(new Error('offline'))
    fireEvent.change(screen.getByRole('combobox', { name: /对比基准/ }), { target: { value: 'spy' } })
    expect(screen.queryByText('+11.00 个百分点')).toBeNull()
    await waitFor(() => expect(vi.mocked(loadBenchmark).mock.calls.at(-1)?.[0]).toBe('spy'))
    await screen.findByText(/基准数据暂不可用/)
    click('编辑资金变动前估值')
    click('取消')
    await screen.findByText(/基准数据暂不可用/)
    expect((screen.getByRole('combobox', { name: /对比基准/ }) as HTMLSelectElement).value).toBe('spy')
  })
})
