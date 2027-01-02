import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { chartCalls } from '../strategy-kline/fakeLib'
import { makeBars, makeIndex, summary, timingTrack } from '../strategy-kline/fixtures'
import { KlineMissingError } from '../strategy-kline/loader'
import { RANKING } from './data/strategy-ranking'
import StrategyRanking from './StrategyRanking'

vi.mock('lightweight-charts', async () => (await import('../strategy-kline/fakeLib')).fakeLib)
const api = vi.hoisted(() => ({ index: vi.fn(), track: vi.fn(), bars: vi.fn() }))
vi.mock('../strategy-kline/indexLoader', () => ({ loadKlineIndex: api.index }))
vi.mock('../strategy-kline/trackLoader', async importActual => ({ ...(await importActual<typeof import('../strategy-kline/trackLoader')>()), loadKlineTrack: api.track, loadKlineBars: api.bars }))

const A = RANKING.find(r => r.tier === 'A')!.id
const B = RANKING.find(r => r.tier === 'B')!.id
const twoRanks = () => {
  const i = makeIndex(A)
  i.ranks[B] = { entries: [{ entryId: 'fx-other', label: '另一条', view: 'timing', summary: summary({ ruleText: '另一条规则' }) }] }
  return i
}

beforeEach(() => {
  chartCalls.created = 0
  window.history.replaceState(null, '', '/')
  api.index.mockReset().mockResolvedValue(twoRanks())
  api.track.mockReset().mockResolvedValue(timingTrack())
  api.bars.mockReset().mockResolvedValue(makeBars())
})
afterEach(cleanup)

describe('排名卡 · 买卖与仓位图入口', () => {
  it('折叠态显示四问速览，只读 index，不请求策略轨迹和行情，不挂图表', async () => {
    render(<StrategyRanking issueFor={() => null} />)
    const quick = await screen.findByTestId(`kline-quick-${A}`)
    for (const k of [/^规则$/, /^结果/, /^对照$/, /^现在$/]) expect(within(quick).getByText(k)).toBeTruthy()
    expect(quick.textContent).toContain('共 3 笔')
    // 速览不再写「赢 N 笔」：各策略 winCount 口径不一，赚钱笔数只在面板按已平往返统一计算
    expect(quick.textContent).not.toContain('赢')
    expect(quick.textContent).toContain('年化 31.0% / 回撤 -28.0%')
    expect(quick.textContent).toContain('一直持有')
    expect(api.index).toHaveBeenCalledTimes(1)
    expect(api.track).not.toHaveBeenCalled()
    expect(api.bars).not.toHaveBeenCalled()
    expect(screen.queryByTestId('kline-skeleton')).toBeNull()
    expect(screen.getByTestId(`kline-toggle-${A}`).getAttribute('aria-expanded')).toBe('false')
  })

  it('index 未生成时不显示入口，卡片照旧', async () => {
    api.index.mockRejectedValue(new KlineMissingError())
    render(<StrategyRanking issueFor={() => null} />)
    await waitFor(() => expect(api.index).toHaveBeenCalled())
    expect(screen.queryByTestId(`kline-entry-${A}`)).toBeNull()
    expect(screen.getByTestId(`lab-ranking-row-${A}`)).toBeTruthy()
  })

  it('点开才请求轨迹和行情并挂载图表，同页一次只展开一张，URL 写 ?chart=', async () => {
    render(<StrategyRanking issueFor={() => null} />)
    fireEvent.click(await screen.findByTestId(`kline-toggle-${A}`))
    // 本文件第一次挂载要现载入图表组件，机器忙时会超过默认的 1 秒
    expect(await screen.findByTestId('kline-canvas', {}, { timeout: 5000 })).toBeTruthy()
    expect(api.track).toHaveBeenCalledTimes(1)
    expect(api.bars).toHaveBeenCalledTimes(1)
    expect(window.location.search).toBe(`?chart=${A}`)
    // 展开另一张：前一张收起
    fireEvent.click(screen.getByTestId(`kline-toggle-${B}`))
    await waitFor(() => expect(screen.queryByTestId(`kline-slot-${A}`)).toBeNull())
    expect(screen.getByTestId(`kline-slot-${B}`)).toBeTruthy()
    expect(window.location.search).toBe(`?chart=${B}`)
    // 再点一次收起，URL 清掉
    fireEvent.click(screen.getByTestId(`kline-toggle-${B}`))
    expect(screen.queryByTestId(`kline-slot-${B}`)).toBeNull()
    expect(window.location.search).toBe('')
  })

  it('加载中显示固定高度骨架屏', async () => {
    api.track.mockReturnValue(new Promise(() => undefined))
    render(<StrategyRanking issueFor={() => null} />)
    fireEvent.click(await screen.findByTestId(`kline-toggle-${A}`))
    expect(await screen.findByTestId(`kline-panel-${A}`)).toBeTruthy()
    // 骨架高度在 CSS（.skl-panel[data-skeleton] { min-height: 560px }），棘轮测试不许内联样式
    expect((screen.getByTestId(`kline-panel-${A}`) as HTMLElement).hasAttribute('data-skeleton')).toBe(true)
  })

  it('?chart=<rankId> 直达：index 到达后自动展开', async () => {
    window.history.replaceState(null, '', `/?tab=rank&chart=${A}`)
    render(<StrategyRanking issueFor={() => null} />)
    expect(await screen.findByTestId('kline-canvas')).toBeTruthy()
    expect(screen.getByTestId(`kline-toggle-${A}`).getAttribute('aria-expanded')).toBe('true')
  })

  it('pending 的卡写明原因，没有图可开', async () => {
    api.index.mockResolvedValue(makeIndex(A, { entries: [], pending: '受限数据，缺 OHLC' }))
    render(<StrategyRanking issueFor={() => null} />)
    expect((await screen.findByTestId(`kline-pending-${A}`)).textContent).toContain('受限数据，缺 OHLC')
    expect(screen.queryByTestId(`kline-toggle-${A}`)).toBeNull()
  })

  it('点开后文件缺失：显示数据尚未生成，卡片其余内容不受影响', async () => {
    api.track.mockRejectedValue(new KlineMissingError())
    render(<StrategyRanking issueFor={() => null} />)
    fireEvent.click(await screen.findByTestId(`kline-toggle-${A}`))
    expect((await screen.findByTestId('kline-error')).textContent).toContain('数据尚未生成')
    expect(screen.getByTestId(`lab-ranking-obj-${A}`)).toBeTruthy()
  })
})
