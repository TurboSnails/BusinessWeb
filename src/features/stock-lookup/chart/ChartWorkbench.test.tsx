import React from 'react'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { __test as apiParse } from '../api'
import type { BarsPage, Timeframe } from '../types'
import { makeFakeBars, makeFakeNews } from './fakeBars'
import { CHART_SETTINGS_KEY } from './settings'
import { COMPARE_PENDING_NOTE, CROSS_MARKET_INTRADAY_NOTE, LOG_DISABLED_NOTE, rangeStartIndex } from '../../chart-kernel'

const calls = vi.hoisted(() => ({
  charts: [] as {
    options: Record<string, unknown>
    series: { type: string; options: Record<string, unknown>; data: unknown[]; pane?: number; priceLines: Record<string, unknown>[]; scale: Record<string, unknown> }[]
    removed: boolean
    crosshair?: (p: unknown) => void
    click?: (p: unknown) => void
    range?: (p: unknown) => void
    logicalRange: { from: number; to: number } | null
    panes: { stretch: number }[]
  }[],
  markers: [] as unknown[][],
  /** 价格轴纵向缩放倍数（模拟拖价格轴；priceToCoordinate 按它变） */
  scale: 1,
}))

vi.mock('lightweight-charts', () => {
  const mk = (type: string) => ({ type })
  return {
    CandlestickSeries: mk('Candlestick'),
    HistogramSeries: mk('Histogram'),
    LineSeries: mk('Line'),
    ColorType: { Solid: 'solid' },
    CrosshairMode: { Normal: 0 },
    LineStyle: { Solid: 0, Dotted: 1, Dashed: 2 },
    PriceScaleMode: { Normal: 0, Logarithmic: 1, Percentage: 2, IndexedTo100: 3 },
    TrackingModeExitMode: { OnTouchEnd: 0, OnNextTap: 1 },
    createSeriesMarkers: (_series: unknown, initial?: unknown[]) => {
      const bag = { list: initial ? [...initial] : [] as unknown[] }
      calls.markers.push(bag.list)
      return {
        setMarkers: (m: unknown[]) => { bag.list.length = 0; bag.list.push(...m) },
        markers: () => bag.list,
        detach: () => undefined,
      }
    },
    createChart: (_el: HTMLElement, options: Record<string, unknown>) => {
      const chart: (typeof calls.charts)[number] = {
        options,
        series: [],
        removed: false,
        logicalRange: null,
        panes: [{ stretch: 1 }],
      }
      calls.charts.push(chart)
      const api = {
        addSeries(def: { type: string }, opts: Record<string, unknown>, paneIndex = 0) {
          const s = { type: def.type, options: opts, data: [] as unknown[], pane: paneIndex, priceLines: [] as Record<string, unknown>[], scale: {} as Record<string, unknown> }
          chart.series.push(s)
          return {
            setData: (d: unknown[]) => { s.data = d },
            priceScale: () => ({ applyOptions: (o: Record<string, unknown>) => { Object.assign(s.scale, o) } }),
            createPriceLine: (o: Record<string, unknown>) => { s.priceLines.push(o); return {} },
            removePriceLine: () => undefined,
            priceToCoordinate: (price: number) => (200 - price) * calls.scale, // 测试用线性映射；scale 模拟纵向缩放
          }
        },
        addPane: () => {
          chart.panes.push({ stretch: 1 })
          return {
            setStretchFactor: (n: number) => { chart.panes[chart.panes.length - 1].stretch = n },
            setHeight: () => undefined,
            getStretchFactor: () => 1,
          }
        },
        panes: () => chart.panes.map((p, i) => ({
          setStretchFactor: (n: number) => { p.stretch = n },
          setHeight: () => undefined,
          getStretchFactor: () => p.stretch,
          paneIndex: () => i,
          getHTMLElement: () => {
            const el = document.createElement('div')
            Object.defineProperty(el, 'getBoundingClientRect', {
              value: () => ({ top: 0, left: 0, width: 600, height: 280, bottom: 280, right: 600, x: 0, y: 0, toJSON: () => ({}) }),
            })
            return el
          },
        })),
        paneSize: () => ({ height: 280, width: 600 }),
        timeScale: () => ({
          // 真实库在下一次布局时才回调可见区间变化：替身也异步回调，程序定位同样会走 onRange
          setVisibleLogicalRange: (r: { from: number; to: number }) => {
            chart.logicalRange = r
            setTimeout(() => chart.range?.(r), 0)
          },
          getVisibleLogicalRange: () => chart.logicalRange ?? { from: 0, to: 80 },
          fitContent: () => {
            chart.logicalRange = { from: 0, to: 10 }
            setTimeout(() => chart.range?.(chart.logicalRange), 0)
          },
          scrollToRealTime: () => undefined,
          subscribeVisibleLogicalRangeChange: (h: (p: unknown) => void) => { chart.range = h },
          unsubscribeVisibleLogicalRangeChange: () => undefined,
          subscribeSizeChange: () => undefined,
          unsubscribeSizeChange: () => undefined,
        }),
        subscribeCrosshairMove: (h: (p: unknown) => void) => { chart.crosshair = h },
        unsubscribeCrosshairMove: () => undefined,
        subscribeClick: (h: (p: unknown) => void) => { chart.click = h },
        unsubscribeClick: () => undefined,
        remove: () => { chart.removed = true },
        clearCrosshairPosition: () => undefined,
      }
      return api
    },
  }
})

import ChartWorkbench from './ChartWorkbench'

