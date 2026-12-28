// K 线工作台（design：openspec/changes/upgrade-chart-workbench）。
// 生效范围：这是同一个组件，被三处使用——
//   1. 美股数据中心「个股」页签（/invest/us-data?tab=stock）与公司研究「个股查询」（/research-notes?tab=lookup）都经
//      StockLookup 加载 variant='full'：指标面板、读数栏、对数坐标、区间预设、全屏、网址参数 ind / cmp / log / range 在两处同样生效，
//      都只用该入口已经取到的同一批 lookup-bars K 线计算，不增加上游请求；cmp 在比较开关关闭时只提示、不取比较数据。
//   2. 公司详情页经 company-chart/CompactChart 加载 variant='compact'：数据由适配器读 kind=candles（与原 LwChart 同一请求与范围），
//      固定日 / 周线、MA + 成交量、情景价位线；不读写网址、没有指标面板、没有比较、不往前翻页。
// 新入口与叠加比较的开关在 src/features/chart-kernel/sources.ts（默认全关）。
import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import type {
  IChartApi,
  ISeriesApi,
  ISeriesMarkersPluginApi,
  LogicalRange,
  MouseEventParams,
  SeriesMarker,
  Time,
  UTCTimestamp,
  BusinessDay,
} from 'lightweight-charts'
import { Dialog } from '../../../components/ui/Dialog'
import { MQ } from '../../../styles/breakpoints'
import {
  COMPARE_PENDING_NOTE, LOG_DISABLED_NOTE, RANGE_LABEL, RANGE_PRESETS,
  alignCompare, alignKey, alignUnitOf, commonMaCrosses, compareAllowed, compareBase, compareGuard, describeInstance, isRangePreset,
  parseCmp, parseInd, rangeStartIndex, serializeInd, toPercent, volumeSpikes,
  type AlignedCompare, type IndicatorInstance, type IndicatorKey, type RangePreset,
} from '../../chart-kernel'
import { withAlpha } from '../../company-chart/lwModel'
import { token } from '../../company-chart/lwTheme'
import { useThemeName } from '../../sky/useSky'
import { lookupMarketOf, riseFallTokens } from '../marketTone'
import type { Bar, BarsPage, NewsItem, StockLookupApi, Timeframe } from '../types'
import { TIMEFRAMES } from '../types'
import CompareBar, { type CompareLegendItem } from './CompareBar'
import IndicatorPanel from './IndicatorPanel'
import {
  DEFAULT_CHART_SETTINGS, loadChartSettings, saveChartSettings, withIndicators, type ChartSettings,
} from './settings'
import {
  INTRADAY,
  TF_LABEL,
  exchangeCalendarDate,
  fmtPrice,
  fmtVolume,
  formatBarTime,
  formatShortDate,
  formatTickMark,
  groupNewsMarks,
  isTimeframe,
  toChartTime,
} from './time'
import { VOLUME_PROFILE_NOTE, binCountForHeight, computeVolumeProfile, type VolumeProfileResult } from './volumeProfile'
import { buildPlan, fmtIndicatorValue, fmtPct, paneStretch, type ChartPlan } from './workbenchModel'
import './chart-workbench.css'

/** Playwright / 调试钩子：价位成交量像素对齐验收 */
export interface SlChartTestApi {
  pocPrice: number | null
  valueAreaLow: number | null
  valueAreaHigh: number | null
  pocY: number | null
  vaTopY: number | null
  vaBotY: number | null
  priceToCoordinate: (price: number) => number | null
  lastBarTimeLabel: string | null
  footEndDate: string | null
}

type Lib = typeof import('lightweight-charts')

export const loadLightweightCharts = (): Promise<Lib> => import('lightweight-charts')

const VISIBLE_BARS: Record<Timeframe, number> = {
  '1m': 120, '5m': 120, '15m': 120, '30m': 120, '1h': 120, '4h': 100, '1d': 120, '1w': 104, '1mo': 60,
}

/**
 * 可分享的视图状态（网址 range）：
 * - range=3m…5y：从最新一根往前数相应天数，只在已载入的 K 线里定位，不为凑区间去取更早的数据；
 * - range=max（「全部」「重置视图」）：已载入的全部 K 线，并恢复价格轴自动缩放；
 * - 无 range（「回到最新」、首次打开）：最近 VISIBLE_BARS 根。
 * 用户手动拖动 / 缩放后视图不再是任何预设，网址去掉 range、按钮不再高亮。
 */
function positionView(chart: IChartApi, times: readonly number[], preset: RangePreset | null, tf: Timeframe) {
  const n = times.length
  if (!n) return
  if (preset) {
    chart.timeScale().setVisibleLogicalRange({ from: rangeStartIndex(times, preset), to: n + 4 })
    return
  }
  const visible = VISIBLE_BARS[tf]
  if (n > visible) chart.timeScale().setVisibleLogicalRange({ from: n - visible, to: n + 4 })
  else chart.timeScale().fitContent()
}

/** 用户主动拖动 / 滚轮后，惯性滑动还会持续一会儿；这段时间内的区间变化仍算用户操作 */
const GESTURE_GRACE_MS = { pointer: 800, wheel: 400 }

/** 公司详情紧凑模式：默认 MA20 / MA60 + 成交量（与原 LwChart 相同的两条均线） */
export const COMPACT_INDICATORS: readonly IndicatorInstance[] = [
  { key: 'sma', params: { periods: [20, 60] } },
  { key: 'vol', params: {} },
]

const ADJUSTMENT_LABEL: Record<BarsPage['adjustment'], string> = {
  split: '拆股调整（不含分红）',
  qfq: '前复权',
  none: '不复权',
}

/** 研究价位线（公司详情紧凑模式的情景价、DCF 价） */
export interface ChartPriceLine {
  value: number
  title: string
  colorToken: string
  dash: 'dashed' | 'dotted'
  /** 纵轴自动范围是否包含这条线 */
  inAutoscale: boolean
}

function asSeriesTime(tSec: number, timezone: string, tf: Timeframe): Time {
  const v = toChartTime(tSec, timezone, tf)
  return (typeof v === 'number' ? (v as UTCTimestamp) : v) as Time
}

export interface VpPixelBin {
  /** profile.bins 中的下标 */
  index: number
  yTop: number
  yBot: number
  upVolume: number
  downVolume: number
  total: number
}

export interface VpPixelLayout {
  profile: VolumeProfileResult
  bins: VpPixelBin[]
  pocY: number | null
  vaTopY: number | null
  vaBotY: number | null
  paneTop: number
  paneHeight: number
  /** 右侧价格轴宽度：叠加层贴着价格轴左边画 */
  rightOffset: number
}

interface VpCache {
  bars: Bar[]
  from: number
  to: number
  binCount: number
  profile: VolumeProfileResult
}

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'empty'; reason: string }
  | { status: 'ready' }

interface IndSeries {
  key: IndicatorKey
  lineId: string
  series: ISeriesApi<'Line'> | ISeriesApi<'Histogram'>
}

interface ChartHandles {
  chart: IChartApi
  /** 比较模式下为 null（主标的改画收盘价折线） */
  candles: ISeriesApi<'Candlestick'> | null
  mainLine: ISeriesApi<'Line'> | null
  cmpLines: Map<string, ISeriesApi<'Line'>>
  ind: IndSeries[]
  markers: ISeriesMarkersPluginApi<Time>
  paneCount: number
  lib: Lib
}

type CmpState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; bars: Bar[]; timezone: string }

interface CompareView {
  mainPct: (number | null)[]
  items: { symbol: string; pct: (number | null)[]; base: number | null; late: boolean }[]
}

/** 窄屏（≤ 640，src/styles/breakpoints.ts 的 sm）：工具栏只留周期、指标、全屏，其余收进底部弹层 */
function useNarrow(): boolean {
  const query = MQ.sm
  const get = () => {
    try { return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches } catch { return false }
  }
  const [narrow, setNarrow] = useState(get)
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    let mq: MediaQueryList
    try { mq = window.matchMedia(query) } catch { return }
    const on = () => setNarrow(mq.matches)
    mq.addEventListener?.('change', on)
    return () => mq.removeEventListener?.('change', on)
  }, [query])
  return narrow
}

export interface ChartWorkbenchProps {
  symbol: string
  /** 个股查询的行情接口（lookup-bars）；紧凑模式改用 dataSource */
  api?: Pick<StockLookupApi, 'bars'>
  /** 数据适配器：给了就用它取 K 线（公司详情读 kind=candles 的适配器，见 ./candlesSource.ts） */
  dataSource?: Pick<StockLookupApi, 'bars'>
  timezone: string
  news?: NewsItem[]
  onSelectNews?: (id: string) => void
  loadLib?: () => Promise<Lib>
  variant?: 'full' | 'compact'
  /** 紧凑模式：情景价位线 */
  priceLines?: readonly ChartPriceLine[]
  /** 图表的读屏名称（默认「代码 周期 K 线图」） */
  ariaLabel?: string
  /** 紧凑模式：图表的文字摘要元素 id（公司详情图注里的走势摘要） */
  ariaDescribedBy?: string
  /** 读数里成交量的单位（公司详情：A 股「手」，港股、美股「股」）；不传只显示数 */
  volumeUnit?: string
  /** 测试用：覆盖 sources.ts 的比较开关（页面不传，默认按市场开关，全部关闭） */
  compareEnabled?: boolean
}

