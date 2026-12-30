// 投资首页首屏：左边今天最重要的一件事，右边作者模拟持仓；下面并排是接下来几件事和另外留意。取舍全部来自 dailyHero。
import { useEffect } from 'react'
import { Details } from '../../components/ui/Details'
import { Link } from 'react-router-dom'
import { ChevronRight, ClipboardCheck } from 'lucide-react'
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
  return <section className="hh-book hold-height" style={hold(192, 247)} aria-label="作者模拟持仓概况">
    <p className="rf-sub">作者模拟持仓，非实盘{ready && <> · {glueNumbers(book.label)}</>}</p>
    {!ready || value === null
      ? <p role="status" className="hh-gap">{book.status === 'loading' ? '正在读取行情…'
        : book.status === 'stale' ? `行情已过期，停在「${book.label}」，暂不显示市值与盈亏。`
        : '行情暂缺，暂不显示市值与盈亏。'}</p>
      : <p className="rf-hero__big rf-hero__big--mid">{whole}<small>.{cents}</small></p>}
    <dl className="hh-metrics">
      {ready && <><Change label="当日" profit={book.daily}/><Change label="累计" profit={book.cumulative}/></>}
      <div className="rf-metric"><dt className="rf-sub">持有</dt><dd><b>{OWNER_LINES.length} 只</b></dd></div>
    </dl>
    {ready && !!book.days && book.days < 250 && <p className="rf-sub">只记了 {book.days} 个交易日，看不出好坏。</p>}
    <Link className="rf-link" to="/invest/my-plan">作者的模拟持仓<ChevronRight size={15} aria-hidden="true"/></Link>
  </section>
}

/** settled：规则和各市场都核对完，字数不再变；在那之前先占住高度，下面的不会被顶走 */
export function TodayFocus({ hero, settled = true }: { hero: DailyHero; settled?: boolean }) {
  // 核对期间只显示进度。今天不用动时收起依据，有事或资料不全时摊开。
  const quiet = hero.state === 'wait' || hero.state === 'clear'
  const basis = hero.state !== 'checking' && <>
    {hero.why.map(text => <p key={text} className="rf-sub">{text}</p>)}
    {hero.official && <p className="rf-sub hh-official">{glueNumbers(hero.official)}</p>}
    {hero.notes.length > 0 && <p className="rf-sub">{hero.notes.join('')}</p>}
  </>
  return <section className={settled ? 'hh-today' : 'hh-today hold-height'} style={hold(308, 335)} data-state={hero.state} aria-label="今天最重要的事">
    <div role="status">
      {hero.lead && <p className="rf-tag">{hero.lead}</p>}
      <h2 className="rf-hero__title">{glueNumbers(hero.title)}</h2>
    </div>
    {hero.body.map(text => <p key={text} className="rf-hero__text">{here(text)}</p>)}
    {quiet && hero.official ? <Details foldId="why" className="rf-why"><summary>为什么这么说</summary>{basis}</Details> : basis}
    <p className="hh-links">
      {hero.link && <Link className="rf-link hh-go" to={hero.link.to}>{hero.link.label}<ChevronRight size={15} aria-hidden="true"/></Link>}
      <Link className="rf-link" to="/invest/daily">打开每日决策<ChevronRight size={15} aria-hidden="true"/></Link>
    </p>
  </section>
}

function Today({ day, onDecisionReady }: { day: string; onDecisionReady?: () => void }) {
  const { owner, dates, book, value, rulesReady } = useDailyOwner(day, { lazyMarkets: true })
  const { tasks, checking, nextReview, primary, result, retry } = useDailyTasks(true, owner)
  useEffect(() => {
    if (rulesReady && !checking) onDecisionReady?.()
  }, [rulesReady, checking, onDecisionReady])
  const hero = dailyHero({ tasks, checking, nextReview, rules: owner.rules })
  const { rest } = hero
  return <>
    <div className="rf-hero rf-hero--summary"><div className="rf-hero__body hh-body">
      <TodayFocus hero={hero} settled={rulesReady && !checking}/>
      <HoldingsSummary book={book} value={value}/>
    </div></div>
    <div className="hh-next">
      <NextDates dates={dates} starting={hero.starting}/>
      <Details foldId="rest" className="rf-panel rf-fold hh-rest">
        <summary>
          <span className="rf-mono"><ClipboardCheck className="rf-icon" aria-hidden="true"/></span>
          <span><strong>另外留意</strong>
            <small className="rf-sub">{rest.length ? rest.map(t => t.title).join('；') : checking ? '正在核对今天的事项…' : '没有其他事项'}</small></span>
          <ChevronRight className="rf-chevron" size={16} aria-hidden="true"/>
        </summary>
        {rest.length > 0 && <ul>{rest.map(task => <li key={task.title}><Link className="rf-row hh-item" to={task.to}>
          <span><b>{task.title}</b><small className="rf-sub">{task.note}</small></span>
          <span className="hh-state"><i className={DOT[task.tone]} aria-hidden="true"/>{TASK_LABEL[task.tone]}</span>
          <ChevronRight className="inv-go" size={16} aria-hidden="true"/>
        </Link></li>)}</ul>}
        <p className="rf-row hh-links">
          <Link className="rf-link" to={riskUrl(primary, 'check')}>组合智能体检</Link>
          <Link className="rf-link" to={riskUrl(primary, 'simulate')}>模拟调仓</Link>
          <Link className="rf-link" to="/invest/daily">完整清单看每日决策</Link>
          {result?.problem && <button type="button" className="rf-link" onClick={retry}>重试穿透数据</button>}
        </p>
      </Details>
    </div>
  </>
}

export function HomeHero({ onDecisionReady }: { onDecisionReady?: () => void }) {
  const day = useLocalDay()
  return <Today key={day} day={day} onDecisionReady={onDecisionReady}/>
}
