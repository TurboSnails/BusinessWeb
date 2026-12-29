// Polymarket 预测市场：市场在押什么、概率怎么变过来的、原盘链接。
// 数据：public/data/polymarket-sentiment.json（scripts/polymarket-sentiment.mjs，含每个合约的周度概率历史）
import React, { useEffect, useState } from 'react'
import { Details } from '../components/ui/Details'
import { ArrowUpRight, ChevronDown } from 'lucide-react'
import PlainCard from '../components/PlainCard'
import { LoadError, Page, PageDataFreshness, type DatasetFreshnessItem } from '../components/ui'
import { PageTitle } from '../components/ui/PageTabs'
import { parsePolymarketSentiment, type PolyEvent, type PolyMarket, type PolymarketSentiment } from '../features/polymarket/model'
import { answerOf, cleanHistory, isSettled, monthChange, outcomeName, prob, pts, shortAnswer, trendText, type Point } from '../features/polymarket/read'
import { datasetErrorText, isAbortError, loadDataset } from '../utils/dataJson'
import '../styles/polymarket.css'

type Load =
  | { state: 'loading' }
  | { state: 'error'; message: string }
  | { state: 'ok'; data: PolymarketSentiment; freshness: DatasetFreshnessItem['freshness'] }

const GROUP_TITLE: Record<string, string> = { macro: '利率与经济', equity: '股市与公司' }

/** 百分比坐标的折线：横轴按日期，纵轴 0–top（概率）。 */
function linePath(points: Point[], top: number): string {
  if (points.length < 2) return ''
  const t0 = Date.parse(points[0][0]), t1 = Date.parse(points.at(-1)![0])
  const span = Math.max(1, t1 - t0)
  return points.map(([d, p], i) => {
    const x = ((Date.parse(d) - t0) / span) * 100
    const y = 100 - (Math.min(p, top) / top) * 100
    return `${i ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`
  }).join('')
}

function Trend({ market, label }: { market: PolyMarket; label: string }) {
  const points = cleanHistory(market)
  if (points.length < 2) return <p className="pm-q__nochart">新开的盘，历史还不够画线。</p>
  return (
    <figure className="pm-chart">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img"
        aria-label={`${label}的概率走势，${points[0][0]} 至 ${points.at(-1)![0]}`}>
        <line className="pm-chart__grid" x1="0" x2="100" y1="50" y2="50" vectorEffect="non-scaling-stroke" />
        <path className="pm-chart__line" d={linePath(points, 1)} vectorEffect="non-scaling-stroke" />
      </svg>
      <span className="pm-chart__y pm-chart__y--top">100%</span>
      <span className="pm-chart__y pm-chart__y--mid">50%</span>
      <span className="pm-chart__y pm-chart__y--bottom">0</span>
      <figcaption>
        <span>{points[0][0]}</span>
        <span>{points.at(-1)![0]}</span>
      </figcaption>
    </figure>
  )
}

