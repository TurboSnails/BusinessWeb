// 投资首页首屏：左边今天最重要的一件事，右边作者模拟持仓；下面并排是接下来几件事和另外留意。取舍全部来自 dailyHero。
import { useEffect } from 'react'
import { Details } from '../../components/ui/Details'
import { Link } from 'react-router-dom'
import { Activity, ArrowUpRight, Bell, ChevronRight, ClipboardCheck, ListChecks, PieChart, SlidersHorizontal } from 'lucide-react'
import { useWideOpen } from '../../hooks/useWideOpen'
import { OWNER_LINES } from '../investment-plan/ownerPortfolio'
import { pct, usd } from '../investment-plan/components/profitFormat'
import type { Profit } from '../investment-plan/ownerProfit'
import { riskUrl } from '../portfolio-risk/healthModel'
import { useDailyTasks } from './DailyTasks'
import { dailyHero, TASK_LABEL, type DailyHero, type Task } from './dailyHero'
import type { OwnerBook } from './ownerModel'
import { NextDates } from './NextDates'
import { useDailyOwner } from './useDailyOwner'
import { hold } from '../../utils/hold'
import { glueNumbers } from '../../utils/plainWrap'
import { useLocalDay } from './useLocalDay'

const DOT: Record<Task['tone'], string> = {
  risk: 'rf-dot rf-dot--bad', watch: 'rf-dot rf-dot--warn', ok: 'rf-dot rf-dot--good', info: 'rf-dot', unknown: 'rf-dot hh-dot--open',
}
/** 每日页的措辞指向它自己的下一段，首页没有这一段 */
const here = (text: string) => text.replace('详见下方「各市场先看什么」', '详见每日决策「各市场先看什么」')

function Change({ label, profit }: { label: string; profit: Profit | null }) {
  const flat = !profit || Math.abs(profit.amount) < 1e-9
  return <div className="rf-metric"><dt className="rf-sub">{label}</dt>
    <dd className={flat ? undefined : profit.amount > 0 ? 'rf-up' : 'rf-down'}><b>{profit ? pct(profit.rate, 2) : '暂缺'}</b></dd></div>
}

export function HoldingsSummary({ book, value }: { book: OwnerBook; value: number | null }) {
  const ready = book.status === 'ready'
  const [whole, cents] = value === null ? [] : usd(value, 2).split('.')
  return <section className="hh-book hold-height" style={hold(182, 198)} aria-label="作者模拟持仓概况">
    <div className="hh-heading">
      <h2><PieChart size={19} aria-hidden="true" />作者模拟持仓<span>非实盘</span></h2>
      <Link className="rf-link" to="/invest/my-plan">持仓明细<ArrowUpRight size={15} aria-hidden="true"/></Link>
    </div>
    <div className="hh-value">
      {!ready || value === null
        ? <p role="status" className="hh-gap">{book.status === 'loading' ? '正在读取行情…'
          : book.status === 'stale' ? `行情已过期，停在「${book.label}」，暂不显示市值与盈亏。`
          : '行情暂缺，暂不显示市值与盈亏。'}</p>
        : <p className="rf-hero__big">{whole}<small>.{cents}</small></p>}
      {ready && <p className="rf-sub">{glueNumbers(book.label)}</p>}
    </div>
    <dl className="hh-metrics">
      {ready && <><Change label="当日" profit={book.daily}/><Change label="累计" profit={book.cumulative}/></>}
      <div className="rf-metric"><dt className="rf-sub">持有</dt><dd><b>{OWNER_LINES.length} 只</b></dd></div>
    </dl>
    {ready && !!book.days && book.days < 250 && <p className="rf-sub">只记了 {book.days} 个交易日，看不出好坏。</p>}
  </section>
}