function renderChart(api: { bars: (symbol: string, tf: Timeframe, before?: number) => Promise<BarsPage> }, initial = '/', symbol = 'MRVL') {
  return render(
    <MemoryRouter initialEntries={[initial]}>
      <ChartWorkbench symbol={symbol} api={api} timezone="America/New_York" news={makeFakeNews(makeFakeBars({ count: 80 }).bars)} />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  calls.charts = []
  calls.markers = []
  calls.scale = 1
  localStorage.removeItem(CHART_SETTINGS_KEY)
  // 四个涨跌令牌各给一个可区分的值，便于断言 K 线 / 成交量按市场取色
  document.documentElement.style.setProperty('--up', 'rgb(196, 80, 63)')
  document.documentElement.style.setProperty('--down', 'rgb(63, 154, 98)')
  document.documentElement.style.setProperty('--system-green', 'rgb(1, 120, 2)')
  document.documentElement.style.setProperty('--system-red', 'rgb(200, 3, 4)')
  document.documentElement.style.setProperty('--bg-card', '#fff')
  document.documentElement.style.setProperty('--text-secondary', '#666')
  document.documentElement.style.setProperty('--border-subtle', '#ddd')
  document.documentElement.style.setProperty('--accent', '#06c')
  document.documentElement.style.setProperty('--system-yellow', '#c90')
  document.documentElement.style.setProperty('--system-teal', '#0a8')
  document.documentElement.style.setProperty('--system-purple', '#80c')
  document.documentElement.style.setProperty('--warm-ink', '#a60')
})
afterEach(() => {
  localStorage.removeItem(CHART_SETTINGS_KEY)
})

