// Polymarket 宏观 / 股市预测市场：隐含概率与日周月变动，作环境与情绪参考。
// 数据：public/data/polymarket-sentiment.json（scripts/polymarket-sentiment.mjs）
import React, { useEffect, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { Callout, LoadError, Page, PageDataFreshness, type DatasetFreshnessItem } from '../components/ui'
import { PageTitle } from '../components/ui/PageTabs'
import {
  changeTone, money, parsePolymarketSentiment, pct, signedPctPts,
  type PolyEvent, type PolymarketSentiment, type PolyMover,
} from '../features/polymarket/model'
import { datasetErrorText, isAbortError, loadDataset } from '../utils/dataJson'
import '../styles/polymarket.css'

type Load =
  | { state: 'loading' }
  | { state: 'error'; message: string }
  | { state: 'ok'; data: PolymarketSentiment; freshness: DatasetFreshnessItem['freshness'] }

function Change({ value, label }: { value: number | null; label: string }): JSX.Element {
  const tone = changeTone(value)
  return (
    <span className="pm-chip">
      {label}
      <b className={`pm-tone-${tone}`}>{signedPctPts(value)}</b>
    </span>
  )
}

function MoverRow({ m }: { m: PolyMover }): JSX.Element {
  const tone = changeTone(m.change1d)
  return (
    <a className="pm-mover" href={m.url} target="_blank" rel="noopener noreferrer">
      <span className="pm-mover__title">{m.title}</span>
      <span className={`pm-mover__chg pm-tone-${tone}`}>{signedPctPts(m.change1d)}</span>
      {m.label && <span className="pm-mover__sub">{m.label}</span>}
      <span className="pm-mover__price">{pct(m.price)}</span>
    </a>
  )
}

function EventCard({ ev }: { ev: PolyEvent }): JSX.Element {
  const title = ev.labelZh || ev.title
  return (
    <li className="pm-card">
      <div className="pm-card__top">
        <div>
          <h3 className="pm-card__title">
            <a href={ev.url} target="_blank" rel="noopener noreferrer">
              {title} <ExternalLink size={14} aria-hidden="true" />
            </a>
          </h3>
          {ev.labelZh && <p className="pm-card__en">{ev.title}</p>}
        </div>
        {ev.kind === 'binary' && <div className="pm-card__price" title="Yes 隐含概率">{pct(ev.price)}</div>}
      </div>
      <ul className="pm-card__meta" aria-label="成交与期限">
        <li>成交额 <b>{money(ev.volume)}</b></li>
        <li>24h <b>{money(ev.volume24hr)}</b></li>
        <li>流动性 <b>{money(ev.liquidity)}</b></li>
        {ev.endDate && <li>截止 <b>{ev.endDate}</b></li>}
      </ul>
      {ev.kind === 'multi' ? (
        <div role="list" aria-label="结果分布">
          {ev.markets.map(m => {
            const p = m.price ?? 0
            const tone = changeTone(m.change1d)
            return (
              <div key={m.id} className="pm-bar" role="listitem">
                <span className="pm-bar__label" title={m.question}>{m.label || m.groupItemTitle || m.question}</span>
                <svg className="pm-bar__track" viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true">
                  <rect className="pm-bar__fill" x="0" y="0" width={Math.max(1, Math.min(100, p * 100))} height="8" rx="4" />
                </svg>
                <span className="pm-bar__val">
                  <b>{pct(m.price)}</b>
                  <span className={`pm-tone-${tone}`}>{signedPctPts(m.change1d)}</span>
                </span>
              </div>
            )
          })}
        </div>
      ) : (
        <div className="pm-changes">
          <Change value={ev.change1d} label="1 日" />
          <Change value={ev.change1w} label="1 周" />
          <Change value={ev.change1m} label="1 月" />
        </div>
      )}
      {ev.kind === 'multi' && (
        <div className="pm-changes">
          <Change value={ev.change1d} label="主导档 1 日" />
          <Change value={ev.change1w} label="1 周" />
          <Change value={ev.change1m} label="1 月" />
        </div>
      )}
    </li>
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
        <p className="pm-eyebrow">综合策略 · 环境读数</p>
        <h1>Polymarket：宏观与股市情绪</h1>
        <p>
          把预测市场上关于利率、衰退、通胀、标普 / 巨头与 AI 泡沫的隐含概率放在一页：
          看绝对水平，也看 1 日 / 1 周 / 1 月怎么漂——用来对照趋势与环境，不拿来下单。
        </p>
        <p className="pm-disclaimer" role="note">
          价格是下注资金的共识，不是官方预测，也未经本站回测；流动性差的合约噪声大。不构成投资建议。
        </p>
      </header>

      {load.state === 'loading' && <p className="pm-empty" role="status">正在读取 Polymarket 数据…</p>}
      {load.state === 'error' && <LoadError reason={load.message} onRetry={() => setRetry(n => n + 1)} />}
      {load.state === 'ok' && (
        <>
          <PageDataFreshness
            datasets={[{ label: '抓取时间', freshness: load.freshness }]}
            note={load.data.missing.length
              ? `名单里 ${load.data.missing.length} 个事件本次未取到（已关闭或换 slug）`
              : undefined}
          />

          <section className="pm-group" aria-labelledby="pm-movers-title">
            <div className="pm-group__head">
              <h2 id="pm-movers-title">今日变动最大</h2>
              <p>按 |Δ1 日| 排序，看情绪/环境今天漂了多少</p>
            </div>
            {load.data.movers.length === 0
              ? <p className="pm-empty">暂无显著日变动。</p>
              : (
                <ul className="pm-movers" aria-label="日变动最大的合约">
                  {load.data.movers.map(m => (
                    <li key={`${m.slug}:${m.label ?? ''}`}>
                      <MoverRow m={m} />
                    </li>
                  ))}
                </ul>
              )}
          </section>

          {load.data.groups.map(g => (
            <section key={g.id} className="pm-group" aria-labelledby={`pm-g-${g.id}`}>
              <div className="pm-group__head">
                <h2 id={`pm-g-${g.id}`}>{g.label}</h2>
                <p>{g.blurb}</p>
              </div>
              {g.events.length === 0
                ? <p className="pm-empty">本组暂无数据。</p>
                : (
                  <ul className="pm-events">
                    {g.events.map(ev => <EventCard key={ev.slug} ev={ev} />)}
                  </ul>
                )}
            </section>
          ))}

          {load.data.missing.length > 0 && (
            <Callout tone="warn" title="观察名单里未取到的 slug">
              {load.data.missing.map(m => `${m.slug}（${m.reason}）`).join('；')}
            </Callout>
          )}

          <footer className="pm-foot">
            数据来自{' '}
            <a href="https://gamma-api.polymarket.com" target="_blank" rel="noopener noreferrer">Polymarket Gamma</a>
            {' '}公开接口，共 {load.data.counts.events} 个事件 / {load.data.counts.markets} 个市场。
            点标题可打开原合约。综合策略仓位仍以宏观攻守与市场雷达为准。
          </footer>
        </>
      )}
    </Page>
  )
}
