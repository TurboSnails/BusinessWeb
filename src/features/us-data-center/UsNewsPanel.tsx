import React, { useMemo, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Callout, EmptyState, LoadError } from '../../components/ui'
import { Loading, RefreshButton } from './DataChrome'
import { hoursSince, isLinkableTicker, parseUsNews, relativeTime, tickerLabel, topTickers, useStaticData } from './feeds'
import { formatNyTime, stockPath } from './format'
import { PanelGuide } from './PanelGuide'
import './feeds.css'

const PAGE = 30
/** 工作流每天刷新 2 次；超过 16 小时没更新就提示 */
const STALE_HOURS = 16

export default function UsNewsPanel(): JSX.Element {
  const { state, retry } = useStaticData('us-market-news.json', parseUsNews)
  const [ticker, setTicker] = useState<string | null>(null)
  const [shown, setShown] = useState(PAGE)
  const data = state.status === 'ready' ? state.data : null
  const chips = useMemo(() => data ? topTickers(data.items) : [], [data])
  const items = useMemo(() => data ? data.items.filter(item => !ticker || item.tickers.includes(ticker)) : [], [data, ticker])
  const choose = (next: string | null): void => { setTicker(next); setShown(PAGE) }
  const age = hoursSince(data?.fetchedAt)
  return <section className="usdc-panel" aria-labelledby="usdc-news-title">
    <div className="usdc-panel__head">
      <div><h2 id="usdc-news-title">美股新闻</h2><p>大盘指数、宽基 ETF 和大市值龙头的相关新闻，按发布时间倒序，保留原文标题。</p></div>
      <RefreshButton onClick={retry} loading={state.status === 'loading'} />
    </div>
    <PanelGuide
      what="和标普 500、纳指等大盘指数、宽基 ETF 以及大市值龙头公司相关的新闻标题，每天更新 2 次。"
      how="点上方的代码标签只看某只股票或指数的新闻；点标题在新窗口打开原文，点标题下的代码可查这只股票。"
      watch="标题保留英文原文，内容未经本站核实；要看突发消息，用「全球快讯」。"
    />
    {state.status === 'loading' && <Loading label="正在读取新闻列表…" />}
    {state.status === 'error' && <LoadError detail={state.error} onRetry={retry} />}
    {data && <>
      <p className="usdc-meta">列表更新：{formatNyTime(data.fetchedAt)}（纽约时间）<span>共 {data.items.length} 条，每天更新 2 次，不是实时推送</span></p>
      {age !== null && age > STALE_HOURS && <Callout tone="warn" className="usdc-filter">新闻列表已有 {Math.floor(age)} 小时没有更新，可能缺少最新消息；突发消息可看「全球快讯」。</Callout>}
      {data.searchFailed.length > 0 && <p className="usdc-source">本次有 {data.searchFailed.length} 个代码的新闻没有取到，列表可能不完整。</p>}
      {chips.length > 0 && <div className="usdcf-chips" role="group" aria-label="按相关代码筛选">
        <button type="button" aria-pressed={ticker === null} onClick={() => choose(null)}>全部</button>
        {chips.map(code => <button key={code} type="button" aria-pressed={ticker === code} onClick={() => choose(ticker === code ? null : code)}>{tickerLabel(code)}</button>)}
      </div>}
      {items.length === 0 ? <EmptyState title="暂时没有符合条件的新闻"><p>可以切换到「全部」，或稍后刷新。</p></EmptyState> : <>
        <ol className="usdcf-list" aria-label={ticker ? `${tickerLabel(ticker)} 相关新闻` : '美股新闻'}>
          {items.slice(0, shown).map(item => <li key={item.id} className="usdcf-item">
            <a className="usdcf-item__title" href={item.url} target="_blank" rel="noreferrer" lang="en">{item.title}</a>
            <p className="usdcf-item__meta">
              {item.publisher && <span>{item.publisher}</span>}
              <time dateTime={item.time} title={`${formatNyTime(item.time)}（纽约时间）`}>{relativeTime(item.time)}</time>
              {item.tickers.length > 0 && <span className="usdcf-tickers">{item.tickers.slice(0, 6).map(code => isLinkableTicker(code)
                ? <Link key={code} className="usdcf-ticker" to={stockPath(code)}>{code}</Link>
                : <span key={code} className="usdcf-ticker usdcf-ticker--plain">{tickerLabel(code)}</span>)}</span>}
            </p>
          </li>)}
        </ol>
        {items.length > shown && <button type="button" className="tool-btn usdcf-more" onClick={() => setShown(value => value + PAGE)}>再显示 {Math.min(PAGE, items.length - shown)} 条（共 {items.length} 条）</button>}
      </>}
      <p className="usdc-source usdcf-foot">来源：<a href={data.sourceUrl} target="_blank" rel="noreferrer">Yahoo Finance<ExternalLink size={12} aria-hidden="true" /></a> 新闻搜索与 RSS，与个股查询的新闻同源；标题与链接归原发布方所有，点击在新窗口打开原文。仅供参考，不构成买卖建议。</p>
    </>}
  </section>
}