describe('ChartWorkbench', () => {
  it('加载假 api 后画出 K 线与成交量/MACD，底部显示已加载根数', async () => {
    const page = makeFakeBars({ count: 80 })
    const bars = vi.fn(async () => page)
    renderChart({ bars })
    expect(screen.getByRole('status', { name: '正在加载' })).toBeTruthy()
    await waitFor(() => expect(calls.charts.length).toBe(1))
    const chart = calls.charts[0]
    expect(chart.series.some(s => s.type === 'Candlestick')).toBe(true)
    expect(chart.series.filter(s => s.type === 'Histogram').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText(/已加载 80 根/)).toBeTruthy()
    expect(screen.getByRole('img', { name: /MRVL 日线/ })).toBeTruthy()
  })

  it('涨跌配色按市场：美股 K 线绿涨红跌（system-green/red），沪深港红涨绿跌（--up/--down）', async () => {
    const page = makeFakeBars({ count: 80 })
    const candleOf = () => calls.charts[0].series.find(s => s.type === 'Candlestick')!.options
    const volumeColors = () => {
      const vol = calls.charts[0].series.find(s => s.type === 'Histogram')!
      return new Set((vol.data as { color: string }[]).map(d => d.color))
    }

    const us = renderChart({ bars: vi.fn(async () => page) }, '/', 'NVDA')
    await waitFor(() => expect(calls.charts.length).toBe(1))
    expect(candleOf()).toMatchObject({ upColor: 'rgb(1, 120, 2)', downColor: 'rgb(200, 3, 4)' })
    await waitFor(() => expect(volumeColors().size).toBeGreaterThan(0))
    for (const c of volumeColors()) expect(c).toMatch(/rgba\((1, 120, 2|200, 3, 4), 0\.5\)/)
    us.unmount()

    for (const sym of ['sh600519', 'hk00700']) {
      calls.charts = []
      const cn = renderChart({ bars: vi.fn(async () => page) }, '/', sym)
      await waitFor(() => expect(calls.charts.length).toBe(1))
      expect(candleOf(), sym).toMatchObject({ upColor: 'rgb(196, 80, 63)', downColor: 'rgb(63, 154, 98)' })
      await waitFor(() => expect(volumeColors().size).toBeGreaterThan(0))
      for (const c of volumeColors()) expect(c).toMatch(/rgba\((196, 80, 63|63, 154, 98), 0\.5\)/)
      cn.unmount()
    }
  })

  it('周期按钮只改 tf 查询参数', async () => {
    const bars = vi.fn(async (_s: string, tf: Timeframe) => makeFakeBars({ tf, count: 40 }))
    renderChart({ bars })
    await waitFor(() => expect(calls.charts.length).toBe(1))
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '5分钟' }))
    })
    await waitFor(() => expect(bars.mock.calls.some(c => c[1] === '5m')).toBe(true))
    expect(screen.getByRole('button', { name: '5分钟' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('出错显示中文与重试', async () => {
    const bars = vi.fn()
      .mockRejectedValueOnce(new Error('上游超时'))
      .mockResolvedValueOnce(makeFakeBars({ count: 30 }))
    renderChart({ bars })
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/上游超时/))
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '重试' })) })
    await waitFor(() => expect(screen.getByText(/已加载 30 根/)).toBeTruthy())
  })

  it('向左翻页拼接且防并发', async () => {
    let page = 0
    const bars = vi.fn(async (_s: string, tf: Timeframe, before?: number) => {
      page += 1
      await new Promise(r => setTimeout(r, 20))
      return makeFakeBars({
        tf,
        before,
        count: 50,
        hasMore: page < 3,
        endT: before ? before - 86400 : undefined,
      })
    })
    renderChart({ bars })
    await waitFor(() => expect(calls.charts.length).toBe(1))
    const chart = calls.charts[0]
    await act(async () => {
      // 用户在图上按下拖动
      fireEvent.pointerDown(document.querySelector('.sl-chart__canvas')!)
      chart.range?.({ from: 2, to: 40 })
      chart.range?.({ from: 1, to: 40 })
      chart.range?.({ from: 0, to: 40 })
    })
    await waitFor(() => expect(screen.getByText(/已加载 100 根|已加载 150 根/).textContent).toMatch(/已加载/))
    // 并发拖动不应打出远超页数的请求
    expect(bars.mock.calls.filter(c => c[2] != null).length).toBeLessThanOrEqual(3)
  })

  it('设置弹层可开，价位成交量勾选与工具栏同步并写入 localStorage', async () => {
    const bars = vi.fn(async () => makeFakeBars({ count: 40 }))
    renderChart({ bars })
    await waitFor(() => expect(calls.charts.length).toBe(1))
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '指标' })) })
    expect(screen.getByRole('dialog', { name: '指标与设置' })).toBeTruthy()
    const vp = screen.getByLabelText('价位成交量') as HTMLInputElement
    expect(vp.checked).toBe(true) // 桌面（无 matchMedia）默认开
    await act(async () => { fireEvent.click(vp) })
    expect(vp.checked).toBe(false)
    const saved = JSON.parse(localStorage.getItem(CHART_SETTINGS_KEY)!)
    expect(saved.volumeProfile).toBe(false)
    expect(screen.getByRole('button', { name: '价位成交量', hidden: true }).getAttribute('aria-pressed')).toBe('false')
  })

  it('价格轴纵向缩放（拖轴、双击复位、双指）后筹码区跟着重排，不用等松手或时间轴变化', async () => {
    const bars = vi.fn(async () => makeFakeBars({ count: 60 }))
    renderChart({ bars })
    await waitFor(() => expect(screen.getByTestId('volume-profile')).toBeTruthy())
    type TestApi = { pocPrice: number | null; pocY: number | null; priceToCoordinate: (p: number) => number | null }
    const t = () => (window as unknown as { __slChartTest: TestApi }).__slChartTest
    const poc = t().pocPrice!
    expect(t().pocY).toBeCloseTo(200 - poc)
    calls.scale = 1.8 // 没有任何事件，只是价格到像素的映射变了
    await waitFor(() => expect(t().pocY).toBeCloseTo((200 - poc) * 1.8))
    calls.scale = 1
    await waitFor(() => expect(t().pocY).toBeCloseTo(200 - poc))
  })

  it('筹码区刚排完版、纵向缩放跟随还没跑下一帧时就缩放，也会重排（不把缩放后的映射当基线）', async () => {
    // 手动逐帧推进 requestAnimationFrame：回调里新排的帧放到下一帧，顺序与浏览器一致
    let queue: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { queue.push(cb); return queue.length })
    vi.stubGlobal('cancelAnimationFrame', () => undefined)
    const frame = () => act(() => { const q = queue; queue = []; for (const cb of q) cb(0) })
    try {
      const bars = vi.fn(async () => makeFakeBars({ count: 60 }))
      renderChart({ bars })
      await waitFor(() => expect(calls.charts.length).toBe(1))
      // 逐帧推进到筹码区第一次排版那一帧为止（排版回调排在跟随循环之后）
      for (let i = 0; i < 20 && !screen.queryByTestId('volume-profile'); i++) await frame()
      expect(screen.getByTestId('volume-profile')).toBeTruthy()
      type TestApi = { pocPrice: number | null; pocY: number | null }
      const t = () => (window as unknown as { __slChartTest: TestApi }).__slChartTest
      const poc = t().pocPrice!
      expect(t().pocY).toBeCloseTo(200 - poc)
      calls.scale = 1.8 // 跟随循环还没见过这次排版就缩放
      await frame()
      await frame()
      expect(t().pocY).toBeCloseTo((200 - poc) * 1.8)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  describe('价位成交量开关', () => {
    const stubMobile = (mobile: boolean) => {
      vi.stubGlobal('matchMedia', (q: string) => ({
        matches: mobile && q.includes('max-width'),
        media: q,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }))
    }
    afterEach(() => { vi.unstubAllGlobals() })

    it('真按钮 + aria-pressed，切换后写入 localStorage；开启时给出 POC / 70% 区间文字摘要', async () => {
      stubMobile(false)
      const bars = vi.fn(async () => makeFakeBars({ count: 60 }))
      renderChart({ bars })
      await waitFor(() => expect(calls.charts.length).toBe(1))
      const btn = screen.getByRole('button', { name: '价位成交量' })
      expect(btn.tagName).toBe('BUTTON')
      expect(btn.getAttribute('aria-pressed')).toBe('true')
      await waitFor(() => expect(screen.getByTestId('volume-profile')).toBeTruthy())
      const summary = screen.getByTestId('vp-summary')
      expect(summary.textContent).toMatch(/POC 约 [\d.,]+/)
      expect(summary.textContent).toMatch(/70% 成交集中在 [\d.,]+ – [\d.,]+/)
      expect(summary.textContent).toContain('估算：按每根 K 线最高到最低均匀分配成交量')
      // 图表 img 由摘要描述，读屏可听到
      expect(screen.getByRole('img').getAttribute('aria-describedby')).toBe(summary.id)

      await act(async () => { fireEvent.click(btn) })
      expect(btn.getAttribute('aria-pressed')).toBe('false')
      expect(screen.queryByTestId('volume-profile')).toBeNull()
      expect(screen.queryByTestId('vp-summary')).toBeNull()
      expect(JSON.parse(localStorage.getItem(CHART_SETTINGS_KEY)!).volumeProfile).toBe(false)

      await act(async () => { fireEvent.click(btn) })
      expect(btn.getAttribute('aria-pressed')).toBe('true')
      expect(JSON.parse(localStorage.getItem(CHART_SETTINGS_KEY)!).volumeProfile).toBe(true)
      await waitFor(() => expect(screen.getByTestId('volume-profile')).toBeTruthy())
    })

    it('手机窄屏且未保存过偏好时默认关', async () => {
      stubMobile(true)
      const bars = vi.fn(async () => makeFakeBars({ count: 40 }))
      renderChart({ bars })
      await waitFor(() => expect(calls.charts.length).toBe(1))
      expect(screen.getByRole('button', { name: '价位成交量' }).getAttribute('aria-pressed')).toBe('false')
      expect(screen.queryByTestId('volume-profile')).toBeNull()
    })

    it('保存过的偏好优先于屏幕宽度默认值', async () => {
      stubMobile(true)
      localStorage.setItem(CHART_SETTINGS_KEY, JSON.stringify({ volumeProfile: true }))
      const bars = vi.fn(async () => makeFakeBars({ count: 40 }))
      renderChart({ bars })
      await waitFor(() => expect(calls.charts.length).toBe(1))
      expect(screen.getByRole('button', { name: '价位成交量' }).getAttribute('aria-pressed')).toBe('true')
    })

    it('localStorage 不可用时仍可切换', async () => {
      stubMobile(false)
      const getSpy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
      const setSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
      try {
        const bars = vi.fn(async () => makeFakeBars({ count: 40 }))
        renderChart({ bars })
        await waitFor(() => expect(calls.charts.length).toBe(1))
        const btn = screen.getByRole('button', { name: '价位成交量' })
        expect(btn.getAttribute('aria-pressed')).toBe('true')
        await act(async () => { fireEvent.click(btn) })
        expect(btn.getAttribute('aria-pressed')).toBe('false')
      } finally {
        getSpy.mockRestore()
        setSpy.mockRestore()
      }
    })
  })

  it('无数据周期给出说明', async () => {
    const bars = vi.fn(async () => ({
      ...makeFakeBars({ tf: '1m', count: 0 }),
      bars: [],
      hasMore: false,
    }))
    render(
      <MemoryRouter initialEntries={['/?tf=1m']}>
        <ChartWorkbench symbol="MRVL" api={{ bars }} timezone="America/New_York" />
      </MemoryRouter>,
    )
    await waitFor(() => expect(screen.getByRole('note').textContent).toMatch(/1 分钟线|暂无数据/))
  })

  it('使用 fixtures/bars-MRVL-1d + news-MRVL 真实样本', async () => {
    const page = (await import('../fixtures/bars-MRVL-1d.json')).default as BarsPage
    const newsRaw = (await import('../fixtures/news-MRVL.json')).default
    const newsPage = apiParse.parseNewsPage(newsRaw)
    expect(page.bars.length).toBeGreaterThan(10)
    expect(newsPage.items.length).toBeGreaterThan(0)
    const bars = vi.fn(async () => page)
    render(
      <MemoryRouter initialEntries={['/']}>
        <ChartWorkbench
          symbol="MRVL"
          api={{ bars }}
          timezone={page.timezone}
          news={newsPage.items}
        />
      </MemoryRouter>,
    )
    await waitFor(() => expect(calls.charts.length).toBe(1))
    const candle = calls.charts[0].series.find(s => s.type === 'Candlestick')
    expect(candle?.data.length).toBe(page.bars.length)
    expect(screen.getByText(new RegExp(`已加载 ${page.bars.length} 根`))).toBeTruthy()
    // 新闻打点应写入 markers（id 以 news: 开头）
    await waitFor(() => {
      const flat = calls.markers.flat()
      expect(flat.some((m: unknown) => {
        const id = (m as { id?: string }).id
        return typeof id === 'string' && id.startsWith('news:')
      })).toBe(true)
    })
  })
})

