// 每日决策页的版面：深色块一件事、另外留意、中间内容（组合与市场）、底部入口。取舍在 dailyHero。
import { indices } from '../invest-desk/structure'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { tierReadyText } from '../combined-strategy/freshness'
import { ALERT_LABEL } from '../candidates/alerts'
import type { CandidateItem } from '../candidates/validation'
import type { TriggerLine } from '../invest-desk/decisionMonthEnd'
import { dailyHero, TASK_LABEL, triggerPosition, type DailyHero, type DailyRules, type Task } from './dailyHero'
import { useCandidateCounts } from './useCandidateCounts'

const DOT: Record<Task['tone'], string> = {
  risk: 'rf-dot rf-dot--bad', watch: 'rf-dot rf-dot--warn', ok: 'rf-dot rf-dot--good', info: 'rf-dot dr-dot--ring', unknown: 'rf-dot dr-dot--open',
}
const points = (n: number) => Math.round(n).toLocaleString('en-US')

/** 金色一段是会触发的区间（低于触发线），圆点是最新收盘 */
function TriggerChart({ line }: { line: TriggerLine }) {
  const at = triggerPosition(line)
  const x = (value: number) => (4 + value * 0.92).toFixed(1) + '%'
  const close = x(at.close), threshold = x(at.threshold)
  const closeLabel = `上次收盘 ${points(line.close)} 点，仅供对照`
  const thresholdLabel = `${points(line.threshold)} 点`
  const period = `${line.remaining} 个交易日`
  return <figure className="dr-trigger">
    <figcaption className="rf-sub">月底再判断。接下来 <span className="nowrap-unit">{period}</span>，{indices.us} 的平均收盘点数低于 <span className="nowrap-unit">{thresholdLabel}</span>，才满足这项条件。</figcaption>
    <svg width="100%" height="86" role="img"
      aria-label={`${closeLabel}。${period}平均值的门槛是 ${thresholdLabel}。`}>
      <rect className="dr-trigger__track" x="4%" y="40" width="92%" height="6" rx="3"/>
      <rect className="dr-trigger__zone" x="4%" y="40" width={(at.threshold * 0.92).toFixed(1) + '%'} height="6" rx="3"/>
      <circle className="dr-trigger__close" cx={close} cy="43" r="6" strokeWidth="2"/>
      <rect className="dr-trigger__mark" x={threshold} y="28" width="2" height="30"/>
      <text className="dr-trigger__label" x={close} y="22" textAnchor={at.close < 50 ? 'start' : 'end'}>{closeLabel}</text>
      <text className="dr-trigger__mark" x={threshold} y="78" textAnchor={at.threshold > 50 ? 'end' : 'start'}>{line.remaining} 日平均值的门槛 {thresholdLabel}</text>
    </svg>
  </figure>
}

/** 重点块底部四格：正式档位始终可见，读不到就写明 */
function cells({ loading, plan, monthEnd, awaiting }: DailyRules): [string, string][] {
  const none = loading ? '核对中…' : '—'
  const asOf = !plan ? none : !monthEnd ? '核对中…' : 'asOf' in monthEnd ? monthEnd.asOf : monthEnd.status === 'pending' ? '待首个收盘' : '待补充'
  return [
    ['正式档位', plan ? `${plan.tier} · 目标 ${plan.target}%` : loading ? '核对中…' : awaiting ? '等结果' : '待核对'],
    ['定档日', plan?.date ?? none], ['下次看', plan ? plan.review ? tierReadyText(plan.review.slice(0, 7)) : '待定' : awaiting?.ready ?? none], ['数据截至', asOf],
  ]
}

