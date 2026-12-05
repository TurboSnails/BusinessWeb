import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useForward, useScreen } from '../data'
import { ForwardTab } from './ForwardTab'
import { forwardFirstFixture, forwardTwoFixture, screenFixture } from './__fixtures__/forward'

vi.mock('../data', () => ({ useForward: vi.fn(), useScreen: vi.fn() }))
const mockedUseForward = vi.mocked(useForward)
const mockedUseScreen = vi.mocked(useScreen)
afterEach(() => { cleanup(); vi.resetAllMocks() })

function mockForward(data: typeof forwardFirstFixture): void {
  mockedUseForward.mockReturnValue({ state: 'ok', data })
  mockedUseScreen.mockReturnValue({ state: 'ok', data: screenFixture })
}

describe('前推跟踪页签', () => {
  it('覆盖加载、错误与空状态', () => {
    mockedUseScreen.mockReturnValue({ state: 'loading' })
    mockedUseForward.mockReturnValue({ state: 'loading' })
    const { rerender } = render(<ForwardTab />)
    expect(screen.getByRole('status').textContent).toContain('正在读取')
    mockedUseForward.mockReturnValue({ state: 'error' })
    rerender(<ForwardTab />)
    expect(screen.getByRole('alert')).toBeTruthy()
    mockedUseForward.mockReturnValue({ state: 'ok', data: { ...forwardFirstFixture, official: [], snapshots: [] } })
    rerender(<ForwardTab />)
    expect(screen.getByText('暂无前推跟踪记录。')).toBeTruthy()
  })

  it('正式记录只显示百分数，首期日期动态展示，持股表展开后才渲染', () => {
    mockForward(forwardFirstFixture)
    render(<ForwardTab />)
    const sections = document.querySelectorAll('.fq-fw > section')
    expect(sections[0].textContent).toContain('月超额 1.23%')
    expect(sections[0].textContent).not.toContain('0.0123')
    expect(screen.getByText('首期 2026-11-26，下个月底后出第一个月结果。')).toBeTruthy()
    expect(screen.queryByText('平安银行')).toBeNull()
    expect(document.querySelectorAll('.fq-fw-holdings tbody tr')).toHaveLength(0)
    const details = document.querySelector('.fq-fw-holdings details') as HTMLDetailsElement
    details.open = true
    fireEvent(details, new Event('toggle'))
    expect(document.querySelectorAll('.fq-fw-holdings tbody tr')).toHaveLength(2)
    expect(screen.getAllByText('平安银行').length).toBeGreaterThan(0)
    expect(screen.getAllByText('质量（简化）').length).toBeGreaterThan(0)
    expect(document.querySelector('.fq-fw')?.textContent).not.toContain('QMJ')
    expect(screen.getAllByText(/非预注册，仅观察/).length).toBeGreaterThan(0)
    expect(screen.getAllByText('自 2026-12 起跟踪').length).toBeGreaterThan(0)
  })

  it('两期快照展示调入调出、换手以及各月收益和累计', () => {
    mockForward(forwardTwoFixture)
    render(<ForwardTab />)
    expect(screen.getByText('000003 新增公司')).toBeTruthy()
    expect(screen.getByText(/换手 50.00%/)).toBeTruthy()
    expect(screen.getByText('截至 2026-12-31')).toBeTruthy()
    expect(screen.getByText('截至 2027-01-31')).toBeTruthy()
    expect(screen.getAllByText('股票池基准')).toHaveLength(2)
    expect(screen.getByText('4.50%')).toBeTruthy()
  })
})
