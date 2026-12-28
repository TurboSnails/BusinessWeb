import { monthDay } from '../../utils/monthDay'
import { useThemeName } from '../../features/sky/useSky'
import React, { useCallback, useEffect, useId, useRef, useState } from 'react'
import { CSI500_ASOF, CSI500_CONSTITUENTS } from '../../data/csi500'
import { HK_INDEX_NAMES } from '../../data/hsi'
import { fetchHeatmapQuotes } from '../../services/heatmapQuotes'
import { errorText } from '../../utils/errorText'

// ============ 数据类型 ============
export interface HeatmapStock {
  ticker: string
  code: string
  name: string
  sector: string
  close: number | null
  change: number | null // 百分比
  marketCap: number | null
  quoteTime?: string // 行情源时间（上海/香港时间），与请求完成时间分开
}

interface Rect {
  x: number
  y: number
  w: number
  h: number
}

// TradingView 行业分类 → 中文
const SECTOR_CN: Record<string, string> = {
  'Finance': '金融', 'Technology Services': '技术服务', 'Electronic Technology': '电子科技', 'Consumer Non-Durables': '非耐用消费',
  'Consumer Durables': '耐用消费', 'Producer Manufacturing': '生产制造', 'Health Technology': '医疗科技', 'Process Industries': '加工工业',
  'Energy Minerals': '能源矿产', 'Non-Energy Minerals': '金属矿产', 'Utilities': '公用事业', 'Transportation': '交通运输', 'Retail Trade': '零售',
  'Commercial Services': '商业服务', 'Consumer Services': '消费服务', 'Industrial Services': '工业服务', 'Communications': '通信',
  'Distribution Services': '分销服务', 'Health Services': '医疗服务', 'Miscellaneous': '其他',
}

// ============ 平方化树图布局算法（Squarified Treemap），通用版 ============
export function squarify<T>(items: T[], valueOf: (item: T) => number, x: number, y: number, w: number, h: number): Array<{ item: T; rect: Rect }> {
  const result: Array<{ item: T; rect: Rect }> = []
  const total = items.reduce((sum, s) => sum + valueOf(s), 0)
  if (total <= 0 || w <= 0 || h <= 0) return result

  const values = items.map(s => Math.max(valueOf(s), total * 0.0005))
  let remaining: Rect = { x, y, w, h }
  let idx = 0

  const worst = (vals: number[], side: number) => {
    const sum = vals.reduce((a, b) => a + b, 0)
    const max = Math.max(...vals)
    const min = Math.min(...vals)
    return Math.max((side * side * max) / (sum * sum), (sum * sum) / (side * side * min))
  }

  // 标准 squarify：宽 ≥ 高时沿较短边（高）在左侧排一列，否则沿较短边（宽）在顶部排一行
  const layoutRow = (row: T[], rowValues: number[], rect: Rect, columnOnLeft: boolean, remainingTotal: number) => {
    const sum = rowValues.reduce((a, b) => a + b, 0)
    if (columnOnLeft) {
      const colW = rect.w * (sum / remainingTotal)
      let cy = rect.y
      row.forEach((s, i) => {
        const ch = rect.h * (rowValues[i] / sum)
        result.push({ item: s, rect: { x: rect.x, y: cy, w: colW, h: ch } })
        cy += ch
      })
      return { x: rect.x + colW, y: rect.y, w: rect.w - colW, h: rect.h }
    }
    const rowH = rect.h * (sum / remainingTotal)
    let cx = rect.x
    row.forEach((s, i) => {
      const cw = rect.w * (rowValues[i] / sum)
      result.push({ item: s, rect: { x: cx, y: rect.y, w: cw, h: rowH } })
      cx += cw
    })
    return { x: rect.x, y: rect.y + rowH, w: rect.w, h: rect.h - rowH }
  }

  while (idx < items.length && remaining.w > 0.5 && remaining.h > 0.5) {
    const columnOnLeft = remaining.w >= remaining.h
    const side = columnOnLeft ? remaining.h : remaining.w
    const restTotal = values.slice(idx).reduce((a, b) => a + b, 0)

    let row: T[] = []
    let rowValues: number[] = []
    let i = idx
    const areaScale = (remaining.w * remaining.h) / restTotal // 把值换算成面积
    while (i < items.length) {
      const testVals = [...rowValues, values[i]]
      const rowWorst = worst(testVals.map(v => v * areaScale), side)
      const prevWorst = rowValues.length > 0 ? worst(rowValues.map(v => v * areaScale), side) : Infinity
      if (rowValues.length > 0 && rowWorst > prevWorst) break
      row.push(items[i])
      rowValues.push(values[i])
      i++
    }
    if (row.length === 0) { row = [items[idx]]; rowValues = [values[idx]]; i = idx + 1 }

    remaining = layoutRow(row, rowValues, remaining, columnOnLeft, restTotal)
    idx = i
  }
  return result
}