function Spark({ market }: { market: PolyMarket }) {
  const points = cleanHistory(market)
  if (points.length < 2) return <span className="pm-row__spark" aria-hidden="true" />
  // 小图按本档自己的高点放大，但至少放到 10%，免得零点几的噪声看起来像大起大落
  const top = Math.max(0.1, ...points.map(p => p[1]))
  return (
    <svg className="pm-row__spark" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <path d={linePath(points, top)} vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

function Rows({ ev, asOf }: { ev: PolyEvent; asOf: string }) {
  const rows = ev.shape === 'exclusive'
    ? [...ev.markets].sort((a, b) => (b.price ?? 0) - (a.price ?? 0)).filter((m, i) => i < 3 || (m.price ?? 0) >= 0.05).slice(0, 6)
    : ev.markets
  return (
    <table className="pm-rows">
      <thead>
        <tr><th scope="col">结果</th><th scope="col">概率</th><th scope="col">近一个月</th><th scope="col"><span className="visually-hidden">走势</span></th></tr>
      </thead>
      <tbody>
        {rows.map(m => {
          const d = monthChange(m, asOf)
          return (
            <tr key={m.id}>
              <th scope="row">{outcomeName(m, ev)}</th>
              <td>
                <span className="pm-row__bar">
                  <svg viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true">
                    <rect width={Math.max(0.5, Math.min(100, (m.price ?? 0) * 100))} height="6" rx="3" />
                  </svg>
                  <b>{prob(m.price)}</b>
                </span>
              </td>
              <td className={d == null || Math.abs(d) < 0.0005 ? 'pm-flat' : d > 0 ? 'pm-up' : 'pm-down'}>{pts(d)}</td>
              <td><Spark market={m} /></td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

function Question({ ev, asOf }: { ev: PolyEvent; asOf: string }) {
  const answer = answerOf(ev)
  const trend = trendText(answer.market, asOf)
  return (
    <article className="pm-q">
      <Details foldId={`q-${ev.url}`}>
      <summary className="summary-plain pm-q__head">
        <h3>{ev.labelZh ?? ev.title}</h3>
        <span className="pm-q__answer">{answer.text}</span>
        <ChevronDown className="pm-q__icon" size={18} aria-hidden="true" />
      </summary>
      <div className="pm-q__body">
      <div className="pm-q__source">
        <a className="pm-q__link" href={ev.url} target="_blank" rel="noopener noreferrer" title={ev.title} aria-label={`在 Polymarket 查看：${ev.labelZh ?? ev.title}`}>
          Polymarket <ArrowUpRight size={14} aria-hidden="true" />
        </a>
      </div>
      {answer.market && (
        <>
          {trend && <p className="pm-q__trend"><span>变化</span>{answer.name && ev.shape !== 'binary' ? `「${answer.name}」` : ''}{trend}</p>}
          <Trend market={answer.market} label={answer.name ?? ev.labelZh ?? ev.title} />
        </>
      )}
      {ev.shape !== 'binary' && <Rows ev={ev} asOf={asOf} />}
      {ev.endDate && <p className="pm-q__end">结算日 {ev.endDate}</p>}
      </div>
      </Details>
    </article>
  )
}

/** 最上面的大白话：头一个还没定的问题做结论，再列几个。只换说法，不参与计算 */
function Summary({ data }: { data: PolymarketSentiment }) {
  const open = data.groups.map(g => g.events.filter(ev => !isSettled(ev)))
  const [first, ...rest] = [...(open[0] ?? []).slice(0, 3), ...open.slice(1).flatMap(list => list.slice(0, 2))]
  const total = open.reduce((n, list) => n + list.length, 0)
  return (
    <PlainCard testId="pm-plain"
      title={!first ? '眼下没有还没定的问题' : shortAnswer(first).includes('几乎没人押') ? `${first.labelZh ?? first.title}：${shortAnswer(first)}` : `${first.labelZh ?? first.title}：市场押「${shortAnswer(first)}」`}
      action="不用做什么。这是别人下注的看法，会变，也会错，不能照着买卖。"
      rows={rest.map(ev => ({ id: ev.slug, label: ev.labelZh ?? ev.title, word: shortAnswer(ev), tone: 'mid' as const }))}
      note={total ? `还没定的问题一共 ${total} 个，都在下面。` : undefined} />
  )
}

export default function PolymarketSentimentPage(): JSX.Element {
  const [load, setLoad] = useState<Load>({ state: 'loading' })
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setLoad({ state: 'loading' })
    loadDataset('polymarket-sentiment.json', {
      safeParse: (v: unknown) => {
        try {
          return { success: true as const, data: parsePolymarketSentiment(v) }
        } catch (e) {
          return { success: false as const, error: { issues: [{ path: [], message: e instanceof Error ? e.message : String(e) }] } }
        }
      },
    }, { signal: controller.signal, fresh: retry > 0 })
      .then(res => setLoad({ state: 'ok', data: res.data, freshness: res.freshness }))
      .catch((error: unknown) => { if (!isAbortError(error)) setLoad({ state: 'error', message: datasetErrorText(error) }) })
    return () => controller.abort()
  }, [retry])

  return (
    <Page className="pm-page">
      <PageTitle>预测市场</PageTitle>
      <header className="pm-hero">
        <h2>预测市场在押什么</h2>
        <p>
          Polymarket 上有人用真钱押注这些问题，价格就是市场认为的概率。
          每个问题都画了它怎么变过来的，也能去 Polymarket 看原盘。
        </p>
      </header>

      {load.state === 'loading' && <p className="pm-empty" role="status">正在读取预测市场…</p>}
      {load.state === 'error' && <LoadError reason={load.message} onRetry={() => setRetry(n => n + 1)} />}
      {load.state === 'ok' && (() => {
        const asOf = load.data.fetchedAt.slice(0, 10)
        return (
          <>
            <Summary data={load.data} />
            <PageDataFreshness datasets={[{ label: '上次抓取', freshness: load.freshness }]} />
            {load.data.groups.map(g => {
              const open = g.events.filter(ev => !isSettled(ev))
              const settled = g.events.filter(isSettled)
              if (!g.events.length) return null
              return (
                <section key={g.id} className="pm-group" aria-labelledby={`pm-g-${g.id}`}>
                  <h2 id={`pm-g-${g.id}`}>{GROUP_TITLE[g.id] ?? g.label}</h2>
                  {open.length
                    ? <div className="pm-grid">{open.map(ev => <Question key={ev.slug} ev={ev} asOf={asOf} />)}</div>
                    : <p className="pm-empty">这一组眼下没有悬而未决的盘。</p>}
                  {settled.length > 0 && (
                    <details className="pm-settled">
                      <summary>已基本确定或快到期的 {settled.length} 个</summary>
                      <div className="pm-grid">{settled.map(ev => <Question key={ev.slug} ev={ev} asOf={asOf} />)}</div>
                    </details>
                  )}
                </section>
              )
            })}
            <footer className="pm-foot">
              数据来自 Polymarket 公开接口，每天更新两次。概率是交易价格，会受成交稀薄和情绪影响，不是事实，也不构成投资建议。
            </footer>
          </>
        )
      })()}
    </Page>
  )
}