/** settled：规则和各市场都核对完，字数不再变；在那之前先占住高度，下面的不会被顶走 */
export function TodayFocus({ hero, settled = true }: { hero: DailyHero; settled?: boolean }) {
  // 核对期间只显示进度。今天不用动时收起依据，有事或资料不全时摊开。
  const quiet = hero.state === 'wait' || hero.state === 'clear'
  const foldBasis = quiet && hero.official
  const why = useWideOpen('why', false, true)
  const basis = hero.state !== 'checking' && <>
    {hero.why.map(text => <p key={text} className="rf-sub">{text}</p>)}
    {hero.official && <p className="rf-sub hh-official">{glueNumbers(hero.official)}</p>}
    {hero.notes.length > 0 && <p className="rf-sub">{hero.notes.join('')}</p>}
  </>
  return <section className={settled ? 'hh-today' : 'hh-today hold-height'} style={hold(245, 208)} data-state={hero.state} aria-label="今天最重要的事">
    <div role="status">
      <div className="hh-heading">
        <p><ClipboardCheck size={19} aria-hidden="true" />今日投资决策</p>
        {hero.lead && <span className="rf-sub">{glueNumbers(hero.lead)}</span>}
      </div>
      <h2 className="rf-hero__title">{glueNumbers(hero.title)}</h2>
    </div>
    {hero.body.map(text => <p key={text} className="rf-hero__text">{here(text)}</p>)}
    {!foldBasis && basis}
    <div className="hh-links">
      {hero.link && <Link className="rf-link hh-go" to={hero.link.to}>{hero.link.label}<ChevronRight size={15} aria-hidden="true"/></Link>}
      <Link className={hero.link ? 'rf-link' : 'rf-link hh-go'} to="/invest/daily">打开每日决策<ArrowUpRight size={16} aria-hidden="true"/></Link>
      <a className="rf-link" href="#daily-actions">看今日策略<ChevronRight size={15} aria-hidden="true"/></a>
      {foldBasis && <details className="rf-why" {...why}><summary>为什么这么说</summary>{basis}</details>}
    </div>
  </section>
}

function Today({ day, onDecisionReady }: { day: string; onDecisionReady?: () => void }) {
  const { owner, dates, book, value, rulesReady } = useDailyOwner(day, { lazyMarkets: true })
  const { tasks, checking, nextReview, primary, result, retry } = useDailyTasks(true, owner)
  useEffect(() => {
    if (rulesReady && !checking) onDecisionReady?.()
  }, [rulesReady, checking, onDecisionReady])
  const hero = dailyHero({ tasks, checking, nextReview, rules: owner.rules })
  // 宽屏默认展开。核对期间部分条目会改序，等结论确定再一次显示；紧急事项照常即时展示。
  const rest = hero.state === 'checking' ? [] : hero.rest
  return <>
    <div className="rf-hero rf-hero--summary hh-body">
      <TodayFocus hero={hero} settled={rulesReady && !checking}/>
      <HoldingsSummary book={book} value={value}/>
    </div>
    <div className="hh-next">
      <NextDates dates={dates} starting={hero.starting}/>
      <Details foldId="rest" className="rf-fold hh-rest">
        <summary>
          <Bell className="rf-icon" aria-hidden="true"/>
          <span><strong>另外留意</strong>
            <small className="rf-sub">{rest.length ? rest.map(t => t.title).join('；') : checking ? '正在核对今天的事项…' : '没有其他事项'}</small></span>
          <ChevronRight className="rf-chevron" size={16} aria-hidden="true"/>
        </summary>
        {rest.length > 0 && <ul>{rest.map(task => <li key={task.title}><Link className="rf-row hh-item" to={task.to}>
          <span><b>{task.title}</b><small className="rf-sub">{task.note}</small></span>
          <span className="hh-state"><i className={DOT[task.tone]} aria-hidden="true"/>{TASK_LABEL[task.tone]}</span>
          <ChevronRight className="inv-go" size={16} aria-hidden="true"/>
        </Link></li>)}</ul>}
      </Details>
      <div className="hh-links">
        <Link className="rf-link" to={riskUrl(primary, 'check')}><Activity size={17} aria-hidden="true"/>组合智能体检</Link>
        <Link className="rf-link" to={riskUrl(primary, 'simulate')}><SlidersHorizontal size={17} aria-hidden="true"/>模拟调仓</Link>
        <Link className="rf-link" to="/invest/daily"><ListChecks size={17} aria-hidden="true"/>每日决策清单</Link>
        {result?.problem && <button type="button" className="rf-link" onClick={retry}>重试穿透数据</button>}
      </div>
    </div>
  </>
}

export function HomeHero({ onDecisionReady }: { onDecisionReady?: () => void }) {
  const day = useLocalDay()
  return <Today key={day} day={day} onDecisionReady={onDecisionReady}/>
}
