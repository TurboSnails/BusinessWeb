import React, { useEffect, useMemo, useState } from 'react'
import { datasetErrorText, loadDataJson, loadDataset } from '../utils/dataJson'
import type { DatasetFreshness } from '../utils/datasetEnvelope'
import { Link, useLocation } from 'react-router-dom'
import { Page, PageDataFreshness, TableWrap } from '../components/ui'
import { PageTitle } from '../components/ui/PageTabs'
import CandidateButton from '../components/CandidateButton'
import PlainCard, { type PlainRow } from '../components/PlainCard'
import SignalReview from '../components/SignalReview'
import { NewerReview, ReviewLink, RoughNearCard } from '../features/research/ReviewNotes'
import { gapText, gateText, notCheap, useReviewedGateState, type ReviewedGate } from '../features/research/reviewedGates'
import { buildAutoDcf } from '../features/dcf/autoDcf'
import type { PrefillItem, PrefillLibrary } from '../features/dcf/autofill'
import { buildRadar, dcfHeldOut, RADAR_BOOK, RADAR_RULES, RADAR_VERSION, type Check, type Exclusion, type Lane, type RadarLynch, type RadarResult, type RadarRow, type SideGroup } from '../features/dcf/radar'
import { useCandidates } from '../features/candidates/useCandidates'
import type { CandidateMarket } from '../features/candidates/validation'
import { hasCandidate } from '../features/candidates/store'
import { useUrlTab } from '../hooks/useUrlTab'
import { fmtMoney, fmtMultiple, fmtPct } from '../utils/format'
import { hold } from '../utils/hold'
import '../styles/radar.css'

type MarketFilter = 'all' | 'cn' | 'hk' | 'us'
const MARKET_FILTERS: readonly MarketFilter[] = ['all', 'cn', 'hk', 'us']
const LANES: readonly Lane[] = ['value', 'growth']
const MARKET_NAME: Record<'cn' | 'hk' | 'us', string> = { cn: 'A股', hk: '港股', us: '美股' }
const SYMBOL: Record<string, string> = { CNY: '¥', HKD: 'HK$', USD: '$' }
const money = (v: number, ccy: string) => fmtMoney(v, { symbol: SYMBOL[ccy] ?? '' })
const pct = (v: number) => fmtPct(v, { ratio: true, digits: 0, signed: true })
const book = (file: string) => `/first-book/read/${encodeURIComponent(file)}`
const companyHref = (venue: string, code: string) => `/research-notes/${venue}/${encodeURIComponent(code)}`

interface CycleReport { records?: { weekEnding: string; markets: Record<string, { legacyState: string }> }[] }
// 与估值页、市场周期页共享请求与会话缓存
const getJson = <T,>(name: string): Promise<T> => loadDataJson<T>(name)

const LANE: Record<Lane, { title: string; chapter: string; chapterLabel: string; intro: string }> = {
  value: {
    title: '价值回归', chapter: RADAR_BOOK.value, chapterLabel: '第20章',
    intro: '稳健型与缓慢增长型。先证明正常盈利还在（不是周期顶点、近三年利润没有萎缩或大幅回撤），再要求现价低于自动 DCF 的买入参考价；比自身近 5 年便宜作为历史估值带的证据加分。',
  },
  growth: {
    title: '快速增长', chapter: RADAR_BOOK.growth, chapterLabel: '第21章',
    intro: '快速增长型。近一年与两年年化利润增速都要达到快速增长门槛、近一年没有明显放缓；价格条件按书中压力算式设定：增速维持 3 年、PE 回到 15 倍时，年化仍有 10%。这是条件，不是买入按钮。',
  },
}

const SIDE_LABEL: Record<SideGroup, string> = { cyclical: '周期型', turnaround: '困境反转型', asset: '资产型', nodata: '未分类或数据不足' }

function CheckChip({ c }: { c: Check }): JSX.Element {
  const cls = c.pass === true ? (c.points < 0 ? ' is-neg' : ' is-on') : c.pass === null ? ' is-na' : c.points < 0 ? ' is-neg' : ''
  const mark = c.pass === true ? '✓' : c.pass === false ? '✗' : '?'
  const pts = c.points ? `（${c.points > 0 ? '+' : ''}${c.points}）` : ''
  return <span className={`radar-signal${cls}`} title={c.detail}>{mark} {c.label}{pts}</span>
}

