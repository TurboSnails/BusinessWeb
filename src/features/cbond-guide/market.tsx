import { useMemo, useState } from 'react'
import PlainFold from '../../components/PlainFold'
import TimeSeriesChart from '../ai-token-economics/TimeSeriesChart'
import type { TsSeries } from '../ai-token-economics/series'
import type { Market } from './types'
import '../../styles/ai-token-economics.css'

const display = (value: number) => value.toLocaleString('zh-CN', { maximumFractionDigits: 1 })
const percent = (value: number) => `${display(value)}%`

export function valuation(pct: number) {
  if (pct < 20) return { label: '便宜', tone: 'low' }
  if (pct < 70) return { label: '正常', tone: 'typical' }
  if (pct < 90) return { label: '偏贵', tone: 'high' }
  return { label: '很贵', tone: 'very-high' }
}

export function MarketConclusion({ latest }: { latest: Market['latest'] }) {
  const { date, medDoubleLow, medPremium, pctDoubleLow, pctPremium, pctPrice } = latest
  const premiumLeads = pctDoubleLow >= 70 && pctPremium >= 70 && pctPremium >= pctPrice
  const driver = premiumLeads ? '贵主要贵在转股溢价。'
    : pctPrice >= 70 && pctPrice > pctPremium ? '价格在历史上更靠高位。' : ''
  return (
    <p className="cg-market-conclusion">
      <strong>截至 {date} 收盘，转债整体{valuation(pctDoubleLow).label}。</strong>
      全市场双低值中位数是 {display(medDoubleLow)}，2018 年以来有 {percent(pctDoubleLow)} 的交易日处在这个水平或更低。
      {driver}
      {medPremium >= 0
        ? `一半转债的买价，比当时换成股票能值的钱高出 ${percent(medPremium)} 或更多。${premiumLeads ? '这笔多付的钱，有一部分买的是以后股票可能上涨的机会。' : ''}`
        : `一半转债的买价，比当时换成股票能值的钱低 ${percent(-medPremium)} 或更多。`}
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

type Row = Market['history'][number]
const DAY = 86_400_000
const dayMs = (date: string) => Date.parse(`${date}T00:00:00Z`)
const round1 = (value: number) => Math.round(value * 10) / 10

/** 大约一年前的那一行：目标日之前最近的交易日，离目标不超过 30 天 */
export function rowYearAgo(history: readonly Row[]): Row | null {
  const last = history.at(-1)
  if (!last) return null
  const target = dayMs(last[0]) - 365 * DAY
  let found: Row | null = null
  for (const row of history) if (dayMs(row[0]) <= target) found = row
  return found && target - dayMs(found[0]) <= 30 * DAY ? found : null
}

const moved = (from: number, to: number) => (to >= from ? '涨到' : '跌到')

/** 和一年前比，双低值的变化主要来自哪一块；数据不足一年返回 null */
export function breakdownSentence(history: readonly Row[]): string | null {
  const last = history.at(-1)
  const base = rowYearAgo(history)
  if (!last || !base) return null
  const [, p0, r0, d0] = base
  const [, p1, r1, d1] = last
  const dPrice = p1 - p0, dPremium = r1 - r0, dDoubleLow = d1 - d0
  const head = `和一年前（${base[0]}）比：价格中位数从 ${display(p0)} 元${moved(p0, p1)} ${display(p1)} 元，转股溢价率从 ${percent(r0)} ${moved(r0, r1)} ${percent(r1)}，双低值从 ${display(d0)} 到 ${display(d1)}。`
  let driver = '价格和溢价率都有份。'
  if (Math.abs(dPremium) >= 2 * Math.abs(dPrice) && Math.sign(dPremium) === Math.sign(dDoubleLow)) driver = '双低值的变化几乎都来自溢价率，不是价格涨出来的。'
  else if (Math.abs(dPrice) >= 2 * Math.abs(dPremium) && Math.sign(dPrice) === Math.sign(dDoubleLow)) driver = '双低值的变化主要来自价格。'
  const why = dPrice < 0 && dPremium >= 10
    ? '价格跌了、溢价率反而涨，通常是正股跌得更多：转债有债底托着跌得少，换成股票能值的钱却缩水了，溢价率就被动变高。这种「贵」更多是转债变得更像债，股票反弹时它涨得也慢。'
    : ''
  return `${head}${driver}${why}`
}

/** 历史上一半时间所在的区间（25%–75% 分位） */
function middleHalf(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b)
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]
  return [at(0.25), at(0.75)] as const
}

