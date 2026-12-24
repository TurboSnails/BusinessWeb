import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import TrainLongBacktests from './TrainLongBacktests'
import results from '../../docs/research/train-long-backtests/results.json'

describe('Train 长历史回测', () => {
  it('可在长历史指数、实际 ETF、网格与逐年明细之间切换', async () => {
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
    // 方案卡片：复刻 Train 网格详情页的全期指标与年度表现
    const cards = screen.getByTestId('train-plan-cards')
    expect(within(cards).getByRole('heading', { name: '沪深300（000300）· 三个方案' })).toBeTruthy()
    const hsCard = within(cards).getByTestId('train-plan-hs')
    expect(within(hsCard).getByText(`${hs300.from} — ${hs300.to}`, { exact: false })).toBeTruthy()
    for (const label of ['累计收益', '年化收益', '最大回撤', '卡玛比率', '一直持有', '完成交易', '胜率', '盈亏比', '单笔最好', '单笔最差']) {
      expect(within(hsCard).getByText(label)).toBeTruthy()
    }
    expect(within(hsCard).getByText(`+${(hs300.total * 100).toFixed(1)}%`)).toBeTruthy()
    expect(within(cards).getAllByText('卡玛最优')).toHaveLength(1)
    const toggle = within(hsCard).getByRole('button', { name: /年度表现/ })
    await waitFor(() => expect((toggle as HTMLButtonElement).disabled).toBe(false))
    expect(within(hsCard).getByText(/年盈利/)).toBeTruthy()
    fireEvent.click(toggle)
    const yearTable = within(hsCard).getByRole('region', { name: '沪深 300 择时年度回测明细' })
    for (const col of ['年份', '收益', '最大回撤', '一直持有', '完成交易（赚 / 亏）', '胜率', '盈亏比', '单笔平均', '单笔最好 / 最差']) {
      expect(within(yearTable).getByRole('columnheader', { name: col })).toBeTruthy()
    }
    expect(within(yearTable).getByRole('row', { name: /^2008/ })).toBeTruthy()
    fireEvent.change(screen.getByLabelText('回测窗口'), { target: { value: 'early' } })
    fireEvent.change(plan, { target: { value: 'cyb' } })
    expect(within(table).queryByText(/2005/)).toBeNull()
  })

  it('第一屏先说这是历史测试，细节收起', () => {
    render(<MemoryRouter><TrainLongBacktests /></MemoryRouter>)
    const card = screen.getByTestId('train-card')
    expect(card.textContent).toContain('这是历史测试，照着做不保证赚钱')
    expect(card.textContent).toContain('最多跌过')
    for (const id of ['train-summary', 'train-results', 'train-plan']) expect(document.querySelector(`#${id} > details`)).toHaveProperty('open', false)
    fireEvent.click(screen.getByRole('button', { name: '查看创业板择时（Y1）明细' }))
    expect(document.querySelector('#train-results > details')).toHaveProperty('open', true)
  })

  it('2021 年起可直接打开，并切换完整窗口样本', () => {
    render(<MemoryRouter initialEntries={['/invest/train-backtests?window=since2021&coverage=full']}><TrainLongBacktests /></MemoryRouter>)
    expect(screen.getByText('32 / 40 同时做到年化更高、回撤更浅', { selector: 'article:first-child p' })).toBeTruthy()
    fireEvent.click(screen.getByRole('checkbox', { name: '只看覆盖整个窗口的标的' }))
    // 比例复权后创业板择时 Y1 也是 68 / 91，只核对第一张（沪深 300 择时）卡片
    expect(screen.getByText('68 / 91 同时做到年化更高、回撤更浅', { selector: 'article:first-child p' })).toBeTruthy()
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