export default function ChartWorkbench(props: ChartWorkbenchProps): JSX.Element {
  const {
    symbol, api, dataSource, timezone, news = [], onSelectNews, loadLib = loadLightweightCharts,
    variant = 'full', priceLines, ariaLabel, ariaDescribedBy, volumeUnit, compareEnabled,
  } = props
  const isCompact = variant === 'compact'
  const source = (dataSource ?? api) as Pick<StockLookupApi, 'bars'>
  const [params, setParams] = useSearchParams()
  const [compactTf, setCompactTf] = useState<Timeframe>('1d')
  const rawTf = isCompact ? null : params.get('tf')
  const tf: Timeframe = isCompact ? compactTf : isTimeframe(rawTf) ? rawTf : '1d'
  const intraday = INTRADAY.has(tf)
  const narrow = useNarrow()

  const patchUrl = useCallback((fn: (p: URLSearchParams) => void) => {
    setParams(prev => {
      const n = new URLSearchParams(prev)
      fn(n)
      return n
    }, { replace: true })
  }, [setParams])

  const setTf = useCallback((next: Timeframe) => {
    if (isCompact) { setCompactTf(next); return }
    patchUrl(n => { if (next === '1d') n.delete('tf'); else n.set('tf', next) })
  }, [isCompact, patchUrl])

  const [settings, setSettings] = useState<ChartSettings>(() => loadChartSettings())
  const [newsOn, setNewsOn] = useState(() => loadChartSettings().newsMarkers)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [bars, setBars] = useState<Bar[]>([])
  /** 与 bars 同步的周期；切 tf 瞬间旧 bars 尚未清空时禁止建图，避免日线把分钟线压成同一 BusinessDay */
  const [dataTf, setDataTf] = useState<Timeframe | null>(null)
  const [adjustment, setAdjustment] = useState<BarsPage['adjustment'] | null>(null)
  const [hasMore, setHasMore] = useState(true)
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  const [lib, setLib] = useState<Lib | null>(null)
  const [hover, setHover] = useState<number | null>(null)
  const [vpLayout, setVpLayout] = useState<VpPixelLayout | null>(null)
  const [paneRatio, setPaneRatio] = useState(0.22)
  const [fullscreen, setFullscreen] = useState(false)
  const [newsTip, setNewsTip] = useState<{ x: number; y: number; ids: string[]; titles: string[] } | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [cmpData, setCmpData] = useState<Record<string, CmpState>>({})
  const [compareView, setCompareView] = useState<CompareView | null>(null)

  // ── 网址状态（紧凑模式不读写网址）──
  const rawInd = isCompact ? null : params.get('ind')
  const urlInd = useMemo(() => (rawInd == null ? null : parseInd(rawInd)), [rawInd])
  const logOn = !isCompact && params.get('log') === '1'
  const rawRange = isCompact ? null : params.get('range')
  const rangeParam: RangePreset | null = isRangePreset(rawRange) ? rawRange : null
  const rawCmp = isCompact ? null : params.get('cmp')
  const cmpList = useMemo(() => parseCmp(rawCmp, symbol), [rawCmp, symbol])
  const cmpKey = cmpList.join(',')
  const mainMarket = lookupMarketOf(symbol)
  const compareOn = !isCompact && (compareEnabled ?? compareAllowed([mainMarket, ...cmpList.map(lookupMarketOf)]))
  const guard = compareGuard(intraday, mainMarket, cmpList.map(lookupMarketOf))
  const compareActive = compareOn && cmpList.length > 0 && guard.ok

  /** 网址里有 ind 时以网址为准，不覆盖本机设置；用户改动后才写回本机 */
  const indicators: readonly IndicatorInstance[] = isCompact ? COMPACT_INDICATORS : urlInd ? urlInd.instances : settings.indicators
  const indicatorsKey = JSON.stringify(indicators)

  const dayKey = useCallback((t: number) => exchangeCalendarDate(t, timezone), [timezone])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const plan: ChartPlan = useMemo(() => buildPlan(bars, indicators, { intraday, dayKey }), [bars, indicatorsKey, intraday, dayKey])
  const skippedMap = useMemo(() => new Map(plan.skipped.map(s => [s.inst.key, s.reason] as const)), [plan])
  const smaPeriods = useMemo(() => {
    const inst = indicators.find(i => i.key === 'sma')
    return inst && Array.isArray(inst.params.periods) ? inst.params.periods : []
  }, [indicators])

  const priceLinesKey = JSON.stringify(priceLines ?? [])
  /** 结构变更（线的集合、比较、价位线）时重建图表 */
  const structureKey = `${plan.structure}|${compareActive ? `cmp:${cmpKey}` : ''}|${isCompact ? priceLinesKey : ''}`

  const rootRef = useRef<HTMLDivElement>(null)
  const hostRef = useRef<HTMLDivElement>(null)
  const fsBtnRef = useRef<HTMLButtonElement>(null)
  const indBtnRef = useRef<HTMLButtonElement>(null)
  const handlesRef = useRef<ChartHandles | null>(null)
  const barsRef = useRef<Bar[]>([])
  const hasMoreRef = useRef(true)
  const loadingMoreRef = useRef(false)
  const loadGen = useRef(0)
  const prependRef = useRef(0) // 待应用到可见范围的左拼接根数
  /** 重建图表（加减指标）前的可见区间：同一标的、同一周期、根数不变时恢复，不跳回默认区间 */
  const lastRangeRef = useRef<{ key: string; len: number; range: LogicalRange } | null>(null)
  /**
   * 用户是否正在拖动 / 缩放图表（按下到松手，加松手后的惯性时间）。
   * 只有用户操作引起的可见区间变化才往前翻页、才算离开区间预设；
   * 网址区间、区间按钮、回到最新、重置、图表重建、全屏等程序定位一律不翻页（不扩大取数面）。
   */
  const gestureRef = useRef({ active: false, until: 0 })
  /** 图表当前已按哪个网址区间定位（undefined = 尚未定位）；网址 range 变了才重新定位 */
  const appliedRangeRef = useRef<RangePreset | null | undefined>(undefined)
  const rangeParamRef = useRef<RangePreset | null>(null)
  const patchUrlRef = useRef<(fn: (p: URLSearchParams) => void) => void>(() => undefined)
  /** 价位成交量重算按帧合并：拖动 / 缩放时每帧最多算一次 */
  const vpFrame = useRef<number | null>(null)
  /** 可见区间与档数不变时复用分档结果，只重算像素（价格轴拖动、改高度） */
  const vpCacheRef = useRef<VpCache | null>(null)
  const settingsRef = useRef(settings)
  const paneRatioRef = useRef(paneRatio)
  const loadOlderRef = useRef<() => Promise<void>>(async () => undefined)
  const newsByBarRef = useRef<Map<number, { ids: string[]; titles: string[] }>>(new Map())
  const newsRef = useRef(news)
  const newsOnRef = useRef(newsOn)
  const timezoneRef = useRef(timezone)
  const tfRef = useRef(tf)
  const planRef = useRef(plan)
  const vpProfileRef = useRef<VolumeProfileResult | null>(null)
  /** 当前筹码区布局是按哪一个「价格 → 像素」映射排的（scaleSig）；纵向缩放跟随拿现值和它比 */
  const vpSigRef = useRef('')
  const compareTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const alignedRef = useRef<Map<string, AlignedCompare>>(new Map())

  barsRef.current = bars
  hasMoreRef.current = hasMore
  rangeParamRef.current = rangeParam
  patchUrlRef.current = patchUrl
  settingsRef.current = settings
  paneRatioRef.current = paneRatio
  newsRef.current = news
  newsOnRef.current = newsOn
  timezoneRef.current = timezone
  tfRef.current = tf
  planRef.current = plan

  // 沪深港红涨绿跌（--up/--down）；美股绿涨红跌（--system-green/--system-red）
  // 换昼夜时本组件重渲染并按新颜色重建图表（下面两处依赖 theme）；可见区间由 lastRangeRef 接回
  const theme = useThemeName()
  const toneTokens = riseFallTokens(symbol)
  const rise = token(toneTokens.rise)
  const fall = token(toneTokens.fall)
  const vpEnabled = !isCompact && !compareActive && settings.volumeProfile

  const patchSettings = (patch: Partial<ChartSettings>) => {
    setSettings(prev => {
      const next = { ...prev, ...patch }
      saveChartSettings(next)
      return next
    })
  }

  /** 用户改了指标：写回本机（同步旧字段）并写进网址 ind，便于分享 */
  const setIndicators = (next: IndicatorInstance[]) => {
    setSettings(prev => {
      const s = withIndicators(prev, next)
      saveChartSettings(s)
      return s
    })
    if (!isCompact) patchUrl(n => n.set('ind', serializeInd(next)))
  }

  const reload = useCallback(() => {
    const gen = ++loadGen.current
    const ac = new AbortController()
    setState({ status: 'loading' })
    setBars([])
    setDataTf(null)
    setHasMore(true)
    setHover(null)
    setNewsTip(null)
    setVpLayout(null)
    vpProfileRef.current = null
    vpCacheRef.current = null
    prependRef.current = 0
    Promise.all([loadLib(), source.bars(symbol, tf, undefined, ac.signal)])
      .then(([chartLib, page]) => {
        if (gen !== loadGen.current) return
        setLib(chartLib)
        setAdjustment(page.adjustment ?? null)
        if (!page.bars.length) {
          setBars([])
          setDataTf(null)
          setHasMore(false)
          setState({
            status: 'empty',
            reason: tf === '1m'
              ? '该周期暂无数据。1 分钟线通常只能覆盖较近交易时段，超出可得范围时接口不会返回更早的 K 线。'
              : '该周期暂无 K 线数据（可能停牌、退市、代码有误，或所选周期超出可得范围）。',
          })
          return
        }
        setBars(page.bars)
        setDataTf(page.tf)
        // 紧凑模式不往前翻页
        setHasMore(isCompact ? false : page.hasMore)
        setState({ status: 'ready' })
      })
      .catch(e => {
        if (gen !== loadGen.current || ac.signal.aborted) return
        setState({ status: 'error', message: e instanceof Error ? e.message : '行情暂时无法获取' })
      })
    return () => { ac.abort() }
  }, [symbol, tf, source, loadLib, isCompact])

  useEffect(() => reload(), [reload]) // reload 自身返回 abort cleanup

  const loadOlder = useCallback(async () => {
    if (isCompact || loadingMoreRef.current || !hasMoreRef.current) return
    const cur = barsRef.current
    if (!cur.length) return
    loadingMoreRef.current = true
    setLoadingMore(true)
    const before = cur[0].t
    const gen = loadGen.current
    try {
      const page = await source.bars(symbol, tf, before)
      if (gen !== loadGen.current) return
      if (!page.bars.length) {
        setHasMore(false)
        return
      }
      const firstT = cur[0].t
      const older = page.bars.filter(b => b.t < firstT)
      if (!older.length) {
        setHasMore(page.hasMore)
        return
      }
      prependRef.current = older.length
      setBars(prev => [...older, ...prev])
      setHasMore(page.hasMore)
    } catch {
      /* 翻页失败保留现图 */
    } finally {
      loadingMoreRef.current = false
      setLoadingMore(false)
    }
  }, [source, symbol, tf, isCompact])
  loadOlderRef.current = loadOlder

  // ── 叠加比较取数：只在比较开关打开且有 cmp 时发生（开关默认关，见 chart-kernel/sources.ts）──
  useEffect(() => {
    if (!compareActive || state.status !== 'ready') { setCmpData({}); return }
    const ac = new AbortController()
    const init: Record<string, CmpState> = {}
    for (const sym of cmpList) init[sym] = { status: 'loading' }
    setCmpData(init)
    for (const sym of cmpList) {
      source.bars(sym, tf, undefined, ac.signal)
        .then(page => { if (!ac.signal.aborted) setCmpData(prev => ({ ...prev, [sym]: { status: 'ready', bars: page.bars, timezone: page.timezone } })) })
        .catch(() => { if (!ac.signal.aborted) setCmpData(prev => ({ ...prev, [sym]: { status: 'error' } })) })
    }
    return () => ac.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compareActive, cmpKey, tf, source, state.status])

  const closes = useMemo(() => bars.map(b => b.c), [bars])
  const volumes = useMemo(() => bars.map(b => b.v), [bars])

  // 比较标的按主标的时间轴对齐（休市不前向填充）
  const aligned = useMemo(() => {
    const map = new Map<string, AlignedCompare>()
    if (!compareActive) return map
    for (const sym of cmpList) {
      const d = cmpData[sym]
      if (d?.status === 'ready') map.set(sym, alignCompare(bars, timezone, d.bars, d.timezone, alignUnitOf(tf)))
    }
    return map
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compareActive, cmpKey, cmpData, bars, timezone, tf])
  alignedRef.current = aligned

  // 新闻按 K 索引缓存，供点击/悬停
  useEffect(() => {
    const map = new Map<number, { ids: string[]; titles: string[] }>()
    for (const m of groupNewsMarks(bars, news)) {
      map.set(m.barIndex, { ids: m.ids, titles: m.titles })
    }
    newsByBarRef.current = map
  }, [bars, news])

  function applyPaneHeights(chart: IChartApi, ratio: number) {
    const panes = chart.panes()
    if (panes.length < 2) return
    const height = hostRef.current?.clientHeight ?? 0
    const stretch = paneStretch(panes.length - 1, ratio, height)
    panes.forEach((p, i) => p.setStretchFactor(stretch[i] ?? stretch[stretch.length - 1]))
  }

  function pushSeriesData(h: ChartHandles, all: Bar[], p: ChartPlan) {
    const { rise: riseToken, fall: fallToken } = riseFallTokens(symbol)
    const riseC = token(riseToken)
    const fallC = token(fallToken)
    const tz = timezoneRef.current
    const curTf = tfRef.current
    const times = all.map(b => asSeriesTime(b.t, tz, curTf))
    h.candles?.setData(all.map((b, i) => ({ time: times[i], open: b.o, high: b.h, low: b.l, close: b.c })))
    const lineData = new Map<string, (number | null)[]>()
    for (const inst of [...p.overlays, ...p.panes]) for (const l of inst.lines) lineData.set(`${inst.inst.key}:${l.id}`, l.data)
    for (const s of h.ind) {
      const data = lineData.get(`${s.key}:${s.lineId}`)
      if (!data) continue
      if (s.key === 'vol') {
        s.series.setData(all.map((b, i) => ({
          time: times[i],
          value: b.v,
          color: b.c >= b.o ? withAlpha(riseC, 0.5) : withAlpha(fallC, 0.5),
        })))
      } else if (s.lineId === 'hist') {
        s.series.setData(data.flatMap((v, i) => v == null ? [] : [{
          time: times[i],
          value: v,
          color: v >= 0 ? withAlpha(riseC, 0.55) : withAlpha(fallC, 0.55),
        }]))
      } else {
        s.series.setData(data.flatMap((v, i) => v == null ? [] : [{ time: times[i], value: v }]))
      }
    }
  }

  /** 比较模式：按当前可见区间第一根重算基准与涨跌幅（主标的、比较标的都画收盘价折线） */
  function applyCompare(h: ChartHandles) {
    if (!h.mainLine) return
    const all = barsRef.current
    if (!all.length) return
    const tz = timezoneRef.current
    const curTf = tfRef.current
    const range = h.chart.timeScale().getVisibleLogicalRange()
    const first = Math.min(all.length - 1, Math.max(0, Math.ceil(range?.from ?? 0)))
    const times = all.map(b => asSeriesTime(b.t, tz, curTf))
    const mainPct = toPercent(all.map(b => b.c), all[first].c)
    h.mainLine.setData(mainPct.flatMap((v, i) => v == null ? [] : [{ time: times[i], value: v }]))
    const firstKey = alignKey(all[first].t, tz, alignUnitOf(curTf))
    const items: CompareView['items'] = []
    for (const [sym, line] of h.cmpLines) {
      const a = alignedRef.current.get(sym)
      if (!a) { line.setData([]); continue }
      const base = compareBase(a, firstKey)
      const pct = base ? toPercent(a.closes, base.base) : a.closes.map(() => null)
      line.setData(pct.flatMap((v, i) => v == null ? [] : [{ time: times[i], value: v }]))
      items.push({ symbol: sym, pct, base: base?.base ?? null, late: !!base?.late })
    }
    setCompareView({ mainPct, items })
  }

  function layoutVpPixels(chart: IChartApi, candles: ISeriesApi<'Candlestick'>, profile: VolumeProfileResult): VpPixelLayout | null {
    const host = hostRef.current
    const paneEl = chart.panes()[0]?.getHTMLElement?.() ?? null
    if (!host || !paneEl) return null
    const hostRect = host.getBoundingClientRect()
    const paneRect = paneEl.getBoundingClientRect()
    const paneTop = paneRect.top - hostRect.top
    const paneHeight = paneRect.height
    if (!(paneHeight > 0)) return null
    let rightOffset = 52
    try {
      const w = chart.priceScale('right').width()
      if (Number.isFinite(w) && w > 0) rightOffset = w
    } catch { /* 测试替身 / 旧版库无此接口 */ }

    const yOf = (price: number): number | null => {
      const y = candles.priceToCoordinate(price)
      return y == null || Number.isNaN(y as number) ? null : (y as number)
    }

    const bins: VpPixelBin[] = []
    profile.bins.forEach((b, index) => {
      const yTop = yOf(b.high)
      const yBot = yOf(b.low)
      if (yTop == null || yBot == null) return
      bins.push({
        index,
        yTop: Math.min(yTop, yBot),
        yBot: Math.max(yTop, yBot),
        upVolume: b.upVolume,
        downVolume: b.downVolume,
        total: b.total,
      })
    })

    const pocY = profile.poc == null ? null : yOf(profile.poc)
    const vaTopY = profile.valueAreaHigh == null ? null : yOf(profile.valueAreaHigh)
    const vaBotY = profile.valueAreaLow == null ? null : yOf(profile.valueAreaLow)

    return {
      profile,
      bins,
      pocY,
      vaTopY: vaTopY == null || vaBotY == null ? null : Math.min(vaTopY, vaBotY),
      vaBotY: vaTopY == null || vaBotY == null ? null : Math.max(vaTopY, vaBotY),
      paneTop,
      paneHeight,
      rightOffset,
    }
  }

  /** 剖面最高、最低价的 y 与主图高度：任一变了，筹码区就得按新映射重排 */
  function scaleSig(chart: IChartApi, candles: ISeriesApi<'Candlestick'>, profile: VolumeProfileResult): string {
    if (!profile.bins.length) return ''
    const top = candles.priceToCoordinate(profile.bins[profile.bins.length - 1].high)
    const bottom = candles.priceToCoordinate(profile.bins[0].low)
    return `${top}|${bottom}|${chart.paneSize(0)?.height ?? 0}`
  }

  function recalcVp(chart: IChartApi, all: Bar[], enabled: boolean) {
    const candles = handlesRef.current?.candles
    if (!enabled || !all.length || !candles) {
      vpProfileRef.current = null
      setVpLayout(null)
      publishTestApi(null)
      return
    }
    const range = chart.timeScale().getVisibleLogicalRange()
    if (!range) {
      vpProfileRef.current = null
      setVpLayout(null)
      publishTestApi(null)
      return
    }
    const from = Math.max(0, Math.floor(range.from))
    const to = Math.min(all.length - 1, Math.ceil(range.to))
    const binCount = binCountForHeight(chart.paneSize(0)?.height ?? 0)
    const cached = vpCacheRef.current
    let profile: VolumeProfileResult
    if (cached && cached.bars === all && cached.from === from && cached.to === to && cached.binCount === binCount) {
      profile = cached.profile
    } else {
      profile = computeVolumeProfile(all.slice(from, to + 1), binCount)
      vpCacheRef.current = { bars: all, from, to, binCount, profile }
    }
    vpProfileRef.current = profile
    vpSigRef.current = scaleSig(chart, candles, profile)
    const layout = layoutVpPixels(chart, candles, profile)
    setVpLayout(layout)
    publishTestApi(layout)
  }

  function publishTestApi(layout: VpPixelLayout | null) {
    const h = handlesRef.current
    const all = barsRef.current
    const last = all[all.length - 1]
    const testApi: SlChartTestApi = {
      pocPrice: layout?.profile.poc ?? null,
      valueAreaLow: layout?.profile.valueAreaLow ?? null,
      valueAreaHigh: layout?.profile.valueAreaHigh ?? null,
      pocY: layout?.pocY ?? null,
      vaTopY: layout?.vaTopY ?? null,
      vaBotY: layout?.vaBotY ?? null,
      priceToCoordinate: (price: number) => {
        const y = h?.candles?.priceToCoordinate(price)
        return y == null ? null : (y as number)
      },
      lastBarTimeLabel: last ? formatBarTime(last.t, timezoneRef.current, tfRef.current) : null,
      footEndDate: last ? formatShortDate(last.t, timezoneRef.current) : null,
    }
    ;(window as unknown as { __slChartTest?: SlChartTestApi }).__slChartTest = testApi
  }

  const vpEnabledRef = useRef(vpEnabled)
  vpEnabledRef.current = vpEnabled

  // 建图（结构变化或首次 ready）
  useEffect(() => {
    const el = hostRef.current
    if (!el || !lib || state.status !== 'ready' || !bars.length) return
    if (dataTf !== tf) return // 旧数据 + 新周期 → 跳过，等 reload 完成

    const curPlan = planRef.current
    const logMode = (lib.PriceScaleMode?.Logarithmic ?? 1) as number
    const normalMode = (lib.PriceScaleMode?.Normal ?? 0) as number
    const chart = lib.createChart(el, {
      autoSize: true,
      layout: {
        background: { type: lib.ColorType.Solid, color: token('--bg-card') },
        textColor: token('--text-secondary'),
        fontSize: 11,
        attributionLogo: true,
        panes: {
          enableResize: true,
          separatorColor: withAlpha(token('--border-subtle'), 0.9),
          separatorHoverColor: token('--accent'),
        },
      },
      grid: {
        vertLines: { color: withAlpha(token('--border-subtle'), 0.6) },
        horzLines: { color: withAlpha(token('--border-subtle'), 0.9) },
      },
      rightPriceScale: { borderColor: token('--border-subtle') },
      timeScale: {
        borderColor: token('--border-subtle'),
        rightOffset: 6,
        timeVisible: INTRADAY.has(tf),
        secondsVisible: false,
        tickMarkFormatter: (time: Time) => {
          if (typeof time === 'string') return formatTickMark(time, timezoneRef.current, tfRef.current)
          if (typeof time === 'number') return formatTickMark(time, timezoneRef.current, tfRef.current)
          const biz = time as BusinessDay
          return formatTickMark(
            `${biz.year}-${String(biz.month).padStart(2, '0')}-${String(biz.day).padStart(2, '0')}`,
            timezoneRef.current,
            tfRef.current,
          )
        },
      },
      crosshair: { mode: lib.CrosshairMode.Normal },
      // 触屏：长按出十字光标并可拖动，松手保留读数，下一次点按退出（另见下方「点图外空白处清除」）
      ...(lib.TrackingModeExitMode ? { trackingMode: { exitMode: lib.TrackingModeExitMode.OnNextTap } } : {}),
      localization: {
        locale: 'zh-CN',
        dateFormat: 'yyyy-MM-dd',
        timeFormatter: (time: Time) => {
          if (typeof time === 'number') return formatBarTime(time, timezoneRef.current, tfRef.current)
          if (typeof time === 'string') return time.replace(/-/g, '/')
          const biz = time as BusinessDay
          return `${biz.year}/${String(biz.month).padStart(2, '0')}/${String(biz.day).padStart(2, '0')}`
        },
      },
      // 纵向滑动交给页面滚动；横向拖动平移、双指缩放；鼠标滚轮不缩放（不劫持页面滚动）
      handleScroll: { mouseWheel: false, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
      handleScale: { mouseWheel: false, pinch: true, axisPressedMouseMove: true, axisDoubleClickReset: true },
    })

    const pctFormat = { type: 'custom' as const, minMove: 0.0001, formatter: (v: number) => fmtPct(v) }
    let candles: ISeriesApi<'Candlestick'> | null = null
    let mainLine: ISeriesApi<'Line'> | null = null
    const cmpLines = new Map<string, ISeriesApi<'Line'>>()
    if (compareActive) {
      mainLine = chart.addSeries(lib.LineSeries, {
        color: token('--text-primary'), lineWidth: 2, priceLineVisible: false, priceFormat: pctFormat,
      }, 0)
      const palette = ['--accent', '--system-purple', '--warm-ink']
      cmpList.forEach((sym, i) => {
        cmpLines.set(sym, chart.addSeries(lib.LineSeries, {
          color: token(palette[i % palette.length]), lineWidth: 1, priceLineVisible: false, priceFormat: pctFormat, title: sym,
        }, 0))
      })
    } else {
      const lines = priceLines ?? []
      const inScale = lines.filter(l => l.inAutoscale).map(l => l.value)
      candles = chart.addSeries(lib.CandlestickSeries, {
        upColor: rise,
        downColor: fall,
        wickUpColor: rise,
        wickDownColor: fall,
        borderVisible: false,
        priceLineVisible: true,
        ...(inScale.length ? {
          // 让纵轴自动范围包含研究价位线（仅 inAutoscale 的线）
          autoscaleInfoProvider: (base: () => { priceRange: { minValue: number; maxValue: number } | null } | null) => {
            const info = base()
            if (!info?.priceRange) return info as never
            return { ...info, priceRange: { minValue: Math.min(info.priceRange.minValue, ...inScale), maxValue: Math.max(info.priceRange.maxValue, ...inScale) } } as never
          },
        } : {}),
      }, 0)
      for (const l of lines) {
        candles.createPriceLine({
          price: l.value, color: token(l.colorToken), lineWidth: 1,
          lineStyle: l.dash === 'dashed' ? lib.LineStyle.Dashed : lib.LineStyle.Dotted,
          axisLabelVisible: true, title: l.title,
        })
      }
      candles.priceScale().applyOptions({ mode: logOn ? logMode : normalMode })
    }

    const ind: IndSeries[] = []
    // 主图叠加（比较模式下数值是百分比，价格类叠加不画）
    if (!compareActive) {
      for (const p of curPlan.overlays) {
        for (const l of p.lines) {
          ind.push({
            key: p.inst.key, lineId: l.id,
            series: chart.addSeries(lib.LineSeries, {
              color: token(l.colorToken), lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false,
            }, 0),
          })
        }
      }
    }
    // 副图：每个实例一个 pane，按列表顺序
    curPlan.panes.forEach((p, idx) => {
      const paneIdx = idx + 1
      while (chart.panes().length <= paneIdx) chart.addPane(true)
      const fixed = p.def.scale.mode === 'fixed' ? p.def.scale : null
      const autoscale = fixed ? {
        // 固定区间至少包含 min～max；越界的值（如 KDJ 的 J）照常显示，不裁剪
        autoscaleInfoProvider: (base: () => { priceRange: { minValue: number; maxValue: number } | null } | null) => {
          const info = base()
          const r = info?.priceRange
          return { ...(info ?? {}), priceRange: { minValue: Math.min(fixed.min, r?.minValue ?? fixed.min), maxValue: Math.max(fixed.max, r?.maxValue ?? fixed.max) } } as never
        },
      } : {}
      let first: ISeriesApi<'Line'> | ISeriesApi<'Histogram'> | null = null
      for (const l of p.lines) {
        const series = l.style === 'histogram'
          ? chart.addSeries(lib.HistogramSeries, {
            priceLineVisible: false, lastValueVisible: false,
            ...(p.inst.key === 'vol' ? { priceFormat: { type: 'volume' as const } } : {}),
            ...autoscale,
          }, paneIdx)
          : chart.addSeries(lib.LineSeries, {
            color: token(l.colorToken), lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false,
            ...autoscale,
          }, paneIdx)
        if (!first) first = series
        ind.push({ key: p.inst.key, lineId: l.id, series })
      }
      for (const g of p.def.guides) {
        first?.createPriceLine({
          price: g, color: withAlpha(token('--text-tertiary'), 0.8), lineWidth: 1,
          lineStyle: lib.LineStyle.Dotted, axisLabelVisible: false, title: '',
        })
      }
    })

    const markerHost = (candles ?? mainLine) as ISeriesApi<'Candlestick'> | ISeriesApi<'Line'>
    const markers = lib.createSeriesMarkers(markerHost, [])
    const handles: ChartHandles = { chart, candles, mainLine, cmpLines, ind, markers, paneCount: curPlan.panes.length, lib }
    handlesRef.current = handles
    pushSeriesData(handles, bars, curPlan)
    applyPaneHeights(chart, paneRatioRef.current)

    const n = bars.length
    const rangeKey = `${symbol}|${tf}`
    const last = lastRangeRef.current
    const preset = isCompact ? null : rangeParamRef.current
    const gesture = gestureRef.current
    gesture.active = false
    gesture.until = 0
    // 重建（加减指标）时同一标的、周期、根数且网址区间没变：恢复重建前的可见区间；否则按网址区间定位
    if (last && last.key === rangeKey && last.len === n && appliedRangeRef.current === preset) {
      chart.timeScale().setVisibleLogicalRange(last.range)
    } else {
      positionView(chart, bars.map(b => b.t), preset, tf)
    }
    appliedRangeRef.current = preset
    const isGesture = () => gesture.active || performance.now() < gesture.until
    if (compareActive) applyCompare(handles)

    const onMove = (param: MouseEventParams<Time>) => {
      if (param.point === undefined || param.logical === undefined) {
        setHover(null)
        return
      }
      const idx = Math.round(param.logical as number)
      const all = barsRef.current
      if (idx < 0 || idx >= all.length) {
        setHover(null)
        return
      }
      setHover(idx)
      if (newsOnRef.current) {
        const hitId = typeof param.hoveredObjectId === 'string' ? param.hoveredObjectId : null
        if (hitId && hitId.startsWith('news:')) {
          const ids = hitId.slice(5).split(',')
          const titles = ids.map(id => newsRef.current.find(x => x.id === id)?.title ?? id)
          setNewsTip({ x: param.point.x, y: param.point.y, ids, titles })
        }
      }
    }

    const onClick = (param: MouseEventParams<Time>) => {
      if (!param.point) return
      const hitId = typeof param.hoveredObjectId === 'string' ? param.hoveredObjectId : null
      if (hitId?.startsWith('news:') && newsOnRef.current) {
        const ids = hitId.slice(5).split(',')
        const titles = ids.map(id => newsRef.current.find(x => x.id === id)?.title ?? id)
        setNewsTip({ x: param.point.x, y: param.point.y, ids, titles })
        return
      }
      if (param.logical != null && newsOnRef.current) {
        const idx = Math.round(param.logical as number)
        const pack = newsByBarRef.current.get(idx)
        if (pack) setNewsTip({ x: param.point.x, y: param.point.y, ids: pack.ids, titles: pack.titles })
      }
    }

    const scheduleVp = () => {
      if (!vpEnabledRef.current) return
      if (vpFrame.current != null) return
      vpFrame.current = requestAnimationFrame(() => {
        vpFrame.current = null
        recalcVp(chart, barsRef.current, vpEnabledRef.current)
      })
    }

    const onRange = (range: LogicalRange | null) => {
      if (range && isGesture()) {
        // 只有用户主动拖到左边界才往前翻页
        if (range.from < 8) void loadOlderRef.current()
        // 用户拖动 / 缩放后视图不再是预设：去掉网址 range、取消高亮（先记下，免得下面的网址效果把视图拉回去）
        if (rangeParamRef.current) {
          appliedRangeRef.current = null
          patchUrlRef.current(p => p.delete('range'))
        }
      }
      scheduleVp()
      if (compareActive) {
        // 可见区间变化后重算比较基准（防抖 150 ms）
        if (compareTimer.current) clearTimeout(compareTimer.current)
        compareTimer.current = setTimeout(() => { if (handlesRef.current === handles) applyCompare(handles) }, 150)
      }
    }

    const onSize = () => {
      // 改尺寸（全屏、旋转、拖窗口）后可见根数会变：区间预设生效时按预设重新定位，网址与视图保持一致
      const p = appliedRangeRef.current
      if (p && !isGesture()) positionView(chart, barsRef.current.map(b => b.t), p, tfRef.current)
      scheduleVp()
    }
    // 纵向缩放跟随：库没有价格轴变化的订阅。筹码区开着时每帧比一次「价格 → 像素」映射
    // （剖面最高、最低价的 y 与主图高度），变了就立刻重排，拖价格轴、双击复位、双指缩放、自动缩放都能同步。
    // 只读坐标，不变时不触发渲染；剖面本身有缓存，重排不重算成交量。
    // 比的是「排版时记下的映射」（vpSigRef，recalcVp 写入），不是本循环上一帧看到的：
    // 排完版到下一帧之间若刚好缩放，也不会被当成基线漏掉。
    let watchFrame = 0
    const watchScale = () => {
      watchFrame = requestAnimationFrame(watchScale)
      if (!vpEnabledRef.current || document.hidden || !candles) return
      const profile = vpProfileRef.current
      if (!profile || !profile.bins.length) return
      if (scaleSig(chart, candles, profile) !== vpSigRef.current) recalcVp(chart, barsRef.current, true)
    }
    watchFrame = requestAnimationFrame(watchScale)

    // 触屏松手后十字光标与读数保留；点图外空白处清除
    const onDocDown = (e: PointerEvent) => {
      const target = e.target as Node | null
      if (target && el.contains(target)) return
      if (target && rootRef.current?.contains(target)) return
      chart.clearCrosshairPosition?.()
      setHover(null)
    }
    document.addEventListener('pointerdown', onDocDown)

    // 用户手势：在图上按下到松手（松手后惯性滑动再算一会儿），滚轮缩放 / 平移
    const onGestureDown = () => { gesture.active = true }
    const onGestureUp = () => {
      if (!gesture.active) return
      gesture.active = false
      gesture.until = performance.now() + GESTURE_GRACE_MS.pointer
    }
    const onWheel = () => { gesture.until = performance.now() + GESTURE_GRACE_MS.wheel }
    el.addEventListener('pointerdown', onGestureDown, true)
    window.addEventListener('pointerup', onGestureUp, true)
    window.addEventListener('pointercancel', onGestureUp, true)
    el.addEventListener('wheel', onWheel, { capture: true, passive: true })

    chart.subscribeCrosshairMove(onMove)
    chart.subscribeClick(onClick)
    chart.timeScale().subscribeVisibleLogicalRangeChange(onRange)
    chart.timeScale().subscribeSizeChange(onSize)
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => scheduleVp()) : null
    ro?.observe(el)
    recalcVp(chart, bars, vpEnabledRef.current)

    return () => {
      const range = chart.timeScale().getVisibleLogicalRange()
      if (range) lastRangeRef.current = { key: rangeKey, len: barsRef.current.length, range }
      if (vpFrame.current != null) cancelAnimationFrame(vpFrame.current)
      vpFrame.current = null
      if (compareTimer.current) clearTimeout(compareTimer.current)
      cancelAnimationFrame(watchFrame)
      document.removeEventListener('pointerdown', onDocDown)
      el.removeEventListener('pointerdown', onGestureDown, true)
      window.removeEventListener('pointerup', onGestureUp, true)
      window.removeEventListener('pointercancel', onGestureUp, true)
      el.removeEventListener('wheel', onWheel, true)
      chart.unsubscribeCrosshairMove(onMove)
      chart.unsubscribeClick(onClick)
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(onRange)
      chart.timeScale().unsubscribeSizeChange(onSize)
      ro?.disconnect()
      markers.detach()
      chart.remove()
      handlesRef.current = null
      delete (window as unknown as { __slChartTest?: SlChartTestApi }).__slChartTest
    }
    // bars 与指标数据变化走下面的 data effect；此处只在结构/库/周期/ready 时建图
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lib, state.status, tf, dataTf, structureKey, rise, fall, symbol, timezone, theme])

  // 数据更新（翻页、改指标参数）：setData + 无跳动左拼接
  useEffect(() => {
    const h = handlesRef.current
    if (!h || state.status !== 'ready' || !bars.length || dataTf !== tf) return
    const shift = prependRef.current
    const range = shift > 0 ? h.chart.timeScale().getVisibleLogicalRange() : null
    pushSeriesData(h, bars, plan)
    if (shift > 0 && range) {
      prependRef.current = 0
      h.chart.timeScale().setVisibleLogicalRange({
        from: range.from + shift,
        to: range.to + shift,
      })
    }
    if (compareActive) applyCompare(h)
    recalcVp(h.chart, bars, vpEnabledRef.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bars, plan, state.status, dataTf, tf, aligned])

  // 网址区间驱动可见范围：同页只改 range（导航、前进后退、改网址）时也重新定位，不重建、不取数
  useEffect(() => {
    const h = handlesRef.current
    if (!h || isCompact || state.status !== 'ready' || dataTf !== tf || !barsRef.current.length) return
    if (appliedRangeRef.current === rangeParam) return
    applyView(h, rangeParam)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rangeParam, state.status, dataTf, tf])

  // 对数坐标：只改价格轴模式，不重建、不取数
  useEffect(() => {
    const h = handlesRef.current
    if (!h?.candles) return
    const mode = logOn ? (h.lib.PriceScaleMode?.Logarithmic ?? 1) : (h.lib.PriceScaleMode?.Normal ?? 0)
    h.candles.priceScale().applyOptions({ mode: mode as number })
    requestAnimationFrame(() => recalcVp(h.chart, barsRef.current, vpEnabledRef.current))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [logOn])

  // 副图高度
  useEffect(() => {
    const h = handlesRef.current
    if (!h) return
    applyPaneHeights(h.chart, paneRatio)
    // 高度变化后价格坐标会变，延迟一帧再量
    requestAnimationFrame(() => recalcVp(h.chart, barsRef.current, vpEnabledRef.current))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paneRatio])

  // 价位成交量开关
  useEffect(() => {
    const h = handlesRef.current
    if (!h) return
    recalcVp(h.chart, barsRef.current, vpEnabled)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vpEnabled])

  // 新闻 / 常见指标 markers
  useEffect(() => {
    const h = handlesRef.current
    if (!h || !bars.length || dataTf !== tf) return
    const tz = timezone
    const markers: SeriesMarker<Time>[] = []
    if (!isCompact && newsOn && news.length) {
      for (const m of groupNewsMarks(bars, news)) {
        markers.push({
          time: asSeriesTime(m.t, tz, tf),
          position: 'aboveBar',
          color: token('--accent'),
          shape: 'circle',
          text: m.ids.length > 1 ? String(m.ids.length) : '讯',
          size: 1,
          id: `news:${m.ids.join(',')}`,
        })
      }
    }
    if (!isCompact && settings.commonSignals) {
      const periods = smaPeriods.length >= 2 ? smaPeriods : [5, 10, 20, 60]
      for (const x of commonMaCrosses(closes, periods)) {
        const b = bars[x.index]
        if (!b) continue
        markers.push({
          time: asSeriesTime(b.t, tz, tf),
          position: x.kind === 'golden' ? 'belowBar' : 'aboveBar',
          color: x.kind === 'golden' ? rise : fall,
          shape: x.kind === 'golden' ? 'arrowUp' : 'arrowDown',
          text: x.kind === 'golden' ? '金' : '死',
          size: 1,
        })
      }
      for (const i of volumeSpikes(volumes, 20, 2)) {
        const b = bars[i]
        if (!b) continue
        markers.push({
          time: asSeriesTime(b.t, tz, tf),
          position: 'aboveBar',
          color: token('--system-yellow'),
          shape: 'square',
          text: '量',
          size: 1,
        })
      }
    }
    markers.sort((a, b) => {
      const ta = typeof a.time === 'number' ? a.time : String(a.time)
      const tb = typeof b.time === 'number' ? b.time : String(b.time)
      return ta < tb ? -1 : ta > tb ? 1 : 0
    })
    h.markers.setMarkers(markers)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bars, news, newsOn, settings.commonSignals, smaPeriods, closes, volumes, rise, fall, timezone, tf, dataTf, structureKey, theme])

  /** 程序定位（不算用户手势、不翻页），并记下当前视图对应的网址区间 */
  function applyView(h: ChartHandles, preset: RangePreset | null) {
    gestureRef.current.active = false
    gestureRef.current.until = 0
    appliedRangeRef.current = preset
    positionView(h.chart, barsRef.current.map(b => b.t), preset, tfRef.current)
  }

  /** 视图按钮：先定位，再写网址（网址效果看到已定位就不再重复） */
  const setView = (preset: RangePreset | null) => {
    const h = handlesRef.current
    if (h && barsRef.current.length) applyView(h, preset)
    patchUrl(p => { if (preset) p.set('range', preset); else p.delete('range') })
  }

  /** 回到最新：默认视图（最近 VISIBLE_BARS 根），网址去掉 range */
  const goLatest = () => setView(null)

  /** 重置视图：已载入的全部 K 线（同「全部」，网址 range=max）并恢复价格轴自动缩放 */
  const resetView = () => {
    const h = handlesRef.current
    ;(h?.candles ?? h?.mainLine)?.priceScale().applyOptions({ autoScale: true })
    setView('max')
  }

  /** 区间预设：只在已加载的 K 线里定位，写进网址 range */
  const chooseRange = (preset: RangePreset) => setView(preset)

  const toggleLog = () => {
    if (compareActive) return
    patchUrl(n => { if (logOn) n.delete('log'); else n.set('log', '1') })
  }

  const exitFallbackFullscreen = () => {
    setFullscreen(false)
    requestAnimationFrame(() => fsBtnRef.current?.focus())
  }

  const toggleFullscreen = async () => {
    const el = rootRef.current
    if (!el) return
    const native = typeof el.requestFullscreen === 'function' && document.fullscreenEnabled !== false
    try {
      if (!native) throw new Error('no fullscreen api')
      if (!document.fullscreenElement) {
        await el.requestFullscreen()
        setFullscreen(true)
      } else {
        await document.exitFullscreen()
        setFullscreen(false)
      }
    } catch {
      // 不支持 Fullscreen API（如 iPhone Safari）：退化为固定定位铺满视口
      if (fullscreen) exitFallbackFullscreen()
      else setFullscreen(true)
    }
  }

  useEffect(() => {
    const onFs = () => {
      const on = !!document.fullscreenElement
      setFullscreen(on)
      // 退出全屏后焦点回到全屏按钮，图表 autoSize 会自己恢复
      if (!on) fsBtnRef.current?.focus()
      requestAnimationFrame(() => {
        const h = handlesRef.current
        if (!h) return
        // 区间预设生效时按预设重新定位，否则回到最新一根（都不算用户手势、不翻页）
        gestureRef.current.active = false
        gestureRef.current.until = 0
        const p = appliedRangeRef.current
        if (p) positionView(h.chart, barsRef.current.map(b => b.t), p, tfRef.current)
        else h.chart.timeScale().scrollToRealTime()
      })
    }
    document.addEventListener('fullscreenchange', onFs)
    return () => document.removeEventListener('fullscreenchange', onFs)
  }, [])

  // 退化全屏：Esc 退出；锁定背景滚动
  const fallbackFs = fullscreen && typeof document !== 'undefined' && !document.fullscreenElement
  useEffect(() => {
    if (!fallbackFs) return
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !settingsOpen) exitFallbackFullscreen() }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
    }
  }, [fallbackFs, settingsOpen])

  const shown = hover != null && bars[hover] ? hover : (bars.length ? bars.length - 1 : -1)
  const row = shown >= 0 ? bars[shown] : null
  const prev = shown > 0 ? bars[shown - 1] : undefined
  const changePct = row && prev && prev.c ? ((row.c - prev.c) / prev.c) * 100 : null

  const vpProfile = vpEnabled ? vpLayout?.profile ?? null : null
  const vpSummary = vpProfile && vpProfile.poc != null && vpProfile.valueAreaLow != null && vpProfile.valueAreaHigh != null
    ? `价位成交量（当前可见区间）：成交最多价位 POC 约 ${fmtPrice(vpProfile.poc)}；70% 成交集中在 ${fmtPrice(vpProfile.valueAreaLow)} – ${fmtPrice(vpProfile.valueAreaHigh)}`
    : null

  const footDates = bars.length
    ? `已加载 ${bars.length} 根 · ${formatShortDate(bars[0].t, timezone)} — ${formatShortDate(bars[bars.length - 1].t, timezone)}`
    : ''

  const uid = useId().replace(/:/g, '')
  const logNoteId = `sl-log-note-${uid}`
  const vpSummaryId = `sl-vp-summary-${uid}`
  const showPaneResizer = !isCompact && plan.panes.length > 0

  // 比较图例：十字光标所在 K 线的涨跌幅；休市显示上一个交易日的读数与日期
  const compareItems: CompareLegendItem[] = cmpList.map(sym => {
    const d = cmpData[sym]
    if (!d || d.status === 'loading') return { symbol: sym, status: 'loading', value: null, late: false }
    if (d.status === 'error') return { symbol: sym, status: 'error', value: null, late: false }
    const view = compareView?.items.find(x => x.symbol === sym)
    const a = aligned.get(sym)
    const value = view && shown >= 0 ? view.pct[shown] ?? null : null
    let closedSince: CompareLegendItem['closedSince']
    if (a && shown >= 0 && a.closes[shown] == null && a.lastSeen[shown]) {
      const ls = a.lastSeen[shown]!
      closedSince = {
        value: view?.base ? ls.close / view.base - 1 : null,
        date: formatShortDate(ls.t, d.timezone),
      }
    }
    return { symbol: sym, status: 'ready', value, closedSince, late: !!view?.late }
  })

  const removeCompare = (sym: string) => {
    const next = cmpList.filter(s => s !== sym)
    patchUrl(n => { if (next.length) n.set('cmp', next.join(',')); else n.delete('cmp') })
  }
  const addCompare = (sym: string) => {
    const next = parseCmp([...cmpList, sym].join(','), symbol)
    patchUrl(n => n.set('cmp', next.join(',')))
  }

  const notices: string[] = []
  if (urlInd?.notes.length) notices.push(`网址里的指标参数已调整：${urlInd.notes.join('；')}`)
  if (!isCompact && cmpList.length > 0 && !compareOn) notices.push(COMPARE_PENDING_NOTE)
  for (const s of plan.skipped) notices.push(`${s.def.short}：${s.reason}`)
  if (narrow && plan.panes.length > 2 && !fullscreen) notices.push('副图较多，建议横屏或全屏查看')

  const label = ariaLabel ?? `${symbol} ${TF_LABEL[tf]} K 线图`
  const paneClass = `sl-chart__canvas--panes-${Math.min(3, plan.panes.length)}`

  return (
    <div
      ref={rootRef}
      className={`sl-chart${isCompact ? ' sl-chart--compact' : ''}${fullscreen ? ' is-fullscreen' : ''}`}
      data-testid="chart-workbench"
      data-variant={variant}
      data-indicators={serializeInd(indicators)}
      data-log={logOn && !compareActive ? '1' : undefined}
      data-compare={compareActive ? cmpKey : undefined}
    >
      <div className="sl-chart__toolbar">
        {isCompact ? (
          <div className="sl-chart__tfs sl-chart__tfs--compact" role="group" aria-label="走势图周期">
            {(['1d', '1w'] as const).map(t => (
              <button key={t} type="button" aria-pressed={tf === t} onClick={() => setTf(t)}>{TF_LABEL[t]}</button>
            ))}
          </div>
        ) : (
          <>
            <div className="sl-chart__tfs" role="group" aria-label="K 线周期">
              {TIMEFRAMES.map(t => (
                <button key={t} type="button" aria-pressed={tf === t} onClick={() => setTf(t)}>
                  {TF_LABEL[t]}
                </button>
              ))}
            </div>
            <label className="sl-chart__tf-mobile">
              <span className="visually-hidden">周期</span>
              <select
                className="sl-chart__tf-select"
                aria-label="K 线周期"
                value={tf}
                onChange={e => setTf(e.target.value as Timeframe)}
              >
                {TIMEFRAMES.map(t => <option key={t} value={t}>{TF_LABEL[t]}</option>)}
              </select>
            </label>
          </>
        )}
        {adjustment && <span className="sl-chart__adj" title="复权口径">{ADJUSTMENT_LABEL[adjustment]}</span>}
        {!isCompact && (
          <div className="sl-chart__actions">
            <button type="button" className="sl-chart__secondary" onClick={goLatest}>回到最新</button>
            <button type="button" className="sl-chart__secondary" onClick={resetView}>重置视图</button>
            <div className="sl-chart__ranges sl-chart__secondary" role="group" aria-label="可见区间">
              {RANGE_PRESETS.map(r => (
                <button key={r} type="button" aria-pressed={rangeParam === r} onClick={() => chooseRange(r)}>{RANGE_LABEL[r]}</button>
              ))}
            </div>
            <button
              type="button"
              className="sl-chart__secondary"
              aria-pressed={logOn && !compareActive}
              disabled={compareActive}
              aria-describedby={compareActive ? logNoteId : undefined}
              onClick={toggleLog}
            >
              对数坐标
            </button>
            <button
              type="button"
              className="sl-chart__secondary"
              aria-pressed={settings.volumeProfile}
              title={VOLUME_PROFILE_NOTE}
              onClick={() => patchSettings({ volumeProfile: !settings.volumeProfile })}
            >
              价位成交量
            </button>
            <button type="button" className="sl-chart__secondary" aria-pressed={newsOn} onClick={() => setNewsOn(v => !v)}>
              {newsOn ? '新闻打点开' : '新闻打点关'}
            </button>
            <button ref={indBtnRef} type="button" aria-haspopup="dialog" onClick={() => setSettingsOpen(true)}>指标</button>
            <button ref={fsBtnRef} type="button" onClick={() => void toggleFullscreen()}>
              {fullscreen ? '退出全屏' : '全屏'}
            </button>
          </div>
        )}
      </div>

      {compareActive && <p id={logNoteId} className="sl-chart__notice">{LOG_DISABLED_NOTE}</p>}
      {notices.length > 0 && (
        <div className="sl-chart__notices" role="status" data-testid="chart-notices">
          {notices.map(n => <p key={n} className="sl-chart__notice">{n}</p>)}
        </div>
      )}

      {compareOn && (
        <CompareBar
          mainSymbol={symbol}
          mainValue={compareView && shown >= 0 ? compareView.mainPct[shown] ?? null : null}
          items={compareItems}
          intraday={intraday}
          guardReason={guard.ok ? undefined : guard.reason}
          onAdd={addCompare}
          onRemove={removeCompare}
        />
      )}

      {state.status === 'ready' && row && (
        <div className="sl-chart__readout" aria-live="polite" data-testid="chart-readout">
          <span className="sl-chart__readout-time">{formatBarTime(row.t, timezone, tf)}</span>
          <span>开 {fmtPrice(row.o)}</span>
          <span>高 {fmtPrice(row.h)}</span>
          <span>低 {fmtPrice(row.l)}</span>
          <span>
            收{' '}
            <b className={row.c === row.o ? undefined : row.c > row.o ? 'sl-chart__tone-up' : 'sl-chart__tone-down'}>
              {fmtPrice(row.c)}
            </b>
          </span>
          {changePct != null && (
            <span className={changePct === 0 ? undefined : changePct > 0 ? 'sl-chart__tone-up' : 'sl-chart__tone-down'}>
              {changePct > 0 ? '+' : changePct < 0 ? '−' : ''}{Math.abs(changePct).toFixed(2)}%
            </span>
          )}
          <span>量 {fmtVolume(row.v)}{volumeUnit ? ` ${volumeUnit}` : ''}</span>
          {!compareActive && plan.overlays.concat(plan.panes).filter(p => p.inst.key !== 'vol').map(p => (
            <span key={p.inst.key} className="sl-chart__readout-ind" data-ind={p.inst.key}>
              {readoutText(p, shown)}
            </span>
          ))}
        </div>
      )}

      <div className="sl-chart__frame">
        {state.status === 'loading' && (
          <div className="sl-chart__placeholder" role="status" aria-label="正在加载">
            <div className="sl-chart__skeleton" />
            <span>正在加载 K 线…</span>
          </div>
        )}
        {state.status === 'error' && (
          <div className="sl-chart__placeholder" role="alert">
            <p>K 线暂时无法获取：{state.message}</p>
            <button type="button" className="tool-btn" onClick={() => reload()}>重试</button>
          </div>
        )}
        {state.status === 'empty' && (
          <div className="sl-chart__placeholder" role="note">
            <p>{state.reason}</p>
          </div>
        )}
        {state.status === 'ready' && (
          <>
            <div
              ref={hostRef}
              className={`sl-chart__canvas ${paneClass}`}
              role="img"
              aria-label={label}
              aria-describedby={vpSummary ? vpSummaryId : ariaDescribedBy}
            />
            {vpEnabled && vpLayout && vpLayout.bins.length > 0 && (
              <VolumeProfileOverlay layout={vpLayout} rise={rise} fall={fall} />
            )}
            {newsTip && (
              <div
                className="sl-chart__news-tip"
                ref={el => {
                  if (!el) return
                  el.style.setProperty('--sl-tip-x', `${Math.min(newsTip.x, 240)}px`)
                  el.style.setProperty('--sl-tip-y', `${Math.max(8, newsTip.y - 8)}px`)
                }}
                role="dialog"
                aria-label="新闻"
              >
                {newsTip.titles.map((title, i) => (
                  <button
                    key={newsTip.ids[i]}
                    type="button"
                    onClick={() => {
                      onSelectNews?.(newsTip.ids[i])
                      setNewsTip(null)
                    }}
                  >
                    {title}
                  </button>
                ))}
                <button type="button" onClick={() => setNewsTip(null)}>关闭</button>
              </div>
            )}
          </>
        )}
      </div>

      {state.status === 'ready' && showPaneResizer && (
        <div className="sl-chart__pane-resizer">
          <label htmlFor={`sl-pane-ratio-${uid}`}>副图高度</label>
          <input
            id={`sl-pane-ratio-${uid}`}
            type="range"
            min={0.12}
            max={0.45}
            step={0.01}
            value={paneRatio}
            aria-label="调整副图高度"
            aria-valuemin={12}
            aria-valuemax={45}
            aria-valuenow={Math.round(paneRatio * 100)}
            onChange={e => setPaneRatio(Number(e.target.value))}
            onKeyDown={e => {
              if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
                e.preventDefault()
                setPaneRatio(v => Math.min(0.45, +(v + 0.01).toFixed(2)))
              } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
                e.preventDefault()
                setPaneRatio(v => Math.max(0.12, +(v - 0.01).toFixed(2)))
              }
            }}
          />
        </div>
      )}

      {!isCompact && (
        <div className="sl-chart__foot">
          {state.status === 'ready' && (
            <>
              <span>{footDates}{loadingMore ? ' · 正在加载更早…' : ''}{!hasMore ? ' · 没有更多历史' : ''}</span>
              {settings.commonSignals && (
                <span className="sl-chart__signal-note">常见技术指标，不是买卖信号</span>
              )}
              {vpSummary && (
                <span id={vpSummaryId} className="sl-chart__vp-summary" data-testid="vp-summary">
                  {vpSummary}
                  <span className="sl-chart__vp-est">（{VOLUME_PROFILE_NOTE}，不是逐笔成交）</span>
                </span>
              )}
              <span>
                图表：
                <a href="https://www.tradingview.com/" target="_blank" rel="noopener noreferrer" className="rn-link">
                  TradingView Lightweight Charts™
                </a>
              </span>
            </>
          )}
        </div>
      )}

      {!isCompact && (
        <Dialog open={settingsOpen} onClose={() => setSettingsOpen(false)} title="指标与设置" size="md" fallbackFocusRef={indBtnRef}>
          <div className="sl-chart__settings">
            <IndicatorPanel indicators={indicators} skipped={skippedMap} onChange={setIndicators} />
            <div className="sl-chart__settings-row">
              <button
                type="button"
                className="tool-btn"
                onClick={() => setIndicators(DEFAULT_CHART_SETTINGS.indicators.map(i => ({ ...i, params: { ...i.params } })))}
              >
                指标全部恢复默认
              </button>
            </div>
            {narrow && (
              <fieldset>
                <legend>视图</legend>
                <div className="sl-chart__sheet-actions">
                  <button type="button" onClick={() => { goLatest(); setSettingsOpen(false) }}>回到最新</button>
                  <button type="button" onClick={() => { resetView(); setSettingsOpen(false) }}>重置视图</button>
                </div>
                <div className="sl-chart__ranges" role="group" aria-label="可见区间">
                  {RANGE_PRESETS.map(r => (
                    <button key={r} type="button" aria-pressed={rangeParam === r} onClick={() => chooseRange(r)}>{RANGE_LABEL[r]}</button>
                  ))}
                </div>
                <label>
                  <input type="checkbox" checked={logOn && !compareActive} disabled={compareActive} onChange={toggleLog} />
                  对数坐标
                </label>
                <label>
                  <input type="checkbox" checked={newsOn} onChange={e => setNewsOn(e.target.checked)} />
                  新闻打点
                </label>
              </fieldset>
            )}
            <fieldset>
              <legend>显示</legend>
              <label>
                <input
                  type="checkbox"
                  checked={settings.volumeProfile}
                  onChange={e => patchSettings({ volumeProfile: e.target.checked })}
                />
                价位成交量
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={settings.commonSignals}
                  onChange={e => patchSettings({ commonSignals: e.target.checked })}
                />
                常见指标
              </label>
            </fieldset>
            {settings.commonSignals && (
              <p className="sl-chart__settings-hint">常见技术指标，不是买卖信号。含均线金叉/死叉与成交量突增（量 &gt; 20 根均量 2 倍）。</p>
            )}
            <p className="sl-chart__settings-hint">设置保存在本机浏览器，换设备不会同步。网址里带指标参数时以网址为准，改动后才写回本机。</p>
          </div>
        </Dialog>
      )}
    </div>
  )
}

