import { useMemo } from 'react'
import TimeSeriesChart from '../ai-token-economics/TimeSeriesChart'
import type { TsSeries } from '../ai-token-economics/series'
import type { Market } from './types'
import '../../styles/ai-token-economics.css'

const display = (value: number) => value.toLocaleString('zh-CN', { maximumFractionDigits: 1 })
const percent = (value: number) => `${display(value)}%`

function valuation(pct: number) {
  if (pct < 20) return { label: '便宜', tone: 'low' }
  if (pct < 70) return { label: '正常', tone: 'typical' }
  if (pct < 90) return { label: '偏贵', tone: 'high' }
  return { label: '很贵', tone: 'very-high' }
}

export function MarketConclusion({ latest }: { latest: Market['latest'] }) {
  const { medDoubleLow, medPremium, pctDoubleLow, pctPremium, pctPrice } = latest
  const premiumLeads = pctDoubleLow >= 70 && pctPremium >= 70 && pctPremium >= pctPrice
  const driver = premiumLeads ? '贵主要贵在转股溢价。'
    : pctPrice >= 70 && pctPrice > pctPremium ? '价格在历史上更靠高位。' : ''
  return (
    <p className="cg-market-conclusion">
      <strong>现在转债整体{valuation(pctDoubleLow).label}。</strong>
      全市场双低值中位数是 {display(medDoubleLow)}，2018 年以来有 {percent(pctDoubleLow)} 的交易日处在这个水平或更低。
      {driver}
      {medPremium >= 0
        ? `一半转债的买价，比现在换成股票能值的钱高出 ${percent(medPremium)} 或更多。${premiumLeads ? '这笔多付的钱，有一部分买的是以后股票可能上涨的机会。' : ''}`
        : `一半转债的买价，比现在换成股票能值的钱低 ${percent(-medPremium)} 或更多。`}
    </p>
  )
}

function MarketScale({ title, value, pct, history, format }: {
  title: string; value: number; pct: number; history: number[]; format: (v: number) => string
}) {
  const { label, tone } = valuation(pct)
  return (
    <li className="cg-market-scale" data-tone={tone}>
      <div className="cg-market-scale-heading">
        <h3>{title}</h3>
        <strong>{format(value)}</strong>
      </div>
      <p className="cg-market-rank"><b>{label}</b> · 历史 {percent(pct)} 分位</p>
      <svg className="cg-market-track" width="100%" height="17" aria-hidden="true">
        <rect className="cg-market-band-low" x="0%" width="20%" y="5" height="7" />
        <rect className="cg-market-band-typical" x="20%" width="50%" y="5" height="7" />
        <rect className="cg-market-band-high" x="70%" width="20%" y="5" height="7" />
        <rect className="cg-market-band-very-high" x="90%" width="10%" y="5" height="7" />
        <circle cx={`${Math.max(2.5, Math.min(pct, 97.5))}%`} cy="8.5" r="5.5" />
      </svg>
      <p className="cg-market-range"><span>最低 {format(Math.min(...history))}</span><span>最高 {format(Math.max(...history))}</span></p>
    </li>
  )
}

function MarketReadings({ market: { latest, history } }: { market: Market }) {
  const series = useMemo<TsSeries[]>(() => [{
    key: 'double-low', label: '双低值中位数', tone: 1, source: '东方财富数据中心',
    points: history.map(([t, , , v]) => ({ t, v })),
  }], [history])
  return (
    <>
      <MarketConclusion latest={latest} />
      <p className="cg-meta">
        截至 <time dateTime={latest.date}>{latest.date}</time> 收盘，共统计 {latest.n} 只转债。
        双低值是每只转债的价格加上溢价率的数字，中位数就是排在中间的水平。
      </p>
      <ul className="cg-market-scales" role="list" aria-label="转债市场历史分位">
        <MarketScale title="价格中位数" value={latest.medPrice} pct={latest.pctPrice} history={history.map(row => row[1])} format={v => `${display(v)} 元`} />
        <MarketScale title="转股溢价率中位数" value={latest.medPremium} pct={latest.pctPremium} history={history.map(row => row[2])} format={percent} />
        <MarketScale title="双低值中位数" value={latest.medDoubleLow} pct={latest.pctDoubleLow} history={history.map(row => row[3])} format={display} />
      </ul>
      <TimeSeriesChart title="双低值中位数走势" series={series} format={display} showLatestDot
        markers={[{ t: latest.date, label: '最新' }]} />
      <div className="cg-market-meaning">
        <h3>对你意味着什么</h3>
        <p>规则每月照常按名单换仓。市场整体贵时，名单里最便宜的 20 只也可能比过去贵，市场一回落，它们也可能一起跌。研究里试过市场太贵时减半仓，这个做法没有写进规则。</p>
      </div>
    </>
  )
}

export function MarketPosition({ market, loading }: { market: Market | null; loading: boolean }) {
  return (
    <section className="cg-panel cg-market" id="cg-market" aria-labelledby="cg-market-title">
      <h2 id="cg-market-title">转债市场现在在什么位置</h2>
      {market ? <MarketReadings market={market} />
        : <p role="status">{loading ? '正在读取市场行情…' : '市场行情暂时看不到。你可以稍后点「刷新」再看，今天的操作安排照常显示。'}</p>}
    </section>
  )
}