function Checks({ r }: { r: RadarRow }): JSX.Element {
  return (
    <span className="radar-signals">
      {r.gates.map(c => <CheckChip key={c.id} c={c} />)}
      {r.checks.map(c => <CheckChip key={c.id} c={c} />)}
      {r.overlay.map(c => <CheckChip key={c.id} c={c} />)}
    </span>
  )
}

function Dates({ r }: { r: RadarRow }): JSX.Element {
  return (
    <span className="radar-dates">
      价格 {r.dates.price ?? '—'}
      {r.lane === 'growth' ? ` · PE ${r.dates.pe ?? '—'} · 增速：${r.dates.growth}` : ` · 财年 ${r.dates.fy}`}
    </span>
  )
}

function Names({ list }: { list: { item: PrefillItem }[] }): JSX.Element {
  return <span className="radar-names">{list.map(e => e.item.n).join('、')}</span>
}

/** 未进榜原因：按原因归并，原因里的具体数字（如 PE）放到名单里不再拆组 */
function ExcludedList({ list }: { list: Exclusion[] }): JSX.Element {
  const groups = new Map<string, Exclusion[]>()
  for (const e of list) {
    const k = e.reason.startsWith('价格条件未满足：PE') ? '价格条件未满足：PE 高于压力上限' : e.reason
    groups.set(k, [...(groups.get(k) ?? []), e])
  }
  return (
    <ul className="radar-reasons">
      {[...groups].sort((a, b) => b[1].length - a[1].length).map(([reason, xs]) => (
        <li key={reason}><strong>{reason}</strong>（{xs.length} 家）：<Names list={xs} /></li>
      ))}
    </ul>
  )
}

type ReviewOf = (r: RadarRow) => ReviewedGate | undefined
/** 按最新财报看过、还不便宜的：电脑粗算出来的「空间」不再用醒目颜色 */
const isPricey = (g: ReviewedGate | undefined): boolean => !!g && notCheap(g)

function LaneTable({ lane, rows, inPool, toggle, reviewOf }: { lane: Lane; rows: RadarRow[]; inPool: (r: RadarRow) => boolean; toggle: (r: RadarRow) => void; reviewOf: ReviewOf }): JSX.Element {
  return (
    <TableWrap label={`${LANE[lane].title}公司列表`} className="radar-table-wrap" stickyHeader>
      <table className={`radar-table radar-table--${lane}`}>
        <colgroup>
          <col className="radar-col-index" /><col className="radar-col-company" />
          <col className="radar-col-metric" /><col className="radar-col-metric" /><col className="radar-col-metric-wide" /><col className="radar-col-metric" /><col className="radar-col-metric-small" />
          <col /><col className="radar-col-score" /><col className="radar-col-action" />
        </colgroup>
        <thead>
          {lane === 'value' ? (
            <tr><th scope="col">#</th><th scope="col" className="radar-company">公司</th><th scope="col">现价</th><th scope="col">粗算合理价</th><th scope="col">粗算参考价</th><th scope="col">距合理价</th><th scope="col">可信度</th><th scope="col">检查（悬停看依据）</th><th scope="col">得分</th><th scope="col">候选</th></tr>
          ) : (
            <tr><th scope="col">#</th><th scope="col" className="radar-company">公司</th><th scope="col">PE</th><th scope="col">有效增速</th><th scope="col">营收增速</th><th scope="col">PE 上限</th><th scope="col">余量</th><th scope="col">检查（悬停看依据）</th><th scope="col">得分</th><th scope="col">候选</th></tr>
          )}
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.key}>
              <td>{i + 1}</td>
              <td className="radar-company">
                <Link className="radar-company-name" to={companyHref(r.venue, r.item.c)}>{r.item.n}</Link>
                <small className="radar-company-code">{r.item.c} · {MARKET_NAME[r.item.m]}</small>
                <small className="radar-company-meta">{r.lynch.t}{r.item.ind ? ` · ${r.item.ind}` : ''} · <Dates r={r} /></small>
                <NewerReview review={reviewOf(r)} after="" />
              </td>
              {lane === 'value' && r.dcf ? (
                <>
                  <td>{money(r.dcf.current, r.dcf.currency)}</td>
                  <td><Link to={`/dcf?${new URLSearchParams({ code: r.item.c, market: r.item.m, currency: r.item.ccy })}`}>{money(r.dcf.fair!, r.dcf.currency)}</Link></td>
                  <td>{money(r.dcf.buyBelow!, r.dcf.currency)}</td>
                  <td className={isPricey(reviewOf(r)) ? undefined : 'radar-mos'}>{pct(r.headroom)}</td>
                  <td><span className={`radar-cred is-${r.dcf.credibility}`}>{r.dcf.credibility === 'high' ? '高' : '中'}</span></td>
                </>
              ) : (
                <GrowthCells r={r} muted={isPricey(reviewOf(r))} />
              )}
              <td><Checks r={r} /></td>
              <td className="radar-score">{r.score}</td>
              <td className="radar-action"><CandidateButton on={inPool(r)} onClick={() => toggle(r)} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  )
}

