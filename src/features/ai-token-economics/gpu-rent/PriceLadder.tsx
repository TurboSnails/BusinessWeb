import React, { useState } from 'react'
import { useElementWidth } from '../../../hooks/useElementWidth'
import { beijingTime, preciseUsd, priceRange, safeSourceUrl, usd } from './format'
import { hourlyLabel, ladderGroups, pricingLabel, thinMarket } from './model'
import type { Model, Quote, SourceStatus } from './types'

const PREVIEW_LIMIT = 12

function OriginalQuote({ quote }: { quote: Quote }) {
  const baseLabel = quote.sourceUnit === 'cents_instance_hour' ? `${quote.sourcePrice} 美分 / 整机小时`
    : `${preciseUsd(quote.sourcePrice)} / ${quote.sourceUnit === 'instance_hour' ? '整机小时' : hourlyLabel(quote.model).slice(1)}`
  const url = safeSourceUrl(quote.sourceUrl)
  return <div className="gpu-rent-quote-details" data-thin={thinMarket(quote) || undefined}>
    <strong>{quote.label}</strong>
    <span>{[pricingLabel(quote), quote.variant, quote.region].filter(Boolean).join(' · ')}</span>
    <span>原价 {baseLabel}，除以 {quote.acceleratorCount}，折合 {preciseUsd(quote.value)} / {hourlyLabel(quote.model).slice(1)}。</span>
    {quote.n != null && <span>{thinMarket(quote) ? '样本不足，' : ''}共 {quote.n} 条报价。</span>}
    {quote.kind === 'market' && quote.p10 != null && quote.p90 != null && quote.n != null && quote.n >= 3 &&
      <span>中间八成的挂牌价在 {usd(quote.p10)}–{usd(quote.p90)}。</span>}
    <span>记录于 <time dateTime={quote.observedAt}>{beijingTime(quote.observedAt)}</time>{url && <> · <a href={url}>看原始报价</a></>}</span>
  </div>
}

const credible = (quotes: readonly Quote[]) => {
  const usable = quotes.filter(quote => !thinMarket(quote))
  return usable.length ? usable : quotes
}

function ProviderRow({ quotes, status, label, width, max }: {
  quotes: Quote[]; status?: SourceStatus; label: string; width: number; max: number
}) {
  const first = quotes[0]
  const prices = credible(quotes)
  const thin = thinMarket(first)
  const thinCount = quotes.filter(thinMarket).length
  const shadeform = first.source === 'shadeform'
  const labelText = shadeform ? `Shadeform 各家明细（${quotes.length} 条）` : label
  const details = shadeform ? '汇总各家小型云的标价'
    : quotes.length === 1 ? [pricingLabel(first), first.variant, first.region].filter(Boolean).join(' · ')
      : `${quotes.length} 条报价，含不同版本或租法`

  return <li data-thin={thin || undefined}>
    <details>
      <summary>
        <span className="gpu-rent-quote-title">
          <strong>{labelText}</strong>
          <small>{details}{thinCount > 0 && <span className="gpu-rent-thin-note"> · {thin ? '样本不足' : `${thinCount} 条样本少，展开可看`}</span>}{status?.status === 'stale' && ' · 沿用上次'}</small>
        </span>
        <strong className="gpu-rent-quote-price">{priceRange(prices)}</strong>
      </summary>
      {quotes.map(quote => <OriginalQuote key={quote.id} quote={quote} />)}
    </details>
    <div className="gpu-rent-meter">
      <svg width={width} height="6" aria-hidden="true">
        <rect className="gpu-rent-meter__track" width={width} height="6" rx="3" />
        <rect className="gpu-rent-meter__fill" width={width * Math.min(...prices.map(quote => quote.value)) / max} height="6" rx="3" />
      </svg>
    </div>
  </li>
}

export default function PriceLadder({ ladder, model, statuses }: {
  ladder: Quote[]; model: Model; statuses: Record<string, SourceStatus>
}) {
  const [measure, width] = useElementWidth<HTMLDivElement>(360)
  const [expanded, setExpanded] = useState(false)
  const groups = ladderGroups(ladder)
  const reliable = credible(ladder)
  const low = reliable[0], high = reliable.at(-1)
  const max = ladder.at(-1)?.value ?? 1
  const providerCount = groups.reduce((total, group) => total + group.providers.length, 0)
  const preview = new Set<Quote[]>()
  for (let index = 0; preview.size < Math.min(providerCount, PREVIEW_LIMIT); index++) {
    for (const group of groups) {
      const provider = group.providers[index]
      if (provider && preview.size < PREVIEW_LIMIT) preview.add(provider)
    }
  }

  return <section className="gpu-rent-section" aria-labelledby="gpu-rent-ladder">
    <h2 id="gpu-rent-ladder">同一个型号，在哪租差多少？</h2>
    <p className="gpu-rent-context">{low && high && low.value !== high.value
      ? <>最贵的是最便宜的 <strong>{(high.value / low.value).toLocaleString('zh-CN', { maximumFractionDigits: 1 })} 倍</strong>。有的价格得等机器空出来，贵一点的通常能随用随租，整台机器的配置也会算进账单里。</>
      : low ? (reliable.length === 1 ? '这款目前只有一笔报价可参考。' : '目前能比的公开报价都在同一个价位。') : '这款还没有公开报价。'}</p>
    {high && <div ref={measure}>
      <p className="gpu-rent-ladder-hint gpu-rent-muted">美元 / {hourlyLabel(model).slice(1)}。条形按每家最低报价画，点开看原价和怎么算的。</p>
      <ul className="gpu-rent-ladder-legend" aria-label="条形颜色对应的渠道">
        {groups.map(group => <li key={group.id} data-channel={group.id}>{group.label}</li>)}
      </ul>
      {groups.map(group => <section key={group.id} className="gpu-rent-ladder-group" data-channel={group.id}>
        <h3>{group.label} <span>{priceRange(credible(group.quotes))}</span></h3>
        <ul className="gpu-rent-ladder">
          {group.providers.filter(provider => expanded || preview.has(provider)).map(quotes => {
            const first = quotes[0]
            const status = statuses[first.source]
            return <ProviderRow key={first.source} quotes={quotes} status={status} label={status?.label ?? first.label}
              width={width} max={max} />
          })}
        </ul>
      </section>)}
      {providerCount > PREVIEW_LIMIT && <button type="button" className="ate-reset gpu-rent-expand" aria-expanded={expanded}
        onClick={() => setExpanded(open => !open)}>{expanded ? '收起多余报价' : `展开全部 ${providerCount} 条`}</button>}
    </div>}
  </section>
}
