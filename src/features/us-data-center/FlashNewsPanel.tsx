import React, { useCallback, useEffect, useRef, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { Callout, EmptyState, LoadError } from '../../components/ui'
import { Loading, RefreshButton } from './DataChrome'
import { FLASH_SOURCE_URL, parseFlash, type FlashItem } from './feeds'
import { usdcUrl } from './api'
import { PanelGuide } from './PanelGuide'
import { errorText } from '../../utils/errorText'
import './feeds.css'

/** 自动刷新间隔：2 分钟；页面在后台（document.hidden）时不请求，回到前台若已超过间隔立即补一次 */
export const FLASH_REFRESH_MS = 120_000
const PAGE_SIZE = 50

type Filter = 'all' | 'important'

const pageHidden = (): boolean => typeof document !== 'undefined' && document.hidden

const clock = (date: Date): string => new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
}).format(date)

function useFlashFeed(auto: boolean) {
  const [items, setItems] = useState<FlashItem[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null)
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set())
  const lastFetch = useRef(0)
  const known = useRef<Set<string> | null>(null)
  const controller = useRef<AbortController | null>(null)

  const load = useCallback(async () => {
    controller.current?.abort()
    const current = new AbortController()
    controller.current = current
    lastFetch.current = Date.now()
    setLoading(true)
    try {
      // 经本站接口转发（源站不允许本站域名直接跨域读取）
      const response = await fetch(usdcUrl('usdc-flash', { size: String(PAGE_SIZE) }), { signal: current.signal, cache: 'no-store' })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      let payload: unknown
      try { payload = await response.json() } catch { throw new Error('数据格式异常') }
      const next = parseFlash(payload)
      if (current.signal.aborted) return
      // 首次加载不标「新」；之后只标上一轮没出现过的条目
      const previous = known.current
      setFresh(previous ? new Set(next.filter(item => !previous.has(item.id)).map(item => item.id)) : new Set())
      known.current = new Set([...(previous ?? []), ...next.map(item => item.id)])
      setItems(next)
      setError(null)
      setUpdatedAt(new Date())
    } catch (reason: unknown) {
      if (current.signal.aborted) return
      setError(errorText(reason, '快讯暂时取不到'))
    } finally {
      if (!current.signal.aborted) setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
    return () => controller.current?.abort()
  }, [load])

  useEffect(() => {
    if (!auto) return undefined
    const timer = setInterval(() => { if (!pageHidden()) void load() }, FLASH_REFRESH_MS)
    const onVisible = (): void => {
      if (!pageHidden() && Date.now() - lastFetch.current >= FLASH_REFRESH_MS) void load()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onVisible) }
  }, [auto, load])

  return { items, error, loading, updatedAt, fresh, reload: load }
}

export default function FlashNewsPanel(): JSX.Element {
  const [auto, setAuto] = useState(true)
  const [filter, setFilter] = useState<Filter>('all')
  const { items, error, loading, updatedAt, fresh, reload } = useFlashFeed(auto)
  const visible = items?.filter(item => filter === 'all' || item.important) ?? []
  const importantCount = items?.filter(item => item.important).length ?? 0
  return <section className="usdc-panel" aria-labelledby="usdc-flash-title">
    <div className="usdc-panel__head">
      <div><h2 id="usdc-flash-title">全球快讯（7×24）</h2><p>宏观、地缘、央行与公司要闻的滚动快讯，标红为源站标注的重要消息。时间为北京时间。</p></div>
      <RefreshButton onClick={() => void reload()} loading={loading} />
    </div>
    <PanelGuide
      what="东方财富 7×24 小时滚动快讯：宏观数据、央行、地缘事件和公司要闻，一两句话一条，最新的在最上面。"
      how="想少看一些就点「只看重要」（源站标红的消息）；打开页面时每 2 分钟自动刷新，新出现的条目标「新」。"
      watch="快讯追求快，可能有后续更正，重要消息请点开原文核对。"
    />
    <div className="usdcf-toolbar">
      <div className="usdcf-chips" role="group" aria-label="快讯筛选">
        <button type="button" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>全部</button>
        <button type="button" aria-pressed={filter === 'important'} onClick={() => setFilter('important')}>只看重要{items ? `（${importantCount}）` : ''}</button>
      </div>
      <label className="usdcf-switch"><input type="checkbox" checked={auto} onChange={event => setAuto(event.target.checked)} />每 2 分钟自动刷新</label>
    </div>
    <p className="usdc-meta" aria-live="polite">
      {updatedAt ? `最近刷新：${clock(updatedAt)}（北京时间）` : '正在连接快讯源…'}
      <span>{auto ? '页面切到后台时暂停，回到前台自动补刷' : '自动刷新已关闭，可手动刷新'}</span>
    </p>
    {items === null && loading && <Loading label="正在读取 7×24 快讯…" />}
    {items === null && !loading && error && <>
      <LoadError reason="快讯源暂时取不到，可能是网络限制或源站调整。" detail={error} onRetry={() => void reload()} />
      <p className="usdc-fallback-link">也可以直接打开 <a href={FLASH_SOURCE_URL} target="_blank" rel="noreferrer">东方财富 7×24 快讯<ExternalLink size={12} aria-hidden="true" /></a>。</p>
    </>}
    {items !== null && <>
      {error && <Callout tone="warn" className="usdc-filter">最近一次刷新失败（{error}），下面是 {updatedAt ? clock(updatedAt) : '上次'} 取到的内容。</Callout>}
      {visible.length === 0 ? <EmptyState title={filter === 'important' ? '最近 50 条里没有标红的重要快讯' : '暂时没有快讯'}><p>可以切换到「全部」或稍后刷新。</p></EmptyState>
        : <ol className="usdcf-list usdcf-flash" aria-label="7×24 快讯">
          {visible.map((item, index) => {
            const day = item.time.slice(0, 10)
            const showDay = index === 0 || visible[index - 1].time.slice(0, 10) !== day
            return <li key={item.id} className={`usdcf-flash__item${item.important ? ' is-important' : ''}`}>
              {showDay && <p className="usdcf-flash__day">{day}</p>}
              <div className="usdcf-flash__row">
                <time dateTime={`${item.time.replace(' ', 'T')}+08:00`}>{item.time.slice(11, 16)}</time>
                <div className="usdcf-flash__text">
                  <p className="usdcf-flash__title">
                    {item.important && <span className="usdcf-badge usdcf-badge--hot">重要</span>}
                    {fresh.has(item.id) && <span className="usdcf-badge">新</span>}
                    <a href={item.url} target="_blank" rel="noreferrer">{item.title}</a>
                  </p>
                  {item.body && <p className="usdcf-flash__body">{item.body}</p>}
                </div>
              </div>
            </li>
          })}
        </ol>}
    </>}
    <p className="usdc-source usdcf-foot">来源：<a href={FLASH_SOURCE_URL} target="_blank" rel="noreferrer">东方财富 7×24 快讯<ExternalLink size={12} aria-hidden="true" /></a>，经本站接口转发源站最新 {PAGE_SIZE} 条（约 1 分钟缓存）；内容未经本站核实，以原文为准。仅供参考，不构成买卖建议。</p>
  </section>
}
