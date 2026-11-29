import React, { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  IDEAS,
  LESSONS,
  MARKET_LABEL,
  STRATEGY_SUMMARY,
  SUMMARY_AS_OF,
  VERDICT_LABEL,
  type Market,
  type StrategyEntry,
  type Verdict,
} from './data/strategy-summary'
import '../../styles/strategy-summary.css'

/** 分组顺序：能用的在前，待定其次，不通过与撤回在后（默认折叠） */
export const VERDICT_ORDER: Verdict[] = ['adopted', 'works', 'conditional', 'pending', 'audit', 'unreliable', 'withdrawn']
const FOLDED: Verdict[] = ['audit', 'unreliable', 'withdrawn']
const VERDICT_HINT: Record<Verdict, string> = {
  adopted: '已经写进现行规则，按综合策略与说明书执行。',
  works: '通过了事先写定的门槛，只做影子跟踪或可选配置，没有写进规则。',
  conditional: '有一部分成立，或只在特定情形下有用；不改规则。',
  pending: '还没有结论：等锁箱、等前推记录，或正在做。',
  audit: '不是新策略，是对现行规则的复核、显著性检验或过拟合审计。',
  unreliable: '没有明确通过事先门槛，一律归「不通过」；理由里写了是哪一关没过。',
  withdrawn: '撤回或预留未用，不占试验次数。',
}
const STATUS_ATTR: Record<Verdict, string> = { adopted: 'pass', works: 'pass', conditional: 'partial', audit: 'muted', pending: 'pending', unreliable: 'fail', withdrawn: 'muted' }

const ENTRY_BY_ID = new Map(STRATEGY_SUMMARY.map(e => [e.id, e]))

function hrefOf(e: StrategyEntry): string | null {
  if (!e.link) return null
  return `${e.link.path}${e.link.search ?? ''}${e.link.hash ? `#${e.link.hash}` : ''}`
}

function matches(e: StrategyEntry, q: string): boolean {
  if (!q) return true
  const text = `${e.id} ${e.title} ${e.why} ${e.when} ${e.next ?? ''} ${e.family} ${MARKET_LABEL[e.market]}`.toLowerCase()
  return q.toLowerCase().split(/\s+/).filter(Boolean).every(w => text.includes(w))
}

function EntryRow({ e }: { e: StrategyEntry }): JSX.Element {
  const href = hrefOf(e)
  return (
    <li className="sm-entry" data-verdict={e.verdict} id={`sm-${e.id}`} tabIndex={-1}>
      <div className="sm-entry__head">
        <span className="sm-entry__id">{e.id}</span>
        <span className="sm-pill" data-s={STATUS_ATTR[e.verdict]}>{e.verdictText}</span>
        <span className="sm-tag">{MARKET_LABEL[e.market]}</span>
        <span className="sm-tag">{e.family}</span>
        <span className="sm-entry__date">{e.date}</span>
      </div>
      <h4 className="sm-entry__title">
        {href ? <Link to={href}>{e.title}</Link> : e.title}
      </h4>
      <dl className="sm-entry__body">
        {e.when && e.when !== '—' ? <div><dt>{e.verdict === 'pending' ? '何时有结论' : '什么时候可行'}</dt><dd>{e.when}</dd></div> : null}
        <div><dt>理由</dt><dd>{e.why}</dd></div>
        {e.next ? <div><dt>下一步</dt><dd>{e.next}</dd></div> : null}
      </dl>
    </li>
  )
}

/** 跳到某一条：在折叠区里就先展开；筛选把它藏起来时不处理 */
function revealEntry(id: string): void {
  const el = document.getElementById(`sm-${id}`)
  if (!el) return
  const fold = el.closest('details')
  if (fold && !fold.open) fold.open = true
  el.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
  el.focus?.({ preventScroll: true })
}

function Refs({ ids }: { ids: string[] }): JSX.Element {
  return (
    <span className="sm-refs">
      {ids.map(id => {
        const e = ENTRY_BY_ID.get(id)
        return <a key={id} href={`#sm-${id}`} title={e?.title} onClick={ev => { ev.preventDefault(); revealEntry(id) }}>{id}</a>
      })}
    </span>
  )
}

