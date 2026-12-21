import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { chartCalls } from './fakeLib'
import { TRADES, closeOnlyBars, eventsTrack, makeBars, timingTrack, tiersTrack } from './fixtures'
import { KlineMissingError } from './loader'
import KlinePanel from './KlinePanel'
import type { StrategyTrack } from './types'

vi.mock('lightweight-charts', async () => (await import('./fakeLib')).fakeLib)
const api = vi.hoisted(() => ({ track: vi.fn(), bars: vi.fn() }))
vi.mock('./trackLoader', async importActual => ({ ...(await importActual<typeof import('./trackLoader')>()), loadKlineTrack: api.track, loadKlineBars: api.bars }))

const entries = [{ entryId: 'fx-timing', label: '夹具 K1', view: 'timing' as const, summary: timingTrack().summary }]
const show = (): ReturnType<typeof render> => render(<KlinePanel rankId="fx" entries={entries} entryId="fx-timing" onEntry={() => undefined} />)

beforeEach(() => {
  chartCalls.created = 0; chartCalls.removed = 0; chartCalls.series.length = 0; chartCalls.primitives.length = 0; chartCalls.visibleRange.length = 0; chartCalls.logicalRange.length = 0
  api.track.mockReset().mockResolvedValue(timingTrack())
  api.bars.mockReset().mockResolvedValue(makeBars())
})
afterEach(cleanup)

