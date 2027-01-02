import React, { useMemo, useState } from 'react'
import { comparisonGroup, comparisons, comparisonText, type ComparisonFilter as FilteredComparison } from './data/evaluation'
import { Link } from 'react-router-dom'
import { candidateReviews } from '../research-registry/candidateReviews'
import { registryLink } from './researchTriage'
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
import {
  NOT_SERIOUS,
  NOTABLE_PASSES,
  OBJ_STATUS_HINT,
  OBJ_STATUS_LABEL,
  OBJ_STATUS_ORDER,
  OBJECTIVE,
  candidatesFor,
  bestOf,
  entryObjective,
  findCandidate,
  pp,
  worst2008Text,
  type EntryObjective,
  type ObjStatus,
} from './data/objective-rescore'
import { RECHECK_AS_OF, RECHECK_LEDGER, RECHECK_NOTES, RECHECKS } from './data/rebacktest'
import '../../styles/strategy-summary.css'

/** 汇总里出现的最大研究登记号（L-xxx），页首说明用，避免写死过时的区间 */
const LEDGER_MAX = STRATEGY_SUMMARY.reduce((max, e) => {
  const m = /^L-(\d{3})/.exec(e.id)
  return m && Number(m[1]) > max ? Number(m[1]) : max
}, 0)

/** 分组顺序：能用的在前，待定其次，不通过与撤回在后 */
export const VERDICT_ORDER: Verdict[] = ['adopted', 'works', 'conditional', 'pending', 'audit', 'unreliable', 'withdrawn']
const FOLDED: Verdict[] = ['audit', 'withdrawn']
const VERDICT_HINT: Record<Verdict, string> = {
  adopted: '曾纳入研究时的规则，当前适用性需另核对。',
  works: '通过了事先写定的门槛，只做影子跟踪或可选配置，没有写进规则。',
  conditional: '有一部分成立，或只在特定情形下有用；不改规则。',
  pending: '还没有结论：等锁箱、等前推记录，或正在做。',
  audit: '不是新策略，是对现行规则的复核、显著性检验或过拟合审计。',
  unreliable: '归在「不通过」的研究可能包含不同候选的判定，具体结果和适用范围见各条目。',
  withdrawn: '撤回或预留未用，不占试验次数。',
}
const STATUS_ATTR: Record<Verdict, string> = { adopted: 'pass', works: 'pass', conditional: 'partial', audit: 'muted', pending: 'pending', unreliable: 'fail', withdrawn: 'muted' }

/** 简单视图：把细分结论归成三档，外加不是策略的「体检记录」 */
export type Tier = 'use' | 'watch' | 'skip' | 'checkup'
export const TIER_ORDER: Tier[] = ['use', 'watch', 'skip', 'checkup']
export const TIER_OF: Record<Verdict, Tier> = {
  adopted: 'use',
  works: 'watch',
  conditional: 'watch',
  pending: 'watch',
  unreliable: 'skip',
  withdrawn: 'skip',
  audit: 'checkup',
}
export const TIER_LABEL: Record<Tier, string> = { use: '能用', watch: '观察', skip: '不用', checkup: '体检记录' }
const TIER_HINT: Record<Tier, string> = {
  use: '曾纳入规则。实际使用前需核对现行说明和数据状态。',
  watch: '有希望，但证据还不够；可以关注，先别据此加仓或改规则。',
  skip: '没过事先定好的门槛，或已撤回；不要照着做。',
  checkup: '不是策略，是给研究本身做的检查。',
}
const TIER_ATTR: Record<Tier, string> = { use: 'pass', watch: 'pending', skip: 'fail', checkup: 'muted' }
const TIER_FOLDED: Tier[] = ['skip', 'checkup']

type View = 'simple' | 'detail'
const VIEW_KEY = 'strategy-summary:view'
const EXPLAIN_KEY = 'strategy-summary:explain'

function readStore(key: string): string | null {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

function writeStore(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value)
  } catch {
    /* 隐私模式等情况下存不了，忽略 */
  }
}

const ENTRY_BY_ID = new Map(STRATEGY_SUMMARY.map(e => [e.id, e]))

