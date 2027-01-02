import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useEvidence, useScreen } from '../data'
import { StrategiesTab } from './StrategiesTab'
import { strategiesFixture, strategyScreenFixture } from './__fixtures__/strategies'

vi.mock('../data', () => ({ useEvidence: vi.fn(), useScreen: vi.fn() }))
const mockedUseEvidence = vi.mocked(useEvidence)
const mockedUseScreen = vi.mocked(useScreen)
beforeEach(() => {
  mockedUseEvidence.mockReturnValue({ state: 'ok', data: strategiesFixture })
  mockedUseScreen.mockReturnValue({ state: 'ok', data: strategyScreenFixture })
})
afterEach(() => { cleanup(); vi.resetAllMocks() })

function renderTab(): ReturnType<typeof render> {
  return render(<MemoryRouter><StrategiesTab /></MemoryRouter>)
}

const linkName = '在选股器查看当期规则 →'
const navTitle = '累计净值（月度未扣成本，期初基数为 1）'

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

  it('并列给出日频、月度绝对和月度相对回撤，25% 只作读数参考', () => {
    renderTab()
    const reality = screen.getByRole('region', { name: '每套规则跌过多少、赚过多少' })
    expect(reality.textContent).toContain('扣成本日频')
    expect(reality.textContent).toContain('月度未扣成本')
    expect(reality.textContent).toContain('股票池基准绝对最大回撤')
    expect(reality.textContent).toContain('与 25% 参考线对照，已知相对回撤中5 套低于')
    const row = within(reality).getByRole('row', { name: /惊喜 \+ 换手稳定 \+ 价值/ })
    expect(within(row).getAllByRole('cell').slice(1, 5).map(cell => cell.textContent)).toEqual([
      '-70.00%', '-5.00%', '-20.00%', '0.00%',
    ])
    expect(screen.getByRole('link', { name: '策略说明书里的仓位规则' }).getAttribute('href')).toBe('/invest/strategy/spec')
    expect(document.querySelector('.fq-st-method')?.textContent).toMatch(/70%/)
    expect(screen.getByText('判定徽标是什么意思')).toBeTruthy()
  })

  it('根据当前证据报告超过、达到、低于和缺失，零或缺失的基准不会给出相对回撤', () => {
    const items = strategiesFixture.items.slice(0, 4).map((item, index) => ({
      ...item,
      series: { ...item.series, topCap: [[-0.30, 0, 0], [-0.25, 0, 0], [0, 0, 0], [0, 0, 0]][index], univCap: index === 3 ? [-1, 0, 0] : [0, 0, 0] },
    }))
    mockedUseEvidence.mockReturnValue({ state: 'ok', data: { ...strategiesFixture, items } })
    renderTab()
    expect(screen.getByText(/已知相对回撤中/).textContent).toContain('1 套超过，1 套达到，1 套低于。另有 1 套资料缺失。')
  })

  it('所有回撤缺失时不按零处理，也不生成极值范围', () => {
    const item = strategiesFixture.items[0]
    const absent = {
      ...item,
      explore: { ...item.explore, bt: { ...item.explore.bt, cap: { ...item.explore.bt.cap, topMaxdd: null } } },
      series: { ...item.series, date: [], topCap: [], univCap: [] },
    }
    mockedUseEvidence.mockReturnValue({ state: 'ok', data: { ...strategiesFixture, items: [absent] } })
    renderTab()
    expect(screen.getByRole('heading', { name: '日频绝对回撤资料缺失' })).toBeTruthy()
    expect(screen.getByText(/相对回撤资料缺失，无法与 25% 参考线比较/)).toBeTruthy()
    expect(screen.getByTestId('strategies-tab').textContent).not.toMatch(/NaN|Infinity/)
  })

  it('卡片只显示匹配的截面成分和当期链接', () => {
    renderTab()
    expect(screen.getByText('数据成分甲')).toBeTruthy()
    expect(screen.getByText('数据成分乙（低值优先）')).toBeTruthy()
    expect(screen.getAllByText('市值加权').length).toBeGreaterThan(0)
    expect(screen.getByText('是，挑选偏差更大')).toBeTruthy()
    expect(screen.getByRole('link', { name: linkName }).getAttribute('href')).toBe('/?tab=screen&preset=cn_multi4')
    expect(screen.queryByRole('heading', { name: '单因子对照' })).toBeNull()
  })

  it.each([
    { verdict: 'gate1_failed' as const },
    { verdictMetric: 'tmu_ew' as const },
    { posthoc: false },
    { verdictSource: '另一来源' },
  ])('同名筛选预设存在差异时保留历史卡片 %o', override => {
    const presets = strategyScreenFixture.presets.map(meta => ({ ...meta, ...override }))
    mockedUseScreen.mockReturnValue({ state: 'ok', data: { ...strategyScreenFixture, presets } })
    renderTab()
    expect(screen.queryByText('数据成分甲')).toBeNull()
    expect(screen.queryByRole('link', { name: linkName })).toBeNull()
    expect(screen.getByText(/历史记录与当期选股器的判定/)).toBeTruthy()
    expect(screen.getByRole('heading', { name: '惊喜 + 换手稳定 + 价值' })).toBeTruthy()
  })

  it('链接所在区块显示筛选快照提示', () => {
    mockedUseScreen.mockReturnValue({ state: 'ok', data: strategyScreenFixture, notice: '当前名单更新滞后。' })
    renderTab()
    const cards = screen.getByRole('region', { name: /套规则，一套一套看/ })
    expect(within(cards).getByRole('status').textContent).toBe('当前名单更新滞后。')
    expect(within(cards).getByRole('link', { name: linkName })).toBeTruthy()
  })

  it('无法读取筛选时仍能查看历史', () => {
    mockedUseScreen.mockReturnValue({ state: 'error' })
    renderTab()
    expect(screen.queryByRole('link', { name: linkName })).toBeNull()
    expect(screen.getByText(/暂时无法读取选股器数据/)).toBeTruthy()
    expect(screen.getByRole('img', { name: navTitle })).toBeTruthy()
  })

  it('最多选四个预设，可取消全部，并标明实际收益期数', () => {
    renderTab()
    expect(screen.getByText(/净值、回撤和按年分组的期间收益均由未扣成本/).textContent).toContain('月度分组收益')
    fireEvent.click(screen.getByLabelText('盈余 + 营收惊喜'))
    fireEvent.click(screen.getByLabelText('质量'))
    expect(screen.getByLabelText('盈利收益率')).toHaveProperty('disabled', true)
    expect(screen.getByRole('img', { name: navTitle })).toBeTruthy()
    expect(screen.getByRole('img', { name: '前 20% 绝对回撤（月度未扣成本）' })).toBeTruthy()
    expect(screen.getByText('组合期间收益')).toBeTruthy()
    expect(screen.getAllByText('2016-11 至 2016-12（2 期）')).toHaveLength(4)
    for (const label of ['惊喜 + 换手稳定 + 价值', '价值 + 质量 + 惊喜', '盈余 + 营收惊喜', '质量']) fireEvent.click(screen.getByLabelText(label))
    expect(screen.getByText('请至少选择一个预设。')).toBeTruthy()
  })

  it('不同日期、不同基准分为独立图组，各自保留基准', () => {
    const [a, b, c] = strategiesFixture.items
    const items = [a,
      { ...b, series: { ...b.series, date: ['2016-12-31', '2017-01-31', '2017-02-28'] } },
      { ...c, series: { ...c.series, univCap: [-0.35, 0, 0] } },
    ]
    mockedUseEvidence.mockReturnValue({ state: 'ok', data: { ...strategiesFixture, items } })
    renderTab()
    fireEvent.click(screen.getByLabelText(c.label))
    expect(screen.getByText(/以下分组展示/)).toBeTruthy()
    expect(screen.getAllByRole('img', { name: navTitle })).toHaveLength(3)
    expect(screen.getAllByText('本组股票池基准')).toHaveLength(3)
    const reality = screen.getByRole('region', { name: '每套规则跌过多少、赚过多少' })
    expect(within(reality).getByRole('row', { name: /盈余 \+ 营收惊喜/ }).textContent).toContain('-35.00%')
  })
})