/** 读数栏里一个指标实例：均线组「MA5 x  MA10 y」；单线「RSI(6) 66.30」；多线「KDJ(9,3,3) K x  D y  J z」 */
function readoutText(p: ChartPlan['overlays'][number], idx: number): string {
  const val = (l: ChartPlan['overlays'][number]['lines'][number]) => fmtIndicatorValue(p.inst.key, l.id, l.data[idx])
  if (p.inst.key === 'sma' || p.inst.key === 'ema') return p.lines.map(l => `${l.label} ${val(l)}`).join('  ')
  if (p.lines.length === 1) return `${describeInstance(p.inst)} ${val(p.lines[0])}`
  return `${describeInstance(p.inst)} ${p.lines.map(l => `${l.label} ${val(l)}`).join('  ')}`
}

function VolumeProfileOverlay({ layout, rise, fall }: {
  layout: VpPixelLayout
  rise: string
  fall: string
}): JSX.Element {
  const { profile } = layout
  const max = Math.max(...layout.bins.map(b => b.total), 1)
  const H = layout.paneHeight
  const vaLo = profile.valueAreaLowIndex
  const vaHi = profile.valueAreaHighIndex
  const accent = token('--accent')
  const colors = useMemo(() => ({
    upIn: withAlpha(rise, 0.55),
    downIn: withAlpha(fall, 0.45),
    upOut: withAlpha(rise, 0.22),
    downOut: withAlpha(fall, 0.18),
    band: withAlpha(accent, 0.08),
  }), [rise, fall, accent])

  return (
    <div
      className="sl-chart__vp"
      aria-hidden="true"
      data-testid="volume-profile"
      data-poc-y={layout.pocY ?? undefined}
      data-poc-price={profile.poc ?? undefined}
      ref={el => {
        if (!el) return
        el.style.setProperty('--sl-vp-top', `${layout.paneTop}px`)
        el.style.setProperty('--sl-vp-height', `${layout.paneHeight}px`)
        el.style.setProperty('--sl-vp-right', `${layout.rightOffset}px`)
      }}
    >
      <svg width="100%" height={H} viewBox={`0 0 100 ${H}`} preserveAspectRatio="none">
        {layout.vaTopY != null && layout.vaBotY != null && (
          <rect
            x="0"
            y={layout.vaTopY}
            width="100"
            height={Math.max(1, layout.vaBotY - layout.vaTopY)}
            fill={colors.band}
            data-testid="vp-value-area"
          />
        )}
        {layout.bins.map(b => {
          if (!(b.total > 0)) return null
          const w = (b.total / max) * 100
          const h = Math.max(1, b.yBot - b.yTop - 0.5)
          const upW = (b.upVolume / b.total) * w
          const idx = b.index
          const inVa = vaLo != null && vaHi != null && idx >= vaLo && idx <= vaHi
          const isPoc = idx === profile.pocIndex
          return (
            <g key={b.index} data-vp-bin={isPoc ? 'poc' : inVa ? 'va' : 'out'}>
              {/* 右对齐：下跌量在左段、上涨量贴右边 */}
              <rect x={100 - w} y={b.yTop} width={w - upW} height={h} fill={inVa ? colors.downIn : colors.downOut} />
              <rect x={100 - upW} y={b.yTop} width={upW} height={h} fill={inVa ? colors.upIn : colors.upOut} />
              {isPoc && (
                <rect
                  x={100 - w} y={b.yTop} width={w} height={h}
                  fill="none" stroke={accent} strokeWidth="1.5" vectorEffect="non-scaling-stroke"
                />
              )}
            </g>
          )
        })}
        {layout.pocY != null && (
          <line
            x1="0" x2="100"
            y1={layout.pocY} y2={layout.pocY}
            stroke={accent}
            strokeWidth="1"
            strokeDasharray="3 2"
            vectorEffect="non-scaling-stroke"
            data-testid="vp-poc"
          />
        )}
      </svg>
      {layout.pocY != null && (
        <span
          className="sl-chart__vp-tag"
          ref={el => { el?.style.setProperty('--sl-vp-tag-y', `${layout.pocY}px`) }}
        >
          POC
        </span>
      )}
      <div className="sl-chart__vp-note">价位成交量 · 估算</div>
    </div>
  )
}
