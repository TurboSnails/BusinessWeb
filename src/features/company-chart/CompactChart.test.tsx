// 公司详情换用工作台紧凑模式（CHT-3）：取数面不变（kind=candles、同一请求与参数）、情景价位线保留、进入视口才加载。
import React from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const calls = vi.hoisted(() => ({
  charts: [] as { series: { type: string; pane: number; options: Record<string, unknown>; data: unknown[]; priceLines: Record<string, unknown>[] }[]; removed: boolean }[],
}))
vi.mock('lightweight-charts', () => {
  const mk = (type: string) => ({ type })
  return {
    CandlestickSeries: mk('Candlestick'), HistogramSeries: mk('Histogram'), LineSeries: mk('Line'),
    ColorType: { Solid: 'solid' }, CrosshairMode: { Normal: 0 }, LineStyle: { Solid: 0, Dotted: 1, Dashed: 2 },
    PriceScaleMode: { Normal: 0, Logarithmic: 1 }, TrackingModeExitMode: { OnTouchEnd: 0, OnNextTap: 1 },
    createSeriesMarkers: () => ({ setMarkers: () => undefined, detach: () => undefined }),
    createChart: () => {
      const chart: (typeof calls.charts)[number] = { series: [], removed: false }
      calls.charts.push(chart)
      let panes = 1
      let range: { from: number; to: number } | null = null
      return {
        addSeries(def: { type: string }, options: Record<string, unknown>, pane = 0) {
          const s = { type: def.type, pane, options, data: [] as unknown[], priceLines: [] as Record<string, unknown>[] }
          chart.series.push(s)
          return {
            setData: (d: unknown[]) => { s.data = d },
            createPriceLine: (o: Record<string, unknown>) => { s.priceLines.push(o); return {} },
            priceScale: () => ({ applyOptions: () => undefined }),
            priceToCoordinate: () => 0,
          }
        },
        addPane: () => { panes += 1; return {} },
        panes: () => Array.from({ length: panes }, () => ({ setStretchFactor: () => undefined, getHTMLElement: () => null })),
        paneSize: () => ({ height: 300, width: 600 }),
        timeScale: () => ({
          setVisibleLogicalRange: (r: { from: number; to: number }) => { range = r },
          getVisibleLogicalRange: () => range,
          fitContent: () => undefined,
          scrollToRealTime: () => undefined,
          subscribeVisibleLogicalRangeChange: () => undefined,
          unsubscribeVisibleLogicalRangeChange: () => undefined,
          subscribeSizeChange: () => undefined,
          unsubscribeSizeChange: () => undefined,
        }),
        subscribeCrosshairMove: () => undefined,
        unsubscribeCrosshairMove: () => undefined,
        subscribeClick: () => undefined,
        unsubscribeClick: () => undefined,
        remove: () => { chart.removed = true },
      }
    },
  }
})

import CompactChart from './CompactChart'
import CompanyChartSection from './CompanyChartSection'
import { candlesUrl } from './candles'
import type { PriceLevelsInput } from './levelsModel'
import { parseScenarioPriceText as sp } from '../../data/scenarioPrice'

const day = (date: string, close: number): string[] => [date, String(close - 0.2), String(close), String(close + 0.5), String(close - 0.5), '1000']
const days = (n: number, start = 100): string[][] => Array.from({ length: n }, (_, i) => day(new Date(Date.UTC(2026, 0, 5 + i)).toISOString().slice(0, 10), start + i))
const ok = (symbol: string, rows: unknown[][], extra: Record<string, unknown> = {}) =>
  vi.fn(async (_u: string, _i?: RequestInit) => new Response(JSON.stringify({ ...extra, data: { [symbol]: { [symbol.startsWith('sh') ? 'qfqday' : 'day']: rows } } }), { status: 200 }))
const levels: PriceLevelsInput = {
  market: 'cn',
  anchor: { price: 160, currency: 'CNY', date: '2026-03-01' },
  scenarios: [{ name: '悲观', price: sp('120 元') }, { name: '基准', price: sp('180 元') }, { name: '乐观', price: sp('9000 元') }],
  dcf: { status: 'ok', source: 'auto', currency: 'USD', price: 30, buyBelow: 20, mos: null },
}

const renderChart = (fetchImpl: ReturnType<typeof ok>, props: Partial<React.ComponentProps<typeof CompactChart>> = {}) => render(
  <MemoryRouter>
    <CompactChart candleSymbol="sh600519" market="cn" currency="CNY" name="贵州茅台" levels={levels} fetchImpl={fetchImpl as unknown as typeof fetch} {...props} />
  </MemoryRouter>,
)
const load = async () => { await act(async () => { fireEvent.click(screen.getByRole('button', { name: '加载走势图' })) }) }

beforeEach(() => {
  calls.charts = []
  vi.stubGlobal('IntersectionObserver', undefined)
  document.documentElement.style.setProperty('--up', 'rgb(196, 80, 63)')
  document.documentElement.style.setProperty('--down', 'rgb(63, 154, 98)')
})
afterEach(() => vi.unstubAllGlobals())

