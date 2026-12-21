// L-152 多腿：真实数据回归（文件不在时跳过）+ 多腿切换的夹具测试 + 前推提示。
import React from 'react'
import { existsSync, readFileSync } from 'node:fs'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { unwrapDataset } from '../../utils/datasetEnvelope'
import { chartCalls } from './fakeLib'
import { makeBars, timingTrack } from './fixtures'
import KlinePanel from './KlinePanel'
import { roundTrips } from './model'
import { legPositions } from './TimingView'
import type { BarSeries, StrategyTrack, TradeEvent } from './types'

vi.mock('lightweight-charts', async () => (await import('./fakeLib')).fakeLib)
const api = vi.hoisted(() => ({ track: vi.fn(), bars: vi.fn() }))
vi.mock('./trackLoader', async importActual => ({ ...(await importActual<typeof import('./trackLoader')>()), loadKlineTrack: api.track, loadKlineBars: api.bars }))

const dir = 'public/data/strategy-kline'
const read = <T,>(f: string): T => unwrapDataset(JSON.parse(readFileSync(`${dir}/${f}.json`, 'utf8'))).data as T
const has = existsSync(`${dir}/l152-base.json`)
const legOf = (t: TradeEvent): string | undefined => t.legs?.[0]?.code

describe.skipIf(!has)('l152-base 真实数据：按腿配对', () => {
  const track = has ? read<StrategyTrack>('l152-base') : null!
  const codes = has ? [...new Set(track.series.map(s => s.code))] : []
  const sorted = has ? [...(track.trades ?? [])].sort((a, b) => a.signal.localeCompare(b.signal)) : []

  it('四条腿各自配对共 152 个已平往返，没有跨代码配对', () => {
    let closed = 0, cross = 0
    for (const c of codes) {
      const mine = sorted.filter(t => legOf(t) === c)
      for (const r of roundTrips(mine)) {
        if (r.close == null) continue
        closed += 1
        if (legOf(mine[r.open]) !== c || legOf(mine[r.close]) !== c) cross += 1
      }
    }
    expect(closed).toBe(152)
    expect(cross).toBe(0)
    expect(sorted.every(t => legOf(t))).toBe(true)
  })

  it('选 159915：2020-02-04 的卖单价 1.716 落在 159915 自己的行情上，不在 510300 上', () => {
    const sell = sorted.find(t => legOf(t) === '159915' && t.exec === '2020-02-04' && t.side === 'sell')!
    expect(sell.price).toBe(1.716)
    const bars = (c: string): BarSeries => read<BarSeries>(`bars/${track.series.find(s => s.code === c)!.seriesId}`)
    const open = (b: BarSeries): number | undefined => (b.bars as Array<[string, number]>).find(r => r[0] === '2020-02-04')?.[1]
    expect(open(bars('159915'))).toBe(1.716)
    expect(open(bars('510300'))).not.toBeCloseTo(1.716, 1)
    const pos = legPositions(sorted.filter(t => legOf(t) === '159915'))
    expect(pos.find(p => p[0] === '2020-02-04')?.[1]).toBe(0)
  })
})

const leg = (code: string, w: number, signal: string, side: 'buy' | 'sell'): TradeEvent => ({
  signal, exec: signal, execAt: 'open', effective: signal, side, targetWeight: w, legs: [{ code, weight: w }], price: 100, status: 'filled', reason: `${code} ${side}`, segment: 'research', ...(side === 'sell' ? { ret: 0.01, benchRet: 0 } : {}),
})
const multiTrack = (): StrategyTrack => timingTrack({
  entryId: 'fx-multi', series: [{ seriesId: 'a', code: 'AAA', name: '甲', role: 'traded' }, { seriesId: 'b', code: 'BBB', name: '乙', role: 'traded' }],
  trades: [leg('AAA', 1, '2024-02-01', 'buy'), leg('BBB', 1, '2024-02-10', 'buy'), leg('AAA', 0, '2024-03-01', 'sell'), leg('BBB', 0, '2024-04-01', 'sell')],
  positions: [['2024-01-01', 0.25], ['2024-03-01', 0.5]], overlays: undefined,
})
const show = (t: StrategyTrack, entries = [{ entryId: t.entryId, label: '夹具', view: t.view, summary: t.summary }]): ReturnType<typeof render> => {
  api.track.mockResolvedValue(t)
  return render(<KlinePanel rankId="fx" entries={entries} entryId={t.entryId} onEntry={() => undefined} />)
}
beforeEach(() => {
  chartCalls.created = 0; chartCalls.primitives.length = 0
  api.track.mockReset()
  api.bars.mockReset().mockImplementation(async (id: string) => makeBars({ seriesId: id, code: id === 'a' ? 'AAA' : 'BBB', name: id === 'a' ? '甲' : '乙' }))
})
afterEach(cleanup)

describe('timing 多腿', () => {
  it('按腿拉行情；标记与逐笔只取所选腿；「全部腿」显示代码列；切腿重画', async () => {
    show(multiTrack())
    expect(await screen.findByTestId('kline-legs')).toBeTruthy()
    await waitFor(() => expect(chartCalls.primitives).toHaveLength(1))
    expect(api.bars).toHaveBeenCalledTimes(2)
    const first = chartCalls.primitives[0] as { markers: Array<{ tradeIndex: number }> }
    expect(new Set(first.markers.map(m => m.tradeIndex)).size).toBe(2) // 甲只有 2 笔
    expect(within(screen.getByTestId('kline-trades')).getAllByRole('row')).toHaveLength(3)
    expect(screen.queryByRole('columnheader', { name: '腿' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '全部腿' }))
    expect(within(screen.getByTestId('kline-trades')).getAllByRole('row')).toHaveLength(5)
    expect(screen.getByRole('columnheader', { name: '腿' })).toBeTruthy()
    // 在「全部腿」里点乙的成交：换到乙并选中
    const bbb = screen.getAllByRole('button', { name: /在图上定位|定位到/ }).find(b => b.getAttribute('aria-label')?.includes('2024-04-01'))!
    fireEvent.click(bbb)
    await waitFor(() => expect(screen.getByRole('button', { name: /乙（BBB）/ }).getAttribute('aria-pressed')).toBe('true'))
    await waitFor(() => expect(chartCalls.primitives.length).toBeGreaterThan(1))
    expect(screen.getByTestId('kline-readout').textContent).toContain('该腿仓位')
    expect(screen.getByTestId('kline-readout').textContent).toContain('组合总暴露')
    expect(screen.getByText(/该腿目标仓位/)).toBeTruthy()
  })

  it('单标的不出现腿切换', async () => {
    api.bars.mockResolvedValue(makeBars())
    show(timingTrack())
    await screen.findByTestId('kline-canvas')
    expect(screen.queryByTestId('kline-legs')).toBeNull()
  })
})

describe('页脚前推提示', () => {
  it('同一张卡有前推条目时写「前推见」，没有才写目前没有前推记录', async () => {
    api.bars.mockResolvedValue(makeBars())
    const t = timingTrack({ segments: [{ kind: 'research', from: '2024-01-01', to: '2026-09-26', label: '原研究' }] })
    const e = [{ entryId: t.entryId, label: '夹具 K1', view: 'timing' as const, summary: t.summary }, { entryId: 'fx-forward', label: '夹具前推', view: 'timing' as const, summary: t.summary }]
    show(t, e)
    expect((await screen.findByTestId('kline-caption')).textContent).toContain('前推见「夹具前推」条目')
    cleanup()
    show(t)
    expect((await screen.findByTestId('kline-caption')).textContent).toContain('目前没有前推记录')
  })
})
