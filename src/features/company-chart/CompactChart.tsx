// 公司页走势图（CHT-3）：换用 K 线工作台的紧凑模式（variant='compact'），情景价位线保留。
// 取数面不变（design 第 1.1 节第 3 条）：数据仍走 kind=candles，与原 LwChart 完全相同的请求（同一来源、日线近 3 年、周线前端聚合），
// 不改用 lookup-bars，不加分钟线、不加比较、不往前翻页。适配器见 stock-lookup/chart/candlesSource.ts。
// 进入视口（或用户点按钮）后才加载工作台分块与图表库，不进主包。原 LwChart.tsx 保留一个版本，验收后再删。
import React, { Suspense, lazy, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import type { Market } from '../../data/companies'
import { PageDataFreshness } from '../../components/ui/PageDataFreshness'
import { createCandlesSource } from '../stock-lookup/chart/candlesSource'
import type { ChartPriceLine } from '../stock-lookup/chart/ChartWorkbench'
import type { CandlesResult } from './candles'
import type { PriceLevelsInput } from './levelsModel'
import { LEVEL_STYLE } from './lwTheme'
import { chartLevels, chartSummary, currencyUnit, fmtPrice, isRedUp } from './lwModel'
import type { ChartCurrency } from './symbols'
import { useInView } from './useInView'
import './company-chart.css'

const ChartWorkbench = lazy(() => import('../stock-lookup/chart/ChartWorkbench'))

/** 紧凑模式的两条均线（与原 LwChart 相同的周期） */
const MA_PERIODS = [20, 60] as const

const SOURCE_TEXT = (r: Pick<CandlesResult, 'source' | 'adjustment'>, market: Market): string => {
  if (r.source === 'yahoo') return 'Yahoo Finance 日线（按拆股调整，未按分红调整）'
  const adj = r.adjustment === 'qfq' ? '前复权' : '未复权'
  return `腾讯行情${market === 'hk' ? '港股' : ''}日线（${adj}）`
}
const DELAY_NOTE = '收盘后为当日收盘价；交易时段内最后一根 K 线是盘中价（延迟行情，接口缓存约 5 分钟）'

/** 行情代码 → 美股数据中心「个股」页签的代码（美股去掉 us 前缀，沪深港沿用） */
export function lookupSymbolOf(candleSymbol: string): string {
  return candleSymbol.startsWith('us') ? candleSymbol.slice(2) : candleSymbol
}

/** 「全屏分析」：MVP 跳美股数据中心「个股」页签（现有入口）；/invest/chart 按市场开放后改跳该页（CHT-3b） */
export function fullAnalysisHrefOf(candleSymbol: string): string {
  return `/invest/us-data?${new URLSearchParams({ tab: 'stock', s: lookupSymbolOf(candleSymbol) }).toString()}`
}

export default function CompactChart({ candleSymbol, market, currency, name, levels, externalUrl, externalLabel, note, fetchImpl }: {
  candleSymbol: string
  market: Market
  currency: ChartCurrency
  name: string
  levels: PriceLevelsInput
  externalUrl?: string
  externalLabel?: string
  /** 图注里的补充说明（如美股交易所未记录） */
  note?: string
  fetchImpl?: typeof fetch
}): JSX.Element {
  const box = useRef<HTMLDivElement>(null)
  const inView = useInView(box, candleSymbol)
  const [requested, setRequested] = useState(false)
  const [data, setData] = useState<CandlesResult | null>(null)
  const active = inView || requested
  const uid = useId().replace(/:/g, '')
  const skipId = `cc-after-chart-${uid}`
  const summaryId = `cc-chart-summary-${uid}`

  useEffect(() => { setRequested(false); setData(null) }, [candleSymbol])
  // 一个标的一个适配器：日 / 周切换、StrictMode 重复取数都只发一次 kind=candles 请求
  const source = useMemo(() => createCandlesSource(candleSymbol, { fetchImpl, onLoad: setData }), [candleSymbol, fetchImpl])

  // 上层每次渲染都会新建 levels 对象；按内容做 key，避免图表被反复重建
  const levelsKey = JSON.stringify(levels)
  const latestClose = data?.rows.at(-1)?.close
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const lvl = useMemo(() => chartLevels(levels, currency, latestClose), [levelsKey, currency, latestClose])
  const priceLines: ChartPriceLine[] = useMemo(() => lvl.drawn.map(l => ({
    value: l.value,
    title: l.short,
    colorToken: LEVEL_STYLE[l.key].color,
    dash: LEVEL_STYLE[l.key].dash,
    inAutoscale: l.inAutoscale,
  })), [lvl])

  const unit = currencyUnit(currency)
  const tones = isRedUp(market) ? '红涨绿跌' : '绿涨红跌'
  const summary = data ? chartSummary(data.rows.slice(-120), 'day', currency) : ''
  const sourceText = data ? SOURCE_TEXT(data, market) : ''
  const label = `${name} K 线图（日线 / 周线），单位${unit}，${tones}，含成交量与 MA${MA_PERIODS.join('、MA')} 均线${lvl.drawn.length ? `及 ${lvl.drawn.length} 条研究价位线` : ''}`

  return (
    <figure className="cc-chart cc-lw cc-compact" aria-label={`${name} 走势图`}>
      <a className="cc-skip" href={`#${skipId}`}>跳过走势图</a>
      <div className="cc-lw__toolbar cc-compact__toolbar">
        <span className="cc-lw__unit">{unit} · {tones} · MA{MA_PERIODS.join(' / MA')}</span>
        <Link className="cc-compact__full" to={fullAnalysisHrefOf(candleSymbol)}>全屏分析</Link>
      </div>
      <div ref={box} className="cc-compact__frame">
        {!active && (
          <div className="cc-chart__placeholder">
            <button type="button" className="tool-btn" onClick={() => setRequested(true)}>加载走势图</button>
            <span>滚动到这里时自动加载</span>
          </div>
        )}
        {active && (
          <Suspense fallback={<div className="cc-chart__placeholder" role="status">正在加载走势图…</div>}>
            <ChartWorkbench
              key={candleSymbol}
              variant="compact"
              symbol={lookupSymbolOf(candleSymbol)}
              dataSource={source}
              timezone="UTC"
              priceLines={priceLines}
              ariaLabel={label}
              ariaDescribedBy={summary ? summaryId : undefined}
              volumeUnit={market === 'cn' ? '手' : '股'}
            />
          </Suspense>
        )}
      </div>
      {data && data.rows.length > 0 && (
        <div className="cc-lw__legend">
          <ul aria-label="图例">
            {MA_PERIODS.map(n => <li key={n}><span className={`cc-lw__swatch cc-compact__swatch--ma${n}`} aria-hidden="true" />MA{n}（{n} 根均线）</li>)}
            {lvl.drawn.map(l => (
              <li key={l.key}>
                <span className={`cc-lw__swatch cc-lw__swatch--${l.key}`} aria-hidden="true" />
                {l.label} {fmtPrice(l.value)} {unit}{!l.inAutoscale && '（超出默认纵轴范围，拖动纵轴可见）'}
              </li>
            ))}
          </ul>
          {lvl.drawn.length > 0 && <p className="cc-lw__source">虚线 = 三情景价{levels.scenarioSource && lvl.drawn.some(l => !l.key.startsWith('dcf')) ? `（${levels.scenarioSource}）` : ''}，点线 = DCF 价；价位来自本页研究数据，不是行情预测。{lvl.anchorStale && ' 本页价格锚点已过期，价位线已用走势图最新收盘复核口径。'}</p>}
          {lvl.drawn.length === 0 && lvl.notDrawn.length === 0 && <p>本公司还没有可画的三情景价或 DCF 价位。</p>}
          {lvl.notDrawn.length > 0 && (
            <p className="cc-lw__skipped">未画出：{lvl.notDrawn.map(l => `${l.label} ${fmtPrice(l.value)}（${l.reason}）`).join('；')}</p>
          )}
        </div>
      )}
      <figcaption className="cc-chart__caption">
        {summary && <span id={summaryId}>{name}日线：{summary}。</span>}
        {data && data.rows.length > 0 && <PageDataFreshness checkedAt={data.fetchedAt} dataLabel="行情日期" dataDates={[data.rows.at(-1)?.date]} note={`来源：${sourceText}；${DELAY_NOTE}`} />}
        {note && <span>{note}</span>}
        {externalUrl && <a href={externalUrl} target="_blank" rel="noopener noreferrer" className="rn-link">{externalLabel ?? '外部行情'} ↗</a>}
        <span className="cc-lw__notice">图表：<a href="https://www.tradingview.com/" target="_blank" rel="noopener noreferrer" className="rn-link">TradingView Lightweight Charts™</a> Copyright (c) 2025 TradingView, Inc.（Apache-2.0）</span>
      </figcaption>
      <span id={skipId} tabIndex={-1} />
    </figure>
  )
}
