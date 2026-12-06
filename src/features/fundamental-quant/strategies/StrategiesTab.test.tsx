import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useEvidence, useScreen } from '../data'
import { StrategiesTab } from './StrategiesTab'
import { strategiesFixture, strategyScreenFixture } from './__fixtures__/strategies'

vi.mock('../data', () => ({ useEvidence: vi.fn(), useScreen: vi.fn() }))
const mockedUseEvidence = vi.mocked(useEvidence)
const mockedUseScreen = vi.mocked(useScreen)
beforeEach(() => mockedUseScreen.mockReturnValue({ state: 'ok', data: strategyScreenFixture }))
afterEach(() => { cleanup(); vi.resetAllMocks() })

function renderTab(): ReturnType<typeof render> {
  return render(<MemoryRouter><StrategiesTab /></MemoryRouter>)
}

describe('策略回测页签', () => {
  it('覆盖加载、错误与空状态', () => {
    mockedUseEvidence.mockReturnValue({ state: 'loading' })
    const { rerender } = renderTab()
    expect(screen.getByRole('status').textContent).toContain('正在读取')
    mockedUseEvidence.mockReturnValue({ state: 'error' })
    rerender(<MemoryRouter><StrategiesTab /></MemoryRouter>)
    expect(screen.getByRole('alert')).toBeTruthy()
    mockedUseEvidence.mockReturnValue({ state: 'ok', data: { ...strategiesFixture, items: [] } })
    rerender(<MemoryRouter><StrategiesTab /></MemoryRouter>)
    expect(screen.getByText('暂无策略回测记录。')).toBeTruthy()
  })

  it('如实区分日频扣成本和月度未扣成本，基准行与结论均由序列生成', () => {
    mockedUseEvidence.mockReturnValue({ state: 'ok', data: strategiesFixture })
    renderTab()
    const reality = document.querySelectorAll('.fq-st > section')[0]
    expect(reality.textContent).toContain('不设回撤上限')
    expect(reality.textContent).toContain('最坏会跌多少')
    expect(reality.textContent).toContain('预设：扣成本日频')
    expect(reality.textContent).toContain('基准：月度未扣成本')
    expect(reality.textContent).toContain('股票池基准（市值加权）')
    expect(reality.textContent).toContain('股票池本身也有约 20.00% 的回撤')
    expect(reality.textContent).toContain('回撤要靠仓位管理控制')
    expect(screen.getByRole('link', { name: '策略说明书里的仓位规则' }).getAttribute('href')).toBe('/invest/strategy/spec')
    expect(document.querySelector('.fq-st-method')?.textContent).toMatch(/70%/)
    expect(screen.getByText('判定徽标是什么意思')).toBeTruthy()
    expect(screen.getAllByText('对照').length).toBeGreaterThan(0)
  })

  it('卡片从截面数据取成分，路由链接不刷新页面', () => {
    mockedUseEvidence.mockReturnValue({ state: 'ok', data: strategiesFixture })
    renderTab()
    expect(screen.getByText('数据成分甲')).toBeTruthy()
    expect(screen.getByText('数据成分乙（低值优先）')).toBeTruthy()
    expect(screen.getAllByText('市值加权').length).toBeGreaterThan(0)
    expect(screen.getByText('是，挑选偏差更大')).toBeTruthy()
    expect(screen.getAllByRole('link', { name: '在选股器查看这套规则 →' })[0].getAttribute('href')).toBe('/?tab=screen&preset=cn_multi4')
    expect(screen.queryByRole('heading', { name: '单因子对照' })).toBeNull()
  })

  it('最多选四个预设，可取消全部，并绘制未扣成本净值、回撤和按年收益', () => {
    mockedUseEvidence.mockReturnValue({ state: 'ok', data: strategiesFixture })
    renderTab()
    expect(screen.getByText(/净值、回撤和按年收益均由未扣成本/).textContent).toContain('月度分组收益')
    fireEvent.click(screen.getByLabelText('盈余 + 营收惊喜'))
    fireEvent.click(screen.getByLabelText('质量'))
    expect(screen.getByLabelText('盈利收益率')).toHaveProperty('disabled', true)
    expect(screen.getByRole('img', { name: '累计净值与股票池基准（月度未扣成本，起点为 1）' })).toBeTruthy()
    expect(screen.getByRole('img', { name: '前 20% 绝对回撤（月度未扣成本）' })).toBeTruthy()
    expect(screen.getAllByText('组合全年收益').length).toBe(1)
    for (const label of ['惊喜 + 换手稳定 + 价值', '价值 + 质量 + 惊喜', '盈余 + 营收惊喜', '质量']) fireEvent.click(screen.getByLabelText(label))
    expect(screen.getByText('请至少选择一个预设。')).toBeTruthy()
  })
})
