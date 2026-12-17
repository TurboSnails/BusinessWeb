// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadDataJson } from '../../utils/dataJson'
import { CorrelationPanel } from './CorrelationPanel'
import type { Series } from './replay'
import type { Portfolio } from './types'

vi.mock('../../utils/dataJson', () => ({ loadDataJson: vi.fn() }))
const load = vi.mocked(loadDataJson)

const dayMs = 86_400_000
const days = (n: number, from = '2024-01-01') =>
  Array.from({ length: n }, (_, i) => new Date(Date.parse(`${from}T00:00:00Z`) + i * dayMs).toISOString().slice(0, 10))
const path = (rets: number[]) => rets.reduce<number[]>((a, r) => [...a, a[a.length - 1] * (1 + r)], [100])
const mk = (values: number[]): Series => ({ dates: days(values.length), values })
const base = Array.from({ length: 80 }, (_, i) => (i % 2 ? 0.02 : -0.01))
const H = (symbol: string, value: bigint, currency: Portfolio['holdings'][number]['currency'] = 'USD') =>
  ({ symbol, currency, value })
const pf = (holdings: Portfolio['holdings'], cash = 0n, asOf = '2024-03-20'): Portfolio => ({
  asOf, cash, holdings, total: cash + holdings.reduce((t, h) => t + h.value, 0n),
})

function pricesBundle() {
  const a = mk(path(base))
  const b = mk(path(base.map(v => v * 1.5)))
  const c = mk(path(base.map(v => -v)))
  return {
    prices: {
      'USD:AAA': a,
      'USD:BBB': b,
      'USD:CCC': c,
    },
  }
}

const open = () => fireEvent.click(screen.getByRole('button', { name: /组合相关性/ }))
const mount = (portfolio: Portfolio) => render(<CorrelationPanel portfolio={portfolio}/>)

beforeEach(() => {
  load.mockResolvedValue(pricesBundle())
})
afterEach(() => {
  cleanup()
  load.mockReset()
})

describe('CorrelationPanel', () => {
  it('默认收起且不请求；空组合展开也不请求', async () => {
    mount(pf([H('AAA', 10n), H('BBB', 5n)]))
    expect(screen.getByRole('button', { name: /组合相关性/ }).getAttribute('aria-expanded')).toBe('false')
    expect(load).not.toHaveBeenCalled()
    cleanup()
    mount(pf([]))
    open()
    expect(await screen.findByText(/没有可计入的证券持仓/)).toBeTruthy()
    expect(load).not.toHaveBeenCalled()
    cleanup()
    mount(pf([H('AAA', 0n)], 100n))
    open()
    expect(await screen.findByText(/没有可计入的证券持仓/)).toBeTruthy()
    expect(load).not.toHaveBeenCalled()
  })

  it('展开才加载 portfolio-correlation.json，默认 365 天窗口并显示矩阵', async () => {
    const portfolio = pf([H('AAA', 40n), H('BBB', 30n), H('CCC', 20n)], 10n)
    mount(portfolio)
    open()
    await waitFor(() => expect(load).toHaveBeenCalledWith(
      'portfolio-correlation.json',
      expect.objectContaining({ fresh: false, timeoutMs: 15000 }),
    ))
    expect(screen.getByLabelText('回看窗口')).toHaveProperty('value', '365')
    expect(screen.getByText(/2023-03-21 至 2024-03-20/)).toBeTruthy()
    const grid = await screen.findByRole('grid', { name: '组合相关性热力矩阵' })
    expect(within(grid).getAllByRole('gridcell').length).toBe(9)
    expect(screen.getByText(/原币/)).toBeTruthy()
    expect(screen.getByText(/现金不计入/)).toBeTruthy()
    expect(screen.getByText(/不预示未来/)).toBeTruthy()
    expect(screen.getByText(/缺值不填零/)).toBeTruthy()
    expect(screen.getByText(/跨市场同日/)).toBeTruthy()
    expect(screen.getByText('有效行情占总资产').closest('div')?.textContent).toMatch(/90\.00%/)
  })

  it('可点击与键盘查看配对明细；切换窗口重算', async () => {
    mount(pf([H('AAA', 40n), H('BBB', 30n), H('CCC', 20n)]))
    open()
    const cells = await screen.findAllByRole('gridcell')
    const offDiag = cells.find(c => c.getAttribute('aria-label')?.includes('AAA 与 BBB'))!
    fireEvent.click(offDiag)
    expect(screen.getByRole('status').textContent).toMatch(/AAA × BBB/)
    expect(screen.getByRole('status').textContent).toMatch(/相关系数/)
    expect(screen.getByRole('status').textContent).toMatch(/收益对/)
    expect(screen.getByRole('status').textContent).toMatch(/有效区间/)
    fireEvent.keyDown(offDiag, { key: 'ArrowRight' })
    expect(document.activeElement?.getAttribute('aria-label')).toMatch(/AAA 与 CCC/)
    fireEvent.change(screen.getByLabelText('回看窗口'), { target: { value: '90' } })
    expect(screen.getByText(/2023-12-21 至 2024-03-20/)).toBeTruthy()
    await screen.findByRole('grid')
  })

  it('缺行情标原因；加载失败可重试', async () => {
    load.mockResolvedValueOnce({
      prices: {
        'USD:AAA': mk(path(base)),
        'USD:BBB': mk(path(base.map(v => v * 2))),
      },
    })
    mount(pf([H('AAA', 50n), H('BBB', 40n), H('MISS', 30n)]))
    open()
    await screen.findByRole('grid')
    expect(screen.getByText(/缺或不可用：MISS/)).toBeTruthy()
    const miss = screen.getByRole('gridcell', { name: /AAA 与 MISS/ })
    fireEvent.click(miss)
    expect(screen.getByRole('status').textContent).toMatch(/缺行情/)
    cleanup()
    load.mockRejectedValueOnce(new Error('offline'))
    mount(pf([H('AAA', 1n), H('BBB', 1n)]))
    open()
    expect(await screen.findByRole('alert')).toBeTruthy()
    load.mockResolvedValueOnce(pricesBundle())
    fireEvent.click(screen.getByRole('button', { name: '重新读取' }))
    await screen.findByRole('grid')
    expect(load.mock.calls.at(-1)?.[1]?.fresh).toBe(true)
  })

  it('行情截止早于估值日超过 7 天时提示', async () => {
    const short = mk(path(base.slice(0, 40))) // ends ~2024-02-09
    load.mockResolvedValueOnce({
      prices: {
        'USD:AAA': short,
        'USD:BBB': short,
      },
    })
    mount(pf([H('AAA', 2n), H('BBB', 1n)], 0n, '2024-03-20'))
    open()
    const cell = await screen.findByRole('gridcell', { name: /AAA 与 BBB/ })
    fireEvent.click(cell)
    expect(screen.getByText(/早于估值日超过 7 天/)).toBeTruthy()
  })
})