describe('CompactChart（公司详情紧凑图）', () => {
  it('进入视口前不请求数据', () => {
    const fetchImpl = ok('sh600519', days(5))
    renderChart(fetchImpl)
    expect(fetchImpl).not.toHaveBeenCalled()
    expect(screen.getByRole('link', { name: '全屏分析' }).getAttribute('href')).toBe('/invest/us-data?tab=stock&s=sh600519')
  })

  it('请求仍是 kind=candles 且参数与换用前相同；K 线 + MA20/MA60 + 成交量 + 可比较的情景价位线', async () => {
    const fetchImpl = ok('sh600519', days(80, 100))
    renderChart(fetchImpl)
    await load()
    await waitFor(() => expect(calls.charts.length).toBeGreaterThan(0))
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(fetchImpl.mock.calls[0][0]).toBe(candlesUrl('sh600519'))
    const chart = calls.charts[calls.charts.length - 1]
    expect(chart.series.map(s => `${s.type}@${s.pane}`)).toEqual(['Candlestick@0', 'Line@0', 'Line@0', 'Histogram@1'])
    const candles = chart.series[0]
    expect(candles.options.upColor).toBe('rgb(196, 80, 63)') // 沪深红涨
    expect(candles.data.length).toBe(80)
    expect(candles.priceLines.map(p => [p.title, p.price, p.lineStyle])).toEqual([['悲观', 120, 2], ['基准', 180, 2]])
    expect(screen.getByText(/未画出：/).textContent).toMatch(/乐观情景 9,000.00.*10 倍/)
    const img = screen.getByRole('img')
    expect(img.getAttribute('aria-label')).toContain('2 条研究价位线')
    expect(document.getElementById(img.getAttribute('aria-describedby')!)!.textContent).toMatch(/最新收盘 179.00 元（2026-03-25）/)
    expect(screen.getByRole('note', { name: '数据更新时间' }).textContent).toMatch(/行情日期 2026-03-25.*腾讯行情日线（前复权）/)
    expect(screen.queryByRole('button', { name: '指标' })).toBeNull() // 无指标面板
    expect(screen.getByTestId('chart-readout').textContent).toMatch(/量 [\d.,万亿]+ 手/) // A 股成交量单位「手」
  })

  it('日 / 周切换不再请求；不往前翻页', async () => {
    const fetchImpl = ok('sh600519', days(80, 100))
    renderChart(fetchImpl)
    await load()
    await waitFor(() => expect(calls.charts.length).toBeGreaterThan(0))
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '周线' })) })
    await waitFor(() => expect(screen.getByRole('button', { name: '周线' }).getAttribute('aria-pressed')).toBe('true'))
    await waitFor(() => expect(calls.charts[calls.charts.length - 1].series[0].data.length).toBeLessThan(80))
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('美股走 Yahoo 来源；失败可重试', async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(new Response('x', { status: 502 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ source: 'yahoo', data: { usAAPL: { day: days(30, 300) } } }), { status: 200 }))
    renderChart(fetchImpl as unknown as ReturnType<typeof ok>, { candleSymbol: 'usAAPL', market: 'us', currency: 'USD', name: '苹果', levels: { market: 'us', anchor: {} } })
    await load()
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/行情服务暂时不可用/))
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '重试' })) })
    await waitFor(() => expect(screen.getByRole('note', { name: '数据更新时间' }).textContent).toMatch(/Yahoo Finance 日线/))
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    expect(screen.getByTestId('chart-readout').textContent).toMatch(/量 [\d.,万亿]+ 股/) // 美股「股」
    expect(screen.getByRole('link', { name: '全屏分析' }).getAttribute('href')).toBe('/invest/us-data?tab=stock&s=AAPL')
  })

  it('父组件重渲染（levels 新对象、内容相同）不重建图表', async () => {
    const fetchImpl = ok('sh600519', days(40, 100))
    const view = renderChart(fetchImpl)
    await load()
    await waitFor(() => expect(calls.charts.length).toBeGreaterThan(0))
    const built = calls.charts.length
    view.rerender(
      <MemoryRouter>
        <CompactChart candleSymbol="sh600519" market="cn" currency="CNY" name="贵州茅台" levels={{ ...levels }} fetchImpl={fetchImpl as unknown as typeof fetch} />
      </MemoryRouter>,
    )
    await act(async () => { await new Promise(r => setTimeout(r, 20)) })
    expect(calls.charts.length).toBe(built)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })
})

describe('CompanyChartSection 换用紧凑图', () => {
  it('沪深出图并带「全屏分析」；北交所不出图', () => {
    const { unmount } = render(<CompanyChartSection market="cn" code="600519" name="贵州茅台" levels={{ market: 'cn', anchor: {} }} />, { wrapper: MemoryRouter })
    expect(screen.getByRole('figure', { name: '贵州茅台 走势图' })).toBeTruthy()
    expect(screen.getByRole('link', { name: '全屏分析' }).getAttribute('href')).toBe('/invest/us-data?tab=stock&s=sh600519')
    unmount()
    render(<CompanyChartSection market="cn" code="830799" name="北交所样例" levels={{ market: 'cn', anchor: {} }} />, { wrapper: MemoryRouter })
    expect(screen.getByText(/北交所个股暂无走势图数据源/)).toBeTruthy()
  })
})