function LocationProbe(): JSX.Element {
  const loc = useLocation()
  return <output data-testid="loc">{loc.search}</output>
}

type BarsFn = (symbol: string, tf: Timeframe, before?: number, signal?: AbortSignal) => Promise<BarsPage>

function renderFull(bars: BarsFn, initial = '/', opts: { symbol?: string; compareEnabled?: boolean } = {}) {
  return render(
    <MemoryRouter initialEntries={[initial]}>
      <ChartWorkbench symbol={opts.symbol ?? 'MRVL'} api={{ bars }} timezone="America/New_York" compareEnabled={opts.compareEnabled} />
      <LocationProbe />
    </MemoryRouter>,
  )
}

const OLD_DEFAULT = { ma: [5, 10, 20, 60], macd: true, volume: true, volumeProfile: true, commonSignals: false, newsMarkers: true }
const search = () => new URLSearchParams(screen.getByTestId('loc').textContent ?? '')
const lastChart = () => calls.charts[calls.charts.length - 1]
const paneSeries = (pane: number) => lastChart().series.filter(x => x.pane === pane)
const mainLines = () => paneSeries(0).filter(x => x.type === 'Line')
const candle = () => lastChart().series.find(x => x.type === 'Candlestick')

describe('指标面板、网址状态与取数面（CHT-2）', () => {
  it('旧默认设置迁移：4 条均线 + 成交量 + MACD；均线组算 1 个主图实例，还能加 2 个', async () => {
    localStorage.setItem(CHART_SETTINGS_KEY, JSON.stringify(OLD_DEFAULT))
    renderFull(vi.fn(async () => makeFakeBars({ count: 80 })))
    await waitFor(() => expect(calls.charts.length).toBe(1))
    expect(mainLines()).toHaveLength(4)
    expect(paneSeries(1).map(x => x.type)).toEqual(['Histogram'])
    expect(paneSeries(2).map(x => x.type)).toEqual(['Histogram', 'Line', 'Line'])
    expect(screen.getByTestId('chart-workbench').getAttribute('data-indicators')).toBe('ma:5,10,20,60~vol~macd')
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '指标' })) })
    expect(screen.getByText('主图指标（1 / 3）')).toBeTruthy()
    expect(screen.getByText('副图（2 / 3）')).toBeTruthy()
    expect((screen.getByRole('button', { name: /^\+ BOLL/ }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('均线组网址往返：ind=ma:5,10,20,60~vol~macd 在新标签打开仍是同样 4 条线', async () => {
    renderFull(vi.fn(async () => makeFakeBars({ count: 80 })), '/?ind=ma:5,10,20,60~vol~macd')
    await waitFor(() => expect(calls.charts.length).toBe(1))
    expect(mainLines()).toHaveLength(4)
    expect(paneSeries(2).length).toBe(3)
  })

  it('打开分享链接 tf=1w&ind=ma:5,20~boll:20,2~rsi:6&log=1：周线、两条均线、布林带、RSI(6) 副图、对数坐标；本机设置不变', async () => {
    localStorage.setItem(CHART_SETTINGS_KEY, JSON.stringify(OLD_DEFAULT))
    const before = localStorage.getItem(CHART_SETTINGS_KEY)
    const bars = vi.fn(async (_s: string, tf: Timeframe) => makeFakeBars({ tf, count: 80 }))
    renderFull(bars, '/?s=sh600519&tf=1w&ind=ma:5,20~boll:20,2~rsi:6&log=1', { symbol: 'sh600519' })
    await waitFor(() => expect(calls.charts.length).toBe(1))
    expect(bars.mock.calls.every(c => c[1] === '1w')).toBe(true)
    expect(mainLines()).toHaveLength(5) // MA5、MA20 + 布林三条
    const rsiPane = paneSeries(1)
    expect(rsiPane.map(x => x.type)).toEqual(['Line'])
    expect(rsiPane[0].priceLines.map(p => p.price)).toEqual([30, 70])
    expect(candle()!.scale.mode).toBe(1)
    expect(screen.getByRole('button', { name: '对数坐标' }).getAttribute('aria-pressed')).toBe('true')
    expect(localStorage.getItem(CHART_SETTINGS_KEY)).toBe(before)
  })

  it('加 BOLL、RSI、KDJ，把 RSI 改成 6，删除 MACD：不发新请求；写回本机与网址；刷新后恢复一致', async () => {
    const bars = vi.fn(async () => makeFakeBars({ count: 120 }))
    const view = renderFull(bars)
    await waitFor(() => expect(calls.charts.length).toBe(1))
    const requests = bars.mock.calls.length
    const rangeBefore = lastChart().logicalRange
    const indBtn = screen.getByRole('button', { name: '指标' })
    await act(async () => { fireEvent.click(indBtn) })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^\+ BOLL/ })) })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^\+ RSI/ })) })
    expect((screen.getByRole('button', { name: /^\+ KDJ/ }) as HTMLButtonElement).disabled).toBe(true) // 副图已满 3 个
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '删除 MACD' })) })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^\+ KDJ/ })) })
    const rsiInput = screen.getByLabelText(/RSI 周期/) as HTMLInputElement
    await act(async () => {
      fireEvent.change(rsiInput, { target: { value: '6' } })
      fireEvent.keyDown(rsiInput, { key: 'Enter' })
    })
    expect(bars.mock.calls.length).toBe(requests) // 指标只用已取到的 K 线计算
    expect(search().get('ind')).toBe('ma:5,10,20,60~vol~boll~rsi:6~kdj')
    const saved = JSON.parse(localStorage.getItem(CHART_SETTINGS_KEY)!)
    expect(saved.version).toBe(2)
    expect(saved).toMatchObject({ ma: [5, 10, 20, 60], macd: false, volume: true })
    expect(lastChart().logicalRange).toEqual(rangeBefore) // 重建图表后可见区间不跳
    // 读数栏带上指标值
    expect(screen.getByTestId('chart-readout').textContent).toMatch(/RSI\(6\) [\d.]+/)
    // 关闭弹层后焦点回到「指标」按钮
    await act(async () => { fireEvent.keyDown(document, { key: 'Escape' }) })
    expect(screen.queryByRole('dialog')).toBeNull()
    view.unmount()

    // 刷新：本机设置已是新状态
    calls.charts = []
    renderFull(vi.fn(async () => makeFakeBars({ count: 120 })))
    await waitFor(() => expect(calls.charts.length).toBe(1))
    expect(screen.getByTestId('chart-workbench').getAttribute('data-indicators')).toBe('ma:5,10,20,60~vol~boll~rsi:6~kdj')
  })

  it('弹层关闭后焦点回到打开它的按钮', async () => {
    renderFull(vi.fn(async () => makeFakeBars({ count: 40 })))
    await waitFor(() => expect(calls.charts.length).toBe(1))
    const btn = screen.getByRole('button', { name: '指标' })
    btn.focus()
    await act(async () => { fireEvent.click(btn) })
    expect(document.activeElement).not.toBe(btn)
    await act(async () => { fireEvent.keyDown(document, { key: 'Escape' }) })
    expect(document.activeElement).toBe(btn)
  })

  it('网址参数越界：rsi:0 夹到下限并提示已调整', async () => {
    renderFull(vi.fn(async () => makeFakeBars({ count: 40 })), '/?ind=rsi:0')
    await waitFor(() => expect(calls.charts.length).toBe(1))
    expect(screen.getByTestId('chart-notices').textContent).toMatch(/网址里的指标参数已调整.*已调整为 2/)
    expect(screen.getByTestId('chart-workbench').getAttribute('data-indicators')).toBe('rsi:2')
  })

  it('比较开关关闭（默认）：带 cmp=SPY 的网址不请求 SPY，只提示未开放，主图正常', async () => {
    const bars = vi.fn<BarsFn>(async () => makeFakeBars({ count: 60 }))
    renderFull(bars, '/?cmp=SPY&log=1')
    await waitFor(() => expect(calls.charts.length).toBe(1))
    await new Promise(r => setTimeout(r, 30))
    expect(bars.mock.calls.map(c => c[0])).toEqual(['MRVL'])
    expect(screen.getByText(COMPARE_PENDING_NOTE)).toBeTruthy()
    expect(screen.queryByTestId('compare-bar')).toBeNull()
    expect(candle()).toBeTruthy()
    expect(candle()!.scale.mode).toBe(1) // 比较未开放时对数照常
  })

  it('无成交量：OBV、VOL 不画并提示「该标的无成交量数据」，其他指标照常', async () => {
    const page = makeFakeBars({ count: 60 })
    const noVol = { ...page, bars: page.bars.map(b => ({ ...b, v: 0 })) }
    renderFull(vi.fn(async () => noVol), '/?ind=ma:5~obv~rsi')
    await waitFor(() => expect(calls.charts.length).toBe(1))
    expect(screen.getByTestId('chart-notices').textContent).toContain('OBV：该标的无成交量数据')
    expect(paneSeries(1).length).toBe(1) // 只有 RSI
    expect(paneSeries(2).length).toBe(0)
  })

  it('对数坐标与区间预设只改视图、写进网址，不发请求', async () => {
    const page = makeFakeBars({ count: 400 })
    const bars = vi.fn(async () => page)
    renderFull(bars)
    await waitFor(() => expect(calls.charts.length).toBe(1))
    const n = bars.mock.calls.length
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '对数坐标' })) })
    expect(search().get('log')).toBe('1')
    expect(candle()!.scale.mode).toBe(1)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '6月' })) })
    expect(search().get('range')).toBe('6m')
    const r = lastChart().logicalRange!
    expect(r.from).toBeGreaterThan(400 - 200)
    expect(r.from).toBeLessThan(400 - 100)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '对数坐标' })) })
    expect(search().get('log')).toBeNull()
    expect(candle()!.scale.mode).toBe(0)
    expect(calls.charts.length).toBe(1) // 不重建
    expect(bars.mock.calls.length).toBe(n)
  })

  it('十字光标：读数栏显示该 K 线与各指标的值；点图外空白处清除', async () => {
    renderFull(vi.fn(async () => makeFakeBars({ count: 60 })), '/?ind=ma:5~rsi:14')
    await waitFor(() => expect(calls.charts.length).toBe(1))
    const readout = () => screen.getByTestId('chart-readout').textContent ?? ''
    const latest = readout()
    await act(async () => { lastChart().crosshair?.({ point: { x: 10, y: 10 }, logical: 20 }) })
    expect(readout()).not.toBe(latest)
    expect(readout()).toMatch(/MA5 [\d.,]+/)
    expect(readout()).toMatch(/RSI\(14\) [\d.]+/)
    await act(async () => { fireEvent.pointerDown(document.body) })
    expect(readout()).toBe(latest)
  })

  it('全屏：不支持 Fullscreen API 时退化为固定定位；Esc 退出后焦点回到全屏按钮', async () => {
    renderFull(vi.fn(async () => makeFakeBars({ count: 40 })))
    await waitFor(() => expect(calls.charts.length).toBe(1))
    const root = screen.getByTestId('chart-workbench')
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '全屏' })) })
    expect(root.className).toContain('is-fullscreen')
    await act(async () => { fireEvent.keyDown(document, { key: 'Escape' }) })
    expect(root.className).not.toContain('is-fullscreen')
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: '全屏' })))
  })
})

