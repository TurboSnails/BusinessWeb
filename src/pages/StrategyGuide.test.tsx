import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { useRegistryList } from '../features/research-registry/useRegistry'
import StrategyGuide from './StrategyGuide'

vi.mock('../features/research-registry/useRegistry', () => ({ useRegistryList: vi.fn() }))
afterEach(cleanup)

const row = { id: 'L-093', key: 'L-093', title: '可转债轮动', date: '2026-11-30', market: 'A股', verdict: '部分成立', conclusion: '未过 R1', links: [] } as const
function open() {
  return render(<MemoryRouter initialEntries={['/invest/strategies?q=L-093']}><StrategyGuide /></MemoryRouter>)
}

it('定位双低的独立登记，再切换到外部方法和短线观察组', () => {
  vi.mocked(useRegistryList).mockReturnValue({ data: { rows: [
    { ...row, links: [] }, { ...row, key: 'L-093#2', links: [], conclusion: '前推中' },
  ] }, error: null, retry: vi.fn() })
  const { container } = open()
  expect(container.querySelectorAll('.sg-item')).toHaveLength(1)
  fireEvent.click(screen.getByText('可转债双低轮动'))
  expect(screen.getByText(/追加记录/).getAttribute('href')).toContain('%3DL-093%232')
  fireEvent.click(screen.getByRole('button', { name: '清除筛选' }))
  fireEvent.change(screen.getByLabelText('策略来源'), { target: { value: '朋友' } })
  expect(screen.getByText(/Train 创业板 Y1 并行观察/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '清除筛选' }))
  fireEvent.click(screen.getByRole('button', { name: /^短线 \d/ }))
  fireEvent.click(within(screen.getByRole('group', { name: '短线回测市场' })).getByText(/现金管理/))
  fireEvent.change(screen.getByLabelText('研究与采用'), { target: { value: '短线模拟观察' } })
  expect(screen.getByText(/闲置现金午后做一天期逆回购/)).toBeTruthy()
  fireEvent.change(screen.getByLabelText('当前建议'), { target: { value: '优先了解' } })
  expect(screen.getByRole('status').textContent).toContain('没有符合条件')
})

it('登记簿错误可重试，建议仍保留风险和来源', () => {
  const retry = vi.fn()
  vi.mocked(useRegistryList).mockReturnValue({ data: null, error: '无法读取', retry })
  open()
  fireEvent.click(screen.getByRole('button', { name: '重试' }))
  expect(retry).toHaveBeenCalledOnce()
  fireEvent.click(screen.getByRole('button', { name: '转债增强' }))
  expect(screen.getByText(/前推满 36 个月/)).toBeTruthy()
  expect(screen.getByText('12.22% / −22.6%')).toBeTruthy()
  expect(screen.getByText('4.78% / −21.9%')).toBeTruthy()
})