export default function StrategySummary(): JSX.Element {
  const [verdict, setVerdict] = useState<Verdict | 'all'>('all')
  const [market, setMarket] = useState<Market | 'all'>('all')
  const [query, setQuery] = useState('')

  const counts = useMemo(() => {
    const c = Object.fromEntries(VERDICT_ORDER.map(v => [v, 0])) as Record<Verdict, number>
    for (const e of STRATEGY_SUMMARY) c[e.verdict] += 1
    return c
  }, [])
  const markets = useMemo(() => [...new Set(STRATEGY_SUMMARY.map(e => e.market))], [])

  const filtered = STRATEGY_SUMMARY.filter(e =>
    (verdict === 'all' || e.verdict === verdict) && (market === 'all' || e.market === market) && matches(e, query.trim()))
  const filtering = verdict !== 'all' || market !== 'all' || query.trim() !== ''

  return (
    <div className="sm" data-testid="strategy-summary">
      <section className="lab-overview" aria-labelledby="sm-title">
        <h2 id="sm-title" className="lab-overview__title">我们研究过的全部策略</h2>
        <p className="lab-overview__hint">
          共 {STRATEGY_SUMMARY.length} 项（研究登记簿 L-001～L-060、因子实验室 15 轮与写进说明书的规则），按能不能用分组：每项写明什么时候可行、理由和下一步。
          只是索引，结论以各自的研究页为准；按新目标（年化高于大盘且回撤更浅）读出的差别只在理由里注明，不改原结论。更新到 {SUMMARY_AS_OF}。
        </p>

        <div className="sm-filters" role="group" aria-label="筛选">
          <div className="lab-chips" role="group" aria-label="按结论">
            <button type="button" className="lab-chip" aria-pressed={verdict === 'all'} onClick={() => setVerdict('all')}>
              全部 <span className="lab-chip__count">{STRATEGY_SUMMARY.length}</span>
            </button>
            {VERDICT_ORDER.map(v => (
              <button key={v} type="button" className="lab-chip" aria-pressed={verdict === v} onClick={() => setVerdict(v)} data-testid={`sm-chip-${v}`}>
                {VERDICT_LABEL[v]} <span className="lab-chip__count">{counts[v]}</span>
              </button>
            ))}
          </div>
          <div className="sm-filters__row">
            <label className="sm-select">
              <span>市场</span>
              <select value={market} onChange={e => setMarket(e.target.value as Market | 'all')} data-testid="sm-market">
                <option value="all">全部</option>
                {markets.map(m => <option key={m} value={m}>{MARKET_LABEL[m]}</option>)}
              </select>
            </label>
            <label className="sm-search">
              <span className="visually-hidden">搜索</span>
              <input type="search" placeholder="搜索：如 杠杆、红利、L-037" value={query} onChange={e => setQuery(e.target.value)} data-testid="sm-search" />
            </label>
            {filtering ? <span className="sm-filters__count" data-testid="sm-count">{filtered.length} 项</span> : null}
          </div>
        </div>

        {VERDICT_ORDER.map(v => {
          const list = filtered.filter(e => e.verdict === v)
          if (!list.length) return null
          const body = <ol className="sm-list">{list.map(e => <EntryRow key={e.id} e={e} />)}</ol>
          const head = (
            <>
              <span className="sm-pill" data-s={STATUS_ATTR[v]}>{VERDICT_LABEL[v]}</span>
              {list.length} 项
            </>
          )
          if (FOLDED.includes(v) && !filtering) {
            return (
              <details key={v} className="lab-fails sm-group" data-testid={`sm-group-${v}`}>
                <summary className="lab-fails__summary">{head}<span className="lab-fails__hint">{VERDICT_HINT[v]}</span></summary>
                <div className="lab-fails__body">{body}</div>
              </details>
            )
          }
          return (
            <section key={v} className="sm-group" aria-label={VERDICT_LABEL[v]} data-testid={`sm-group-${v}`}>
              <h3 className="sm-group__title">{head}</h3>
              <p className="sm-group__hint">{VERDICT_HINT[v]}</p>
              {body}
            </section>
          )
        })}
        {filtered.length === 0 ? <p className="sm-empty">没有符合条件的策略。</p> : null}
      </section>

      <section className="lab-overview" aria-labelledby="sm-lessons-title">
        <h2 id="sm-lessons-title" className="lab-overview__title">做了这么多，看出的规律</h2>
        <p className="lab-overview__hint">跨研究归纳，什么样的思路常常有效、什么样的常常失败；后面的编号可点，跳到对应条目。</p>
        <ol className="sm-notes" data-testid="sm-lessons">
          {LESSONS.map(l => <li key={l.text}><span>{l.text}</span><Refs ids={l.evidence} /></li>)}
        </ol>
      </section>

      <section className="lab-overview" aria-labelledby="sm-ideas-title">
        <h2 id="sm-ideas-title" className="lab-overview__title">思路发散：还没检验的新方向</h2>
        <p className="lab-overview__hint">从已有结果组合或延伸出来的想法，都还没检验；要做的话先写预注册，最多 2 个确认候选。更多空白方向见「研究地图」页签。</p>
        <ol className="sm-notes" data-testid="sm-ideas">
          {IDEAS.map(i => <li key={i.text}><span>{i.text}</span><Refs ids={i.basis} /></li>)}
        </ol>
      </section>
    </div>
  )
}
