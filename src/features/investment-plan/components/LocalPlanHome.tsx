import React, { useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  CalendarDays, ChevronRight, ClipboardList, FileClock, HardDriveDownload,
  LayoutDashboard, PieChart, ShieldCheck, Wallet, BriefcaseBusiness, ChartNoAxesCombined,
} from 'lucide-react'
import type { PlanPatchFn } from '../patchTypes'
import type { Day, PlanDocument } from '../types'
import type { PlanStatus, TodoItem } from '../selectors'
import { bandLabel, dataLabel } from '../uiLabels'
import { equityShareLine, selectEquityShare } from '../equityShare'
import { fenToYuan } from '../money'
import ThreeMarketVotesHint from '../../macro-posture/ThreeMarketVotesHint'
import { FundingEditor, type FundingSection } from './FundingEditor'
import { AllocationEditor } from './AllocationEditor'
import { ResearchHoldingsEditor } from './ResearchHoldingsEditor'
import { PortfolioView } from './PortfolioView'
import { ReviewFlow } from './ReviewFlow'
import { ContributionEditor } from './ContributionEditor'
import { HistoryPanel } from './HistoryPanel'
import { CheckDayGuide } from './CheckDayGuide'

const areas = [
  ['home', '计划概览', LayoutDashboard],
  ['funding', '家庭预算', Wallet],
  ['core', '底仓配置', PieChart],
  ['research', '研究持仓', BriefcaseBusiness],
  ['exposure', '组合敞口', ChartNoAxesCombined],
  ['review', '检查与定投', CalendarDays],
  ['history', '复盘记录', FileClock],
  ['backup', '备份恢复', HardDriveDownload],
] as const
type Area = typeof areas[number][0]
const sections = [
  ['purposes', '资金用途'], ['budgets', '三笔预算'], ['reserve', '备用金'], ['limits', '持仓上限'],
] as const
type Open = (area: Area, section?: FundingSection) => void

function taskTarget(task: TodoItem): [Area, FundingSection?] {
  switch (task.kind) {
    case 'data': case 'band': return ['core']
    case 'contribution': case 'review': return ['review']
    case 'budget': return ['funding', 'budgets']
    case 'limits': return ['funding', 'limits']
    case 'emergency': return ['funding', 'reserve']
    default: return ['funding', 'purposes']
  }
}

function yuan(value?: string) {
  if (!value) return '—'
  const [integer, fraction] = value.split('.')
  return BigInt(integer).toLocaleString('zh-CN') + (fraction && fraction !== '00' ? '.' + fraction : '') + ' 元'
}

