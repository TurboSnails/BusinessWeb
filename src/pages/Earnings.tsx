import React, { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Callout, LoadError, Page, PageDataFreshness, Segmented } from '../components/ui'
import { PageTitle } from '../components/ui/PageTabs'
import { useCandidates } from '../features/candidates/useCandidates'
import { CompanyName, EarningsCard, LibraryBadge, RatingBadge, SurpriseBadge } from '../features/earnings/EarningsCard'
import {
  addDays, asEarningsCalendar, candidateKeys, companyHref, DEFAULT_FILTERS, fmtAmount, fmtEps, fmtPct, groupByDay, matches, mostWatched,
  MEGA_CAP, shortDay, SLOT_LABEL, staleDays, venueKey, VENUE_NAME, weekDays, weekdayLabel,
  type CnNotice, type EarningsCalendar, type EarningsItem, type Filters, type Slot, type VenueFilter,
} from '../features/earnings/model'
import EarningsPlain from '../features/earnings/EarningsPlain'
import { exchangeDay, exchangeDays, hasReported } from '../features/earnings/nextCompanyEvent'
import { venueOf } from '../features/candidates/markets'
import { useUrlTab } from '../hooks/useUrlTab'
import { useWide } from '../hooks/useWide'
import { loadDataJson } from '../utils/dataJson'
import '../styles/earnings.css'

type View = 'week0' | 'week1' | 'reported' | 'cn'
type Load = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ok'; data: EarningsCalendar }

/** 周列与「今天」：按当前市场筛选用交易所时区；「全部」默认美东（条目日期是交易所当地日，本页美股为主）。 */
const weekAnchorVenue = (venue: VenueFilter) => (venue === 'all' ? 'us' : venue)
/** 一周不超过这么多家时，电脑上每张卡片的细节直接铺开；财报季一天几十家，铺开就找不到公司了 */
const SPREAD_MAX = 12
const SLOTS: Slot[] = ['bmo', 'amc', 'other']
const VENUE_FILTERS: readonly VenueFilter[] = ['all', 'us', 'hk', 'cn']

