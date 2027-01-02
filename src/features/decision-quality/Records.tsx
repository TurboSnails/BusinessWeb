import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useReports } from './useReports'
import { ReportCheck } from './ReportCheck'
import type { Target } from './reportTypes'
import { CHECK_LABEL, writtenTargets, type Check } from './reportRules'
import { localDay } from '../../utils/date'
import { VENUE_LABEL, venueOf } from '../candidates/markets'
import { DECISION_ACTIONS, DECISION_TYPES, PRE_TRADE_CHECKS } from '../candidates/validation'
import { isDue, summarize, type Row } from './model'
import { EXECUTION, MISTAKES, VERDICTS, type Mistake, type Review, type Subject } from './types'
import { readLedger, STORAGE_KEY } from '../return-attribution/storage'
import type { Entry } from '../return-attribution/types'
import { fillsForDecision, formatLedgerFills, shouldHintUnlinked, UNLINKED_HINT } from './ledgerFills'

function readLedgerEntries(): Entry[] | null {
  try {
    const { ledger, raw } = readLedger(localStorage)
    if (ledger) return ledger.entries
    if (raw !== null) return null
    return []
  } catch {
    return null
  }
}

function LedgerFillNote({entries, subject, today}: {entries: Entry[]; subject: Subject; today: string}) {
  const fills = fillsForDecision(entries, subject)
  if (fills.length) return <p className="dq-note">{formatLedgerFills(fills)}</p>
  // 没建账本（一笔流水都没有）时不提示，免得每条判断都挂一句
  if (entries.length && shouldHintUnlinked(subject.decision.action, subject.decision.at, today, fills.length)) {
    return <p className="dq-note"><Link to="/invest/returns">{UNLINKED_HINT}</Link></p>
  }
  return null
}

export function Original({subject}: {subject: Subject}) {
  const d = subject.decision
  const s = d.snapshot
  const fields = [
    ['经营依据', d.evidence], ['估值', d.valuation], ['资金', d.funds], ['仓位', d.position],
    ['退出计划', d.exit], ['原记录结果', d.result], ['跳过冷静期', d.coolingSkip],
    ['买前检查', d.checklist && PRE_TRADE_CHECKS.filter(c => d.checklist?.includes(c.id)).map(c => c.text).join('、') || (d.checklist ? '未勾选' : '')],
    ['当时评级', s?.rating], ['当时报价', s?.price != null && [s.price, s.priceDate].filter(v => v != null).join(' · ')],
    ['当时 DCF', s?.dcfPrice != null && [s.dcfPrice, s.dcfCurrency, s.dcfDate].filter(v => v != null).join(' · ')],
  ].filter(([,v]) => v)
  return <div className="dq-original">
    <p><b>当初判断</b>{d.why}</p>
    <p><b>什么情况说明我错了</b>{d.wrong}</p>
    {fields.length > 0 && <details><summary>查看当时的依据与计划</summary>
      {fields.map(([k,v]) => <p key={String(k)}><b>{k}</b>{v}</p>)}
    </details>}
  </div>
}

function Evaluation({review:r}: {review:Review}) {
  return <div className="dq-assessed">
    <strong>{localDay(new Date(r.at))} · {VERDICTS[r.verdict]} · {EXECUTION[r.execution]}</strong>
    <p>{r.evidence}</p>
    {r.mistakes.length > 0 && <p>错误标签　{r.mistakes.map(k=>MISTAKES[k]).join('、')}</p>}
    {r.lesson && <p>下次改进　{r.lesson}</p>}
    {r.followUp && <p>约定再查　{r.followUp}</p>}
  </div>
}

const labels = { all:'全部', due:'到期', unreviewed:'未评估', archived:'已归档', active:'在池', ...VERDICTS, deviated:'偏离计划' }
type Filter = keyof typeof labels
type CheckFilter = Check['state'] | 'all'
const CHECK_FILTER_LABEL = { ...CHECK_LABEL, all:'含财报目标' } as const
const CHECK_VALUES = new Set<string>(['met','miss','waiting','retro','all'])
const ratio = (n:number,total:number) => total ? n+' / '+total : '—'
const hasTarget = (row:Row) => row.targets.length > 0 || writtenTargets(row.subject).length > 0