describe('叠加比较（开关在测试里打开，合成数据）', () => {
  const page = makeFakeBars({ count: 60 })
  const holiday = page.bars[40].t
  const spy = { ...makeFakeBars({ count: 60, startPrice: 400 }), symbol: 'SPY' }
  const spyHoliday = { ...spy, bars: spy.bars.filter(b => b.t !== holiday) }

  it('先开对数再叠加：对数按钮置灰并说明；休市日显示「休市」与上一读数；移除比较后对数恢复', async () => {
    const bars = vi.fn(async (s: string) => (s === 'SPY' ? spyHoliday : s === 'QQQ' ? { ...spy, symbol: 'QQQ' } : page))
    renderFull(bars, '/?log=1&cmp=SPY,QQQ', { compareEnabled: true })
    await waitFor(() => expect(screen.getByTestId('chart-workbench').getAttribute('data-compare')).toBe('SPY,QQQ'))
    await waitFor(() => expect(bars.mock.calls.map(c => c[0]).sort()).toEqual(['MRVL', 'QQQ', 'SPY']))
    const logBtn = screen.getByRole('button', { name: '对数坐标' }) as HTMLButtonElement
    expect(logBtn.disabled).toBe(true)
    expect(document.getElementById(logBtn.getAttribute('aria-describedby')!)!.textContent).toBe(LOG_DISABLED_NOTE)
    expect(candle()).toBeUndefined() // 比较模式画收盘价折线
    expect(mainLines()).toHaveLength(3)
    await waitFor(() => expect((mainLines()[1].data as unknown[]).length).toBe(59)) // 休市处没有点，不前向填充
    await act(async () => { lastChart().crosshair?.({ point: { x: 1, y: 1 }, logical: 40 }) })
    const spyItem = screen.getByTestId('compare-bar').querySelector('[data-compare="SPY"]')!
    expect(spyItem.textContent).toMatch(/休市 · \d{4}\/\d{2}\/\d{2} [+−]?\d/)

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '移除 SPY' })) })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '移除 QQQ' })) })
    expect(search().get('cmp')).toBeNull()
    await waitFor(() => expect(candle()).toBeTruthy())
    expect(candle()!.scale.mode).toBe(1)
    expect(screen.getByRole('button', { name: '对数坐标' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('比较标的取数失败只影响该标的：图例标「暂不可用」，主图与其他叠加照常', async () => {
    const bars = vi.fn(async (s: string) => {
      if (s === 'SPY') throw new Error('上游错误')
      return s === 'QQQ' ? { ...spy, symbol: 'QQQ' } : page
    })
    renderFull(bars, '/?cmp=SPY,QQQ', { compareEnabled: true })
    await waitFor(() => expect(screen.getByTestId('compare-bar').querySelector('[data-compare="SPY"]')!.textContent).toContain('暂不可用'))
    expect(screen.getByTestId('compare-bar').querySelector('[data-compare="QQQ"]')!.textContent).not.toContain('暂不可用')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('分时跨市场：主标的 NVDA 切到 5 分钟线，叠加 hk00700 的按钮置灰并提示', async () => {
    const bars = vi.fn(async (_s: string, tf: Timeframe) => makeFakeBars({ tf, count: 60 }))
    renderFull(bars, '/?tf=5m&cmp=hk00700', { symbol: 'NVDA', compareEnabled: true })
    await waitFor(() => expect(calls.charts.length).toBe(1))
    await new Promise(r => setTimeout(r, 30))
    expect(screen.getAllByText(CROSS_MARKET_INTRADAY_NOTE).length).toBeGreaterThan(0)
    expect(bars.mock.calls.map(c => c[0])).toEqual(['NVDA']) // 不取比较数据
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '移除 hk00700' })) })
    const input = screen.getByLabelText('比较标的代码')
    await act(async () => { fireEvent.change(input, { target: { value: 'hk00700' } }) })
    expect((screen.getByRole('button', { name: '叠加比较' }) as HTMLButtonElement).disabled).toBe(true)
    await act(async () => { fireEvent.change(input, { target: { value: 'AMD' } }) })
    expect((screen.getByRole('button', { name: '叠加比较' }) as HTMLButtonElement).disabled).toBe(false)
  })
})