function Overview({ doc, status, open, resume }: {
  doc: PlanDocument; status: PlanStatus; open: Open; resume: () => void
}) {
  const { review, emergency, referenceTotal, allocation, todos } = status
  const [urgent, setUrgent] = useState(false)
  const risk = (task: TodoItem) => ['emergency-gap', 'budget-over-cap', 'band-breached', 'high-interest-debt', 'horizon-under-3y'].includes(task.id)
  const priority = todos.filter(task => risk(task) || task.kind === 'review' || task.kind === 'contribution')
  const date = review.due || review.next
  const ready = referenceTotal.state === 'ok'
  const gap = emergency.gapFen
  const budgets = [['配置底仓', referenceTotal.core], ['主动研究', referenceTotal.research], ['备用金', referenceTotal.reserve]] as const
  return <>
    {!doc.wizard.completed && (
      <button type="button" className="lp-resume" onClick={resume}>
        <ClipboardList size={18} />上次进行到第 {doc.wizard.nextStep} 步 <b>继续向导</b><ChevronRight size={16} />
      </button>
    )}
    <CheckDayGuide review={review} openReview={() => open('review')} />
    <section className="lp-snapshot" aria-label="已记录的计划数据">
      <button type="button" onClick={() => open('funding', 'budgets')}>
        <span>三笔预算合计 <ChevronRight size={16} /></span>
        <strong>{ready ? yuan(referenceTotal.total?.amount) : '待确认'}</strong>
        <small>{ready ? '已确认预算' : '填写并确认后计算'}</small>
      </button>
      <button type="button" data-tone={gap === null ? 'gray' : gap > 0n ? 'red' : 'green'}
        onClick={() => open('funding', emergency.needFen === null ? 'purposes' : 'reserve')}>
        <span>应急金缺口 <ChevronRight size={16} /></span>
        <strong>{gap === null ? '待核对' : gap === 0n ? '已覆盖' : yuan(fenToYuan(gap))}</strong>
        <small>{emergency.needFen === null ? '补全支出与应急月数' : '应急需求 ' + yuan(fenToYuan(emergency.needFen))}</small>
      </button>
      <button type="button" data-tone={review.due ? 'amber' : date ? 'blue' : 'gray'} onClick={() => open('review')}>
        <span>{review.due ? '本期检查日' : '下次检查日'} <ChevronRight size={16} /></span>
        <strong>{date || '未设置'}</strong>
        <small>{review.due ? '已到期，去核对' : date ? '还有 ' + review.daysToNext + ' 天' : '设置日期与检查周期'}</small>
      </button>
    </section>
    {status.limitState === 'breached' && <button type="button" className="lp-resume lp-breach" onClick={() => open('research')}>
      研究持仓或单只标的已超过上限，查看记录 <ChevronRight size={16} />
    </button>}
    <section className="lp-tasks" aria-labelledby="ip-home-title">
      <div className="lp-heading">
        <h2 className="ip-h2" id="ip-home-title">本期待办</h2>
        <div role="group" className="lp-filter" aria-label="筛选待办">
          <button type="button" aria-pressed={!urgent} onClick={() => setUrgent(false)}>全部 {todos.length}</button>
          <button type="button" aria-pressed={urgent} onClick={() => setUrgent(true)}>优先处理 {priority.length}</button>
        </div>
      </div>
      {todos.length ? <div className="lp-list">
        {(urgent ? priority : todos).map(task => {
          const [area, section] = task.kind === 'emergency' && emergency.needFen === null
            ? ['funding', 'purposes'] as const : taskTarget(task)
          const due = task.kind === 'review' || task.kind === 'contribution'
          const label = section ? sections.find(s => s[0] === section)?.[1] : areas.find(a => a[0] === area)?.[1]
          return <button key={task.id} type="button" onClick={() => open(area, section)}>
            <span className="lp-badge" data-tone={risk(task) ? 'red' : due ? 'amber' : 'blue'}>{risk(task) ? '风险' : due ? '到期' : '待补'}</span>
            <span>{task.label}</span><small>{label}</small><ChevronRight size={16} />
          </button>
        })}
        {urgent && !priority.length && <p role="status">没有风险或到期提醒。切回「全部」查看待补资料。</p>}
      </div> : <p role="status">{status.canSayNothingToDo
        ? '今天没有例行检查待办。重大公告和家庭用款变化仍需及时处理。'
        : '资料尚未齐备，请核对资金、持仓上限与检查日。'}</p>}
    </section>
    <section className="lp-records" aria-labelledby="lp-records-title">
      <h2 className="ip-h2" id="lp-records-title">预算与持仓</h2>
      <div className="lp-budgets">
        {budgets.map(([name, money]) => <div key={name}><span>{name}</span><b>{yuan(money?.amount)}</b></div>)}
      </div>
      {!ready && <p className="ip-muted">预算尚未确认，空缺金额不按零计算。</p>}
      <div className="lp-list">
        <button type="button" onClick={() => open('core')}>
          <span>底仓 · {doc.coreTotalOnly ? '仅合计' : doc.core.length + ' 类'}</span>
          <span className="lp-badge" data-tone={allocation.state === 'breached' ? 'red' : allocation.state === 'within' ? 'green' : 'gray'}>
            {allocation.dataState === 'ok' ? bandLabel(allocation.state) : dataLabel(allocation.dataState)}
          </span><ChevronRight size={16} />
        </button>
        <button type="button" onClick={() => open('research')}>
          <span>主动研究 · {doc.researchTotalOnly ? '仅合计' : doc.research.length + ' 条'}</span>
          <span className="lp-badge" data-tone={status.limitState === 'breached' ? 'red' : status.limitState === 'within' ? 'green' : 'amber'}>
            {{ breached: '超出上限', 'at-limit': '已到上限', within: '上限内', unknown: '上限待核' }[status.limitState]}
          </span><ChevronRight size={16} />
        </button>
      </div>
      <p className="ip-muted" data-testid="ip-equity-share">{equityShareLine(selectEquityShare(doc))}</p>
      <details><summary>查看市场研究读数</summary><ThreeMarketVotesHint /><Link to="/invest/macro-posture">宏观攻守 →</Link></details>
    </section>
  </>
}

