import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { chartCalls } from './fakeLib'
import { closeOnlyBars, makeBars, tiersTrack } from './fixtures'
import KlinePanel from './KlinePanel'
import { chartDay, tierBucket, tierIndexAt } from './model'
import { cnyBars } from './rotation/fixtures'
import type { StrategyTrack } from './types'

vi.mock('lightweight-charts', async () => (await import('./fakeLib')).fakeLib)
const api = vi.hoisted(() => ({ track: vi.fn(), bars: vi.fn() }))
vi.mock('./trackLoader', async importActual => ({ ...(await importActual<typeof import('./trackLoader')>()), loadKlineTrack: api.track, loadKlineBars: api.bars }))

const withSeries = (): StrategyTrack => ({ ...tiersTrack(), series: [{ seriesId: 'fx-usd', code: 'FX', name: '夹具标的', role: 'traded' }] })
const show = (t: StrategyTrack): ReturnType<typeof render> => {
  api.track.mockResolvedValue(t)
  return render(<KlinePanel rankId="fx" entries={[{ entryId: t.entryId, label: '夹具', view: t.view, summary: t.summary }]} entryId={t.entryId} onEntry={() => undefined} />)
}
beforeEach(() => {
  chartCalls.created = 0; chartCalls.removed = 0; chartCalls.series.length = 0; chartCalls.primitives.length = 0; chartCalls.logicalRange.length = 0
  api.track.mockReset(); api.bars.mockReset().mockResolvedValue(closeOnlyBars())
})
afterEach(cleanup)

describe('档位主图', () => {
  it('只有收盘价：画折线并写明不画 K 线；背景柱 + 满配阶梯副图；变更表保留在下方', async () => {
    show(withSeries())
    expect(await screen.findByTestId('kline-tierchart')).toBeTruthy()
    await waitFor(() => expect(chartCalls.created).toBe(1))
    expect(api.bars).toHaveBeenCalledWith('fx-usd', expect.anything())
    expect(chartCalls.series).toEqual(['line', 'hist', 'line'])
    expect(screen.getByTestId('kline-tier-caption').textContent).toContain('只有收盘价，不画 K 线')
    expect(screen.getByTestId('kline-tier-legend').textContent).toContain('中性（本地满配 60%）')
    expect(screen.getByTestId('kline-tier-legend').textContent).toContain('防守（本地满配 20%）')
    expect(screen.getByTestId('kline-nav')).toBeTruthy()
    expect(screen.getByTestId('kline-tier-changes-1')).toBeTruthy()
    for (const k of ['1 年', '3 年', '10 年', '全部']) expect(screen.getByRole('button', { name: k })).toBeTruthy()
  })

  it('有高低价画 K 线；升档标记在下方、降档在上方；点表里日期联动选中', async () => {
    api.bars.mockResolvedValue(makeBars())
    show(withSeries())
    await waitFor(() => expect(chartCalls.primitives).toHaveLength(1))
    expect(chartCalls.series[0]).toBe('candle')
    const prim = chartCalls.primitives[0] as { markers: Array<{ side: string; below: boolean; tradeIndex: number }> }
    expect(prim.markers.map(m => [m.side, m.below])).toEqual([['buy', true], ['sell', false]])
    fireEvent.click(screen.getAllByRole('button', { name: /在图上定位 .* 档位变更/ })[0])
    expect(screen.getAllByTestId(/kline-tier-recent-/).some(r => r.getAttribute('data-selected') === 'true')).toBe(true)
    await waitFor(() => expect(chartCalls.logicalRange.length).toBeGreaterThan(0))
  })

  it('没有 series 的条目不请求行情、不画主图', async () => {
    show(tiersTrack())
    expect(await screen.findByTestId('kline-tiers')).toBeTruthy()
    expect(api.bars).not.toHaveBeenCalled()
    expect(screen.queryByTestId('kline-tierchart')).toBeNull()
  })

  it('行情读不到：降级提示，表和净值照常', async () => {
    api.bars.mockRejectedValue(new Error('x'))
    show(withSeries())
    expect((await screen.findByTestId('kline-bars-error')).textContent).toContain('档位主图暂时画不出来')
    expect(screen.getByTestId('kline-tier-changes')).toBeTruthy()
  })

  it('model：月度日期补成当月 1 日、档位等级、某日生效档位', () => {
    expect(chartDay('2020-03')).toBe('2020-03-01')
    expect(chartDay('2020-03-05')).toBe('2020-03-05')
    expect([0, 0.3, 0.5, 0.85, 1].map(tierBucket)).toEqual([0, 2, 4, 7, 8])
    const ts = [{ date: '2020-01' }, { date: '2020-03-10' }]
    expect([tierIndexAt(ts, '2019-12-31'), tierIndexAt(ts, '2020-01-01'), tierIndexAt(ts, '2020-03-09'), tierIndexAt(ts, '2020-03-10')]).toEqual([-1, 0, 0, 1])
  })
})

describe('轮动主图：两只标的 + 分红日', () => {
  it('3110 对 2800：两条背景线折成同起点，分红日标在对应那条线上，不连线', async () => {
    const t: StrategyTrack = {
      ...(await import('./rotation/fixtures')).cellsTrack(), entryId: 'fx-l098',
      series: [{ seriesId: 'a', code: 'A', name: '甲', role: 'traded' }, { seriesId: 'b', code: 'B', name: '乙', role: 'benchmark' }],
      overlays: [{ id: 'div-A', label: 'A 分红', type: 'step', pane: 'sub', points: [['2020-06-01', 0.2], ['2020-09-01', 0.3]] }, { id: 'div-B', label: 'B 分红', type: 'step', pane: 'sub', points: [['2020-07-01', 0.1]] }],
    }
    api.bars.mockImplementation(async (id: string) => ({ ...cnyBars(), seriesId: id, code: id === 'a' ? 'A' : 'B', name: id === 'a' ? '甲' : '乙' }))
    show(t)
    await screen.findByTestId('rot-band')
    await waitFor(() => expect(screen.getAllByTestId('rot-backdrop')).toHaveLength(2))
    expect(api.bars).toHaveBeenCalledTimes(2)
    expect(screen.getAllByTestId('rot-div')).toHaveLength(3)
    expect(screen.getByTestId('rot-band').textContent).toContain('分红日（除息日，3 次）')
  })
})