// 两级树图：先按行业分块，再在行业块内排个股
interface SectorBlock { name: string; rect: Rect; header: number; change: number; stocks: Array<{ stock: HeatmapStock; rect: Rect }> }
export function layoutBySector(stocks: HeatmapStock[], w: number, h: number): SectorBlock[] {
  const groups = new Map<string, HeatmapStock[]>()
  stocks.forEach(s => { const k = s.sector || '其他'; groups.set(k, [...(groups.get(k) || []), s]) })
  let sectors = [...groups.entries()]
    .map(([name, list]) => ({ name, list: [...list], cap: list.reduce((sum, s) => sum + (s.marketCap || 0), 0) }))
    .sort((a, b) => b.cap - a.cap)
  // 占比 < 2% 的行业并入「其他」，避免出现 1–2px 的细条
  const totalCap = sectors.reduce((sum, g) => sum + g.cap, 0) || 1
  const small = sectors.filter(g => g.cap / totalCap < 0.02)
  if (small.length > 1) {
    const rest = sectors.filter(g => g.cap / totalCap >= 0.02)
    const merged = small.flatMap(g => g.list)
    sectors = [...rest, { name: '其他', list: merged, cap: merged.reduce((sum, s) => sum + (s.marketCap || 0), 0) }].sort((a, b) => b.cap - a.cap)
  }
  sectors = sectors.map(g => ({ ...g, list: g.list.sort((a, b) => (b.marketCap || 0) - (a.marketCap || 0)) }))
  return squarify(sectors, s => s.cap, 0, 0, w, h).map(({ item, rect }) => {
    const header = rect.w > 70 && rect.h > 46 ? 18 : 0
    const gap = 2
    const inner = { x: rect.x + gap, y: rect.y + gap + header, w: Math.max(0, rect.w - gap * 2), h: Math.max(0, rect.h - gap * 2 - header) }
    const capSum = item.cap || 1
    const change = item.list.reduce((sum, s) => sum + (s.change || 0) * (s.marketCap || 0), 0) / capSum
    return {
      name: SECTOR_CN[item.name] || item.name, rect, header, change,
      stocks: squarify(item.list, s => s.marketCap || 0, inner.x, inner.y, inner.w, inner.h).map(r => ({ stock: r.item, rect: r.rect })),
    }
  })
}

/** 行业标题栏放不下涨跌幅时整个不写，免得数字被切掉一半（12px 粗体：汉字 12px、数字约 7.6px，左右留白 8px、间隔 6px） */
export const headerFitsPct = ({ name, change, rect }: Pick<SectorBlock, 'name' | 'change' | 'rect'>): boolean =>
  rect.w >= name.length * 12 + 6 + ((change > 0 ? 1 : 0) + change.toFixed(2).length + 1) * 7.6 + 8

