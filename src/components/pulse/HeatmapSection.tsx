import React, { useEffect, useRef, useState } from 'react'
import { Maximize2, Minimize2, RefreshCw } from 'lucide-react'
import IndexHeatmap from './IndexHeatmap'
import type { HeatmapStock, IndexMarket } from './IndexHeatmap'
import { heatmapLead } from './heatmapLead'
import PlainCard from '../PlainCard'
import ChinaMarketCharts from './ChinaMarketCharts'
import UsMarketCharts from './UsMarketCharts'
import '../../styles/pulse.css'

export type Region = 'us' | 'hk' | 'cn'

interface RegionTab {
  key: Region
  label: string
  note: string
  indexes: Array<{ index: IndexMarket; label: string }>
}

// 全部用自绘树图（TradingView Scanner 实时成分 + 行业/市值，腾讯行情实时报价，按行业分块）。
// 注：TradingView 嵌入式热力图 widget 会显示过期的快照（盘中仍是上一交易日涨跌），已弃用。
export const REGIONS: RegionTab[] = [
  { key: 'us', label: '美股', note: '绿涨红跌', indexes: [{ index: 'spx', label: '标普500' }, { index: 'ndx', label: '纳斯达克100' }] },
  { key: 'hk', label: '港股', note: '红涨绿跌', indexes: [{ index: 'hsi', label: '恒生指数' }, { index: 'hstech', label: '恒生科技指数' }] },
  { key: 'cn', label: 'A股', note: '红涨绿跌', indexes: [{ index: 'csi500', label: '中证500' }] },
]

const REFRESH_INTERVAL = 20000 // 每 20 秒请求一次最新报价
const REGION_KEY = 'pulse_heatmap_region'
const isRegion = (v: string | null): v is Region => REGIONS.some(r => r.key === v)

/** 地址 ?region= 优先；旧链接 ?hm=指数 按所属地区打开；否则用本机上次的选择，默认美股。 */
export function initialRegion(search: string, saved: string | null): Region {
  const params = new URLSearchParams(search)
  const region = params.get('region')
  if (isRegion(region)) return region
  const legacy = REGIONS.find(r => r.indexes.some(i => i.index === params.get('hm')))
  if (legacy) return legacy.key
  return isRegion(saved) ? saved : 'us'
}

function readSaved(): string | null {
  try { return localStorage.getItem(REGION_KEY) } catch { return null }
}

/**
 * 股市热力图：按地区分页签，一次只挂载当前地区的热力图与走势图（切走即停止请求）。
 * 每张热力图可全屏；所选地区写进地址并记在本机。
 */
export default function HeatmapSection(): JSX.Element {
  const [region, setRegion] = useState<Region>(() => initialRegion(window.location.search, readSaved()))
  const [tick, setTick] = useState(0)
  const [countdown, setCountdown] = useState(REFRESH_INTERVAL / 1000)
  const [fullscreenKey, setFullscreenKey] = useState<string | null>(null)
  const [latest, setLatest] = useState<{ market: IndexMarket; stocks: HeatmapStock[] } | null>(null)
  const cardRefs = useRef<Record<string, HTMLDivElement | null>>({})
  const refreshQuotes = () => {
    setTick(t => t + 1)
    setCountdown(REFRESH_INTERVAL / 1000)
  }

  const choose = (next: Region) => {
    setRegion(next)
    try { localStorage.setItem(REGION_KEY, next) } catch { /* 隐私模式等情况下忽略 */ }
    const url = new URL(window.location.href)
    url.searchParams.set('region', next)
    url.searchParams.delete('hm')
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`)
  }

  // 热力图每 20 秒刷新；页面在后台时暂停
  useEffect(() => {
    const refresh = setInterval(() => {
      if (document.visibilityState !== 'visible') return
      refreshQuotes()
    }, REFRESH_INTERVAL)
    const cd = setInterval(() => {
      if (document.visibilityState !== 'visible') return
      setCountdown(c => (c > 1 ? c - 1 : REFRESH_INTERVAL / 1000))
    }, 1000)
    const onVisible = () => {
      if (document.visibilityState === 'visible') refreshQuotes()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => { clearInterval(refresh); clearInterval(cd); document.removeEventListener('visibilitychange', onVisible) }
  }, [])

  // 跟踪浏览器全屏状态（用户按 Esc 退出时同步）
  useEffect(() => {
    const onChange = () => {
      const el = document.fullscreenElement
      const entry = Object.entries(cardRefs.current).find(([, node]) => node === el)
      setFullscreenKey(entry ? entry[0] : null)
    }
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])

  const toggleFullscreen = (key: string) => {
    const node = cardRefs.current[key]
    if (!node) return
    if (document.fullscreenElement) void document.exitFullscreen()
    else void node.requestFullscreen?.().catch(() => undefined)
  }

  const current = REGIONS.find(r => r.key === region) ?? REGIONS[0]
  const single = current.indexes.length === 1
  const main = current.indexes[0]
  const lead = latest?.market === main.index ? heatmapLead(current.label, main.label, latest.stocks) : null

  return (
    <section className="heatmap-section">
      <div className="heatmap-bar">
        <div className="ui-cluster heatmap-regions" role="group" aria-label="选择地区">
          {REGIONS.map(r => (
            <button type="button" key={r.key} onClick={() => choose(r.key)} aria-pressed={r.key === region} className={r.key === region ? 'ui-chip is-active' : 'ui-chip'}>
              {r.label}
            </button>
          ))}
        </div>
        <button type="button" onClick={refreshQuotes} className="tool-btn"><RefreshCw size={14} aria-hidden="true" /> 刷新行情</button>
      </div>
      {lead && <PlainCard testId="heatmap-lead" title={lead.title} action="看看就行。一天的涨跌，不说明该买还是该卖。" rows={lead.rows} />}
      <p className="heatmap-desc">
        点一个方块，看股票名称、价格和当天涨跌。再点一次关闭。方块按行业分组，越大表示公司市值越高。颜色表示当天涨跌（{current.note}）。报价来自腾讯行情。休市时显示最后交易日的行情。
        每 {REFRESH_INTERVAL / 1000} 秒更新，<span className="heatmap-countdown">{countdown}s</span> 后刷新。
      </p>

      <div role="region" aria-label={`${current.label}热力图`} className={single ? 'heatmap-grid is-single' : 'heatmap-grid'}>
        {current.indexes.map(({ index, label }) => {
          const isFs = fullscreenKey === index
          return (
            <div key={index} ref={node => { cardRefs.current[index] = node }} className={isFs ? 'heatmap-card is-fullscreen' : 'heatmap-card'}>
              <div className="heatmap-card__head">
                <span className="heatmap-card__title">{label}</span>
                <button
                  type="button"
                  className="tool-btn heatmap-card__fs"
                  onClick={() => toggleFullscreen(index)}
                  aria-label={isFs ? `退出全屏 ${label}` : `全屏查看 ${label}`}
                >
                  {isFs ? <Minimize2 size={13} aria-hidden="true" /> : <Maximize2 size={13} aria-hidden="true" />} {isFs ? '退出' : '全屏'}
                </button>
              </div>
              <div className="heatmap-card__body">
                <IndexHeatmap market={index} tick={tick} active onStocks={index === main.index ? (market, stocks) => setLatest({ market, stocks }) : undefined} />
              </div>
            </div>
          )
        })}
      </div>

      {region === 'us' && <UsMarketCharts />}
      {region === 'cn' && <ChinaMarketCharts />}
    </section>
  )
}
