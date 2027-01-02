// @vitest-environment jsdom
import React from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { Board } from './model'
import { realRegistry } from '../research-registry/realRegistry.fixture'
import { useRegistryList } from '../research-registry/useRegistry'

const load = vi.hoisted(() => vi.fn())
const posture = vi.hoisted(() => vi.fn())
vi.mock('./model', () => ({ loadBoards: load }))
vi.mock('./posture', () => ({ useDeskPosture: posture }))
vi.mock('../research-registry/useRegistry', () => ({ useRegistryList: vi.fn() }))
import { HomeMarket } from './HomeMarket'

const registry = vi.mocked(useRegistryList)
const confirmedRegistry = { data: realRegistry, error: null, loading: false, retry: vi.fn() }

const ids = ['valuation', 'macro', 'liquidity', 'earnings', 'trend', 'themes'] as const
const board = (market: Board['market'], label: string, date = '2026-12-17', opts: { stress?: Board['stress'] } = {}): Board => ({
  market, day: '2026-12-18', daily: [], unavailable: [],
  stress: opts.stress, readings: ids.map(id => ({ id, state: '正常', observation: '', counter: '', to: '/x',
    metrics: [{ label: id === 'valuation' ? label : '指标', unit: '', source: 's', frequency: '日', note: '', points: [[date, 12.5]] }] })),
})
const tick = () => new Promise(r => setTimeout(r, 0))
const homeMarket = () => <MemoryRouter><HomeMarket /></MemoryRouter>
const mount = () => render(homeMarket())
const expand = async () => fireEvent.click(await screen.findByRole('button', { name: /^再看 4 项/ }))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 18, 12))
  load.mockImplementation(async (m: Board['market']) => [board(m, m + '估值')])
  posture.mockReturnValue({ data: undefined, retry: vi.fn() })
  registry.mockReturnValue(confirmedRegistry)
})
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.useRealTimers() })

