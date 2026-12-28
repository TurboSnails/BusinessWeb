import React, { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Callout, EmptyState, LoadError } from '../../../components/ui'
import { daysBetween, parseMemory, useStaticData } from '../../us-data-center/feeds'
import TimeSeriesChart, { RANGES_LONG } from '../TimeSeriesChart'
import { TabLink } from '../nav'
import { beijingFetched, changeText, idx, usd } from '../memory/format'
import {
  HERO_ID, changeTone, featuredSeries, findFeatured, heroNote, heroSentence, indexSeries, peakSentence,
  insightSentence, pickFeatured, type FeaturedCard, type FeaturedId,
} from '../memory/model'
import '../memory/memory.css'

const STALE_DAYS = 7
const ranges = [{ key: 'all', label: '全部', days: null }, { key: '6m', label: '近半年', days: 183 }, { key: '3m', label: '近三个月', days: 92 }, ...RANGES_LONG.filter(r => r.key === '1y')]

function Sparkline({ history, tone }: { history: [string, number][]; tone: 'up' | 'down' | 'flat' }): JSX.Element | null {
  const points = history.slice(-90)
  if (points.length < 2) return null
  const values = points.map(p => p[1])
  const lo = Math.min(...values), hi = Math.max(...values)
  const span = hi - lo || 1
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${(i / (points.length - 1) * 96).toFixed(1)},${(26 - (p[1] - lo) / span * 24).toFixed(1)}`).join('')
  return <svg className="ate-mem-spark" data-tone={tone} viewBox="0 0 96 28" aria-hidden="true" focusable="false"><path d={d} /></svg>
}

function HeroHeading({ card }: { card: FeaturedCard | undefined }): JSX.Element {
  const text = heroSentence(card)
  const match = text.match(/约 (\$[\d,]+(?:\.\d+)?)/)
  if (!match || match.index === undefined) {
    return <h2 id="ate-mem-heading" className="ate-mem-headline">{text}</h2>
  }
  const at = match.index
  return (
    <h2 id="ate-mem-heading" className="ate-mem-headline">
      {text.slice(0, at + 2)}
      <strong>{match[1]}</strong>
      {text.slice(at + match[0].length)}
    </h2>
  )
}

function CardButton({ card, selected, onSelect }: { card: FeaturedCard; selected: boolean; onSelect: (id: FeaturedId) => void }): JSX.Element {
  const sinceTone = changeTone(card.since.pct)
  return (
    <button type="button" className="ate-mem-card" aria-pressed={selected} onClick={() => onSelect(card.id)}>
      <span className="ate-mem-card__name">{card.short}</span>
      <span className="ate-mem-card__blurb">{card.blurb}</span>
      <span className="ate-mem-card__price">{usd(card.avg)}</span>
      <span className="ate-mem-card__chg">
        <span data-tone={changeTone(card.w1)}>1 周 {changeText(card.w1)}</span>
        <span data-tone={changeTone(card.m1)}>1 月 {changeText(card.m1)}</span>
        <span data-tone={sinceTone}>今年以来 {changeText(card.since.pct)}</span>
      </span>
      <Sparkline history={card.item.history} tone={sinceTone} />
    </button>
  )
}

export default function MemoryTab(): JSX.Element {
  const { state, retry } = useStaticData('memory-prices.json', parseMemory)
  const data = state.status === 'ready' ? state.data : null
  const cards = useMemo(() => pickFeatured(data), [data])
  const [activeId, setActiveId] = useState<FeaturedId>(HERO_ID)
  const [indexed, setIndexed] = useState(false)
  const active = findFeatured(cards, activeId) ?? findFeatured(cards, HERO_ID) ?? cards[0]
  const hero = findFeatured(cards, HERO_ID) ?? cards[0]
  const series = useMemo(() => featuredSeries(cards, active?.id ?? HERO_ID), [cards, active?.id])
  const insight = useMemo(() => insightSentence(cards), [cards])

  const moduleDate = data?.groups.find(g => g.id === 'module')?.date
  const dramDate = data?.groups.find(g => g.id === 'dram')?.date
  const lag = dramDate ? daysBetween(dramDate, new Date().toISOString().slice(0, 10)) : null
  const weeklyNote = data?.groups.some(g => g.cadence === 'weekly')

  return (
    <div className="ate-mem">
      <section className="ate-mem-intro" aria-labelledby="ate-mem-heading">
        {state.status === 'loading' && !cards.length
          ? <h2 id="ate-mem-heading" className="ate-mem-headline">正在找最新的内存现货价…</h2>
          : <HeroHeading card={hero} />}
        <p className="ate-mem-answer">先看 AI 服务器最相关的那根：32GB DDR5 服务器内存条的公开现货价。{heroNote(findFeatured(cards, HERO_ID))}</p>
        <p className="ate-mem-why">为什么 AI 页要看内存？训练和推理卡旁边堆着 HBM（高带宽内存，大白话就是 GPU 专用的超快内存），服务器里还要插 DDR5 内存条，盘里存数据靠 NAND 闪存。AI 抢产能，普通内存也会跟着紧、跟着涨；内存涨价会抬高云厂商的资本开支——Amazon 上调 2026 年开支的原因之一就是内存涨价，详见投资建议「存储」层。</p>
        <p className="ate-mem-why">HBM 多半是长约价，没有公开现货报价；这里看的是渠道市场上能公开看到的现货价，用来判断方向，不是合约成交价。</p>
        {data && <p className="ate-mem-meta">本站取数 {beijingFetched(data.fetchedAt)}{moduleDate ? ` · 内存条报价日 ${moduleDate}` : dramDate ? ` · DRAM 颗粒报价日 ${dramDate}` : ''}</p>}
        {lag !== null && lag > STALE_DAYS && <Callout tone="warn">DRAM 颗粒报价已有 {lag} 天没有更新（源站长假或抓取失败），涨跌以最近一次为准。</Callout>}
      </section>

      {state.status === 'loading' && !cards.length && <p className="ate-mem-muted">正在读取现货价…</p>}
      {state.status === 'error' && <LoadError detail={state.error} onRetry={retry} />}
      {state.status === 'ready' && !cards.length && (
        <EmptyState title="暂时没有可用的内存现货价" action={<button type="button" className="ate-reset" onClick={retry}>再试一次</button>}>
          <p>数据文件在，但关键品类还没齐。可以稍后刷新，或去 <Link to="/invest/us-data?tab=memory">美股数据中心</Link> 看完整表。</p>
        </EmptyState>
      )}

      {cards.length > 0 && <>
        <section className="ate-mem-section" aria-labelledby="ate-mem-cards">
          <h2 id="ate-mem-cards">关键品类</h2>
          <p className="ate-mem-muted">现价、1 周 / 1 月 / 今年以来（自数据起点）涨跌；点卡片切换下方走势。</p>
          <div className="ate-mem-cards" role="group" aria-label="选择品类">
            {cards.map(card => <CardButton key={card.id} card={card} selected={card.id === active?.id} onSelect={setActiveId} />)}
          </div>
        </section>

        <section className="ate-mem-section" aria-labelledby="ate-mem-trend">
          <div className="ate-mem-section-heading">
            <h2 id="ate-mem-trend">走势</h2>
            <button type="button" className="ate-reset" aria-pressed={indexed} onClick={() => setIndexed(v => !v)}>
              {indexed ? '看绝对美元价' : '按 1 月 = 100 对比'}
            </button>
          </div>
          <p className="ate-mem-muted">{indexed
            ? '几条线量级差很大，指数化后都从所选区间首个有价日 = 100 起算，方便比涨幅。'
            : '默认绝对美元价；要比涨幅可切到「按 1 月 = 100 指数」。图上可开关各条线。'}</p>
          {series.some(s => s.points.length > 1) ? (
            <TimeSeriesChart
              key={`${active?.id}:${indexed ? 'idx' : 'usd'}`}
              title={`${active?.short ?? '内存'} 现货价走势`}
              unit={indexed ? '以所选区间第一天为 100' : '美元'}
              series={series}
              format={indexed ? idx : usd}
              ranges={ranges}
              defaultRange="all"
              transform={indexed ? indexSeries : undefined}
            >
              <p className="ate-mem-muted">早期观测来自网页存档，缺报价的日子不补值。颗粒大致日更，内存条 / 晶圆 / 显存多为周更。</p>
            </TimeSeriesChart>
          ) : <p className="ate-mem-muted">走势至少需要两个观测点，正在逐日积累。</p>}
        </section>

        <section className="ate-mem-section" aria-labelledby="ate-mem-insight">
          <h2 id="ate-mem-insight">怎么读这些数字</h2>
          <p className="ate-mem-insight" role="note">
            {insight ?? '对照品类的历史还不够，先看上面的现价和涨跌，不做额外推断。'}
            {peakSentence(findFeatured(cards, HERO_ID)) && <><br />{peakSentence(findFeatured(cards, HERO_ID))}</>}
          </p>
          <p className="ate-mem-insight">零买价跌了，大客户的合同价还没跟着跌（12 月 28 日核对）。研究公司 TrendForce 11 月底预计，普通内存的合同价<a href="https://www.seungjun.co.kr/en/insights/market/2026-12/" target="_blank" rel="noopener noreferrer">明年一季度还涨 3% 到 8%</a>，之后越涨越少。闪存先转弯：11 月有一款常用闪存的合同价<a href="https://shattered.io/nand-contract-price-falls-8-percent-first-drop-23-months-pc-dram-record-dec-3/" target="_blank" rel="noopener noreferrer">跌了 8%，是 23 个月来第一次</a>；TrendForce 预计明年一季度再跌 0 到 5%。美光这类公司多半按合同卖货，所以零买价跌了，不等于它们的收入已经在降，要接着看合同价跟不跟。</p>
        </section>

        <section className="ate-mem-section" aria-labelledby="ate-mem-more">
          <h2 id="ate-mem-more">再往下看</h2>
          <ul className="ate-mem-links">
            <li><Link to="/invest/us-data?tab=memory">美股数据中心 · 存储芯片价格</Link>：全部 23 个品类与完整表</li>
            <li><TabLink tab="invest" section="ate-lay-memory">投资建议 · 内存这一层</TabLink>：内存涨价与云资本开支怎么连在一起</li>
            <li><Link to="/research-notes/us/MU">美光（MU）研究</Link>：存储公司个股页</li>
          </ul>
          {data && (
            <p className="ate-mem-foot">
              来源：<a href={data.sourceUrl} target="_blank" rel="noopener noreferrer">{data.source}</a>。
              本站取数 {beijingFetched(data.fetchedAt)}。
              {weeklyNote && ' 内存条、NAND 晶圆、显存等品类源站多为周更，日更主要是 DRAM 颗粒。'}
              仅供参考，不构成买卖建议。
            </p>
          )}
        </section>
      </>}
    </div>
  )
}