// ============ 颜色：A股/港股红涨绿跌、美股绿涨红跌，0% 为中性灰，±5% 饱和 ============
const COLOR_CAP = 5
function mix(a: [number, number, number], b: [number, number, number], t: number): string {
  return `rgb(${Math.round(a[0] + (b[0] - a[0]) * t)},${Math.round(a[1] + (b[1] - a[1]) * t)},${Math.round(a[2] + (b[2] - a[2]) * t)})`
}
type Rgb = [number, number, number]
// 色块是按涨跌幅现算的，写不进 CSS 变量：白天、夜里各一套端点（夜里中性色压暗，不刺眼）
const TILE: Record<'light' | 'dark', { red: Rgb; green: Rgb; neutral: Rgb; missing: Rgb }> = {
  light: { red: [220, 38, 38], green: [22, 163, 74], neutral: [226, 232, 240], missing: [209, 213, 219] },
  dark: { red: [196, 52, 58], green: [18, 122, 70], neutral: [52, 63, 108], missing: [75, 82, 120] },
}
function blockColor(change: number | null, greenUp: boolean, theme: 'light' | 'dark'): string {
  const { red: RED, green: GREEN, neutral, missing } = TILE[theme]
  if (change === null || !isFinite(change)) return mix(missing, missing, 0)
  const t = Math.min(1, Math.abs(change) / COLOR_CAP)
  return change >= 0 ? mix(neutral, greenUp ? GREEN : RED, t) : mix(neutral, greenUp ? RED : GREEN, t)
}
// 白字、深色字哪个和底色反差大就用哪个：绿底一直用深色字，红底够深才换白字
export function labelColor(background: string): string {
  const [r, g, b] = (background.match(/\d+/g) ?? []).map(v => { const c = Number(v) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 })
  const light = background.startsWith('rgb') ? 0.2126 * r + 0.7152 * g + 0.0722 * b : 1
  // 深色字的亮度约 0.022
  return 1.05 / (light + 0.05) > (light + 0.05) / 0.072 ? '#ffffff' : '#1f2937'
}

export function heatmapTextLayout(name: string, pctText: string, rect: Pick<Rect, 'w' | 'h'>): { fontSize: number; showLabel: boolean; showPct: boolean } {
  // 汉字占一个字宽，字母约 0.68 个，涨跌幅里的数字和符号约 0.65 个；放不下时先缩小到 12px，再放不下才隐藏
  const nameWidth = [...name].reduce((sum, ch) => sum + (ch.charCodeAt(0) > 255 ? 1 : 0.68), 0)
  const pctWidth = pctText.length * 0.65
  const fontSize = Math.max(12, Math.min(16, Math.min(rect.w, rect.h) / 4.2, (rect.w - 8) / Math.max(nameWidth, pctWidth, 1)))
  const fits = (width: number) => rect.w - 8 >= width * fontSize - 1e-6
  const showLabel = fits(nameWidth) && rect.h >= fontSize * 1.6
  const showPct = fits(pctWidth) && rect.h >= fontSize * (showLabel ? 2.5 : 1.6)
  return { fontSize, showLabel, showPct }
}

// ============ 指数配置 ============
// 港股指数（恒指、恒科）用 TradingView 的指数成分实时查询，指数调整后自动更新；
// 中证500 没有可用的实时成分，使用中证指数公司的成分股快照。中文名查不到时显示代码。
// 美股（标普500、纳指100）也用实时成分 + 腾讯实时报价：TradingView 嵌入式热力图 widget 会给出过期快照，不再使用。
export type IndexMarket = 'spx' | 'ndx' | 'csi500' | 'hsi' | 'hstech'
interface IndexConfig {
  label: string
  scanner: 'china' | 'hongkong' | 'america'
  symbolset?: string // 实时成分
  list?: Array<{ ticker: string; name: string }> // 静态名单（同时作为中文名表）
  names: Array<{ ticker: string; name: string }>
  currency: string
  padCode: number
  source: string
  greenUp?: boolean // 美股习惯绿涨红跌
  timeZone?: string // 行情时间所在时区，默认北京时间
  timeLabel?: string
}
export const INDEX_CONFIG: Record<IndexMarket, IndexConfig> = {
  spx: { label: '标普500', scanner: 'america', symbolset: 'SYML:SP;SPX', names: [], currency: '$', padCode: 0, source: '成分股为 TradingView 实时指数成分', greenUp: true, timeZone: 'America/New_York', timeLabel: '美东时间' },
  ndx: { label: '纳斯达克100', scanner: 'america', symbolset: 'SYML:NASDAQ;NDX', names: [], currency: '$', padCode: 0, source: '成分股为 TradingView 实时指数成分', greenUp: true, timeZone: 'America/New_York', timeLabel: '美东时间' },
  csi500: { label: '中证500', scanner: 'china', list: CSI500_CONSTITUENTS, names: CSI500_CONSTITUENTS, currency: '¥', padCode: 6, source: `中证指数公司名单，截至 ${CSI500_ASOF}` },
  hsi: { label: '恒生指数', scanner: 'hongkong', symbolset: 'SYML:HSI;HSI', names: HK_INDEX_NAMES, currency: 'HK$', padCode: 5, source: '成分股为 TradingView 实时指数成分' },
  hstech: { label: '恒生科技指数', scanner: 'hongkong', symbolset: 'SYML:HSI;HSTECH', names: HK_INDEX_NAMES, currency: 'HK$', padCode: 5, source: '成分股为 TradingView 实时指数成分' },
}