/** 手机（≤640px）用卡片代替宽表：首屏就能看到合理价与买入参考价，页面内不再嵌套纵向滚动 */
const NARROW_QUERY = '(max-width: 640px)'
function useNarrow(): boolean {
  const query = (): boolean => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(NARROW_QUERY).matches
  const [narrow, setNarrow] = useState(query)
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const mql = window.matchMedia(NARROW_QUERY)
    const onChange = (): void => setNarrow(mql.matches)
    onChange()
    mql.addEventListener?.('change', onChange)
    return () => mql.removeEventListener?.('change', onChange)
  }, [])
  return narrow
}

function Metric({ k, title, children }: { k: string; title?: string; children: React.ReactNode }): JSX.Element {
  return <div className="radar-card__metric" title={title}><dt>{k}</dt><dd>{children}</dd></div>
}

function CardMetrics({ r, muted }: { r: RadarRow; muted: boolean }): JSX.Element {
  if (r.lane === 'value' && r.dcf && r.dcf.fair != null && r.dcf.buyBelow != null) {
    const d = r.dcf
    return (
      <dl className="radar-card__metrics">
        <Metric k="现价">{money(d.current, d.currency)}</Metric>
        <Metric k="粗算合理价"><Link to={`/dcf?${new URLSearchParams({ code: r.item.c, market: r.item.m, currency: r.item.ccy })}`}>{money(d.fair!, d.currency)}</Link></Metric>
        <Metric k="粗算参考价">{money(d.buyBelow!, d.currency)}</Metric>
        <Metric k="距参考价" title="买入参考价 ÷ 现价 − 1；正数表示现价已低于买入参考价"><span className={muted ? undefined : 'radar-mos'}>{pct(d.buyBelow! / d.current - 1)}</span></Metric>
        <Metric k="距合理价" title="合理价 ÷ 现价 − 1">{pct(r.headroom)}</Metric>
        <Metric k="可信度"><span className={`radar-cred is-${d.credibility}`}>{d.credibility === 'high' ? '高' : '中'}</span></Metric>
      </dl>
    )
  }
  const l = r.lynch
  const eg = Math.min(l.g ?? 0, l.c ?? 0)
  const ceiling = l.pe ? l.pe * (1 + r.headroom) : null
  return (
    <dl className="radar-card__metrics">
      <Metric k="现价">{money(r.item.px, r.item.ccy)}</Metric>
      <Metric k="PE">{fmtMultiple(l.pe)}</Metric>
      <Metric k="PE 上限">{fmtMultiple(ceiling)}</Metric>
      <Metric k="有效增速" title={`近一年 ${l.g}%，两年年化 ${l.c}%`}>{eg}%</Metric>
      <Metric k="营收增速">{l.rg}%</Metric>
      <Metric k="余量" title="PE 上限 ÷ 现价 PE − 1"><span className={muted ? undefined : 'radar-mos'}>{pct(r.headroom)}</span></Metric>
    </dl>
  )
}

/** 按最新财报看过、还不便宜的：只摆看过以后的便宜价。电脑粗算的「空间」正好相反，收进下面的折叠里 */
function ReviewedMetrics({ g }: { g: ReviewedGate }): JSX.Element | null {
  if (g.price === undefined || g.gap === undefined) return null
  const avoid = /^(回避|等待证据)/.test(g.rating) || g.gap <= 0
  return (
    <dl className="radar-card__metrics">
      <Metric k="现价">{money(g.price, g.currency ?? '')}</Metric>
      {!avoid && <Metric k="便宜价">{money(g.gate, g.currency ?? '')}</Metric>}
      {!avoid && <Metric k="还要再跌">{Math.max(1, Math.round(g.gap * 100))}%</Metric>}
    </dl>
  )
}