describe('HomeMarket', () => {
  it('标题与固定入口', async () => {
    mount()
    expect(screen.getByRole('heading', { level: 2, name: '投资决策仪表盘' })).toBeTruthy()
    expect(screen.getByRole('link', { name: /投资决策仪表盘/ }).getAttribute('href')).toBe('/invest/dashboard')
    fireEvent.click(screen.getByRole('tab', { name: 'A股' }))
    expect(screen.getByRole('link', { name: /投资决策仪表盘/ }).getAttribute('href')).toBe('/invest/dashboard?market=cn')
    fireEvent.click(screen.getByRole('tab', { name: 'QQQ' }))
    expect(screen.getByRole('link', { name: /投资决策仪表盘/ }).getAttribute('href')).toBe('/invest/dashboard?market=us&etf=qqq')
    fireEvent.click(screen.getByRole('tab', { name: 'SPY' }))
    expect(screen.getByRole('link', { name: /全球对照/ }).getAttribute('href')).toBe('/invest/dashboard?market=global')
    expect(screen.getByRole('link', { name: /综合策略/ }).getAttribute('href')).toBe('/invest/strategy')
    expect(screen.getByRole('link', { name: /策略失效监测/ }).getAttribute('href')).toBe('/invest/strategy-health')
    expect(screen.getByRole('link', { name: /宏观攻守 · 美国/ }).getAttribute('href')).toBe('/invest/macro-posture?market=us')
    expect(screen.getByRole('link', { name: /全球市场有没有突然一起变差/ }).getAttribute('href')).toContain('view=stress')
    await expand()
    expect(screen.getAllByRole('listitem')).toHaveLength(6)
  })

  it('市场标签页支持左右键与首尾键，焦点跟随选中项', async () => {
    mount()
    const spy = screen.getByRole('tab', { name: 'SPY' })
    spy.focus()
    fireEvent.keyDown(spy, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'QQQ', selected: true }))
    fireEvent.keyDown(document.activeElement!, { key: 'End' })
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: '港股', selected: true }))
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'SPY', selected: true }))
    expect(screen.getByRole('tabpanel', { name: 'SPY' })).toBeTruthy()
  })

  it('默认只露前两项读数，按钮写明还有哪几项', async () => {
    mount()
    const more = await screen.findByRole('button', { name: /^再看 4 项：/ })
    expect(screen.getAllByRole('listitem')).toHaveLength(2)
    fireEvent.click(more)
    expect(screen.getAllByRole('listitem')).toHaveLength(6)
    fireEvent.click(screen.getByRole('button', { name: '收起，只看前 2 项' }))
    expect(screen.getAllByRole('listitem')).toHaveLength(2)
  })

  it('六维读数带日期并可点进专题', async () => {
    mount()
    await expand()
    expect(screen.getAllByRole('listitem')).toHaveLength(6)
    expect(screen.getByRole('link', { name: /贵不贵专题/ }).getAttribute('href')).toContain('/invest/index-valuation')
    expect(screen.getAllByText('2026-12-17')).toHaveLength(6)
  })

  it('从链接恢复市场，变化只按同一指标的有效比较日计算',async()=>{
    const data = board('qqq','纳指估值')
    data.readings[0].metrics[0].points.unshift(['2026-12-10',11])
    load.mockResolvedValueOnce([data])
    render(<MemoryRouter initialEntries={['/invest?market=qqq']}><HomeMarket/></MemoryRouter>)
    expect(await screen.findByText(/较上周 \+1.5/)).toBeTruthy()
    expect(screen.getByRole('tab', { name: 'QQQ' }).getAttribute('aria-selected')).toBe('true')
  })

  it('过期读数标待更新', async () => {
    load.mockImplementation(async (m: Board['market']) => [board(m, 'x', '2026-11-01')])
    mount()
    await expand()
    expect(screen.getAllByText('待更新')).toHaveLength(6)
  })

  it('加载失败给重试，重试后恢复', async () => {
    load.mockRejectedValueOnce(new Error('x'))
    mount()
    const retry = await screen.findByRole('button', { name: '重试六维读数' })
    fireEvent.click(retry)
    await expand()
    expect(screen.getAllByRole('listitem')).toHaveLength(6)
  })

  it('快速切换时旧请求不覆盖新市场', async () => {
    let slow!: (b: Board[]) => void
    load.mockImplementationOnce(() => new Promise(r => { slow = r }))
    mount()
    await waitFor(() => expect(load).toHaveBeenCalled())
    fireEvent.click(screen.getByRole('tab', { name: 'QQQ' }))
    await waitFor(() => expect(screen.getByRole('list').getAttribute('aria-label')).toContain('QQQ'))
    slow([board('us', '旧SPY估值')])
    await tick()
    expect(screen.queryByText(/旧SPY估值/)).toBeNull()
    expect(screen.getByText(/qqq估值/)).toBeTruthy()
    expect(screen.getByRole('tab', { name: 'QQQ' }).getAttribute('aria-selected')).toBe('true')
  })

  it('宏观攻守失败可重试', async () => {
    const retry = vi.fn()
    posture.mockReturnValue({ data: null, retry })
    mount()
    fireEvent.click(await screen.findByRole('button', { name: '重试宏观攻守' }))
    expect(retry).toHaveBeenCalled()
  })

  it('研究登记不可用时隐藏攻守档位，六维读数仍可读', async () => {
    posture.mockReturnValue({ data: { summary: { date: '2026-12-17', final: 'lean-defense', official: false } }, retry: vi.fn() })
    const retry = vi.fn()
    registry.mockReturnValue({ ...confirmedRegistry, error: 'offline', retry })
    const { rerender } = mount()
    const card = within(screen.getByRole('group', { name: '宏观攻守' }))
    expect(card.getByText(/登记簿暂时无法读取/)).toBeTruthy()
    expect(card.queryByText('偏防守')).toBeNull()
    expect(await screen.findByRole('list')).toBeTruthy()
    fireEvent.click(card.getByRole('button', { name: '重试研究登记' }))
    expect(retry).toHaveBeenCalledOnce()

    registry.mockReturnValue(confirmedRegistry)
    rerender(homeMarket())
    expect(card.getByText('偏防守')).toBeTruthy()
  })

  it('压力信号缺失给重试并重新请求；有数据时显示警报名称、比例与日期', async () => {
    mount()
    const retry = await screen.findByRole('button', { name: '重试压力信号' })
    const calls = load.mock.calls.length
    fireEvent.click(retry)
    await waitFor(() => expect(load.mock.calls.length).toBeGreaterThan(calls))
    expect(load.mock.calls.at(-1)?.[3]).toBe(true)
    cleanup()
    const latest = { date: '2026-12-16', n: 20, hits: 4, hitNames: [], missingNames: [], share: 0.2, triggered: false, on: false }
    load.mockImplementation(async (m: Board['market']) => [board(m, 'x', '2026-12-17', { stress: { latest, lastHit: null, stale: false, partial: false, recent: [] } })])
    mount()
    await waitFor(() => expect(screen.getByText('2026-12-16')).toBeTruthy())
    expect(screen.getByRole('link', { name: /全球市场有没有突然一起变差/ })).toBeTruthy()
    expect(screen.getByText(/各国监测的项目里，20% 最近两周突然变差。这个提醒不改变本月股票比例。/)).toBeTruthy()
  })

  it('六张卡片原地打开，关闭后可以继续选其他维度',async()=>{
    mount()
    await expand()
    const buttons = await screen.findAllByRole('button',{name:/^查看.+详情$/})
    expect(buttons).toHaveLength(6)
    for(const button of buttons) {
      fireEvent.click(button)
      const dialog = screen.getByRole('dialog')
      expect(dialog.textContent).toContain(button.getAttribute('aria-label')!.slice(2,-2))
      expect(dialog.textContent).toContain('样本不足')
      fireEvent.click(screen.getByRole('button',{name:'关闭'}))
      expect(screen.queryByRole('dialog')).toBeNull()
    }
  })

  it('不出现金额与账户字样', async () => {
    mount()
    await expand()
    expect(screen.getAllByRole('listitem')).toHaveLength(6)
    expect(document.body.textContent).not.toMatch(/账户|示例|复盘历史|历史快照|¥/)
  })

  it('优先展示预警，按状态筛选后可以原地核对依据，换市场恢复全量', async () => {
    const data = board('us', '测试估值')
    data.readings[0].state = '估值偏高'
    data.readings[3].state = '盈利下行'
    data.readings[4].state = '宽度过半'
    load.mockResolvedValueOnce([data])
    const { container } = mount()
    const alert = await screen.findByRole('button', { name: '风险预警 1' })
    expect(container.querySelector('.hm-focus')?.getAttribute('data-tone')).toBe('risk')
    fireEvent.click(alert)
    expect(screen.getAllByRole('listitem')).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: '查看公司赚不赚钱详情' }))
    expect(screen.getByRole('dialog').textContent).toContain('赚的钱在变少')
    fireEvent.click(screen.getByRole('button', { name: '关闭' }))
    fireEvent.click(screen.getByRole('button', { name: '需关注 1' }))
    expect(screen.getByText('偏贵')).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: 'A股' }))
    await expand()
    expect(screen.getAllByRole('listitem')).toHaveLength(6)
    expect(screen.getByRole('button', { name: '全部 6' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('纳指估值按远期 PE 判断，首页和打开的详情都指向同一指标', async () => {
    const data = board('qqq','滚动估值')
    const valuation = data.readings[0]
    valuation.state = '估值偏高'
    valuation.metrics.push({ ...valuation.metrics[0], label: '纳指100远期PE', points: [['2026-12-16', 21.4]] })
    load.mockResolvedValueOnce([data])
    render(<MemoryRouter initialEntries={['/invest?market=qqq']}><HomeMarket /></MemoryRouter>)
    const entry = await screen.findByRole('button', { name: '查看贵不贵详情', description: /纳指100远期PE.*21\.4/ })
    expect(entry.closest('li')?.textContent).toContain('21.4')
    expect(entry.closest('li')?.textContent).not.toContain('滚动估值')
    fireEvent.click(entry)
    expect((screen.getByRole('dialog').querySelector('select') as HTMLSelectElement).selectedOptions[0].textContent).toContain('纳指100远期PE')
  })

  it('走势只用最近 30 个观测值，样本不足时不画线', async () => {
    const data = board('us', '测试估值')
    data.readings[0].metrics[0].points = Array.from({length: 31}, (_, i) =>
      [new Date(Date.UTC(2026, 11, 18-i)).toISOString().slice(0,10), 100-i] as [string, number]).reverse()
    load.mockResolvedValueOnce([data])
    const { container } = mount()
    await screen.findByRole('button', { name: '查看贵不贵详情' })
    const lines = container.querySelectorAll('.hm-trend polyline')
    expect(lines).toHaveLength(1)
    expect(lines[0].getAttribute('points')?.split(' ')).toHaveLength(30)
    expect(container.querySelector('.hm-trend svg title')?.textContent).toContain('2026-11-19 至 2026-12-18')
  })
})