function Hero({ hero, rules }: { hero: DailyHero; rules?: DailyRules }) {
  const { state, lead, title, body, line, link, official } = hero
  const plan = rules?.plan
  // 档位与截至日期已在四格里；其余说明和比例算法写在重点块下面
  const notes = hero.notes.map(note => note.replace(/^截至 [\d-]+ 收盘。/, ''))
  const basis = plan ? `美股上限 ${rules!.cap}% × 档位比例 ${plan.share}%，` : official
  if (plan) notes.splice(-1, 0, basis!)
  // 「待核对」四格里已经写了，这里只补完整的原因
  else if (basis && !basis.startsWith('正式档位：')) notes.unshift(basis)
  return <>
    <section className="rf-hero" data-state={state} aria-label="今天最重要的事">
      <div className={line ? 'rf-hero__body dr-focus--chart' : 'rf-hero__body'}>
        <div>
          <div role="status" className="dr-focus__head">
            <h2 className="rf-hero__title">{title}</h2>
            {lead && <p className={state === 'gap' ? 'rf-sub' : 'rf-tag'}>{lead}</p>}
          </div>
          {body.map(text => <p className="rf-hero__text" key={text}>{text}</p>)}
          {hero.why.length > 0 && <details className="rf-why"><summary>为什么这么说</summary>
            {hero.why.map(text => <p className="rf-sub" key={text}>{text}</p>)}</details>}
          {link && <Link className="rf-link" to={link.to}>{link.label}<ChevronRight size={15} aria-hidden="true"/></Link>}
        </div>
        {line && <TriggerChart line={line}/>}
      </div>
      {rules && <dl className="rf-hero__cells">{cells(rules).map(([label, value]) =>
        <div className="rf-metric" key={label}><dt className="rf-sub">{label}</dt><dd><b>{state === 'checking' ? '核对中…' : value}</b></dd></div>)}</dl>}
    </section>
    {official && <p className="rf-sub dr-basis">{notes.join('')} <Link className="rf-link" to="/invest/strategy">综合策略<ChevronRight size={15} aria-hidden="true"/></Link></p>}
  </>
}

function Row({ to, title, note, details, dot, label }: { to: string; title: string; note: string; details?: string[]; dot: string; label: string }) {
  return <li><Link className="rf-row dr-item" to={to}>
    <span className="dr-state"><i className={dot} aria-hidden="true"/>{label}</span>
    <span><b>{title}</b><small className="rf-sub dr-task-note">{note}</small></span>
    <ChevronRight className="rf-chevron" size={16} aria-hidden="true"/>
  </Link>{details && <details className="dr-task-details"><summary>看持仓依据和上限</summary>
    {details.map(line => <p key={line}>{line}</p>)}</details>}</li>
}

/** 「添加关注公司」只是可选入口，不与要关注的事混在一起，也不算进件数 */
const optional = (task: Task) => task.tone === 'info' && task.to === '/candidates'
const badge = (task: Task) => optional(task)
  ? { dot: 'rf-dot', label: '可选' } : { dot: DOT[task.tone], label: TASK_LABEL[task.tone] }

function CandidateRow({ items }: { items: CandidateItem[] }) {
  const { counts, kinds, coverageGap } = useCandidateCounts(items)
  const alerts = kinds.filter(k => k !== 'review')
  return <Row to="/candidates" label="候选池" dot={DOT[alerts.length ? 'watch' : 'info']}
    title={alerts.map(k => ALERT_LABEL[k] + ' ' + counts[k]).join(' · ') || '暂未发现其他触发项'} note={coverageGap || '按本机估值和条件价核对'}/>
}

export function DailyBoard({ tasks, checking, nextReview, rules, candidates, onRetry, links, children }: {
  tasks: Task[]; checking: boolean; nextReview: string | null; rules?: DailyRules; candidates: CandidateItem[]
  /** 穿透数据读取有问题时提供 */
  onRetry?: () => void
  /** ledger：还没有收益账本，给一个可选入口 */
  links: { check: string; simulate: string; plan: string; ledger: boolean }
  children?: ReactNode
}) {
  const hero = dailyHero({ tasks, checking, nextReview, rules })
  const rows = hero.rest.length + (candidates.length ? 1 : 0)
  const count = rows - hero.rest.filter(optional).length
  return <>
    <Hero hero={hero} rules={rules}/>
    <section className="rf-section rf-panel" aria-label="今日投资事项">
      <div className="rf-panel__bar"><h2>另外留意</h2><p className="rf-sub">{count > 0 && `${count} 件 · `}模拟组合与本机记录 · 本机金额不显示</p></div>
      {rows ? <ul>
        {hero.rest.map(task => <Row key={task.title} to={task.to} title={task.title} note={task.note} details={task.details} {...badge(task)}/>)}
        {candidates.length > 0 && (!rules || (!rules.loading && rules.monthEnd)) && <CandidateRow items={candidates}/>}
      </ul> : <p className="rf-row">{checking ? '正在核对今天的事项…' : '没有其他事项。'}</p>}
      {onRetry && <button type="button" className="rf-btn dr-retry" onClick={onRetry}>重试穿透数据</button>}
    </section>
    {children}
    <nav className="dr-links" aria-label="相关工具">
      <Link className="rf-link" to={links.check}>组合智能体检</Link>
      <Link className="rf-link" to={links.simulate}>模拟调仓</Link>
      <Link className="rf-link" to={links.plan}>本机计划</Link>
      {links.ledger && <span><Link className="rf-link" to="/invest/returns">建一本收益账本</Link><small className="rf-sub">（可选，跟踪自己的账户，仅存本机）</small></span>}
    </nav>
  </>
}