describe('紧凑模式（公司详情，CHT-2.7）', () => {
  const lines = [
    { value: 70, title: '基准', colorToken: '--accent-ink', dash: 'dashed' as const, inAutoscale: true },
    { value: 500, title: '乐观', colorToken: '--system-purple', dash: 'dashed' as const, inAutoscale: false },
  ]
  const renderCompact = (bars: BarsFn, initial = '/') => render(
    <MemoryRouter initialEntries={[initial]}>
      <ChartWorkbench variant="compact" symbol="sh600519" dataSource={{ bars }} timezone="Asia/Shanghai" priceLines={lines} ariaLabel="贵州茅台日线 K 线图" />
      <LocationProbe />
    </MemoryRouter>,
  )

  it('固定日 / 周线、MA20/MA60 + 成交量、情景价位线；不读写网址、无指标面板与比较、不翻页', async () => {
    const bars = vi.fn<BarsFn>(async (_s, tf) => ({ ...makeFakeBars({ tf, count: 80, hasMore: false }), adjustment: 'qfq' as const }))
    renderCompact(bars, '/?tf=5m&ind=rsi&cmp=SPY&log=1&range=1y')
    await waitFor(() => expect(calls.charts.length).toBe(1))
    expect(bars.mock.calls.map(c => c[1])).toEqual(['1d'])
    expect(mainLines()).toHaveLength(2)
    expect(paneSeries(1).map(x => x.type)).toEqual(['Histogram'])
    expect(candle()!.priceLines.map(p => p.title)).toEqual(['基准', '乐观'])
    expect(candle()!.scale.mode).toBe(0)
    expect(screen.queryByRole('button', { name: '指标' })).toBeNull()
    expect(screen.queryByTestId('compare-bar')).toBeNull()
    expect(screen.queryByText(COMPARE_PENDING_NOTE)).toBeNull()
    expect(screen.getByRole('img', { name: '贵州茅台日线 K 线图' })).toBeTruthy()
    expect(screen.getByText('前复权')).toBeTruthy()
    await act(async () => { lastChart().range?.({ from: 0, to: 40 }) })
    expect(bars.mock.calls.some(c => c[2] != null)).toBe(false)

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '周线' })) })
    await waitFor(() => expect(bars.mock.calls.map(c => c[1])).toEqual(['1d', '1w']))
    expect(search().toString()).toBe('tf=5m&ind=rsi&cmp=SPY&log=1&range=1y') // 网址不变
  })
})

