// 每日决策页的版面：深色块一件事、另外留意、中间内容（组合与市场）、底部入口。取舍在 dailyHero。
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight, ClipboardCheck } from 'lucide-react'
import { ALERT_LABEL } from '../candidates/alerts'
import type { CandidateItem } from '../candidates/validation'
import type { TriggerLine } from '../invest-desk/decisionMonthEnd'
import { dailyHero, TASK_LABEL, triggerPosition, type DailyHero, type DailyRules, type Task } from './dailyHero'
import { useCandidateCounts } from './useCandidateCounts'

const DOT: Record<Task['tone'], string> = {
  risk: 'rf-dot rf-dot--bad', watch: 'rf-dot rf-dot--warn', ok: 'rf-dot rf-dot--good', info: 'rf-dot', unknown: 'rf-dot dr-dot--open',
}
const points = (n: number) => Math.round(n).toLocaleString('en-US')

function TriggerChart({ line }: { line: TriggerLine }) {
  const at = triggerPosition(line)
  const close = at.close + '%', threshold = at.threshold + '%'
  // 圆点靠边时文字仍留在图内
  const label = Math.min(82, Math.max(18, at.close)) + '%'
  return <figure className="dr-trigger">
    <svg width="100%" height="54" role="img"
      aria-label={`最新收盘 ${points(line.close)} 点，触发线 ${points(line.threshold)} 点。触发看剩余 ${line.remaining} 个交易日的均价，不是单日收盘。`}>
      <rect className="dr-trigger__track" y="26" width="100%" height="2"/>
      <rect className="dr-trigger__close" y="26" width={close} height="2"/>
      <circle className="dr-trigger__close" cx={close} cy="27" r="5"/>
      <rect className="dr-trigger__mark" x={threshold} y="17" width="2" height="20"/>
      <text className="dr-trigger__close" x={label} y="12" textAnchor="middle">最新收盘 {points(line.close)}</text>
      <text className="dr-trigger__mark" x={threshold} y="52" textAnchor="middle">均价触发线 {points(line.threshold)}</text>
    </svg>
    <figcaption className="rf-sub">触发看剩余 {line.remaining} 个交易日的均价，不是单日收盘。</figcaption>
  </figure>
}

function Hero({ hero }: { hero: DailyHero }) {
  const { lead, title, body, line, link, official, notes } = hero
  return <section className="rf-hero dr-focus" data-state={hero.state} aria-label="今天最重要的事">
    <div role="status" className="dr-focus__head">
      <h2 className="rf-title">{title}</h2>
      {lead && <p className="rf-sub">{lead}</p>}
    </div>
    {(body.length > 0 || line) && <div className={line ? 'dr-focus__main dr-focus__main--chart' : 'dr-focus__main'}>
      <div>{body.map(text => <p key={text}>{text}</p>)}</div>
      {line && <TriggerChart line={line}/>}
    </div>}
    {link && <Link className="rf-link" to={link.to}>{link.label}<ChevronRight size={15} aria-hidden="true"/></Link>}
    {official && <div className="rf-hero__foot">
      <div className="dr-focus__official"><p className="rf-sub">{official}</p>
        <Link className="rf-link" to="/invest/strategy">综合策略<ChevronRight size={15} aria-hidden="true"/></Link></div>
      {notes.length > 0 && <p className="rf-sub">{notes.join('')}</p>}
    </div>}
  </section>
}

function Row({ to, title, note, dot, label }: { to: string; title: string; note: string; dot: string; label: string }) {
  return <li><Link className="rf-row dr-item" to={to}>
    <span><b>{title}</b><small className="rf-sub">{note}</small></span>
    <span className="rf-tag dr-tag"><i className={dot} aria-hidden="true"/>{label}</span>
    <ChevronRight className="dr-go" size={16} aria-hidden="true"/>
  </Link></li>
}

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
  return <>
    <Hero hero={hero}/>
    <section className="rf-section rf-panel" aria-label="今日投资事项">
      <div className="rf-head"><h2 className="rf-h2 dr-heading"><ClipboardCheck size={19} aria-hidden="true"/>另外留意</h2><p className="rf-sub">模拟组合与本机记录 · 本机金额不显示</p></div>
      {hero.rest.length || candidates.length ? <ul className="dr-list">
        {hero.rest.map(task => <Row key={task.title} to={task.to} title={task.title} note={task.note} dot={DOT[task.tone]} label={TASK_LABEL[task.tone]}/>)}
        {candidates.length > 0 && <CandidateRow items={candidates}/>}
      </ul> : <p className="rf-sub">没有其他事项。</p>}
      {onRetry && <button type="button" className="rf-link dr-button" onClick={onRetry}>重试穿透数据</button>}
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