/** 按新目标复算（L-142）：每条汇总对应的候选里最好的一个；没有可打分候选的为 null */
const OBJ_BY_ID = new Map<string, EntryObjective | null>(STRATEGY_SUMMARY.map(e => [e.id, entryObjective(e.id)]))
const OBJ_ATTR: Record<ObjStatus, string> = { pass: 'pass', guard: 'partial', fail: 'fail' }
type ObjFilter = ObjStatus | 'none' | 'all'
const objOf = (e: StrategyEntry): ObjStatus | 'none' => OBJ_BY_ID.get(e.id)?.best.status ?? 'none'

type ComparisonFilter = 'all' | FilteredComparison

function matchingCandidate(id: string, filter: ComparisonFilter) {
  if (filter === 'all') return OBJ_BY_ID.get(id)?.best
  return bestOf(candidatesFor(id).filter(c => comparisonGroup(c) === filter))
}

function ObjectiveMark({ o, filter }: { o: EntryObjective; filter: ComparisonFilter }): JSX.Element {
  const c = matchingCandidate(o.best.study, filter) ?? o.best
  const several = o.total > 1
  return (
    <div className="sm-obj" data-obj={c.status} data-testid="sm-obj">
      <span className="sm-obj__label">按新目标</span>
      <span className="sm-pill" data-s={OBJ_ATTR[c.status]}>{OBJ_STATUS_LABEL[c.status]}</span>
      <div>
        {several ? `${filter === 'all' ? '最好的' : '符合筛选的'} ${c.key}：` : ''}对{c.hold.label} Δ年化 {pp(c.dR)}、Δ回撤 {pp(c.dD)} 个百分点（{c.window[0]} 至 {c.window[1]}）；{worst2008Text(c)}
        {several ? `；共 ${o.total} 个写法，${o.passCount} 个过线` : ''}。
        <br />增量价值 · {comparisonText(c)}。
        {c.controlNote && <span> {c.controlNote}</span>}
        {several && <details className="lab-candidates">
          <summary>逐个比较 {o.total} 个写法</summary>
          {candidatesFor(c.study).map(x => (
            <span key={x.key}>{x.key} · 对{x.hold.label}{OBJ_STATUS_LABEL[x.retestStatus ?? x.status]}（年化 {pp(x.dR)}、回撤 {pp(x.dD)}） · {comparisonText(x)}
              {x.retestStatus && `。保留标签「${OBJ_STATUS_LABEL[x.status]}」`}
              {x.controlNote && x.key !== c.key && `。${x.controlNote}`}
            </span>
          ))}
        </details>}
      </div>
    </div>
  )
}

function hrefOf(e: StrategyEntry): string | null {
  if (!e.link) return null
  return `${e.link.path}${e.link.search ?? ''}${e.link.hash ? `#${e.link.hash}` : ''}`
}

function matches(e: StrategyEntry, q: string): boolean {
  if (!q) return true
  const text = `${e.id} ${e.title} ${e.why} ${e.when} ${e.next ?? ''} ${e.family} ${MARKET_LABEL[e.market]}`.toLowerCase()
  return q.toLowerCase().split(/\s+/).filter(Boolean).every(w => text.includes(w))
}