// ============ 数据获取（TradingView Scanner，免密钥 + CORS 友好）============
export async function fetchIndexQuotes(market: IndexMarket, fetchImpl: typeof fetch = fetch): Promise<HeatmapStock[]> {
  const cfg = INDEX_CONFIG[market]
  const nameMap = new Map(cfg.names.map(c => [c.ticker, c.name]))
  const symbols = cfg.symbolset ? { symbolset: [cfg.symbolset] } : { tickers: (cfg.list || []).map(c => c.ticker), query: { types: [] } }
  const response = await fetchImpl(
    `https://scanner.tradingview.com/${cfg.scanner}/scan?label-product=markets-screener`,
    {
      method: 'POST',
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
      headers: { 'Content-Type': 'text/plain' }, // 避免 CORS 预检
      body: JSON.stringify({ columns: ['name', 'close', 'change', 'market_cap_basic', 'sector'], symbols, range: [0, 600] }),
    }
  )
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  const json = await response.json()
  const rows: Array<{ s: string; d: Array<number | string | null> }> = json.data || []
  return rows.map(row => {
    const [code, close, change, marketCap, sector] = row.d
    const raw = String(code || row.s.split(':')[1])
    const padded = raw.padStart(cfg.padCode, '0')
    return {
      ticker: row.s,
      code: padded,
      name: nameMap.get(row.s) || padded,
      sector: typeof sector === 'string' ? sector : '',
      close: typeof close === 'number' ? close : null,
      change: typeof change === 'number' ? change : null,
      marketCap: typeof marketCap === 'number' ? marketCap : null,
    }
  })
}

// ============ 组件 ============
interface Props {
  market: IndexMarket
  tick: number // 每次 +1 触发重新拉取数据
  active: boolean
  onStocks?: (market: IndexMarket, stocks: HeatmapStock[]) => void // 取到新行情后告诉外面，页面最上面的一句话用
}

// 图例：-5% … 0 … +5%
const LEGEND = [-COLOR_CAP, -COLOR_CAP / 2, 0, COLOR_CAP / 2, COLOR_CAP]