export function LocalPlanHome({ doc, status, today, onPatch, resume, backup, privacy, simulationTicket }: {
  doc: PlanDocument; status: PlanStatus; today: Day; onPatch: PlanPatchFn
  simulationTicket?: string | null; resume: () => void; backup: React.ReactNode; privacy: string
}) {
  const [active, setActive] = useState<Area>(simulationTicket ? 'review' : 'home')
  const [fund, setFund] = useState<FundingSection>('purposes')
  const workspace = useRef<HTMLDivElement>(null)
  const [visited, setVisited] = useState<Area[]>([active])
  useLayoutEffect(() => {
    if (simulationTicket) {
      setActive('review')
      setVisited(prev => prev.includes('review') ? prev : [...prev, 'review'])
    }
  }, [simulationTicket])
  useLayoutEffect(() => {
    const node = workspace.current
    if (node && node.getBoundingClientRect().top < 60) node.scrollIntoView?.({ block: 'start', behavior: 'instant' })
  }, [active])
  const open: Open = (area, section) => {
    setActive(area)
    if (section) setFund(section)
    setVisited(prev => prev.includes(area) ? prev : [...prev, area])
  }
  const now = new Date().toISOString()
  const props = { doc, today, now, onPatch }
  const panels: Record<Area, React.ReactNode> = {
    home: <Overview doc={doc} status={status} open={open} resume={resume} />,
    funding: <>
      <div className="lp-filter lp-fund-menu" role="group" aria-label="家庭预算栏目">
        {sections.map(([key, title]) => <button type="button" key={key} aria-pressed={fund === key} onClick={() => setFund(key)}>{title}</button>)}
      </div>
      <FundingEditor {...props} sections={fund} />
    </>,
    core: <AllocationEditor {...props} />,
    research: <><h2 className="ip-h2">主动研究持仓</h2><ResearchHoldingsEditor {...props} /></>,
    exposure: <>
      <Link to="/invest/portfolio-risk?source=plan">分析研究持仓的底层公司和行业 ↗</Link>
      <PortfolioView doc={doc} />
    </>,
    review: <><ReviewFlow simulationTicket={simulationTicket} {...props} /><ContributionEditor {...props} /></>,
    history: <HistoryPanel {...props} />,
    backup,
  }
  return <div className="lp-workspace" ref={workspace}>
    <nav className="lp-menu" aria-label="本机计划栏目">
      {areas.map(([id, label, Icon]) => id === 'backup' && !backup ? null :
        <button key={id} type="button" aria-pressed={id === active} onClick={() => open(id)}>
          <Icon size={18} aria-hidden="true" />{label}
        </button>)}
    </nav>
    <div className="lp-panels">
      {visited.filter(id => id !== 'backup' || active === 'backup').map(id => <div className="lp-panel" key={id} hidden={active !== id} data-area={id}>
        {id !== 'home' && id !== 'backup' && <p className="lp-hint">按各项保存按钮写入本机，离开前请保存修改。</p>}
        {panels[id]}
      </div>)}
      <p className="lp-privacy"><ShieldCheck size={16} />{privacy}</p>
    </div>
  </div>
}