describe('KlinePanel · timing', () => {
  it('结论、净值对照、图、读数条、说明卡、逐笔表齐全；每笔显示 ret 与 benchRet', async () => {
    show()
    expect(await screen.findByTestId('kline-canvas')).toBeTruthy()
    expect(screen.getByTestId('kline-summary').textContent).toContain('本图口径')
    expect(screen.getByTestId('kline-summary').textContent).toContain('提醒')
    expect(screen.getByTestId('kline-nav')).toBeTruthy()
    expect(screen.getByTestId('kline-readout').textContent).toContain('仓位')
    expect(screen.getByTestId('kline-why')).toBeTruthy()
    expect(screen.getByTestId('kline-ret-1').textContent).toBe('-5.0%')
    expect(screen.getByTestId('kline-benchret-1').textContent).toBe('-20.0%')
    await waitFor(() => expect(chartCalls.created).toBe(1))
    // 日 K + 持仓带 + overlay(MA200) + 仓位阶梯
    expect(chartCalls.series).toEqual(['candle', 'hist', 'line', 'line'])
  })

  it('信号空心、成交实心的图元挂到图上，前推起点有竖线和图例', async () => {
    show()
    await waitFor(() => expect(chartCalls.primitives).toHaveLength(1))
    const prim = chartCalls.primitives[0] as { markers: Array<{ kind: string; hollow: boolean }>; lines: Array<{ kind: string; day: string }> }
    expect(prim.markers.filter(m => m.kind === 'signal').every(m => m.hollow)).toBe(true)
    expect(prim.markers.filter(m => m.kind === 'exec').every(m => !m.hollow)).toBe(true)
    expect(prim.lines.map(l => l.kind)).toEqual(['forward'])
    expect(screen.getByText(/虚线 = 正式前推起点/)).toBeTruthy()
    expect(screen.getByText(/空心圆 = 信号可知日/)).toBeTruthy()
    expect(screen.getByText(/实心三角 = 模拟成交日/)).toBeTruthy()
  })

  it('区间按钮只调可视范围，不销毁重建', async () => {
    show()
    await screen.findByTestId('kline-canvas')
    await waitFor(() => expect(chartCalls.created).toBe(1))
    fireEvent.click(screen.getByRole('button', { name: '1 年' }))
    fireEvent.click(screen.getByRole('button', { name: '全部' }))
    expect(screen.getByRole('button', { name: '1 年' }).getAttribute('aria-pressed')).toBe('false')
    expect(chartCalls.created).toBe(1)
    expect(chartCalls.removed).toBe(0)
    expect(chartCalls.visibleRange.length).toBeGreaterThan(0)
  })

  it('默认不选中任何一笔，读数条显示最新一根 K 线；导航按往返笔，买入笔不写「没有收益」', async () => {
    show()
    await screen.findByTestId('kline-canvas')
    expect(screen.getByTestId('kline-live').textContent).toContain('还没有选中')
    expect(screen.getByTestId('kline-readout').textContent).toContain('最新一根 K 线')
    expect(screen.getByTestId('kline-ret-0').textContent).toBe('见卖出笔')
    expect(screen.getByTestId('kline-canvas').getAttribute('aria-label')).toContain('共 2 个往返')
  })

  it('上一笔/下一笔按钮与方向键：读数区播报往返的日期、价格、仓位、原因与收益，图放大定位', async () => {
    show()
    await screen.findByTestId('kline-canvas')
    const live = screen.getByTestId('kline-live')
    expect(live.getAttribute('aria-live')).toBe('polite')
    fireEvent.click(screen.getByRole('button', { name: '下一笔' }))
    expect(live.textContent).toContain('卖出')
    expect(live.textContent).toContain('成交价 130')
    expect(live.textContent).toContain('仓位 0%')
    expect(live.textContent).toContain('收盘 130 跌破 200 日均线 132')
    expect(live.textContent).toContain('这一往返')
    expect(live.textContent).toContain('-5.0%')
    fireEvent.click(screen.getByRole('button', { name: '下一笔' }))
    expect(live.textContent).toContain('买入')
    expect(live.textContent).toContain('目标仓位 100%')
    expect(live.textContent).toContain('持有中')
    fireEvent.keyDown(screen.getByTestId('kline-canvas'), { key: 'ArrowLeft' })
    expect(live.textContent).toContain('这一往返')
    fireEvent.keyDown(screen.getByTestId('kline-canvas'), { key: 'ArrowRight' })
    expect(live.textContent).toContain('持有中')
    expect(chartCalls.logicalRange.length).toBe(4)
    fireEvent.keyDown(screen.getByTestId('kline-canvas'), { key: 'ArrowLeft' })
    expect(screen.getByTestId('kline-why').textContent).toContain('收盘 111 站上 200 日均线 105')
    expect(screen.getByTestId('kline-why').textContent).toContain('收盘 130 跌破 200 日均线 132')
  })

  it('点逐笔表的日期定位到那个往返（买卖两行都高亮）', async () => {
    show()
    await screen.findByTestId('kline-canvas')
    fireEvent.click(within(screen.getByTestId('kline-trade-0')).getByRole('button'))
    expect(screen.getByTestId('kline-live').textContent).toContain('这一往返')
    expect(screen.getByTestId('kline-trade-0').getAttribute('aria-selected')).toBe('true')
    expect(screen.getByTestId('kline-trade-1').getAttribute('aria-selected')).toBe('true')
    expect(chartCalls.logicalRange.length).toBe(1)
  })

  it('逐笔表最新在上；对数轴按钮可切，副图 DIF/DEA 有图例', async () => {
    const t = timingTrack()
    api.track.mockResolvedValue({ ...t, overlays: [...(t.overlays ?? []), { id: 'dif', label: 'MACD DIF', type: 'line', pane: 'sub', points: [[TRADES[1].signal, 1.5]] }, { id: 'dea', label: 'MACD DEA', type: 'line', pane: 'sub', points: [[TRADES[1].signal, 1.2]] }] })
    show()
    await screen.findByTestId('kline-canvas')
    const rows = within(screen.getByTestId('kline-trades')).getAllByRole('row')
    expect(rows[1].getAttribute('data-testid')).toBe('kline-trade-2')
    expect(screen.getByText(/MACD DIF（副图，实线）/)).toBeTruthy()
    expect(screen.getByText(/MACD DEA（副图，虚线）/)).toBeTruthy()
    fireEvent.click(within(screen.getByTestId('kline-trade-0')).getByRole('button'))
    expect(screen.getByTestId('kline-live').textContent).toContain('MACD DIF 1.5')
    expect(screen.getByTestId('kline-live').textContent).toContain('MACD DEA 1.2')
    const log = screen.getByRole('button', { name: '对数轴' })
    fireEvent.click(log)
    expect(log.getAttribute('aria-pressed')).toBe('true')
  })

  it('缺高低价的标的退收盘线，不伪造 K 线', async () => {
    api.bars.mockResolvedValue(closeOnlyBars())
    show()
    await screen.findByTestId('kline-canvas')
    await waitFor(() => expect(chartCalls.series[0]).toBe('line'))
    expect(screen.getByText(/退为收盘线/)).toBeTruthy()
  })

  it('图注写复权口径、数据来源、回测与前推分段、署名', async () => {
    show()
    const cap = await screen.findByTestId('kline-caption')
    expect(cap.textContent).toContain('复权收盘价')
    expect(cap.textContent).toContain('夹具')
    expect(cap.textContent).toContain('前推，与前面的回测各自起算')
    expect(cap.textContent).toContain('TradingView Lightweight Charts')
    expect(cap.textContent).toContain('绿涨红跌')
  })

  it('A 股币种红涨绿跌', async () => {
    api.bars.mockResolvedValue(makeBars({ currency: 'CNY' }))
    show()
    expect((await screen.findByTestId('kline-caption')).textContent).toContain('红涨绿跌')
  })
})