describe('区间、网址与取数面（返修 1）', () => {
  const N = 400
  const flush = async () => { await act(async () => { await new Promise(r => setTimeout(r, 20)) }) }
  const pressed = () => screen.getAllByRole('button').filter(b => b.closest('.sl-chart__ranges') && b.getAttribute('aria-pressed') === 'true').map(b => b.textContent)
  const olderCalls = (bars: ReturnType<typeof vi.fn<BarsFn>>) => bars.mock.calls.filter(c => c[2] != null).length
  const pagedBars = () => vi.fn<BarsFn>(async (_s, tf, before) => makeFakeBars({ tf, count: N, hasMore: true, endT: before ? before - 86400 : undefined }))

  function NavButtons(): JSX.Element {
    const nav = useNavigate()
    return (
      <div>
        <button type="button" onClick={() => nav('/?range=3m')}>nav-3m</button>
        <button type="button" onClick={() => nav('/?range=6m')}>nav-6m</button>
        <button type="button" onClick={() => nav('/')}>nav-none</button>
      </div>
    )
  }
  function renderNav(bars: BarsFn, initial: string) {
    return render(
      <MemoryRouter initialEntries={[initial]}>
        <ChartWorkbench symbol="MRVL" api={{ bars }} timezone="America/New_York" />
        <LocationProbe />
        <NavButtons />
      </MemoryRouter>,
    )
  }
  /** 与工作台同口径：首页 K 线里区间起点的序号 */
  const startOf = (preset: '3m' | '6m') => rangeStartIndex(makeFakeBars({ tf: '1d', count: N, hasMore: true }).bars.map(b => b.t), preset)

  it('「3年」「5年」「全部」只在已载入 K 线内定位：可见区间回调到左边界也不翻页', async () => {
    const bars = pagedBars()
    renderFull(bars)
    await waitFor(() => expect(calls.charts.length).toBe(1))
    await flush()
    for (const [label, key] of [['3年', '3y'], ['5年', '5y'], ['全部', 'max']] as const) {
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: label })) })
      await flush()
      expect(search().get('range')).toBe(key)
      expect(pressed()).toEqual([label])
      expect(lastChart().logicalRange).toEqual({ from: 0, to: N + 4 }) // 400 根合成日线不足 3 年：从第一根起
    }
    expect(olderCalls(bars)).toBe(0)
    expect(bars).toHaveBeenCalledTimes(1)
  })

  it.each(['3y', '5y', 'max'])('分享链接 range=%s 打开：只取一页，不翻页', async key => {
    const bars = pagedBars()
    renderFull(bars, `/?range=${key}`)
    await waitFor(() => expect(calls.charts.length).toBe(1))
    await flush()
    expect(lastChart().logicalRange).toEqual({ from: 0, to: N + 4 })
    expect(bars).toHaveBeenCalledTimes(1)
    expect(olderCalls(bars)).toBe(0)
  })

  it('用户主动拖到左边界仍会翻页，并且视图不再是预设：网址去掉 range、取消高亮', async () => {
    const bars = pagedBars()
    renderFull(bars, '/?range=6m')
    await waitFor(() => expect(calls.charts.length).toBe(1))
    await flush()
    expect(pressed()).toEqual(['6月'])
    expect(olderCalls(bars)).toBe(0)
    await act(async () => {
      fireEvent.pointerDown(document.querySelector('.sl-chart__canvas')!)
      lastChart().range?.({ from: 3, to: 120 })
    })
    await waitFor(() => expect(olderCalls(bars)).toBe(1))
    expect(search().get('range')).toBeNull()
    expect(pressed()).toEqual([])
    await act(async () => { fireEvent.pointerUp(window) })
  })

  it('同页只改网址 range：可见区间随网址变，高亮一致，不重建、不取数', async () => {
    const bars = pagedBars()
    renderNav(bars, '/?range=3m')
    await waitFor(() => expect(calls.charts.length).toBe(1))
    await flush()
    expect(startOf('3m')).toBeGreaterThan(startOf('6m'))
    expect(lastChart().logicalRange!.from).toBe(startOf('3m'))
    expect(pressed()).toEqual(['3月'])
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'nav-6m' })) })
    await flush()
    expect(search().get('range')).toBe('6m')
    expect(pressed()).toEqual(['6月'])
    expect(lastChart().logicalRange).toEqual({ from: startOf('6m'), to: N + 4 })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'nav-none' })) })
    await flush()
    expect(pressed()).toEqual([])
    expect(lastChart().logicalRange).toEqual({ from: N - 120, to: N + 4 }) // 无 range = 默认最近 120 根
    expect(calls.charts.length).toBe(1)
    expect(bars).toHaveBeenCalledTimes(1)
  })

  it('「回到最新」去掉 range（默认视图）；「重置视图」= range=max 且恢复价格轴自动缩放；三者一致、不取数', async () => {
    const bars = pagedBars()
    renderFull(bars, '/?range=6m')
    await waitFor(() => expect(calls.charts.length).toBe(1))
    await flush()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '回到最新' })) })
    await flush()
    expect(search().get('range')).toBeNull()
    expect(pressed()).toEqual([])
    expect(lastChart().logicalRange).toEqual({ from: N - 120, to: N + 4 })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '重置视图' })) })
    await flush()
    expect(search().get('range')).toBe('max')
    expect(pressed()).toEqual(['全部'])
    expect(lastChart().logicalRange).toEqual({ from: 0, to: N + 4 })
    expect(candle()!.scale.autoScale).toBe(true)
    expect(bars).toHaveBeenCalledTimes(1)
    expect(calls.charts.length).toBe(1)
  })

  it('加减指标重建图表：保留当前区间与网址，不翻页', async () => {
    const bars = pagedBars()
    renderFull(bars, '/?range=1y')
    await waitFor(() => expect(calls.charts.length).toBe(1))
    await flush()
    const before = lastChart().logicalRange
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '指标' })) })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^\+ RSI/ })) })
    await flush()
    expect(calls.charts.length).toBe(2)
    expect(lastChart().logicalRange).toEqual(before)
    expect(search().get('range')).toBe('1y')
    expect(olderCalls(bars)).toBe(0)
  })
})
