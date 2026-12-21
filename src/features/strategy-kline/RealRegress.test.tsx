// 第二批界面审查三项阻断的真实数据回归（文件不在时跳过）。
import React from 'react'
import { existsSync, readFileSync } from 'node:fs'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { unwrapDataset } from '../../utils/datasetEnvelope'
import { chartCalls } from './fakeLib'
import { mergeBars, markerSpecs, roundTrips } from './model'
import TiersChart from './TiersChart'
import TimingView from './TimingView'
import type { BarSeries, StrategyTrack } from './types'

vi.mock('lightweight-charts', async () => (await import('./fakeLib')).fakeLib)
const dir = 'public/data/strategy-kline'
const read = <T,>(f: string): T => unwrapDataset(JSON.parse(readFileSync(`${dir}/${f}.json`, 'utf8'))).data as T
const has = ['v22-monthly', 'sellmay-csi300', 'l110-corrected', 'l087-s1'].every(f => existsSync(`${dir}/${f}.json`))
const barsOf = (t: StrategyTrack, code = t.series[0].code): BarSeries => mergeBars(t.series.filter(s => s.code === code).map(s => read<BarSeries>(`bars/${s.seriesId}`)), t.segments)
const days = (b: BarSeries): string[] => (b.bars as Array<[string, ...number[]]>).map(r => r[0])

beforeEach(() => { chartCalls.created = 0; chartCalls.options.length = 0; chartCalls.data.length = 0; chartCalls.fit = 0; chartCalls.visibleRange.length = 0; chartCalls.primitives.length = 0 })
afterEach(cleanup)

describe.skipIf(!has)('阻断 1：长历史「全部」完整显示', () => {
  it.each([['v22-monthly', '1973-02-05', '2026-10-05'], ['sellmay-csi300', '2004-12-31', '2026-11-27']])('%s：首末日正确、柱距下限放开、「全部」走 fitContent 不用日期范围', async (f, first, last) => {
    const t = read<StrategyTrack>(f)
    const bars = barsOf(t)
    const d = days(bars)
    expect(d[0] >= first).toBe(true) // 档位/研究窗口之前的行情被裁掉
    expect(d.at(-1)).toBe(last)      // 不画进空档（v22 行情本来到 2026-10-30）
    render(<TiersChart tiers={t.tiers!} bars={bars} selected={null} onSelect={() => undefined} />)
    await waitFor(() => expect(chartCalls.created).toBe(1))
    const ts = (chartCalls.options[0] as { timeScale: { minBarSpacing: number } }).timeScale
    expect(ts.minBarSpacing).toBeLessThan(0.05)   // 300px 装 13,552 根约需 0.022
    expect(chartCalls.fit).toBeGreaterThan(0)
    expect(chartCalls.visibleRange).toHaveLength(0)
    const priceData = chartCalls.data[0] as Array<{ time: string }>
    expect(priceData[0].time).toBe(d[0])
    expect(priceData.at(-1)!.time).toBe(last)
  })
  it('v22 合并后共 13,5xx 根日线，首根 1973-02-05', () => {
    const t = read<StrategyTrack>('v22-monthly')
    const d = days(barsOf(t))
    expect(d[0]).toBe('1973-02-05')
    expect(d.length).toBeGreaterThan(13000)
  })
})

describe.skipIf(!has)('阻断 2：l110 默认图显示择时腿的买卖，不拆成腿', () => {
  it('不出现腿切换；72 笔 H00300 择时往返；调仓不占往返；不显示组合总暴露 0%', async () => {
    const t = read<StrategyTrack>('l110-corrected')
    const sorted = [...t.trades!].sort((a, b) => a.signal.localeCompare(b.signal))
    expect(roundTrips(sorted).filter(r => r.close != null)).toHaveLength(72)
    expect(roundTrips(sorted)).toHaveLength(72)
    render(<TimingView track={t} bars={barsOf(t, 'H00300')} legBars={[barsOf(t, 'H20269')]} />)
    await waitFor(() => expect(chartCalls.primitives).toHaveLength(1))
    expect(screen.queryByTestId('kline-legs')).toBeNull()
    expect(screen.getByTestId('kline-trip-summary').textContent).toContain('已平往返 72 笔')
    expect(screen.getByTestId('kline-trip-summary').textContent).toContain('调仓 116 次不计入往返')
    expect(screen.getByTestId('kline-readout').textContent).not.toContain('组合总暴露')
    expect(screen.getByTestId('kline-trades').querySelectorAll('tbody tr')).toHaveLength(260)
  })
})

describe.skipIf(!has)('阻断 3：调仓不是往返，方向分升降', () => {
  it('l087-s1：1 笔建仓 + 40 次调仓 → 1 个往返（持有中）；调仓标记按权重升降定上下', () => {
    const t = read<StrategyTrack>('l087-s1')
    const sorted = [...t.trades!].sort((a, b) => a.signal.localeCompare(b.signal))
    expect(roundTrips(sorted)).toEqual([{ open: 0, close: null }])
    const adj = markerSpecs(sorted, () => ({ high: 2, low: 1, close: 1.5 })).filter(m => m.kind === 'exec' && m.side === 'adjust')
    expect(adj).toHaveLength(40)
    expect(adj[0].dir).toBe('down') // 满仓 → 半仓
    expect(adj[1].dir).toBe('up')
    expect(adj.every(m => m.below === (m.dir === 'up'))).toBe(true)
    expect(adj.filter(m => m.dir === 'down')).toHaveLength(20)
  })
})