function readLink(params: URLSearchParams): {filter:Filter; check?:CheckFilter; mistake?:Mistake} {
  const rawCheck = params.get('check')
  const check = rawCheck && CHECK_VALUES.has(rawCheck) ? rawCheck as CheckFilter : undefined
  if (check) return { filter:'all', check }
  const rawFilter = params.get('filter')
  if (rawFilter && rawFilter !== 'all' && Object.hasOwn(labels, rawFilter)) return { filter: rawFilter as Filter }
  const mistake = params.get('mistake')
  return mistake && Object.hasOwn(MISTAKES, mistake) ? { filter:'all', mistake:mistake as Mistake } : { filter:'all' }
}

function linkDirty(params: URLSearchParams) {
  const rawCheck = params.get('check')
  const rawFilter = params.get('filter')
  if (params.has('mistake') && !readLink(params).mistake) return true
  if (rawCheck !== null && !CHECK_VALUES.has(rawCheck)) return true
  if (rawFilter !== null && (rawFilter === 'all' || !Object.hasOwn(labels, rawFilter))) return true
  if (rawCheck && CHECK_VALUES.has(rawCheck) && rawFilter !== null) return true
  return false
}

export function Records({rows,today,onEdit,onRemove,demo,onGoal,ledgerEpoch=0}:{
  rows:Row[]; today:string; demo:boolean; onGoal:(row:Row,target?:Target)=>void; onEdit:(row:Row,evidence?:string)=>void; onRemove:(row:Row)=>void; ledgerEpoch?:number
}) {
  const [params, setParams] = useSearchParams()
  const {reports,loading,problem,retry} = useReports(rows,today,demo)
  const [draft, setDraft] = useState<{filter:Filter; check?:CheckFilter}>({filter:'all'})
  const [demoTag,setDemoTag] = useState<Mistake>()
  const recordsRef = useRef<HTMLElement>(null)
  const [action,setAction] = useState('')
  const [strategy,setStrategy] = useState('')
  const [query,setQuery] = useState('')
  const [limit,setLimit] = useState(12)
  const reportRef = useRef<HTMLElement>(null)
  // 示例视图不读真实账本；别的标签页改账本或本页重新读取时再读一次
  const [ledgerEntries, setLedgerEntries] = useState<Entry[] | null>(() => demo ? null : readLedgerEntries())
  useEffect(() => {
    if (demo) { setLedgerEntries(null); return }
    const reload = () => setLedgerEntries(readLedgerEntries())
    reload()
    const changed = (e: StorageEvent) => {
      if (e.key === null || e.key === STORAGE_KEY) reload()
    }
    window.addEventListener('storage', changed)
    return () => window.removeEventListener('storage', changed)
  }, [demo, ledgerEpoch])
  const linked = readLink(params)
  const tag = demo ? demoTag : linked.mistake
  const filter = demo ? draft.filter : linked.filter
  const check = demo ? draft.check : linked.check
  const code = query.trim().toUpperCase()
  const scoped = rows.filter(({subject}) =>
    (!action || subject.decision.action === action) &&
    (!strategy || (subject.decision.type ?? 'unknown') === strategy) &&
    subject.code.toUpperCase().includes(code))
  const stats = summarize(scoped,today)
  const checks = scoped.flatMap(row=>reports.get(row.key)?.results??[])
  const visible = scoped.filter(row => {
    if (check === 'all') return hasTarget(row)
    if (check) return reports.get(row.key)?.results.some(r=>r.check.state===check)
    if (tag) return row.latest?.mistakes.includes(tag)
    if (filter === 'all') return true
    if (filter === 'due') return isDue(row,today)
    if (filter === 'unreviewed') return !row.latest
    if (filter === 'archived') return row.archived
    if (filter === 'active') return !row.archived
    if (filter === 'deviated') return row.latest?.execution === 'deviated'
    return row.latest?.verdict === filter
  })
  const filterCount = (k:Filter) => k==='all'?scoped.length:k==='archived'?scoped.filter(r=>r.archived).length:k==='active'?scoped.filter(r=>!r.archived).length:stats[k]

  useEffect(() => {
    if (demo || !linkDirty(params)) return
    const next = new URLSearchParams(params)
    const rawCheck = next.get('check')
    if (rawCheck !== null && !CHECK_VALUES.has(rawCheck)) next.delete('check')
    if (next.get('check') && CHECK_VALUES.has(next.get('check')!)) next.delete('filter')
    else {
      const rawFilter = next.get('filter')
      if (rawFilter !== null && (rawFilter === 'all' || !Object.hasOwn(labels, rawFilter))) next.delete('filter')
    }
    if (!readLink(next).mistake) next.delete('mistake')
    setParams(next, { replace: true })
  }, [params, demo, setParams])

  useEffect(() => {
    if (demo || !check) return
    reportRef.current?.scrollIntoView?.({ block: 'start' })
  }, [check, demo])

  useEffect(() => {
    if (!demo && tag) recordsRef.current?.scrollIntoView?.({block:'start'})
  }, [tag,demo])

  function syncLink(nextFilter:Filter, nextCheck?:CheckFilter, mistake?:Mistake) {
    if (demo) {
      setDemoTag(mistake)
      setDraft({ filter: nextFilter, check: nextCheck })
      return
    }
    setParams(prev => {
      const next = new URLSearchParams(prev)
      next.delete('filter')
      next.delete('check')
      next.delete('mistake')
      if (mistake) next.set('mistake', mistake)
      else if (nextCheck) next.set('check', nextCheck)
      else if (nextFilter !== 'all') next.set('filter', nextFilter)
      return next
    }, { replace: true })
  }
  function select(key:Filter, mistake?:Mistake) {
    setLimit(12)
    syncLink(key, undefined, mistake)
  }
  function selectCheck(state:CheckFilter) {
    setLimit(12)
    syncLink('all', check === state ? undefined : state)
  }
  function clear() {
    setAction('')
    setStrategy('')
    setQuery('')
    select('all')
  }

  return <>
    <section className="dq-box">
      <div className="dq-line">
        <h2>决策概览 · {scoped.length} 条</h2>
        <div className="dq-filters">
        <input type="search" placeholder="查找证券代码" aria-label="查找证券代码" value={query} maxLength={32} onChange={e=>{setQuery(e.target.value);select('all')}}/>
        <select aria-label="按投资逻辑查看" value={strategy} onChange={e=>{setStrategy(e.target.value);select('all')}}>
          <option value="">全部逻辑</option>
          {Object.entries(DECISION_TYPES).map(([k,v])=><option key={k} value={k}>{v}</option>)}
          <option value="unknown">未分类</option>
        </select>
        <select aria-label="按决策动作查看" value={action} onChange={e=>{setAction(e.target.value);select('all')}}>
          <option value="">全部动作</option>
          {Object.entries(DECISION_ACTIONS).map(([k,v])=><option key={k} value={k}>{v}</option>)}
        </select>
        </div>
      </div>
      <div className="dq-metrics">
        <div><span>到期未复查</span><strong>{stats.due}</strong><small>含约定再查的决策</small></div>
        <div><span>已评估 / 总决策</span><strong>{ratio(scoped.length-stats.unreviewed,scoped.length)}</strong><small>同一决策只计最新一次</small></div>
        <div><span>按计划执行 / 可核对</span><strong>{ratio(stats.followed,stats.followed+stats.deviated)}</strong><small>未核对执行情况 {stats.none} 条</small></div>
        <div><span>按时首评 / 已到期</span><strong>{ratio(stats.onTime,stats.firstDue)}</strong><small>按原定复查日统计</small></div>
      </div>
      {stats.buys > 0 && <p className="dq-note">买入 {stats.buys} 条中，{stats.documented} 条有检查记录，{stats.complete} 条全部勾选，{stats.skipped} 条写了跳过冷静期的理由。缺记录时无法判断是否执行。</p>}
      <div className="dq-tags">
        {(Object.keys(labels) as Filter[]).map(k=><button key={k} className="tool-btn" aria-pressed={!tag && !check && filter===k} onClick={()=>select(k)}>{labels[k]} {filterCount(k)}</button>)}
      </div>
    </section>
    <section className="dq-box" ref={reportRef}>
      <div className="dq-line"><h2>财报验证 · {checks.length} 项目标</h2>
        {!demo && <button className="tool-btn" disabled={loading} onClick={retry}>{loading?'正在核对…':'刷新财报'}</button>}</div>
      {problem && <p className="dq-due">{problem}加载失败。可用数据仍可查看，请稍后刷新。</p>}
      <p className="dq-note">按证券、财期和单位匹配实际值。目标达成与否单独统计，想得对不对、有没有照做，由你自己打分。</p>
      {!loading && checks.length>0 && <div className="dq-tags">
        {(Object.keys(CHECK_LABEL) as Check['state'][]).map(k=><button key={k} className="tool-btn" aria-pressed={check===k}
          onClick={()=>selectCheck(k)}>{CHECK_LABEL[k]} {checks.filter(c=>c.check.state===k).length}</button>)}
      </div>}
      <details><summary>如何自动核对原判断？</summary>
        <p>在候选池理由中单独写一行「2027年报营收同比≥10%」，或在「什么情况说明我错了」里写「2027年报营收同比低于10%」。两种写法对应同一目标。也支持净利润同比和净利率。其他表述可在下方手动设定目标。</p>
        <p>仅比较设定日之后披露的数据。没有披露日时，要求目标早于期末。按交易地日期判断，事后目标仅供回看。每个目标单独核对。财务历史仅提供最近完整财年和可用的最新滚动期，数据更新后可能不再保留旧期。可将本次读数带入评估，确认保存后留档。</p>
      </details>
    </section>
    <section className="dq-box">
      <h2>哪些错误反复出现？</h2>
      {!stats.patterns.length ? <p className="dq-note">评估时标记看错趋势、忽略反面证据等问题。相同标签出现在两条及以上决策中，就能在这里对照原记录。</p> :
        <><p className="dq-note">按最新评估中的标签统计不同决策，每条可选多个标签。点选标签查看原记录，每个标签附最近一次的改进办法。</p>
          {stats.patterns.map(p=><div className="dq-pattern" key={p.key}>
            <button className="tool-btn" aria-pressed={tag===p.key} onClick={()=>select('all',tag===p.key?undefined:p.key)}>
              {p.label} · {p.count} 条{p.count>1 && p.key!=='other' ? ' · 反复出现' : ''}
            </button><p>{p.code}　{p.lesson}</p>
          </div>)}</>}
    </section>
    <section className="dq-records" ref={recordsRef}>
      <div className="dq-line"><h2>{check?CHECK_FILTER_LABEL[check]:tag?MISTAKES[tag]:labels[filter]} · {visible.length} 条决策</h2>
        {(check || tag || filter!=='all' || action || strategy || query) && <button className="tool-btn" onClick={clear}>清除筛选</button>}</div>
      {!visible.length && <p className="dq-note">没有符合条件的决策。</p>}
      {visible.slice(0,limit).map(row=>{
        const {subject,latest,history,due} = row
        const d = subject.decision
        return <article className="dq-box" key={row.key}>
          <div className="dq-line">
            <h3>{subject.code} · {DECISION_ACTIONS[d.action]}{d.type && ' · '+DECISION_TYPES[d.type]}</h3>
            <span className={isDue(row,today)?'dq-due':'dq-note'}>{row.archived ? '已归档' : due ? (due<today?'已逾期':due===today?'今天到期':'待复查')+' · '+due : '已评估'}</span>
          </div>
          <p className="dq-note">{VENUE_LABEL[venueOf(subject.market)]} · {localDay(new Date(d.at))} 记录 · 原定 {d.nextCheck} 复查{row.archived ? ' · 已归档' : ''}{row.archived && !row.stored && (latest?' · 仅存评估快照':' · 仅存目标快照')}</p>
          <Original subject={subject}/>
          {ledgerEntries && <LedgerFillNote entries={ledgerEntries} subject={subject} today={today}/>}
          <ReportCheck row={row} data={reports.get(row.key)!} loading={loading} demo={demo}
            add={()=>onGoal(row)} remove={t=>onGoal(row,t)} assess={text=>onEdit(row,text)}/>
          {latest && <Evaluation review={latest}/>}
          {history.length > 1 && <details><summary>更早的评估（{history.length-1}）</summary>
            {history.slice(0,-1).reverse().map(r=><Evaluation key={r.at} review={r}/>)}</details>}
          <div className="dq-actions">
            <button className="tool-btn tool-btn--primary" onClick={()=>onEdit(row)}>{latest?'追加评估':'开始评估'}</button>
            {latest && <button className="tool-btn" onClick={()=>onRemove(row)}>删除该决策的评估</button>}
          </div>
        </article>
      })}
      {visible.length>limit && <button className="tool-btn" onClick={()=>setLimit(limit+12)}>再看 12 条</button>}
    </section>
  </>
}
