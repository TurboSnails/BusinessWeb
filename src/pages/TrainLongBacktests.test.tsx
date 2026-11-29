import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import TrainLongBacktests from './TrainLongBacktests'
import results from '../../docs/research/train-long-backtests/results.json'

describe('Train 长历史回测', () => {
  it('可在长历史指数、实际 ETF、网格与逐年明细之间切换', () => {
    render(<MemoryRouter><TrainLongBacktests /></MemoryRouter>)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Train 策略长历史回测')
    expect(screen.getByRole('link', { name: '打开原 Train 策略' }).getAttribute('href')).toBe('/train/')
    const sample = screen.getByLabelText('行情样本')
    const plan = screen.getByLabelText<HTMLSelectElement>('标的明细')
    fireEvent.change(plan, { target: { value: 'grid' } })
    expect(screen.getByRole('columnheader', { name: '峰值占用本金' })).toBeTruthy()
    fireEvent.change(sample, { target: { value: 'index' } })
    expect(plan.value).toBe('hs')
    expect(screen.queryByRole('option', { name: '网格参数模拟' })).toBeNull()
    fireEvent.change(screen.getByLabelText('筛选标的'), { target: { value: '000300' } })
    const table = screen.getByRole('region', { name: '波段回测结果' })
    const hs300 = results.items.find(item => item.code === '000300')!.results.all.hs!
    expect(within(table).getByText(`${hs300.from} 至 ${hs300.to}`)).toBeTruthy()
    expect(within(table).getAllByRole('row')).toHaveLength(2)
    expect(screen.getByText('沪深300（000300）逐年对照')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('回测窗口'), { target: { value: 'early' } })
    fireEvent.change(plan, { target: { value: 'cyb' } })
    expect(within(table).queryByText(/2005/)).toBeNull()
  })

  it('2021 年起可直接打开，并切换完整窗口样本', () => {
    render(<MemoryRouter initialEntries={['/invest/train-backtests?window=since2021&coverage=full']}><TrainLongBacktests /></MemoryRouter>)
    expect(screen.getByText('31 / 40 同时做到年化更高、回撤更浅', { selector: 'article:first-child p' })).toBeTruthy()
    fireEvent.click(screen.getByRole('checkbox', { name: '只看覆盖整个窗口的标的' }))
    expect(screen.getByText('68 / 91 同时做到年化更高、回撤更浅')).toBeTruthy()
  })

  it('使用独立的冻结构件，并为创业板择时保留真实的数据边界', () => {
    expect(results.items).toHaveLength(results.requested)
    expect(results.missing).toEqual([])
    expect(results.items.filter(x => x.kind === 'etf')).toHaveLength(92)
    expect(results.items.filter(x => x.kind === 'index')).toHaveLength(17)
    for (const item of results.items) {
      expect(item.lastBar).toBe(results.end)
      expect(item.results.all.cyb?.from >= results.coverage[item.kind === 'etf' ? 'etf' : 'index'].cyb).toBe(true)
      if (item.kind === 'index') expect(item.results.all.grid).toBeNull()
    }
  })
})