describe('KlinePanel · 降级', () => {
  it('缺文件显示「数据尚未生成」，可重试', async () => {
    api.track.mockRejectedValueOnce(new KlineMissingError())
    show()
    const err = await screen.findByTestId('kline-error')
    expect(err.textContent).toContain('数据尚未生成')
    fireEvent.click(within(err).getByRole('button', { name: '重试' }))
    expect(await screen.findByTestId('kline-canvas')).toBeTruthy()
  })

  it('reconcile 不通过：显示文字降级条，不画图、不拉行情', async () => {
    const t = timingTrack()
    api.track.mockResolvedValue({ ...t, reconcile: { ...t.reconcile, recomputed: { ...t.reconcile.recomputed, cagr: 0.4 } } })
    show()
    const bar = await screen.findByTestId('kline-reconcile-fail')
    expect(bar.textContent).toContain('年化与原研究相差 9.00 个百分点')
    expect(bar.textContent).toContain('以卡片文字数字为准')
    expect(screen.queryByTestId('kline-canvas')).toBeNull()
    expect(screen.queryByTestId('kline-nav')).toBeNull()
    expect(api.bars).not.toHaveBeenCalled()
    expect(chartCalls.created).toBe(0)
  })

  it('行情分片缺失时，结论和净值对照仍在，给出重试', async () => {
    api.bars.mockRejectedValue(new KlineMissingError())
    show()
    expect((await screen.findByTestId('kline-bars-error')).textContent).toContain('数据尚未生成')
    expect(screen.getByTestId('kline-summary')).toBeTruthy()
    expect(screen.getByTestId('kline-nav')).toBeTruthy()
  })
})

describe('KlinePanel · events / tiers / rotation', () => {
  const as = (t: StrategyTrack): void => { api.track.mockResolvedValue(t) }
  it('events：总览 + 每个窗口一张小图 + 逐笔表，不加载图表库', async () => {
    as(eventsTrack())
    show()
    expect(await screen.findByTestId('kline-events')).toBeTruthy()
    expect(within(screen.getByTestId('kline-windows')).getAllByRole('listitem')).toHaveLength(1)
    expect(screen.getByTestId('kline-windows').textContent).toContain('这段 +3.0%，一直持有 +1.0%')
    expect(screen.getByTestId('kline-trades')).toBeTruthy()
    expect(chartCalls.created).toBe(0)
  })

  it('tiers：阶梯 + 变更表 + 净值小图', async () => {
    as(tiersTrack())
    show()
    expect(await screen.findByTestId('kline-tiers')).toBeTruthy()
    expect(within(screen.getByTestId('kline-tier-changes')).getAllByRole('row')).toHaveLength(3)
    expect(screen.getByTestId('kline-nav')).toBeTruthy()
    expect(api.bars).not.toHaveBeenCalled()
  })

  it('rotation 走轮动视图（没有 series 时不拉行情）', async () => {
    as(timingTrack({ view: 'rotation', series: [], periods: [{ decided: '2024-01', from: '2024-02', to: '2024-02', picks: [{ code: 'A', name: '甲', weight: 1 }], ret: 0.01, benchRet: 0 }] }))
    show()
    expect(await screen.findByTestId('kline-rotation')).toBeTruthy()
    expect(api.bars).not.toHaveBeenCalled()
  })
})