type Metric = 'premium' | 'price' | 'doubleLow'
const METRICS: Record<Metric, { label: string; title: string; column: 1 | 2 | 3; format: (v: number) => string }> = {
  premium: { label: '转股溢价率', title: '转股溢价率中位数走势', column: 2, format: percent },
  price: { label: '价格', title: '价格中位数走势', column: 1, format: v => `${display(v)} 元` },
  doubleLow: { label: '双低值', title: '双低值中位数走势', column: 3, format: display },
}

/** 溢价率走势旁注：分位对比按 latest，不把某一期行情写死成永恒结论 */
export function metricNote(metric: Metric, history: readonly Row[], latest: Market['latest']) {
  const first = history[0], last = history.at(-1)!
  if (metric === 'premium') {
    const vsPrice = latest.pctPremium - latest.pctPrice >= 10
      ? '，在 2018 年以来的位置比价格高得多'
      : latest.pctPrice - latest.pctPremium >= 10
        ? '，在 2018 年以来的位置比价格更靠低位'
        : '，和价格中位数的历史分位差不多'
    return `溢价率越高，说明为了「以后股票可能涨」预付的钱越多。${first[0].slice(0, 4)} 年初它只有 ${percent(round1(first[2]))} 左右，截至 ${latest.date} 收盘是 ${percent(last[2])}${vsPrice}。`
  }
  if (metric === 'price') {
    const [low, high] = middleHalf(history.map(row => row[1]))
    return `2018 年以来，价格中位数一半时间在 ${display(low)}–${display(high)} 元之间，并没有一路走高；截至 ${latest.date} 收盘是 ${display(last[1])} 元。`
  }
  return '双低值是每只转债的价格加溢价率，所以它涨，不一定是价格涨。点上面的「价格」「转股溢价率」分开看更清楚。'
}

function MarketChart({ history, latest }: { history: readonly Row[]; latest: Market['latest'] }) {
  const [metric, setMetric] = useState<Metric>('premium')
  const { title, label, column, format } = METRICS[metric]
  const series = useMemo<TsSeries[]>(() => [{
    key: metric, label: `${label}中位数`, tone: 1, source: '东方财富数据中心',
    points: history.map(row => ({ t: row[0], v: row[column] })),
  }], [history, metric, label, column])
  return (
    <div className="cg-market-chart">
      <div className="cg-controls" role="group" aria-label="走势图看哪个数">
        {(Object.keys(METRICS) as Metric[]).map(key => (
          <button key={key} type="button" aria-pressed={metric === key} onClick={() => setMetric(key)}>{METRICS[key].label}</button>
        ))}
      </div>
      <TimeSeriesChart key={metric} title={title} series={series} format={format} showLatestDot
        markers={[{ t: latest.date, label: '最新' }]}>
        <p className="cg-meta">{metricNote(metric, history, latest)}</p>
      </TimeSeriesChart>
    </div>
  )
}

function MarketReadings({ market: { latest, history } }: { market: Market }) {
  const breakdown = breakdownSentence(history)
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
      {breakdown && <p className="cg-market-breakdown">{breakdown}</p>}
      <MarketChart history={history} latest={latest} />
      <div className="cg-market-meaning">
        <h3>对你意味着什么</h3>
        <p>溢价率比双低值更直接地回答「贵不贵」：它高，说明正股要先涨一大截，转债才会跟着涨；正股再跌时，转债有债底托着，通常跌得比股票少。所以溢价率高不等于马上要跌，更像是「涨起来会慢」。</p>
        <p>能不能拿它决定什么时候买？研究里试过「双低值中位数高过历史 80% 分位就只投一半」，回测每年比照常满仓只多约 0.3 个百分点、最大跌幅浅约 3 个百分点。但这是 15 种写法里挑出来最好看的之一，也没有用之后的新数据验证过，所以没写进规则。</p>
        <p>已有持仓每月照常核对名单和公告。还没建仓时，首页会在转股溢价率中位数达到历史 90% 分位时提示暂缓。这个提醒只用于控制新开仓风险，没有证据表明它能提高收益。</p>
      </div>
    </>
  )
}

export function MarketPosition({ market, loading }: { market: Market | null; loading: boolean }) {
  const plain = market
    ? `现在${valuation(market.latest.pctDoubleLow).label}：按价格和溢价合起来的分数，2018 年以来有 ${percent(market.latest.pctDoubleLow)} 的交易日不比现在贵。`
    : loading ? '行情还在读取。' : '行情这会儿读不到，换仓安排不受影响。'
  return (
    <PlainFold className="cg-market" id="cg-market" title="转债市场现在在什么位置" plain={plain}>
      <div className="cg-stack">
        {market ? <MarketReadings market={market} />
          : <p role="status">{loading ? '正在读取市场行情…' : '市场行情暂时看不到。你可以稍后点「刷新」再看，今天的操作安排照常显示。'}</p>}
      </div>
    </PlainFold>
  )
}
