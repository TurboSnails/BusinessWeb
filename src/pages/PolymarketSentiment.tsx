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
import {
  eventLead, eventName, GROUP_BLURB, moverName, probabilityHint, pulseLine, SHAPE_HINT,
} from '../features/polymarket/pulse'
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
  const verb = m.change1d > 0 ? '抬' : m.change1d < 0 ? '砸' : '平'
  const vol = m.volume24hr != null && m.volume24hr > 0 ? ` · 近一天 ${money(m.volume24hr)}` : ''
  return (
    <a className="pm-mover" href={m.url} target="_blank" rel="noopener noreferrer">
      <span className="pm-mover__title">{moverName(m)}</span>
      <span className={`pm-mover__chg pm-tone-${tone}`}>{signedPctPts(m.change1d)}</span>
      <span className="pm-mover__sub">一天{verb}到 {pct(m.price)}{vol}</span>
    </a>
  )
}

function EventCard({ ev }: { ev: PolyEvent }): JSX.Element {
  const title = eventName(ev)
  const lead = eventLead(ev)
  const hint = lead ? probabilityHint(lead.price, Boolean(ev.nearResolved)) : null
  const shape = ev.shape || (ev.kind === 'binary' ? 'binary' : 'exclusive')
  const showBars = ev.kind === 'multi'
  const showBinaryChanges = ev.kind === 'binary'
  const showExclusiveChanges = shape === 'exclusive' && ev.kind === 'multi'

  return (
    <li className={`pm-card${ev.nearResolved ? ' is-settled' : ''}`}>
      <div className="pm-card__top">
        <div>
          <h3 className="pm-card__title">
            <a href={ev.url} target="_blank" rel="noopener noreferrer">
              {title} <ExternalLink size={14} aria-hidden="true" />
            </a>
          </h3>
          {ev.labelZh && <p className="pm-card__en">{ev.title}</p>}
          <p className="pm-card__shape">{SHAPE_HINT[shape]}</p>
          {ev.nearResolved && <p className="pm-card__badge">快到期 / 基本定了</p>}
          {hint && <p className="pm-card__hint">{hint}</p>}
          {(shape === 'ladder' || shape === 'deadline') && ev.busyLabel && (
            <p className="pm-card__hint">
              今天最活跃的档：{ev.busyLabel}
              {ev.busyPrice != null ? `（${pct(ev.busyPrice)}）` : ''}
              {ev.busyChange1d != null ? `，一天 ${signedPctPts(ev.busyChange1d)}` : ''}
              。不是结论，只是成交在这儿。
            </p>
          )}
        </div>
        {lead && (
          <div className="pm-card__price" title={shape === 'exclusive' ? '众数档 Yes' : 'Yes 隐含概率'}>
            <span className="pm-card__price-num">{pct(lead.price)}</span>
            <span className="pm-card__price-lab">
              {shape === 'exclusive' ? `最大档 · ${lead.label}` : '现在押 Yes'}
            </span>
          </div>
        )}
      </div>
      <ul className="pm-card__meta" aria-label="成交与期限">
        <li>累计成交 <b>{money(ev.volume)}</b></li>
        <li>近一天 <b>{money(ev.volume24hr)}</b></li>
        <li>盘口深度 <b>{money(ev.liquidity)}</b></li>
        {ev.endDate && <li>赌到 <b>{ev.endDate}</b></li>}
      </ul>
      {showBars && (
        <div role="list" aria-label="分档分布">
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
      )}
      {showBinaryChanges && (
        <div className="pm-changes">
          <Change value={ev.change1d} label="一天" />
          <Change value={ev.change1w} label="一周" />
          <Change value={ev.change1m} label="一月" />
        </div>
      )}
      {showExclusiveChanges && (
        <div className="pm-changes">
          <Change value={ev.change1d} label={`最大档一天`} />
          <Change value={ev.change1w} label="一周" />
          <Change value={ev.change1m} label="一月" />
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
        <h1>下注的人现在怎么想</h1>
        <p className="pm-lead">
          Polymarket 上有人真金白银赌利率、衰退、通胀、谁最大、AI 泡沫什么时候破。
          我把它收到这一页，当作环境对照——跟新闻情绪比一比，不拿来改仓位。
        </p>
        <p className="pm-how">
          先看「此刻」和今天漂得够大、成交也够的几条。下面每条会标明它是是否 / 互斥 / 台阶 / 期限——
          形态不对，数字就会读歪。快到期或 90%+ 的，多半是基本定了，不是新共识。
        </p>
      </header>

      {load.state === 'loading' && <p className="pm-empty" role="status">正在拉 Polymarket…</p>}
      {load.state === 'error' && <LoadError reason={load.message} onRetry={() => setRetry(n => n + 1)} />}
      {load.state === 'ok' && (
        <>
          <PageDataFreshness
            datasets={[{ label: '上次抓取', freshness: load.freshness }]}
            note={load.data.missing.length
              ? `名单里有 ${load.data.missing.length} 个这次没取到（关了或换了地址）`
              : undefined}
          />

          <p className="pm-pulse" role="status" aria-live="polite">
            <span className="pm-pulse__kicker">此刻</span>
            {pulseLine(load.data)}
          </p>

          <section className="pm-group" aria-labelledby="pm-movers-title">
            <div className="pm-group__head">
              <h2 id="pm-movers-title">今天漂得够狠、盘也够厚</h2>
              <p>按一天绝对变动排，但近一天成交太薄的丢掉——那些多半是噪声。</p>
            </div>
            {load.data.movers.length === 0
              ? <p className="pm-empty">今天没有同时满足「漂得大」和「盘够厚」的档。</p>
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
                <p>{GROUP_BLURB[g.id] ?? g.blurb}</p>
              </div>
              {g.events.length === 0
                ? <p className="pm-empty">这组暂时空着。</p>
                : (
                  <ul className="pm-events">
                    {g.events.map(ev => <EventCard key={ev.slug} ev={ev} />)}
                  </ul>
                )}
            </section>
          ))}

          {load.data.missing.length > 0 && (
            <Callout tone="warn" title="名单里没取到的">
              {load.data.missing.map(m => `${m.slug}（${m.reason}）`).join('；')}
            </Callout>
          )}

          <footer className="pm-foot">
            仓位仍看综合策略那页的宏观攻守与市场雷达。这里只是旁证。
            数据来自{' '}
            <a href="https://gamma-api.polymarket.com" target="_blank" rel="noopener noreferrer">Polymarket Gamma</a>
            ，这轮 {load.data.counts.events} 个事件 / {load.data.counts.markets} 个市场；点标题去原站。
            不构成投资建议。
          </footer>
        </>
      )}
    </Page>
  )
}