export default function IndexHeatmap({ market, tick, active, onStocks }: Props): JSX.Element {
  const tooltipId = useId()
  const cfg = INDEX_CONFIG[market]
  const [stocks, setStocks] = useState<HeatmapStock[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [updatedAt, setUpdatedAt] = useState('')
  const [hover, setHover] = useState<{ ticker: string; px: number; py: number; selected: boolean } | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const requestRef = useRef(0)
  const onStocksRef = useRef(onStocks)
  useEffect(() => { onStocksRef.current = onStocks }, [onStocks])
  const [size, setSize] = useState({ w: 800, h: 460 })

  const load = useCallback(async () => {
    const request = ++requestRef.current
    try {
      const data = await fetchHeatmapQuotes(await fetchIndexQuotes(market))
      if (request !== requestRef.current) return
      setStocks(data)
      onStocksRef.current?.(market, data)
      setError('')
      setUpdatedAt(new Date().toLocaleTimeString('zh-CN', { timeZone: 'Asia/Shanghai' }))
    } catch (e) {
      if (request !== requestRef.current) return
      setError(errorText(e, '获取失败'))
    } finally {
      if (request === requestRef.current) setLoading(false)
    }
  }, [market])
  // 让在途请求作废：requestRef 是请求序号而非 DOM 引用，清理时就该读最新值
  const invalidate = useCallback(() => { requestRef.current++ }, [])

  // tick 变化时：仅激活状态才刷新（隐藏的缓存页保持数据不动）；load 随 market 变化
  useEffect(() => {
    if (active) load()
    return invalidate
  }, [tick, active, load, invalidate])

  // 画布尺寸跟随父容器（由 HeatmapSection 决定高度，支持全屏）
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    setSize({ w: el.clientWidth, h: el.clientHeight })
    return () => ro.disconnect()
  }, [])

  const valid = stocks.filter(s => s.marketCap)
  const detail = hover && valid.find(s => s.ticker === hover.ticker)
  const blocks = layoutBySector(valid, size.w, size.h)
  const ups = valid.filter(s => (s.change || 0) > 0).length
  const downs = valid.filter(s => (s.change || 0) < 0).length
  const flat = valid.filter(s => s.change === 0).length
  const times = valid.flatMap(s => s.quoteTime ? [s.quoteTime] : []).sort()
  const greenUp = !!cfg.greenUp
  const theme = useThemeName()
  const upText = greenUp ? 'var(--down-ink)' : 'var(--up-ink)'
  const downText = greenUp ? 'var(--up-ink)' : 'var(--down-ink)'
  const upLight = greenUp ? '#86efac' : '#fca5a5'
  const downLight = greenUp ? '#fca5a5' : '#86efac'
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: cfg.timeZone ?? 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
  const previousSession = times.some(time => time.slice(0, 10) < today)
  const first = times[0]?.slice(0, 16)
  const last = times.at(-1)?.slice(0, 16)
  const dayTime = (t: string) => `${t.slice(0, 4)} 年 ${monthDay(t)} ${t.slice(11)}`
  const missing = valid.filter(s => !s.quoteTime).length

  return (
    <div className="ihm">
      {/* 统计条 + 图例 */}
      <div className="ihm__stats">
        <span>{cfg.label} · {valid.length} 只</span>
        <span style={{ color: upText, fontWeight: 600 }}>↑ {ups}</span>
        <span style={{ color: downText, fontWeight: 600 }}>↓ {downs}</span>
        {flat > 0 && <span>— {flat}</span>}
        <span className="ihm__legend">
          {LEGEND.map(v => (
            <span key={v} className="ihm__legend-item">
              <span className="ihm__swatch" style={{ background: blockColor(v, greenUp, theme) }} />
              <span className="ihm__legend-label">{v > 0 ? `+${v}` : v}%</span>
            </span>
          ))}
        </span>
      </div>

      {first && last && <div className={previousSession ? 'ihm__time is-stale' : 'ihm__time'}>
        图中行情：{cfg.timeLabel ?? '北京时间'} {dayTime(first)}{first !== last && `–${first.slice(0, 10) === last.slice(0, 10) ? last.slice(11) : dayTime(last)}`}
        {previousSession && ' · 含历史交易日行情，休市或尚未更新'}
        {missing > 0 && ` · ${missing} 只暂无报价`}
      </div>}
      {error && stocks.length > 0 && <div role="alert" className="ihm__time is-stale">刷新失败，保留上次行情：{error}</div>}

      <div ref={containerRef} className="ihm__canvas">
        {loading && stocks.length === 0 && (
          <div className="ihm__overlay" role="status">正在加载{cfg.label}行情…</div>
        )}
        {error && stocks.length === 0 && (
          <div className="ihm__overlay is-error" role="alert">
            <span>⚠️ {error}</span>
            <button type="button" className="tool-btn" onClick={load}>重试</button>
          </div>
        )}
        {blocks.map(block => (
          <React.Fragment key={block.name}>
            {/* 行业外框 + 标题 */}
            <div style={{ position: 'absolute', left: block.rect.x, top: block.rect.y, width: Math.max(0, block.rect.w), height: Math.max(0, block.rect.h), background: '#334155', boxSizing: 'border-box', border: '1px solid var(--bg-card)' }} />
            {block.header > 0 && (
              <div style={{
                position: 'absolute', left: block.rect.x + 2, top: block.rect.y + 2, width: Math.max(0, block.rect.w - 4), height: block.header,
                display: 'flex', alignItems: 'center', gap: '6px', padding: '0 4px', boxSizing: 'border-box', overflow: 'hidden', whiteSpace: 'nowrap',
                fontSize: '12px', fontWeight: 700, color: '#f9fafb', pointerEvents: 'none',
              }}>
                <span>{block.name}</span>
                {headerFitsPct(block) && <span style={{ fontWeight: 500, color: block.change > 0 ? upLight : block.change < 0 ? downLight : '#d1d5db' }}>
                  {block.change > 0 ? '+' : ''}{block.change.toFixed(2)}%
                </span>}
              </div>
            )}
            {block.stocks.map(({ stock, rect }) => {
              const pct = stock.change
              const background = blockColor(pct, greenUp, theme)
              const textColor = labelColor(background)
              const pctText = pct !== null ? `${pct > 0 ? '+' : ''}${pct.toFixed(2)}%` : '--'
              const { fontSize, showLabel, showPct } = heatmapTextLayout(stock.name, pctText, rect)
              return (
                <button type="button" className="ihm__tile"
                  key={stock.ticker}
                  aria-label={`${stock.name}（${stock.code}）`}
                  aria-expanded={detail?.ticker === stock.ticker}
                  aria-describedby={detail?.ticker === stock.ticker ? tooltipId : undefined}
                  title={`${stock.name}（${stock.code}）`}
                  onClick={() => setHover(prev => prev?.selected && prev.ticker === stock.ticker ? null : {
                    ticker: stock.ticker, px: rect.x + rect.w / 2, py: rect.y + rect.h / 2, selected: true,
                  })}
                  onBlur={() => setHover(null)}
                  onPointerMove={(e) => {
                    if (e.pointerType !== 'mouse') return
                    const box = containerRef.current?.getBoundingClientRect()
                    if (box) setHover({ ticker: stock.ticker, selected: false, px: e.clientX - box.left, py: e.clientY - box.top })
                  }}
                  onPointerLeave={e => { if (e.pointerType === 'mouse') setHover(null) }}
                  style={{
                    position: 'absolute', left: rect.x + 0.5, top: rect.y + 0.5, width: Math.max(0, rect.w - 1), height: Math.max(0, rect.h - 1), boxShadow: 'inset 0 0 0 0.5px rgba(255,255,255,0.55)',
                    background, overflow: 'hidden',
                    display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                    transition: active ? 'background 0.6s' : undefined,
                  }}
                >
                  {showLabel && (
                    <span style={{ fontSize: `${fontSize}px`, fontWeight: 600, color: textColor, whiteSpace: 'nowrap', lineHeight: 1.2 }}>
                      {stock.name}
                    </span>
                  )}
                  {showPct && (
                    <span style={{ fontSize: `${fontSize}px`, color: textColor, lineHeight: 1.3 }}>
                      {pctText}
                    </span>
                  )}
                </button>
              )
            })}
          </React.Fragment>
        ))}

        {/* 悬浮提示 */}
        {hover && detail && (
          <div role="tooltip" id={tooltipId} style={{
            position: 'absolute',
            left: Math.max(4, Math.min(hover.px + 12, size.w - 190)),
            top: Math.max(Math.min(hover.py - 10, size.h - 110), 8),
            background: 'rgba(17,24,39,0.92)', color: 'white', padding: '8px 10px', borderRadius: '6px', fontSize: '0.75rem',
            pointerEvents: 'none', zIndex: 10, lineHeight: 1.7, whiteSpace: 'nowrap',
          }}>
            <div style={{ fontWeight: 700 }}>{detail.name} <span style={{ opacity: 0.7 }}>{detail.code}</span></div>
            <div style={{ opacity: 0.8 }}>{SECTOR_CN[detail.sector] || detail.sector || '—'}</div>
            <div>价格：{detail.close !== null ? `${cfg.currency}${detail.close.toFixed(2)}` : '--'}</div>
            <div>涨跌：<span style={{ color: (detail.change || 0) >= 0 ? upLight : downLight }}>{detail.change !== null ? `${detail.change > 0 ? '+' : ''}${detail.change.toFixed(2)}%` : '--'}</span></div>
            <div>市值：{detail.marketCap ? `${cfg.currency}${(detail.marketCap / 1e8).toFixed(0)}亿` : '--'}</div>
          </div>
        )}
      </div>
      <div className="ihm__foot">
        报价 腾讯行情（以行情时间为准） · 行业/市值 TradingView · {cfg.source} · {greenUp ? '绿涨红跌' : '红涨绿跌'} · 方块面积 = 市值
        {first && updatedAt && ` · 网页取数时间（北京）${updatedAt}`}
      </div>
    </div>
  )
}