function CheckLine({ c }: { c: Check }): JSX.Element {
  const mark = c.pass === true ? '✓' : c.pass === false ? '✗' : '?'
  const pts = c.points ? `（${c.points > 0 ? '+' : ''}${c.points}）` : ''
  return <li><span className="radar-card__mark" aria-hidden="true">{mark}</span> <strong>{c.label}{pts}</strong>{c.pass === null ? '（数据不足）' : c.pass === false ? '（未通过）' : ''}：{c.detail}</li>
}

const FIRST_CARDS = 3

function LaneCards({ lane, rows, inPool, toggle, reviewOf, first }: { lane: Lane; rows: RadarRow[]; inPool: (r: RadarRow) => boolean; toggle: (r: RadarRow) => void; reviewOf: ReviewOf; first?: number }): JSX.Element {
  const [all, setAll] = useState(false)
  const shown = all || !first ? rows : rows.slice(0, first)
  return (
    <>
    <ol className="radar-cards" aria-label={`${LANE[lane].title}公司列表`}>
      {shown.map((r, i) => {
        // 关键标记：计分项与加减分里实际起作用的（通过且有分值）；必要条件在榜上一定都通过，收进「全部检查」
        const flags = [...r.checks, ...r.overlay].filter(c => c.pass === true && c.points !== 0)
        const all = [...r.gates, ...r.checks, ...r.overlay]
        const g = reviewOf(r)
        const pricey = isPricey(g)
        const chips = flags.length > 0 && <div className="radar-signals radar-card__flags">{flags.map(c => <CheckChip key={c.id} c={c} />)}</div>
        return (
          <li key={r.key} className="radar-card">
            <div className="radar-card__head">
              <h4 className="radar-card__title">
                <span className="radar-card__rank" aria-label={`第 ${i + 1} 名`}>{i + 1}</span>
                <Link className="radar-company-name" to={companyHref(r.venue, r.item.c)}>{r.item.n}</Link>
              </h4>
              <CandidateButton on={inPool(r)} onClick={() => toggle(r)} />
            </div>
            <p className="radar-card__meta">
              {r.item.c} · {MARKET_NAME[r.item.m]} · {r.lynch.t} · {LANE[lane].title}{r.item.ind ? ` · ${r.item.ind}` : ''}
              <span className="radar-card__score">得分 <b>{r.score}</b></span>
            </p>
            <NewerReview review={g} after="" />
            {pricey ? <ReviewedMetrics g={g!} /> : <><CardMetrics r={r} muted={false} />{chips}</>}
            <details className="radar-card__checks">
              <summary>{pricey ? '电脑当初为什么挑它' : '全部检查与依据'}（{all.length} 项）</summary>
              {pricey && <><CardMetrics r={r} muted />{chips}</>}
              <ul>{all.map(c => <CheckLine key={c.id} c={c} />)}</ul>
              <p className="radar-muted"><Dates r={r} /></p>
            </details>
          </li>
        )
      })}
    </ol>
    {shown.length < rows.length && <button type="button" className="tool-btn radar-more" onClick={() => setAll(true)}>再看 {rows.length - shown.length} 家</button>}
    </>
  )
}

function GrowthCells({ r, muted }: { r: RadarRow; muted: boolean }): JSX.Element {
  const l: RadarLynch = r.lynch
  const eg = Math.min(l.g ?? 0, l.c ?? 0)
  const ceiling = l.pe ? l.pe * (1 + r.headroom) : null
  return (
    <>
      <td>{fmtMultiple(l.pe)}</td>
      <td title={`近一年 ${l.g}%，两年年化 ${l.c}%`}>{eg}%</td>
      <td>{l.rg}%</td>
      <td>{fmtMultiple(ceiling)}</td>
      <td className={muted ? undefined : 'radar-mos'}>{pct(r.headroom)}</td>
    </>
  )
}

