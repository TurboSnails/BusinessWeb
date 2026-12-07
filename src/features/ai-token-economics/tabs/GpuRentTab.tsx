import React, { useState } from 'react'
import TimeSeriesChart, { RANGES_LONG } from '../TimeSeriesChart'
import { hourlyLabel, longTrendSummary, modelLabel, priceLadder, trendSeries } from '../gpu-rent/model'
import { ModelCards, RentSummary, SourceList } from '../gpu-rent/parts'
import PriceLadder from '../gpu-rent/PriceLadder'
import { safeSourceUrl, usd } from '../gpu-rent/format'
import type { Model, SourceStatus } from '../gpu-rent/types'
import { useGpuRent } from '../gpu-rent/useGpuRent'
import '../gpu-rent/gpu-rent.css'

const ranges = [...RANGES_LONG.map(range => range.key === '1y' ? { ...range, label: '近 1 年' } : range),
  { key: '30d', label: '近 30 天', days: 30 }]

export default function GpuRentTab(): JSX.Element {
  const [selected, setSelected] = useState<Model>('H100')
  const [showAllLines, setShowAllLines] = useState(false)
  const { latestState, historyState, saved, history, series, liveSources, refreshedSources, refreshState, refresh } = useGpuRent()
  const sources: Record<string, SourceStatus> = { ...saved?.sources }
  for (const [id, status] of Object.entries(liveSources ?? {})) {
    if (status.status !== 'error') continue
    const known = sources[id]
    const last = series.find(quote => quote.source === id)
    if (known || last) sources[id] = {
      label: known?.label ?? status.label ?? id, kind: known?.kind ?? last?.kind, url: known?.url ?? last?.sourceUrl,
      fetchedAt: last?.observedAt ?? known?.fetchedAt, status: last ? 'stale' : 'error',
    }
  }
  for (const [id, quote] of refreshedSources) {
    const previous = liveSources?.[id] ?? sources[id]
    sources[id] = {
      label: previous?.label ?? id, kind: quote.kind, url: previous?.url ?? sources[id]?.url ?? quote.sourceUrl,
      status: 'ok', fetchedAt: quote.observedAt,
    }
  }

  const ladder = priceLadder(series, selected)
  const trends = trendSeries(selected, history, series)
  const summary = longTrendSummary(trends)

  const indices = trends.filter(line => line.dashed && safeSourceUrl(line.source))
  const hasArchive = trends.some(line => line.gapDaysUntil)
  const extraLines = trends.some(line => line.hidden)
  const defaultLines = trends.filter(line => !line.hidden)
  const chartLines = showAllLines || !defaultLines.length ? trends.map(line => ({ ...line, hidden: defaultLines.length > 0 && line.hidden })) : defaultLines

  function selectModel(model: Model) {
    setSelected(model)
    setShowAllLines(false)
  }

  return <div className="gpu-rent">
    <section className="gpu-rent-intro" aria-labelledby="gpu-rent-heading">
      {latestState === 'loading' && !series.length ? <h2 id="gpu-rent-heading">正在找最新的租价…</h2>
        : <RentSummary model={selected} ladder={ladder} history={history} statuses={sources} />}
      <div className="gpu-rent-section-heading gpu-rent-snapshot">
        <p className="gpu-rent-muted">
          {latestState === 'missing' && '第一批报价还没上线。可以先试试刷新，看看现在有没有报价。'}
          {latestState === 'error' && '暂时读不到上次保存的报价。可以用刷新试试。'}
          {saved?.asOf && <>报价记录到 <time dateTime={saved.asOf}>{saved.asOf.slice(0, 10)}</time>。</>}
        </p>
        <button className="ate-reset" type="button" disabled={refreshState === 'loading'} onClick={() => { void refresh() }}>
          {refreshState === 'loading' ? '刷新中…' : '刷新报价'}
        </button>
      </div>
      <div className="gpu-rent-refresh-status" role="status">
        {refreshState === 'error' && (series.length ? '没拿到新的报价，先看已经保存的价格。' : '暂时没拿到报价，晚点再试试。')}
        {refreshState === 'ok' && (refreshedSources.size ? '刚拿到的报价已更新。' : '已保存的报价更新时间更近。')}
      </div>
      <ModelCards selected={selected} series={series} history={history} statuses={sources} onSelect={selectModel} />
    </section>

    <section className="gpu-rent-section" aria-labelledby="gpu-rent-trend">
      <div className="gpu-rent-section-heading">
        <h2 id="gpu-rent-trend">租价怎么走？</h2>
        {extraLines && defaultLines.length > 0 && <button className="ate-reset" type="button" aria-pressed={showAllLines}
          onClick={() => setShowAllLines(show => !show)}>更多报价线</button>}
      </div>
      {summary && <p className="gpu-rent-context">{summary}</p>}
      {historyState === 'missing' && <p>还没攒下每日记录。已有的报价可以先看下方。</p>}
      {historyState === 'error' && <p>暂时读不到过去的记录，最新报价仍可查看。</p>}
      {chartLines.length > 0 ? <TimeSeriesChart key={`${selected}:${chartLines.map(line => line.key).sort().join()}`}
        title={`${modelLabel(selected)} 租价走势`} unit={`美元 / ${hourlyLabel(selected).slice(1)}`}
        series={chartLines} format={usd} ranges={ranges} defaultRange="all" showLatestDot>
        <p className="gpu-rent-muted">每条线跟着同一家、同一种租法。虚线是第三方指数，也就是别人把多笔报价汇在一起做的参考价。</p>
        {chartLines.some(line => line.key.startsWith('semianalysis:') && line.key.includes(':composite:')) && <p className="gpu-rent-muted">虚线里的 SemiAnalysis 综合指数是每天一个数，把多家云和中间商的现货、合约报价汇在一起，最能代表「市场整体租价」。</p>}
        {hasArchive && <p className="gpu-rent-muted">2026 年 12 月以前，部分厂商的报价来自网页存档（Internet Archive），大约每月一笔，是当时页面上挂的价。12 月起，市场报价大约每 6 小时自动抓一次，大型云和 TPU 通常每天更新。</p>}
        {indices.length > 0 && <p className="gpu-rent-muted">指数出处
          {indices.map(line => <React.Fragment key={line.key}> · <a href={safeSourceUrl(line.source)}>{line.label}</a></React.Fragment>)}
        </p>}
      </TimeSeriesChart>
        : <p>{historyState === 'loading' ? '正在找历史报价…' : '这里还没有这款型号的走势。换个型号看看。'}</p>}
    </section>

    <PriceLadder key={selected} ladder={ladder} model={selected} statuses={sources} />

    <section className="gpu-rent-section" aria-labelledby="gpu-rent-terms">
      <h2 id="gpu-rent-terms">先弄懂这几个词</h2>
      <ul className="gpu-rent-terms">
        <li><strong>现货</strong>看市场上正在挂牌的报价，<strong>按需</strong>是随用随付的云厂商标价，<strong>Spot</strong> 通常更便宜，但厂商缺资源时可能收回机器。</li>
        <li><strong>单卡价</strong>是整机价除以卡数，比如一台 8 卡机器每小时 $80.00，折下来就是每张卡 $10.00。</li>
        <li><strong>标价</strong>告诉你账怎么算，能不能开机还要看那家有没有库存、你的账号有没有额度。</li>
        <li><strong>TPU</strong> 是 Google 的 AI 芯片，按芯片小时计费，真要比划算得看跑完同一个任务花多少钱。</li>
      </ul>
    </section>

    <section className="gpu-rent-section" aria-labelledby="gpu-rent-sources">
      <h2 id="gpu-rent-sources">数据从哪来</h2>
      <p className="gpu-rent-context">市场报价大约每 6 小时更新一次，大型云和 TPU 通常每天更新。点刷新可以先问问更新快的几家。</p>
      <p className="gpu-rent-context">更早的厂商标价取自 <a href="https://web.archive.org/">Internet Archive</a> 保存的定价页，找得到的月份才有记录；市场整体走势用 <a href="https://gpu-index.semianalysis.com/">SemiAnalysis GPU 指数</a>的每日读数（H100 从 2023 年起，B200 从 2025 年 6 月起）。</p>
      <SourceList sources={sources} refreshed={refreshedSources} />
    </section>
  </div>
}