describe('KlinePanel · 无行情条目与默认条目', () => {
  const readings = (): StrategyTrack => timingTrack({
    entryId: 'fx-readings', view: 'events', series: [], trades: undefined, positions: undefined, nav: undefined,
    overlays: [{ id: 'vix', label: 'VIX', type: 'line', pane: 'sub', points: [['2026-12-01', 15], ['2026-12-02', 16.5]] }],
  })
  it('series 为空：不报错不重试，直接给读数表、notes 与说明句，也不拉行情', async () => {
    api.track.mockResolvedValue(readings())
    show()
    const v = await screen.findByTestId('kline-readings')
    expect(v.textContent).toContain('前推只记录读数，还没有交易，不画 K 线')
    expect(v.textContent).toContain('2026-12-02')
    expect(screen.getByTestId('kline-caption').textContent).toContain('夹具：复权收盘价') // notes 只在页脚出现一次
    expect(v.textContent).not.toContain('夹具：复权收盘价')
    expect(screen.queryByTestId('kline-bars-error')).toBeNull()
    expect(screen.queryByTestId('kline-error')).toBeNull()
    expect(api.bars).not.toHaveBeenCalled()
  })

  it('默认条目没有 series 时，换成第一个有 series 的；用户自己选的不换', async () => {
    const two = [
      { entryId: 'fx-readings', label: '只有读数', view: 'events' as const, summary: timingTrack().summary },
      { entryId: 'fx-timing', label: '夹具 K1', view: 'timing' as const, summary: timingTrack().summary },
    ]
    api.track.mockImplementation(async (id: string) => (id === 'fx-readings' ? readings() : timingTrack()))
    const onEntry = vi.fn()
    render(<KlinePanel rankId="fx" entries={two} entryId="fx-readings" picked={false} onEntry={onEntry} />)
    await waitFor(() => expect(onEntry).toHaveBeenCalledWith('fx-timing'))
    cleanup()
    const picked = vi.fn()
    render(<KlinePanel rankId="fx" entries={two} entryId="fx-readings" picked onEntry={picked} />)
    expect(await screen.findByTestId('kline-readings')).toBeTruthy()
    expect(picked).not.toHaveBeenCalled()
    // 切换按钮文字就是 index 的 label
    expect(screen.getByRole('button', { name: '只有读数' })).toBeTruthy()
  })

  it('「研究窗口末」开头的当前状态用灰色小字前缀与实时状态区分', async () => {
    const t = timingTrack()
    api.track.mockResolvedValue({ ...t, summary: { ...t.summary, current: '研究窗口末：空仓' } })
    show()
    const s = await screen.findByTestId('kline-summary')
    expect(s.querySelector('.skl-asof')?.textContent).toContain('研究窗口末')
    expect(s.textContent).toContain('空仓')
  })

  it('currentAsOf：「现在」后写明截至哪天的快照', async () => {
    const t = timingTrack()
    api.track.mockResolvedValue({ ...t, summary: { ...t.summary, currentAsOf: '2026-12-18' } })
    show()
    expect((await screen.findByTestId('kline-summary')).textContent).toContain('（截至 2026-12-18 快照）')
  })

  it('readings-only：不显示对账数字，写「前推只有读数，尚无收益」', async () => {
    const t = timingTrack()
    api.track.mockResolvedValue({ ...t, view: 'events', series: [], trades: undefined, summary: { ...t.summary, strategy: { cagr: null, mdd: null }, benchmark: { label: '—', cagr: null, mdd: null } }, reconcile: { ...t.reconcile, mode: 'readings-only', expected: { ...t.reconcile.expected, cagr: null, mdd: null }, recomputed: { ...t.reconcile.recomputed, cagr: null, mdd: null } } })
    show()
    const s = await screen.findByTestId('kline-summary')
    expect(s.textContent).toContain('前推只有读数，尚无收益')
    expect(s.textContent).not.toContain('年化')
  })

  it('同一 code 的多个分片都会加载并合并', async () => {
    const t = timingTrack()
    api.track.mockResolvedValue({ ...t, series: [{ seriesId: 'p1', code: 'FX', name: 'x', role: 'traded' }, { seriesId: 'p2', code: 'FX', name: 'x', role: 'traded' }, { seriesId: 'o', code: 'OTHER', name: 'y', role: 'benchmark' }] })
    show()
    await screen.findByTestId('kline-canvas')
    expect(api.bars.mock.calls.map(c => c[0])).toEqual(['p1', 'p2'])
  })

  it('tiers：表头区分本地满配比例与占组合目标权重', async () => {
    const t = tiersTrack()
    api.track.mockResolvedValue({ ...t, tiers: t.tiers!.map(x => ({ ...x, portfolioWeight: 0.27 })) })
    show()
    const tbl = await screen.findByTestId('kline-tier-changes')
    expect(tbl.textContent).toContain('本地满配比例')
    expect(tbl.textContent).toContain('占组合目标权重')
    expect(tbl.textContent).toContain('27%')
    expect(tbl.textContent).not.toContain('股票占比')
  })
})
