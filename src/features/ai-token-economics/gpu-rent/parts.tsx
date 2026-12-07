import React from 'react'
import { change30d, cloudQuotes, defaultQuote, hourlyLabel, modelLabel, priceLadder, priceOneYearAgo, pricingLabel } from './model'
import { beijingTime, priceRange, safeSourceUrl, usd } from './format'
import { MAIN_MODELS, OTHER_MODELS, type History, type Model, type Quote, type SourceStatus } from './types'

const percent = (value: number) => Math.abs(value).toLocaleString('zh-CN', { maximumFractionDigits: 1 })
const largeClouds = 'AWS、Azure、Google、Oracle 这些大型云'

export function RentSummary({ model, ladder, history, statuses }: {
  model: Model; ladder: Quote[]; history: History | null; statuses: Record<string, SourceStatus>
}) {
  const market = defaultQuote(ladder)
  const cloud = cloudQuotes(ladder)
  const reference = market ?? cloud[0]
  const change = change30d(reference, history?.rows ?? [])
  const firstDate = history?.rows.reduce<string | null>((first, [date, id, value]) =>
    value !== null && value > 0 && id === reference?.id && (!first || date < first) ? date : first, null)
  const dateLabel = firstDate ? beijingTime(firstDate) : null
  const tooShort = firstDate && reference && Date.parse(reference.observedAt) - Date.parse(firstDate) < 30 * 86_400_000
  const name = modelLabel(model)

  const tpu = model.startsWith('TPU_')
  // 大字只放两个数；哪几家大型云写在下面一句，免得标题折成四行
  const cloudLabel = tpu ? 'Google Cloud 标价 ' : '大型云标价 '
  return <>
    <h2 id="gpu-rent-heading" className="gpu-rent-headline">
      {reference ? <>
        租{tpu ? '一颗' : '一张'} {name} 一小时：
        {market && <>{market.kind === 'market' ? '市场上大约 ' : '小型云平台随用随付，大约 '}<strong>{usd(market.value)}</strong></>}
        {market && cloud.length > 0 && '；'}
        {cloud.length > 0 && <>{cloudLabel}<strong>{priceRange(cloud)}</strong></>}。
      </> : <>{name} 暂无公开报价</>}
    </h2>
    {market?.kind === 'market' && <p className="gpu-rent-answer">
      市场价取小云和个人挂牌价的中间值，便宜但不一定随时有{cloud.length > 0 ? `；${largeClouds}贵在稳定，还有合同和配套服务。` : '。'}
    </p>}
    {reference && <p className="gpu-rent-answer">
      {change ? <>和 {change.baselineDate} 那笔同样租法的报价比，{percent(change.percent) === '0' ? '价格基本持平' : <>{change.percent > 0 ? '贵了' : '便宜了'} <strong>{percent(change.percent)}%</strong></>}。</>
        : tooShort && dateLabel ? <>我们从 {dateLabel}开始{reference.kind === 'market' ? '每 6 小时' : '定期'}记一次，满一个月后这里会告诉你是涨是跌；更早的走势看下面的长期线。</>
          : <>还没有可比的 30 天前报价。</>}
      {statuses[reference.source]?.status === 'stale' && ' 这笔报价沿用上次记录。'}
    </p>}
  </>
}