function EntryRow({ e, simple = false, filter }: { e: StrategyEntry; simple?: boolean; filter: ComparisonFilter }): JSX.Element {
  const href = hrefOf(e)
  return (
    <li className="sm-entry" data-verdict={e.verdict} id={`sm-${e.id}`} tabIndex={-1}>
      <div className="sm-entry__head">
        <span className="sm-entry__id">{e.id}</span>
        {simple ? <span className="sm-pill" data-s={STATUS_ATTR[e.verdict]}>{VERDICT_LABEL[e.verdict]}</span> : null}
        {simple && e.verdictText === VERDICT_LABEL[e.verdict] ? null : (
          <span className={simple ? 'sm-entry__vt' : 'sm-pill'} data-s={simple ? undefined : STATUS_ATTR[e.verdict]}>{e.verdictText}</span>
        )}
        <span className="sm-tag">{MARKET_LABEL[e.market]}</span>
        <span className="sm-tag">{e.family}</span>
        <span className="sm-entry__date">{e.date}</span>
      </div>
      {OBJ_BY_ID.get(e.id) ? <ObjectiveMark filter={filter} o={OBJ_BY_ID.get(e.id)!} /> : null}
      <h4 className="sm-entry__title">
        {href ? <Link to={href}>{e.title}</Link> : e.title}
      </h4>
      <dl className="sm-entry__body">
        {e.when && e.when !== '—' ? <div><dt>{e.verdict === 'pending' ? '何时有结论' : '什么时候可行'}</dt><dd>{e.when}</dd></div> : null}
        <div><dt>{RECHECK_NOTES[e.id] ? '原检验理由' : '理由'}</dt><dd>{e.why}</dd></div>
        {candidateReviews[e.id] ? (
          <div><dt>登记复核</dt><dd><Link to={registryLink(e.id)}>核对原判与适用范围</Link></dd></div>
        ) : null}
        {RECHECK_NOTES[e.id] ? <div data-testid="sm-recheck"><dt>更正</dt><dd>{RECHECK_AS_OF}：{RECHECK_NOTES[e.id]}</dd></div> : null}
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

const candLine = (study: string, key: string): string => {
  const c = findCandidate(study, key)
  return `${study} ${key}：Δ年化 ${pp(c.dR)}、Δ回撤 ${pp(c.dD)}，${worst2008Text(c)}`
}

function ObjectiveBlock(): JSX.Element {
  const n = OBJECTIVE.counts
  const v22 = findCandidate('L-007', 'v22')
  return (
    <section className="sm-objective" aria-labelledby="sm-objective-title" data-testid="sm-objective">
      <h3 id="sm-objective-title" className="sm-objective__title">按新目标看：哪些过线（{OBJECTIVE.asOf} 复算、{RECHECK_AS_OF} 更正，不改原结论）</h3>
      <p>
        新目标：和一直满仓持有基准比（美股是标普 500，A 股、港股是本地指数，单项研究用它替代的指数），<strong>年化多出的百分点要大于最大回撤加深的百分点</strong>（回撤变浅记负数），并且年化最多比基准少 {OBJECTIVE.guardrailPp} 个百分点；不设回撤上限，但每项都要说清 2008 级别危机里最深跌多少。
      </p>
      <p data-testid="sm-objective-counts">
        各研究里能和一直持有比的候选共 {n.scorable} 个：<strong>{n.pass} 个过线</strong>（{n.passMoreAndShallower} 个年化更高且回撤更浅，{n.passSlightlyLessButShallower} 个年化少不到 1 个百分点但回撤浅得多，{n.passDeeperButMore} 个回撤略深但年化多得更多）；
        {n.guard} 个被护栏挡（回撤浅，但年化少了 1 个百分点以上）；{n.fail} 个不过线。另有 {n.unscorable} 个没法这样比（事件研究、审计、只报夏普的）。
      </p>
      <p data-testid="sm-comparison-counts">
        按保留标签统计，在 {n.pass} 个过线写法中，{comparisons.both} 个也通过第二对照，{comparisons.holdOnly} 个未通过第二对照，{comparisons.unknown} 个缺少第二对照。
        池内等权、同仓位和市场对照用于分辨收益来源。替换现行规则还需直接比较该规则，并核对独立证据和执行成本。
        L-117 C2 的重测对固定组合字面过线，对同仓位未过线，按 L-157 仍归入不过线。
      </p>
      <p className="sm-objective__sub">过线项中的研究线索（数字对持有基准）</p>
      <ul className="sm-notes" data-testid="sm-objective-notable">
        {NOTABLE_PASSES.map(x => <li key={x.study}><span><strong>{candLine(x.study, x.key)}。</strong>{x.note}</span><Refs ids={[x.study]} /></li>)}
      </ul>
      <p className="sm-objective__sub">字面过线、但不要当真：</p>
      <ul className="sm-notes" data-testid="sm-objective-skip">
        {NOT_SERIOUS.map(x => <li key={x.study}><span><strong>{candLine(x.study, x.key)}。</strong>{x.note}</span><Refs ids={[x.study]} /></li>)}
      </ul>
      <p className="sm-objective__sub">{RECHECK_AS_OF} 从头重测后更正的读数（{RECHECK_LEDGER}）；没列出的仍是原研究的口径，其中一部分只看月末回撤：</p>
      <ul className="sm-notes" data-testid="sm-objective-recheck">
        {RECHECKS.map(r => {
          const c = findCandidate(r.study, r.key)
          return (
            <li key={`${r.study}/${r.key}`}>
              <span>
                <strong>{r.study} {r.key}：</strong>Δ年化 {pp(c.before!.dR)} → {pp(c.dR)}，Δ回撤 {pp(c.before!.dD)} → {pp(c.dD)}
                {c.before!.status === c.status ? '' : `，${OBJ_STATUS_LABEL[c.before!.status]} → ${OBJ_STATUS_LABEL[c.status]}`}。{r.why}。
              </span>
              <Refs ids={[r.study]} />
            </li>
          )
        })}
      </ul>
      <p className="sm-objective__note" data-testid="sm-objective-v22">
        现行宏观攻守 v2.2 在次月第 3 个交易日收盘成交，扣单边 0.10% 成本。按日净值对标普 Δ年化 {pp(v22.dR)}、Δ回撤 {pp(v22.dD)}，年化护栏只剩约 0.10 个百分点余量。
        这一节只是拿已经看过的数据对新目标做描述：原来的结论一条不改；新过线的写法要用，必须另写预注册、用前推或锁箱里没见过的数据检验。
      </p>
    </section>
  )
}

function Explainer(): JSX.Element {
  const [open, setOpen] = useState(() => readStore(EXPLAIN_KEY) !== 'closed')
  return (
    <details
      className="sm-explain"
      open={open}
      onToggle={ev => {
        const next = ev.currentTarget.open
        setOpen(next)
        writeStore(EXPLAIN_KEY, next ? 'open' : 'closed')
      }}
      data-testid="sm-explain"
    >
      <summary className="sm-explain__summary">这些结论是什么意思</summary>
      <div className="sm-explain__body">
        <dl className="sm-explain__tiers">
          <div>
            <dt><span className="sm-pill" data-s={TIER_ATTR.use}>能用</span></dt>
            <dd>已经写进我们正在执行的规则。照着综合策略和说明书做就行。</dd>
          </div>
          <div>
            <dt><span className="sm-pill" data-s={TIER_ATTR.watch}>观察</span></dt>
            <dd>有希望，但证据还不够。可以关注、小额跟踪，先别据此加仓或改规则。条目上写着它卡在哪一步：通过检验、有条件可行，或待定。</dd>
          </div>
          <div>
            <dt><span className="sm-pill" data-s={TIER_ATTR.skip}>不用</span></dt>
            <dd>没过事先定好的门槛，或者已经撤回。不要照着做。留着它，是为了记住哪些路走不通，别再绕回去。</dd>
          </div>
          <div>
            <dt><span className="sm-pill" data-s={TIER_ATTR.checkup}>体检记录</span></dt>
            <dd>不是策略，是给研究本身做的检查，见下文。</dd>
          </div>
        </dl>

        <p>可靠度复核：把全部约 1000 次试验当作一次多重检验，按折减后夏普（DSR，0–1，越接近 1 越不像碰运气）、是否集中在一两段危机、近期是否失效综合评定；不改原结论。</p>

        <h4 className="sm-explain__title">为什么「待定」「前推中」要等好几年</h4>
        <ul className="sm-explain__list">
          <li>定规则时用过的历史，不能再拿来证明这条规则。就像不能用做过的原题给自己判分，只有规则定下之后才出现的新数据才算数。</li>
          <li>新数据只能按日历一天天长出来。按月调仓的规则，一年只多 12 个数据点，太少，看不出真假。</li>
          <li>防守类规则要遇到熊市才看得出用处。过去 53 年里，跌 20% 以上的熊市只有 6 次，大约 9 年才一次。</li>
          <li>所以边走边记录的主要用处，是及早发现规则失灵、核对实际能不能照着执行，而不是很快证明它更好。</li>
        </ul>

        <h4 className="sm-explain__title">为什么「体检记录」不是策略</h4>
        <ul className="sm-explain__list">
          <li>它不告诉你买什么、卖什么，而是检查研究本身：数据有没有算错，好结果是不是挑出来的，最近还管不管用。</li>
          <li>
            体检结果会改变我们对某条策略的信任程度。比如：发现基金价格的复权算歪了<Refs ids={['L-095']} />；
            发现现行规则的优势可能部分来自挑选<Refs ids={['L-028']} />；发现几条规则近几年失效了<Refs ids={['L-094']} />。
          </li>
        </ul>
      </div>
    </details>
  )
}

export default function StrategySummary(): JSX.Element {
  const [view, setViewState] = useState<View>(() => (readStore(VIEW_KEY) === 'detail' ? 'detail' : 'simple'))
  const [tier, setTier] = useState<Tier | 'all'>('all')
  const [verdict, setVerdict] = useState<Verdict | 'all'>('all')
  const [market, setMarket] = useState<Market | 'all'>('all')
  const [comparison, setComparison] = useState<ComparisonFilter>('all')
  const [obj, setObj] = useState<ObjFilter>('all')
  const [query, setQuery] = useState('')

  const counts = useMemo(() => {
    const c = Object.fromEntries(VERDICT_ORDER.map(v => [v, 0])) as Record<Verdict, number>
    for (const e of STRATEGY_SUMMARY) c[e.verdict] += 1
    return c
  }, [])
  const tierCounts = useMemo(() => {
    const c = Object.fromEntries(TIER_ORDER.map(t => [t, 0])) as Record<Tier, number>
    for (const e of STRATEGY_SUMMARY) c[TIER_OF[e.verdict]] += 1
    return c
  }, [])
  const markets = useMemo(() => [...new Set(STRATEGY_SUMMARY.map(e => e.market))], [])
  const objCounts = useMemo(() => {
    const c: Record<ObjStatus | 'none', number> = { pass: 0, guard: 0, fail: 0, none: 0 }
    for (const e of STRATEGY_SUMMARY) c[objOf(e)] += 1
    return c
  }, [])

  const simple = view === 'simple'
  const setView = (v: View): void => {
    setViewState(v)
    writeStore(VIEW_KEY, v)
  }
  const filtered = STRATEGY_SUMMARY.filter(e =>
    (simple ? tier === 'all' || TIER_OF[e.verdict] === tier : verdict === 'all' || e.verdict === verdict)
    && (comparison === 'all' || matchingCandidate(e.id, comparison))
    && (market === 'all' || e.market === market) && (obj === 'all' || objOf(e) === obj) && matches(e, query.trim()))
  const filtering = comparison !== 'all' || (simple ? tier !== 'all' : verdict !== 'all') || market !== 'all' || obj !== 'all' || query.trim() !== ''
  const byVerdictOrder = (a: StrategyEntry, b: StrategyEntry): number => VERDICT_ORDER.indexOf(a.verdict) - VERDICT_ORDER.indexOf(b.verdict)

  return (
    <div id="lab-summary" className="sm" data-testid="strategy-summary">
      <section className="lab-overview" aria-labelledby="sm-title">
        <h2 id="sm-title" className="lab-overview__title">我们研究过的全部策略</h2>
        <p className="lab-overview__hint">
          共 {STRATEGY_SUMMARY.length} 项（研究登记簿 L-001～L-{String(LEDGER_MAX).padStart(3, '0')}、因子实验室 15 轮与写进说明书的规则），按能不能用分组：每项写明什么时候可行、理由和下一步。
          只是索引，结论以各自的研究页为准；按新目标复算的结果标在各条目上（多个写法的只显示最好的一个），不改原结论。更新到 {SUMMARY_AS_OF}。
        </p>

        <ObjectiveBlock />

        <Explainer />

        <div className="sm-filters" role="group" aria-label="筛选">
          <div className="sm-view" role="group" aria-label="视图">
            <button type="button" className="sm-view__btn" aria-pressed={simple} onClick={() => setView('simple')} data-testid="sm-view-simple">简单视图</button>
            <button type="button" className="sm-view__btn" aria-pressed={!simple} onClick={() => setView('detail')} data-testid="sm-view-detail">按原结论细分</button>
          </div>
          {simple ? (
            <div className="lab-chips" role="group" aria-label="按档位">
              <button type="button" className="lab-chip" aria-pressed={tier === 'all'} onClick={() => setTier('all')}>
                全部 <span className="lab-chip__count">{STRATEGY_SUMMARY.length}</span>
              </button>
              {TIER_ORDER.map(t => (
                <button
                  key={t}
                  type="button"
                  className={t === 'checkup' ? 'lab-chip sm-chip--aside' : 'lab-chip'}
                  aria-pressed={tier === t}
                  onClick={() => setTier(t)}
                  data-testid={`sm-tier-${t}`}
                >
                  {TIER_LABEL[t]} <span className="lab-chip__count">{tierCounts[t]}</span>
                </button>
              ))}
            </div>
          ) : (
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
          )}
          <div className="lab-chips" role="group" aria-label="按新目标" data-testid="sm-obj-filter">
            <span className="sm-chips__label">按新目标</span>
            <button type="button" className="lab-chip" aria-pressed={obj === 'all'} onClick={() => { setComparison('all'); setObj('all') }} data-testid="sm-obj-all">不限</button>
            {OBJ_STATUS_ORDER.map(s => (
              <button key={s} type="button" className="lab-chip" aria-pressed={obj === s} onClick={() => { setComparison('all'); setObj(s) }} title={OBJ_STATUS_HINT[s]} data-testid={`sm-obj-${s}`}>
                {OBJ_STATUS_LABEL[s]} <span className="lab-chip__count">{objCounts[s]}</span>
              </button>
            ))}
            <button type="button" className="lab-chip sm-chip--aside" aria-pressed={obj === 'none'} onClick={() => { setComparison('all'); setObj('none') }} data-testid="sm-obj-none">
              没法打分 <span className="lab-chip__count">{objCounts.none}</span>
            </button>
          </div>
          <div className="sm-filters__row">
            <label className="sm-select">
              <span>市场</span>
              <select value={market} onChange={e => setMarket(e.target.value as Market | 'all')} data-testid="sm-market">
                <option value="all">全部</option>
                {markets.map(m => <option key={m} value={m}>{MARKET_LABEL[m]}</option>)}
              </select>
            </label>
            <label className="sm-select">
              <span>增量价值</span>
              <select value={comparison} data-testid="sm-comparison" onChange={e => {
                const next = e.target.value as ComparisonFilter
                setComparison(next)
                setObj(next === 'all' ? 'all' : 'pass')
              }}>
                <option value="all">全部写法</option>
                <option value="both">持有和第二对照都过线</option>
                <option value="holdOnly">仅对持有过线</option>
                <option value="unknown">对持有过线，缺第二对照</option>
              </select>
            </label>
            <label className="sm-search">
              <span className="visually-hidden">搜索</span>
              <input type="search" placeholder="搜索：如 杠杆、红利、L-037" value={query} onChange={e => setQuery(e.target.value)} data-testid="sm-search" />
            </label>
            {filtering ? <span className="sm-filters__count" data-testid="sm-count">{filtered.length} 项</span> : null}
          </div>
        </div>

        {simple ? TIER_ORDER.map(t => {
          const list = filtered.filter(e => TIER_OF[e.verdict] === t).sort(byVerdictOrder)
          if (!list.length) return null
          const body = <ol className="sm-list">{list.map(e => <EntryRow filter={comparison} key={e.id} e={e} simple />)}</ol>
          const head = (
            <>
              <span className="sm-pill" data-s={TIER_ATTR[t]}>{TIER_LABEL[t]}</span>
              {list.length} 项
            </>
          )
          if (TIER_FOLDED.includes(t) && !filtering) {
            return (
              <details key={t} className="lab-fails sm-group" data-testid={`sm-tiergroup-${t}`}>
                <summary className="lab-fails__summary">{head}<span className="lab-fails__hint">{TIER_HINT[t]}</span></summary>
                <div className="lab-fails__body">{body}</div>
              </details>
            )
          }
          return (
            <section key={t} className="sm-group" aria-label={TIER_LABEL[t]} data-testid={`sm-tiergroup-${t}`}>
              <h3 className="sm-group__title">{head}</h3>
              <p className="sm-group__hint">{TIER_HINT[t]}</p>
              {body}
            </section>
          )
        }) : VERDICT_ORDER.map(v => {
          const list = filtered.filter(e => e.verdict === v)
          if (!list.length) return null
          const body = <ol className="sm-list">{list.map(e => <EntryRow filter={comparison} key={e.id} e={e} />)}</ol>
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
