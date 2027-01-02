import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useForward, useScreen } from '../data'
import { forwardScreenNotice } from '../integrity'
import { ForwardTab } from './ForwardTab'
import { forwardFirstFixture, forwardTwoFixture, screenFixture } from './__fixtures__/forward'

vi.mock('../data', () => ({ useForward: vi.fn(), useScreen: vi.fn() }))
vi.mock('../integrity', () => ({ forwardScreenNotice: vi.fn() }))
const mockedUseForward = vi.mocked(useForward)
const mockedUseScreen = vi.mocked(useScreen)
const mockedForwardScreenNotice = vi.mocked(forwardScreenNotice)
afterEach(() => { cleanup(); vi.resetAllMocks() })

function mockForward(data: typeof forwardFirstFixture): void {
  mockedUseForward.mockReturnValue({ state: 'ok', data })
  mockedUseScreen.mockReturnValue({ state: 'ok', data: screenFixture })
  mockedForwardScreenNotice.mockReturnValue(null)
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
    expect(screen.getByText('首期选股日为 2026-11-26，首个观察月为 2026-12。目前尚无月度收益记录。')).toBeTruthy()
    expect(screen.getByRole('heading', { name: '页面观察的模拟收益' })).toBeTruthy()
    expect(screen.getByText('暂无可比较的相邻月持仓。')).toBeTruthy()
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
    expect(screen.getByText(/目标换手 50.00%/)).toBeTruthy()
    expect(screen.queryByText(/盈利收益率（行业市值中性） · 目标换手/)).toBeNull()
    expect(screen.getByText(/盈利收益率（行业市值中性） · 2026-12-31 · 1 只/)).toBeTruthy()
    expect(screen.getByText('截至 2026-12-31')).toBeTruthy()
    expect(screen.getByText('截至 2027-01-31')).toBeTruthy()
    expect(screen.getAllByText('股票池基准')).toHaveLength(2)
    expect(screen.getByText('4.50%')).toBeTruthy()
  })

  it('显示冻结时点和回填状态，回填月不展示累计', () => {
    const [first, second] = forwardTwoFixture.snapshots
    mockForward({ ...forwardTwoFixture, snapshots: [{ ...first, frozenAt: '2026-12-05T00:00:00Z' }, second] })
    render(<ForwardTab />)
    expect(document.querySelector('time[datetime="2026-12-05T00:00:00Z"]')).toBeTruthy()
    expect(screen.getByText(/该观察月开始时名单尚未冻结/)).toBeTruthy()
    const backfilledMonth = screen.getByRole('heading', { name: /截至 2026-12-31.*回填观察/ }).parentElement!
    expect(within(backfilledMonth).getByText('10.00%')).toBeTruthy()
    expect(within(backfilledMonth).getAllByText('—')).toHaveLength(6)
    expect(screen.queryByText('4.50%')).toBeNull()
  })

  it('即使尚无收益，也标明跨月才冻结的名单', () => {
    const [first] = forwardFirstFixture.snapshots
    mockForward({ ...forwardFirstFixture, snapshots: [{ ...first, frozenAt: '2026-11-30T16:00:00Z' }] })
    render(<ForwardTab />)
    expect(screen.getByText(/观察月开始后冻结/)).toBeTruthy()
  })

  it('选股文件无法互证时保留独立前推原始记录，并显示时效和匹配提示', () => {
    mockForward(forwardTwoFixture)
    mockedUseForward.mockReturnValue({ state: 'ok', data: forwardTwoFixture, notice: '页面前推快照有延迟。' })
    mockedForwardScreenNotice.mockReturnValue('选股快照与前推名单无法互证。')
    render(<ForwardTab />)
    expect(screen.getByRole('status').textContent).toBe('页面前推快照有延迟。')
    expect(screen.getByText('选股快照与前推名单无法互证。')).toBeTruthy()
    expect(screen.getByText('000003 名称待补')).toBeTruthy()
    expect(screen.queryByText('000003 新增公司')).toBeNull()
    expect(screen.getByText(/月超额 1.23%/)).toBeTruthy()
    expect(screen.getByText('4.50%')).toBeTruthy()
  })
})