function LaneIntro({ lane }: { lane: Lane }): JSX.Element {
  return (
    <p className="radar-muted">
      {LANE[lane].intro} 依据见<Link to={book(LANE[lane].chapter)}>{LANE[lane].chapterLabel}</Link>。
      得分 = 计分项 + 护城河迹象（宽 +{RADAR_RULES.moatBonus.wide} / 窄 +{RADAR_RULES.moatBonus.narrow}）+ 财务稳健（通过 +{RADAR_RULES.healthBonus} / 未通过 {RADAR_RULES.healthPenalty}）；同分先看数据可信度，再看价格余量。
    </p>
  )
}

function SideNote({ side, watch }: { side: Exclusion[]; watch: RadarResult['cyclicalWatch'] }): JSX.Element {
  const groups = (['cyclical', 'turnaround', 'asset', 'nodata'] as SideGroup[]).map(g => [g, side.filter(e => e.group === g)] as const).filter(([, xs]) => xs.length)
  return (
    <details className="radar-side">
      <summary>不在主线的 {side.length} 家：周期型、困境反转型、资产型与未分类（不排名）</summary>
      <ul className="radar-reasons">
        {groups.map(([g, xs]) => (
          <li key={g}><strong>{SIDE_LABEL[g]} {xs.length} 家</strong>：{g === 'nodata' ? '没有林奇分类或分类所需数据不足，先分类才能决定用哪套检查。' : xs[0].reason}
            {g === 'turnaround' && <> 见<Link to={book(RADAR_BOOK.turnaround)}>第22章</Link>。</>}
          </li>
        ))}
      </ul>
      {watch.length > 0 && (
        <p className="radar-muted">
          选读观察（周期型中当前标为「盈利低位」的公司，按书中周期方法另行研究，不排名、不算雷达信号）：
          {watch.map((w, i) => <React.Fragment key={w.item.c}>{i ? '、' : ''}<Link to={companyHref(w.venue, w.item.c)}>{w.item.n}</Link></React.Fragment>)}。
        </p>
      )}
    </details>
  )
}