function useEarningsCalendar(): Load & { retry: () => void } {
  const [load, setLoad] = useState<Load>({ state: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const retry = () => { setLoad({ state: 'loading' }); setAttempt(n => n + 1) }
  useEffect(() => {
    const controller = new AbortController()
    // 与公司页徽章、候选池共享 earnings-calendar.json 的请求与会话缓存；失败不缓存，重试会重新请求
    loadDataJson<unknown>('earnings-calendar.json', { signal: controller.signal, fresh: attempt > 0 })
      .then(body => {
        const data = asEarningsCalendar(body)
        setLoad(data ? { state: 'ok', data } : { state: 'error', message: '数据文件格式不对' })
      })
      .catch((e: unknown) => { if (!controller.signal.aborted) setLoad({ state: 'error', message: e instanceof Error ? e.message : '网络错误' }) })
    return () => controller.abort()
  }, [attempt])
  return { ...load, retry }
}

function FilterBar({ filters, setFilters, counts }: { filters: Filters; setFilters: (f: Filters) => void; counts: Record<VenueFilter, number> }): JSX.Element {
  return (
    <div className="ec-filters">
      <div className="ui-cluster" role="group" aria-label="市场">
        {VENUE_FILTERS.map(v => (
          <button key={v} type="button" className={filters.venue === v ? 'ui-chip is-active' : 'ui-chip'} aria-pressed={filters.venue === v} onClick={() => setFilters({ ...filters, venue: v })}>
            {v === 'all' ? '全部' : VENUE_NAME[v]} <span className="ui-chip__count">{counts[v]}</span>
          </button>
        ))}
      </div>
      <div className="ui-cluster" role="group" aria-label="范围">
        <button type="button" className={filters.onlyCandidates ? 'ui-chip is-active' : 'ui-chip'} aria-pressed={filters.onlyCandidates} onClick={() => setFilters({ ...filters, onlyCandidates: !filters.onlyCandidates })}>只看候选池</button>
        <button type="button" className={filters.onlyRated ? 'ui-chip is-active' : 'ui-chip'} aria-pressed={filters.onlyRated} onClick={() => setFilters({ ...filters, onlyRated: !filters.onlyRated })}>只看条件关注以上</button>
        <button type="button" className={filters.onlyLibrary ? 'ui-chip is-active' : 'ui-chip'} aria-pressed={!!filters.onlyLibrary} onClick={() => setFilters({ ...filters, onlyLibrary: !filters.onlyLibrary })}>只看公司库</button>
      </div>
      <label className="ec-search">
        <span className="visually-hidden">搜索公司名称或代码</span>
        <input type="search" value={filters.query} placeholder="搜索名称 / 代码" onChange={e => setFilters({ ...filters, query: e.target.value })} />
      </label>
    </div>
  )
}

/** 这一周没有时，直接告诉读者下一批是哪天、哪几家 */
function NextBatch({ data, after, filters, pool }: { data: EarningsCalendar; after: string; filters: Filters; pool: Set<string> }): JSX.Element | null {
  const later = data.items.filter(i => i.date > after && !hasReported(i) && matches(i, filters, pool))
  if (!later.length) return null
  const day = later.reduce((min, i) => (i.date < min ? i.date : min), later[0].date)
  const names = later.filter(i => i.date === day)
  const shown = names.slice(0, 5)
  return <p>最近的一批是 <strong>{shortDay(day)}（{weekdayLabel(day)}）</strong>：{shown.map(i => i.name).join('、')}{names.length > shown.length && ` 等 ${names.length} 家`}。</p>
}

function OffSeason({ data, venue, title, count, next: nextBatch }: { title: string; count: number; data: EarningsCalendar; venue: VenueFilter; next: React.ReactNode }): JSX.Element {
  const next = data.seasons.cn?.next
  return (
    <div className="ec-empty" role="note">
      <p>按当前筛选，{title}待公布 {count} 家。已公布的财报可在「近两周已公布」查看。</p>
      {venue === 'cn' && <>
        {next && <p>下一个披露窗口：<strong>{next.label}</strong>（{next.start} 至 {next.end}）。交易所公布日程后，这里会列出各家日期。</p>}
        <p className="ec-muted">{data.seasons.cn?.rule} 期间可看「A 股预告 / 快报」。</p>
      </>}
      {venue === 'hk' && <p className="ec-muted">{data.seasons.hk?.rule}</p>}
      {nextBatch}
    </div>
  )
}

function WeekView({ data, days, filters, pool, title, localByVenue }: {
  data: EarningsCalendar; days: string[]; filters: Filters; pool: Set<string>; title: string
  localByVenue: Record<'us' | 'hk' | 'cn', string>
}): JSX.Element {
  // 已核实披露的进「近两周已公布」，周历只留尚未披露的日程，避免「预估日期」标签盖住实际结果
  const inWeek = data.items.filter(i => days.includes(i.date) && !hasReported(i))
  const shown = inWeek.filter(i => matches(i, filters, pool))
  const wide = useWide()
  const watched = mostWatched(inWeek.filter(i => matches(i, { ...filters, onlyCandidates: false, onlyRated: false }, pool)), pool)
  const byDay = groupByDay(shown, days)
  return (
    <>
      {watched.length > 0 && <section className="ec-watch" aria-labelledby="ec-watch-title">
        <h2 id="ec-watch-title">{title}最受关注</h2>
        <details className="ec-fold"><summary>按什么排的</summary><p>站内口径，不是外部热度：候选池 +3，站内评级优先关注 / 优先跟踪 +2、条件关注 +1，大市值（≥ {MEGA_CAP.USD / 1e8} 亿美元 / ≥ {MEGA_CAP.HKD / 1e12} 万亿港元）+1；至少 1 分，最多 8 家。A 股条目没有市值数据，不计大市值分。</p></details>
          <ol className="ec-watch__list">
            {watched.map(i => (
              <li key={`${i.market}:${i.code}`}>
                <CompanyName item={i} />
                <span className="ec-muted"> {weekdayLabel(i.date)} {shortDay(i.date)}{i.time === 'bmo' ? ' 盘前' : i.time === 'amc' ? ' 盘后' : ''}</span>
                {pool.has(venueKey(i.market, i.code)) && <span className="ec-tag is-pool">候选池</span>}
                <LibraryBadge item={i} />
              </li>
            ))}
          </ol>
      </section>}

      {shown.length === 0 ? (
        <OffSeason title={title} count={shown.length} data={data} venue={filters.venue} next={<NextBatch data={data} after={days[days.length - 1]} filters={filters} pool={pool} />} />
      ) : (
        <div className="ec-week" role="list" aria-label="按日财报日历">
          {days.map(day => {
            const slots = byDay.get(day)!
            const count = SLOTS.reduce((n, s) => n + slots[s].length, 0)
            return (
              <section key={day} className={`ec-day${count ? '' : ' is-empty'}`} role="listitem" aria-label={`${weekdayLabel(day)} ${day}，${count} 家`}>
                <h3 className="ec-day__head">{weekdayLabel(day)} <span>{shortDay(day)}</span> <span className="ec-day__count">{count} 家</span></h3>
                {count === 0 && <p className="ec-muted ec-day__none">无</p>}
                {SLOTS.map(s => slots[s].length > 0 && (
                  <div key={s} className="ec-slot">
                    <h4 className="ec-slot__head">{SLOT_LABEL[s]}</h4>
                    {slots[s].map(i => (
                      <EarningsCard
                        key={`${i.market}:${i.code}`}
                        item={i}
                        inPool={pool.has(venueKey(i.market, i.code))}
                        sources={data.sources}
                        showMore={wide && shown.length <= SPREAD_MAX}
                        localToday={localByVenue[venueOf(i.market)]}
                      />
                    ))}
                  </div>
                ))}
              </section>
            )
          })}
        </div>
      )}
    </>
  )
}

function ReportedView({ data, reported, filters, pool }: { data: EarningsCalendar; reported: EarningsItem[]; filters: Filters; pool: Set<string> }): JSX.Element {
  const rows = reported.filter(i => matches(i, filters, pool)).sort((a, b) => b.date.localeCompare(a.date) || a.code.localeCompare(b.code))
  if (!rows.length) return <div className="ec-empty" role="note"><p>当前筛选下，近两周暂无已核实披露的财报。</p></div>
  return (
    <section aria-labelledby="ec-reported-title">
      <h2 id="ec-reported-title" className="ec-h2">近两周已公布</h2>
      <p className="ec-muted">按实际披露记录或当期业绩确认公布，再对照 EPS 预期及营收同比。美股用绿色、A 股及港股用红色表示超预期。</p>
      <div className="ec-reported">
        {rows.map(i => <ReportedRow key={`${i.market}:${i.code}:${i.date}`} item={i} inPool={pool.has(venueKey(i.market, i.code))} data={data} />)}
      </div>
    </section>
  )
}

function ReportedRow({ item, inPool, data }: { item: EarningsItem; inPool: boolean; data: EarningsCalendar }): JSX.Element {
  const r = item.result
  const ccy = r?.currency ?? item.consensus?.currency ?? null
  return (
    <article className={`ec-row${inPool ? ' is-pool' : ''}`} aria-label={`${item.name} 已公布`}>
      <div className="ec-row__name">
        <CompanyName item={item} />
        <small>{item.code} · {item.date}{item.period ? ` · ${item.period}` : ''}</small>
      </div>
      <div className="ec-row__nums">
        {r ? (
          <>
            <span>EPS {fmtEps(r.epsActual, ccy)} <span className="ec-muted">vs {fmtEps(r.epsEstimate, ccy)}</span></span>
            {item.market !== 'cn' && <SurpriseBadge item={item} pct={r.surprisePct} />}
            <AmountLine label="营收" amount={r.revenueActual} yoy={r.revenueYoY} currency={ccy} />
            {r.netProfitYoY != null && <span className="ec-muted">净利同比 {fmtPct(r.netProfitYoY)}</span>}
            <small className="ec-muted">{data.sources[r.source]?.label ?? r.source}，{r.asOf}</small>
          </>
        ) : <span className="ec-muted">结果缺失（来源尚未更新）</span>}
      </div>
      <div className="ec-row__tags">{inPool && <span className="ec-tag is-pool">候选池</span>}<LibraryBadge item={item} /></div>
    </article>
  )
}

/** 金额和同比哪个有就写哪个；两个都没有，整行不显示 */
function AmountLine({ label, amount, yoy, currency }: { label: string; amount: number | null | undefined; yoy: number | null | undefined; currency: Parameters<typeof fmtAmount>[1] }): JSX.Element | null {
  if (amount == null && yoy == null) return null
  return <span>{label}{amount != null && ` ${fmtAmount(amount, currency)}`} {yoy != null && <span className="ec-muted">同比 {fmtPct(yoy)}</span>}</span>
}

const amountRange = (n: CnNotice): string => (n.lower != null || n.upper != null ? `${fmtAmount(n.lower, 'CNY')} 至 ${fmtAmount(n.upper, 'CNY')}` : '金额缺失')
const changeRange = (n: CnNotice): string => (n.changeLower != null || n.changeUpper != null ? `同比 ${fmtPct(n.changeLower)} 至 ${fmtPct(n.changeUpper)}` : '')

function CnNoticesView({ data, filters, pool }: { data: EarningsCalendar; filters: Filters; pool: Set<string> }): JSX.Element {
  const rows = data.cnNotices.filter(n => matches(n, filters, pool))
  const next = data.seasons.cn?.next
  return (
    <section aria-labelledby="ec-cn-title">
      <h2 id="ec-cn-title" className="ec-h2">A 股业绩预告 / 快报（最近 45 天）</h2>
      <p className="ec-muted">公司自己发布的预告区间与快报数字（东方财富数据中心整理）。{next && `下一个定期报告窗口：${next.label}（${next.start} 至 ${next.end}）。`}</p>
      {rows.length === 0 ? <div className="ec-empty" role="note"><p>最近 45 天公司库里的 A 股没有业绩预告或快报，或都被筛选条件排除了。</p></div> : (
        <div className="ec-reported">
          {rows.map(n => (
            <article key={`${n.code}:${n.kind}:${n.reportDate}`} className={`ec-row${pool.has(venueKey(n.market, n.code)) ? ' is-pool' : ''}`} aria-label={`${n.name} ${n.kind === 'forecast' ? '业绩预告' : '业绩快报'}`}>
              <div className="ec-row__name">
                <Link to={companyHref(n)}>{n.name}</Link>
                <small>{n.code} · 公告 {n.noticeDate} · {n.period ?? '报告期缺失'}</small>
              </div>
              <div className="ec-row__nums">
                {n.kind === 'forecast' ? (
                  <>
                    <span><span className="ec-tag">业绩预告{n.type ? ` · ${n.type}` : ''}</span> {n.metric ?? '指标缺失'}</span>
                    <span>{amountRange(n)} <span className="ec-muted">{changeRange(n)}</span></span>
                  </>
                ) : (
                  <>
                    <span><span className="ec-tag">业绩快报</span> EPS {fmtEps(n.eps, 'CNY')}</span>
                    <AmountLine label="营收" amount={n.revenue} yoy={n.revenueYoY} currency="CNY" />
                    <AmountLine label="归母净利" amount={n.netProfit} yoy={n.netProfitYoY} currency="CNY" />
                  </>
                )}
                <small className="ec-muted">{data.sources[n.source]?.label ?? n.source}</small>
              </div>
              <div className="ec-row__tags"><RatingBadge rating={n.research?.rating} /></div>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}

function SourceList({ data }: { data: EarningsCalendar }): JSX.Element {
  const failed = Object.values(data.sources).filter(s => s.ok === false).length
  return (
    <section className="ec-sources" aria-labelledby="ec-sources-title">
      <details className="ec-fold">
      <summary><h2 id="ec-sources-title" className="ec-h2">数据来源</h2><span className="ec-muted">{failed ? `${failed} 个本次没取到` : '本次都正常'}</span></summary>
      <ul>
        {Object.entries(data.sources).map(([id, s]) => (
          <li key={id}>
            <a href={s.url} target="_blank" rel="noreferrer">{s.label}</a>
            <span className={`ec-status is-${s.ok === true ? 'ok' : s.ok === false ? 'error' : 'idle'}`}>{s.ok === true ? '本次正常' : s.ok === false ? '本次失败' : '本次未运行'}</span>
            <span className="ec-muted">最近成功 {s.fetchedAt?.slice(0, 10) ?? '无'}{s.ok === false && s.error && `；${s.error}`}</span>
          </li>
        ))}
      </ul>
      <p className="ec-muted">
        美股、港股的日期与一致预期来自 Yahoo Finance（经 yfinance 采集，Zacks / LSEG 等汇总口径，仅供个人研究）；港股官方会议日来自港交所披露易；A 股来自交易所预约披露表与公司公告（东方财富数据中心整理）。
        「这次要验证什么」、评级、林奇分类与三情景取自本站公司研究页，是研究假设，不是预测。观察，不是买卖指令。
      </p>
      </details>
    </section>
  )
}

export default function Earnings({ now }: { now?: Date } = {}): JSX.Element {
  const load = useEarningsCalendar()
  const cand = useCandidates(true)
  const pool = useMemo(() => candidateKeys(cand.items), [cand.items])
  // 市场与「只看候选池」写进网址（?venue=&mine=1）便于分享；默认值不写。评级与搜索仍是页面内状态。
  const [venue, setVenue] = useUrlTab<VenueFilter>('venue', VENUE_FILTERS, DEFAULT_FILTERS.venue)
  const [mine, setMine] = useUrlTab<'0' | '1'>('mine', ['0', '1'], '0')
  const [local, setLocal] = useState({ onlyRated: DEFAULT_FILTERS.onlyRated, onlyLibrary: !!DEFAULT_FILTERS.onlyLibrary, query: DEFAULT_FILTERS.query })
  const filters = useMemo<Filters>(() => ({ ...local, venue, onlyCandidates: mine === '1' }), [local, venue, mine])
  // 每次操作只改一项；两个网址参数各自 setSearchParams，同一事件里同时改会互相覆盖。
  const setFilters = (f: Filters): void => {
    if (f.venue !== venue) setVenue(f.venue)
    else if (f.onlyCandidates !== filters.onlyCandidates) setMine(f.onlyCandidates ? '1' : '0')
    else setLocal({ onlyRated: f.onlyRated, onlyLibrary: !!f.onlyLibrary, query: f.query })
  }
  const [picked, setPicked] = useState<View | null>(null)
  const clock = useMemo(() => now ?? new Date(), [now])
  // 周列锚点随市场筛选；已公布窗口按每条自己的交易所当地日判断，避免北京日把美股周五盘后提前切到「下周」
  const today = exchangeDay(weekAnchorVenue(venue), clock)
  const weekend = [0, 6].includes(new Date(`${today}T00:00:00Z`).getUTCDay())
  const week0 = useMemo(() => weekDays(today, 0), [today])
  const week1 = useMemo(() => weekDays(today, 1), [today])

  const data = load.state === 'ok' ? load.data : null
  // 读者没选过时：这一周已经没有待公布的、下一周有，就直接打开下一周，不用再点一次
  const upcoming = (days: string[]): boolean => !!data?.items.some(i => days.includes(i.date) && !hasReported(i))
  const view = picked ?? (!upcoming(week0) && upcoming(week1) ? 'week1' : 'week0')
  const viewDays = view === 'week1' ? week1 : week0
  // 三地当地日各算一次，周历标签 / 已公布窗 / 筛选计数共用
  const localByVenue = useMemo(() => exchangeDays(clock), [clock])
  const reported = useMemo(() => (
    data?.items.filter(i => {
      if (!hasReported(i)) return false
      const local = localByVenue[venueOf(i.market)]
      return i.date <= local && i.date >= addDays(local, -14)
    }) ?? []
  ), [data, localByVenue])
  const counts = useMemo(() => {
    // 周历筛选计数与 WeekView 同样剔除已核实披露，避免芯片数字比卡片多
    const base = data ? (
      view === 'cn' ? data.cnNotices
        : view === 'reported' ? reported
          : data.items.filter(i => viewDays.includes(i.date) && !hasReported(i))
    ) : []
    const of = (v: VenueFilter): number => base.filter(i => matches(i, { ...filters, venue: v }, pool)).length
    return { all: of('all'), us: of('us'), hk: of('hk'), cn: of('cn') }
  }, [data, view, viewDays, filters, pool, reported])

  const label = (offset: number, days: string[]): string => `${weekend ? (offset ? '再下周' : '下周') : offset ? '下周' : '本周'} ${shortDay(days[0])}–${shortDay(days[4])}`
  const failed = data ? Object.values(data.sources).filter(s => s.ok === false) : []
  const stale = data ? staleDays(data.generatedAt, clock) : null

  return (
    <Page className="earnings-page">
      <PageTitle>财报日历</PageTitle>
      {data && <EarningsPlain data={data} now={clock} reportedCount={reported.length} />}
      <section className="ec-intro">
        <details className="ec-fold">
          <summary>收录了哪些公司、数据哪天查的</summary>
          <p>未来六周谁要发财报、市场预计多少、这次该盯什么。不预测结果，也不是买卖建议。</p>
          <p>公司库里的公司，加上公司库外市值 ≥ 500 亿美元的美股（标「库外」，只有日期、一致预期与实际结果，没有站内研究）。每家列出盘前 / 盘后、日期是否已确认、一致预期、近四季超预期幅度，以及站内评级、林奇分类、三情景位置和「这次要验证什么」。</p>
          {data && <PageDataFreshness checkedAt={data.generatedAt} dataLabel="各来源最近成功" dataDates={Object.values(data.sources).map(s => s.fetchedAt)} note={`窗口 ${data.window.start} 至 ${data.window.end}`} />}
        </details>
      </section>

      {load.state === 'loading' && <p role="status" className="ec-muted">正在加载财报日历…</p>}
      {load.state === 'error' && (
        <LoadError
          reason="财报日历这份读数现在拿不到。数据由每天的定时任务生成。"
          detail={load.message}
          onRetry={load.retry}
        />
      )}

      {data && (
        <>
          {stale !== null && <Callout tone="warn" title={`数据已 ${stale} 天未更新`}>生成于 {data.generatedAt.slice(0, 10)}；日期可能已变更，以公司公告为准。</Callout>}
          {failed.length > 0 && (
            <Callout tone="warn" title="部分来源本次没有取到">
              {failed.map(s => s.label).join('、')}没更新，先用上次取到的，日期可能有变动。上次取到的日子写在页底「数据来源」。
            </Callout>
          )}

          <Segmented<View>
            label="视图"
            value={view}
            onChange={setPicked}
            items={[
              { id: 'week0', label: label(0, week0) },
              { id: 'week1', label: label(1, week1) },
              { id: 'reported', label: '近两周已公布' },
              { id: 'cn', label: 'A 股预告 / 快报' },
            ]}
          />
          <FilterBar filters={filters} setFilters={setFilters} counts={counts} />

          {(view === 'week0' || view === 'week1') && (
            <WeekView data={data} days={viewDays} filters={filters} pool={pool} title={label(view === 'week1' ? 1 : 0, viewDays).split(' ')[0]} localByVenue={localByVenue} />
          )}
          {view === 'reported' && <ReportedView data={data} reported={reported} filters={filters} pool={pool} />}
          {view === 'cn' && <CnNoticesView data={data} filters={filters} pool={pool} />}

          <SourceList data={data} />
        </>
      )}
    </Page>
  )
}