export function ModelCards({ selected, series, history, statuses, onSelect }: {
  selected: Model; series: Quote[]; history: History | null; statuses: Record<string, SourceStatus>; onSelect: (model: Model) => void
}) {
  return <>
    <div className="gpu-rent-cards" role="group" aria-label="选择型号">
      {MAIN_MODELS.map(model => {
        const ladder = priceLadder(series, model)
        const market = defaultQuote(ladder)
        const cloud = cloudQuotes(ladder)
        const reference = market ?? cloud[0]
        const change = change30d(reference, history?.rows ?? [])
        const yearAgo = priceOneYearAgo(reference, history?.rows ?? [])
        return <button key={model} type="button" className="gpu-rent-card" aria-pressed={selected === model}
          onClick={() => onSelect(model)}>
          <span className="gpu-rent-card__model">{modelLabel(model)}</span>
          <span className="gpu-rent-card__unit">{hourlyLabel(model)}</span>
          <span className="gpu-rent-card__price" data-missing={!reference || undefined}>{market ? usd(market.value) : cloud.length ? priceRange(cloud) : '暂无公开报价'}</span>
          {market && <span className="gpu-rent-card__detail">{pricingLabel(market)}{statuses[market.source]?.status === 'stale' && '（沿用旧数据）'}</span>}
          <span className="gpu-rent-card__detail">{market || !cloud.length ? `大型云 ${priceRange(cloud)}` : '大型云按需，市场暂无公开报价'}</span>
          {change && <span className="gpu-rent-card__detail" data-direction={percent(change.percent) !== '0' ? change.percent > 0 ? 'up' : 'down' : undefined}>
            {`30 天 ${percent(change.percent) === '0' ? '基本持平' : `${change.percent > 0 ? '涨' : '跌'} ${percent(change.percent)}%`}`}
          </span>}
          {yearAgo !== null && <span className="gpu-rent-card__detail">
            {!market && cloud.length > 1 && reference && `${reference.label} `}一年前约 {usd(yearAgo)}
          </span>}
        </button>
      })}
    </div>
    <label className="gpu-rent-other">更多型号
      <select value={selected} onChange={event => onSelect(event.target.value as Model)}>
        <optgroup label="常看型号">{MAIN_MODELS.map(model => <option key={model} value={model}>{modelLabel(model)}</option>)}</optgroup>
        <optgroup label="其他型号">{OTHER_MODELS.map(model => <option key={model} value={model}>{modelLabel(model)}</option>)}</optgroup>
      </select>
    </label>
  </>
}

const statusLabels = { ok: '正常', stale: '沿用上次', error: '失败' } as const
const sourceGroups = [
  { kind: 'market', label: '市场' },
  { kind: 'neocloud', label: '新兴云' },
  { kind: 'hyperscaler', label: '大型云' },
  { kind: 'tpu', label: 'TPU' },
  { kind: 'index', label: '指数' },
  { kind: null, label: '其他' },
] as const

export function SourceList({ sources, refreshed }: {
  sources: Record<string, SourceStatus>; refreshed: ReadonlyMap<string, Quote>
}) {
  const entries = Object.entries(sources)
  if (!entries.length) return <p className="gpu-rent-muted">等第一批报价到齐，这里会列出出处和更新时间。</p>
  return <>
    <p className="gpu-rent-muted">以下时间均为北京时间。</p>
    <div className="gpu-rent-source-groups">
      {sourceGroups.map(group => {
        const members = entries.filter(([, source]) => (source.kind ?? null) === group.kind)
        if (!members.length) return null
        return <div key={group.label} className="gpu-rent-source-group">
          <h3>{group.label}</h3>
          <ul className="gpu-rent-sources">
            {members.map(([id, source]) => {
              const current = refreshed.get(id)
              const time = current?.observedAt ?? source.fetchedAt ?? source.sourceAsOf
              return <li key={id}>
                {safeSourceUrl(source.url) ? <a href={safeSourceUrl(source.url)}>{source.label}</a> : <span>{source.label}</span>}
                <span className="gpu-rent-source-status" data-status={source.status}>{statusLabels[source.status]}{current && ' · 刚刚刷新'}</span>
                {time && <time dateTime={time}>{beijingTime(time)}</time>}
                {source.status === 'stale' && <small>这次没拿到新报价，先显示上一次的。</small>}
                {source.status === 'error' && <small>这家暂时没有可用的报价。</small>}
              </li>
            })}
          </ul>
        </div>
      })}
    </div>
  </>
}