export default function Radar(): JSX.Element {
  const [lib, setLib] = useState<PrefillLibrary | null | 'error'>(null)
  const [lynch, setLynch] = useState<Record<string, RadarLynch> | null | 'error'>(null)
  const [cycle, setCycle] = useState<CycleReport | null | undefined>(undefined)
  const [market, setMarket] = useUrlTab<MarketFilter>('market', MARKET_FILTERS, 'all')
  const [lane, setLane] = useUrlTab<Lane>('lane', LANES, 'value')
  const { hash } = useLocation()
  const cand = useCandidates(true)
  const narrow = useNarrow()

  // 预填库与林奇分类两份数据的数据日与是否过期（统一外壳 + 交易日历）；读取失败时记下原因（文件缺失 / 结构异常）
  const [fresh, setFresh] = useState<Record<'lib' | 'lynch', { freshness: DatasetFreshness | null; error: string | null }>>({ lib: { freshness: null, error: null }, lynch: { freshness: null, error: null } })
  useEffect(() => {
    let active = true
    const note = (key: 'lib' | 'lynch', freshness: DatasetFreshness | null, error: string | null) => setFresh(prev => ({ ...prev, [key]: { freshness, error } }))
    loadDataset<PrefillLibrary>('dcf-prefill.json').then(({ data, freshness }) => {
      if (!active) return
      setLib(data?.schemaVersion === 1 ? data : 'error')
      note('lib', freshness, data?.schemaVersion === 1 ? null : '数据结构异常')
    }).catch((e: unknown) => { if (active) { setLib('error'); note('lib', null, datasetErrorText(e)) } })
    loadDataset<Record<string, RadarLynch>>('lynch.json').then(({ data, freshness }) => {
      if (!active) return
      const ok = !!data && typeof data === 'object'
      setLynch(ok ? data : 'error')
      note('lynch', freshness, ok ? null : '数据结构异常')
    }).catch((e: unknown) => { if (active) { setLynch('error'); note('lynch', null, datasetErrorText(e)) } })
    getJson<CycleReport>('market-cycle-report.json').then(b => active && setCycle(b)).catch(() => { if (active) setCycle(null) })
    return () => { active = false }
  }, [])

  const result = useMemo(() => (lib && lib !== 'error' && lynch && lynch !== 'error' ? buildRadar(lib.items, buildAutoDcf(lib), lynch) : null), [lib, lynch])
  const byMarket = <T extends { item: PrefillItem }>(xs: T[]) => xs.filter(r => market === 'all' || r.item.m === market)
  // DCF 不参与判断的公司不进正式短名单，单独一组
  const shortlist = (xs: RadarRow[]) => byMarket(xs).filter(r => !dcfHeldOut(r))
  const rows = result ? shortlist(result[lane]) : []
  const held = result ? byMarket(result[lane]).filter(dcfHeldOut) : []
  const excluded = result ? byMarket(result.excluded.filter(e => e.group === lane)) : []
  const latest = cycle?.records?.[0]
  const candMarket = (r: RadarRow): CandidateMarket => (r.item.m === 'us' && !r.item.g.includes('研究公司') ? 'ndx' : r.item.m)
  // 按证券身份判断：同一只美股无论存成 us / ndx / adr 都算已在池中（candMarket 只决定新加入时记哪个分组）
  const inPool = (r: RadarRow) => hasCandidate(cand.items, candMarket(r), r.item.c)
  const total = (m: MarketFilter) => (result ? [...result.value, ...result.growth].filter(r => !dcfHeldOut(r) && (m === 'all' || r.item.m === m)).length : 0)
  // 名单是电脑按规则筛的；其中有些公司已经按最新财报仔细看过，结论写在公司名下面
  const reviewed = useReviewedGateState()
  const reviewOf: ReviewOf = r => reviewed?.find(g => g.code === r.item.c && (['us', 'ndx', 'adr'].includes(g.market) ? 'us' : g.market) === r.item.m)
  const failed = lib === 'error' || lynch === 'error'

  const pending = !failed && (!result || reviewed === undefined || cycle === undefined)
  return (
    <Page className="radar-page">
      <PageTitle>机会雷达</PageTitle>
      <div className="hold-height" style={hold(63, 40)}><PageDataFreshness datasets={[
        { label: 'DCF 预填库价格', freshness: fresh.lib.freshness, error: fresh.lib.error },
        { label: '林奇分类 PE', freshness: fresh.lynch.freshness, error: fresh.lynch.error },
      ]} /></div>
      {pending && <p role="status" className="hold-height" style={hold(395, 285)}>正在加载预填库与分类数据…</p>}
      {!pending && result && (() => {
        const value = shortlist(result.value).length, growth = shortlist(result.growth).length
        const all = value + growth
        const seen = [...shortlist(result.value), ...shortlist(result.growth)].map(reviewOf).filter((g): g is ReviewedGate => !!g && notCheap(g))
        const pricey = seen.length
        // 每一家（最多漏三家新进名单的）都按最新财报看过、都还不便宜：直接说结论，列出离便宜价最近的三家和不要碰的
        const unseen = [...shortlist(result.value), ...shortlist(result.growth)].filter(r => !reviewOf(r)).map(r => r.item.n)
        const settled = pricey > 0 && pricey + unseen.length === all && unseen.length <= Math.min(3, all / 4)
        const avoid = seen.filter(g => /^(回避|等待证据)/.test(g.rating))
        const near = settled ? seen.filter(g => !avoid.includes(g) && g.gap !== undefined).sort((a, b) => a.gap! - b.gap!).slice(0, 3) : []
        const where = market === 'all' ? '' : `${MARKET_NAME[market]}里`
        // 大盘这一行只照抄周报里的状态
        const weak = latest ? ([['A股', 'csi300'], ['恒指', 'hsi'], ['恒生科技', 'hstech']] as const).filter(([, k]) => latest.markets[k]?.legacyState === '趋势防守').map(([n]) => n) : []
        const rows: PlainRow[] = [
          ...near.map((g): PlainRow => ({ id: g.key, label: <ReviewLink review={g}>{g.name}</ReviewLink>, word: `${gapText(g)}（${gateText(g)}）`, tone: 'mid' })),
          ...(settled && avoid.length ? [{ id: 'avoid', label: '先不碰', word: avoid.map(g => g.name).join('、'), tone: 'bad' as const }] : []),
          ...(settled && unseen.length ? [{ id: 'unseen', label: '刚进名单、还没仔细看过', word: unseen.join('、'), tone: 'mid' as const }] : []),
          { id: 'value', label: settled ? '电脑按「跌便宜了」挑的' : '好公司跌便宜了（价值回归）', word: `${value} 家`, tone: 'mid' },
          { id: 'growth', label: settled ? '电脑按「长得快」挑的' : '长得快、价不贵（快速增长）', word: `${growth} 家`, tone: 'mid' },
          ...(pricey && !settled ? [{ id: 'pricey', label: '其中按最新财报仔细看过、还不够便宜的', word: `${pricey} 家`, tone: 'bad' as const }] : []),
          ...(latest ? [{ id: 'cycle', label: `大盘（${latest.weekEnding} 周报）`, word: weak.length ? `${weak.join('、')}偏弱` : '没有提示偏弱', tone: weak.length ? 'bad' as const : 'mid' as const }] : []),
        ]
        return (
          <PlainCard testId="radar-plain" title={settled ? `${where}电脑挑出 ${all} 家，按最新财报看${unseen.length ? `过 ${pricey} 家` : '完'}，没有一家够便宜` : all ? `${where}现在有 ${all} 家公司过了检查` : `${where}现在没有公司过检查`}
            action={settled ? '先都不买，等便宜价；最接近的几家写在下面。名单里的「粗算合理价」是电脑算的，只用来挑名单；买不买，看公司名下面的新结论。' : `这是研究线索，不是买入建议。点公司名看依据，再自己决定。${weak.length ? '偏弱的市场，便宜也要分批买、留足现金。' : ''}`} rows={rows} />
        )
      })()}

      <section className="radar-intro">
        <details className="radar-method">
          <summary className="summary-plain">方法与范围</summary>
          <h2>先分类，再按类型找机会</h2>
          <p>
            按《正念投资》的选股方法：先给公司分类（<Link to={book(RADAR_BOOK.overview)}>第19章</Link>），不同类型用不同的买入检查。
            雷达只跑两条主线：<strong>价值回归</strong>（<Link to={book(RADAR_BOOK.value)}>第20章</Link>）与<strong>快速增长</strong>（<Link to={book(RADAR_BOOK.growth)}>第21章</Link>）；
            巴菲特的<Link to={book(RADAR_BOOK.moat)}>护城河</Link>与<Link to={book(RADAR_BOOK.margin)}>安全边际</Link>只作加减分。周期型、困境反转型、资产型不进主线，放在页尾说明。
          </p>
          <p className="radar-muted">
            范围是沪深300、恒指、恒生科技、纳指100及研究公司。每条检查都写明依据，缺数据就排除并写明原因，不补数。这是研究线索，不是买入建议；能力圈因人而异，书和本站都没有统一的行业清单，雷达不评，请自己判断看不看得懂。
            {lib && lib !== 'error' && ` 预填库更新于 ${lib.generatedAt.slice(0, 10)}；分类与增速来自林奇分类数据。`}
          </p>
          {cycle === undefined && <p className="radar-cycle hold-height" style={hold(119, 68)}>正在读取市场环境…</p>}
          {latest && (
            <p className="radar-cycle">
              市场环境（牛熊周期周报 {latest.weekEnding}）：A股 {latest.markets.csi300?.legacyState ?? '—'} · 恒指 {latest.markets.hsi?.legacyState ?? '—'} · 恒生科技 {latest.markets.hstech?.legacyState ?? '—'}。
              {Object.values(latest.markets).some(m => m.legacyState === '趋势防守') ? '处于趋势防守的市场，即使个股便宜也宜分批、留足现金。' : ''}
            </p>
          )}
        </details>
      </section>

      <div className="ui-cluster radar-filters" role="group" aria-label="市场">
        {MARKET_FILTERS.map(m => (
          <button key={m} type="button" className={market === m ? 'ui-chip is-active' : 'ui-chip'} aria-pressed={market === m} onClick={() => setMarket(m)}>
            {m === 'all' ? '全部' : MARKET_NAME[m]} <span className="ui-chip__count">{total(m)}</span>
          </button>
        ))}
      </div>

      {failed && <p role="alert">预填库或分类数据暂时无法加载，请稍后再试。</p>}

      {result && (
        <>
          <div className="ui-cluster radar-lanes" role="group" aria-label="主线">
            {LANES.map(l => (
              <button key={l} type="button" className={lane === l ? 'ui-chip is-active' : 'ui-chip'} aria-pressed={lane === l} onClick={() => setLane(l)}>
                {LANE[l].title} <span className="ui-chip__count">{shortlist(result[l]).length}</span>
              </button>
            ))}
          </div>

          <section className="radar-tier" aria-labelledby="radar-lane-title">
            <h3 id="radar-lane-title">{LANE[lane].title} <span className="radar-count">{rows.length} 家</span></h3>
            {narrow ? (
              <details className="radar-lane-rules">
                <summary>这条主线怎么筛、怎么计分</summary>
                <LaneIntro lane={lane} />
              </details>
            ) : <LaneIntro lane={lane} />}
            {rows.length === 0 ? <p>当前没有符合条件的公司。</p> : (narrow ? <LaneCards key={`${lane}-${market}`} first={FIRST_CARDS} lane={lane} rows={rows} inPool={inPool} reviewOf={reviewOf} toggle={r => cand.toggle(candMarket(r), r.item.c)} /> : <LaneTable lane={lane} rows={rows} inPool={inPool} reviewOf={reviewOf} toggle={r => cand.toggle(candMarket(r), r.item.c)} />)}
            {held.length > 0 && (
              <details className="radar-side">
                <summary>这个估值可能算高了，先不当便宜（{held.length} 家）</summary>
                <p className="radar-muted">自动算出的合理价比现价高出一倍以上，多半是算偏了，所以不放进上面的名单。</p>
                {narrow ? <LaneCards lane={lane} rows={held} inPool={inPool} reviewOf={reviewOf} toggle={r => cand.toggle(candMarket(r), r.item.c)} /> : <LaneTable lane={lane} rows={held} inPool={inPool} reviewOf={reviewOf} toggle={r => cand.toggle(candMarket(r), r.item.c)} />}
              </details>
            )}
            {excluded.length > 0 && (
              <details className="radar-side">
                <summary>属于这条主线、但没通过必要条件的 {excluded.length} 家及原因</summary>
                <ExcludedList list={excluded} />
              </details>
            )}
          </section>

          <SideNote side={byMarket(result.side)} watch={byMarket(result.cyclicalWatch)} />
          <RoughNearCard market={market} />
        </>
      )}

      <details className="radar-side">
        <summary>和旧版雷达有什么不同（规则第 {RADAR_VERSION} 版，2026-11）</summary>
        <p className="radar-muted">
          旧版只看“现价低于 DCF 买入参考价”，再按比自身历史、比同行便宜加分。2026-11-14 的实际结果里，88 家命中中周期型 22 家、快速增长型只有 4 家，排在最前的两家都是周期股：
          用景气年份的现金流外推，正是书中中国石油案例（<Link to={book(RADAR_BOOK.value)}>20.8</Link>）说的周期顶点陷阱；而再投资期自由现金流低的成长公司又被整体筛掉。
          新版先分类：周期型与困境反转型移出主线；价值回归加了正常盈利检查，DCF 只在这条线上用；快速增长另设增速持续、增长桥接与 PE 压力条件。
          “比同行便宜”不再计分（书中没有用同行自由现金流收益率作为买入依据）。信号台账从第 2 版起记下规则版本，复盘不把两版混在一起。
        </p>
      </details>

      <details className="radar-side radar-foot">
        <summary>这些数字是怎么算的</summary>
        <p className="radar-muted">
        规则：自动 DCF 采用近 3 年平均自由现金流、营收增速（上限 15%）、CAPM 折现率与三阶段模型，买入参考价按可信度在合理价上留 20%（高）/ 30%（中）安全边际；
        “比自己过去便宜”指自由现金流收益率高于近 5 年 {RADAR_RULES.historyPct}% 以上的月份（财报按约 4 个月后公开对齐）。
        快速增长门槛与站内林奇分类一致：有效增速（近一年与两年年化取低）≥{RADAR_RULES.fastGrowth}%、营收增速 ≥{RADAR_RULES.fastRevenue}%；增速超过 {RADAR_RULES.extrapolateCap}% 按 {RADAR_RULES.extrapolateCap}% 计算价格条件，超过 {RADAR_RULES.lowBase}% 标为低基数待核。
        PE 与增速口径不一定同期：PE 为行情日期，多数增速沿用原研究、核验日期缺失，已在每行注明；增速按新财报重算过的公司在同分时排前。金融业不进快速增长线，也没有自动 DCF。
        </p>
      </details>

      <SignalReview enabled={!pending} targeted={hash.startsWith('#radar-review')} />
    </Page>
  )
}
