import { Link } from 'react-router-dom'
import { ArrowUpRight, Wallet } from 'lucide-react'
import { MID_MONTH_NOTE, monthEndHeadline, type MonthEnd } from '../invest-desk/decisionMonthEnd'
import type { officialPlan } from '../invest-desk/decision'
import { ProfitValue } from '../investment-plan/components/ProfitValue'
import { tone } from '../investment-plan/components/profitFormat'
import { ownerTargetShares } from '../investment-plan/components/OwnerRulesCard'
import { driftText, EARNINGS_WINDOW, SEAT_CAP_PCT, type Calendar, type OwnerBook, type Report } from './ownerModel'

type Plan = ReturnType<typeof officialPlan>
const NO_MARK = { loading: '正在读取行情…', missing: '行情暂缺，暂不判断。', stale: '行情已过期，暂不判断。' }

function RuleActions({ plan, monthEnd, cap }: { plan: Plan; monthEnd: MonthEnd | null; cap: number }) {
  const { stocks } = ownerTargetShares()
  const change = monthEnd?.status === 'change' ? monthEnd : null
  return <ul>
    <li><b>①美股股票比例</b>{plan
      ? <>本月按正式档 {plan.target}% 执行，月中不调。{plan.review && `${plan.review} 复核。`}</>
      : '正式档位暂缺，先不判断。'}</li>
    {change && plan && <li><b>{monthEndHeadline(change, cap)}</b>定档后再对照模拟股票目标 {stocks}%。{MID_MONTH_NOTE}</li>}
    <li><b>②③④</b>仅观察，未建仓，模拟组合本月没有对应动作。</li>
  </ul>
}

export function OwnerDaily({ book, calendar, reports, plan, monthEnd, cap }: {
  book: OwnerBook; calendar: Calendar; reports: Report[]; plan: Plan; monthEnd: MonthEnd | null; cap: number
}) {
  const waiting = book.status === 'ready' ? null : NO_MARK[book.status]
  return <section className="dc-local dc-owner" aria-label="作者模拟组合">
    <div className="dc-title"><h2><Wallet size={19}/>作者模拟组合</h2>
      <Link to="/invest/my-plan">我的持仓 <ArrowUpRight size={15}/></Link></div>
    <dl className="dc-owner__profit">
      <div><dt>当日盈亏</dt><dd className={tone(book.daily?.amount)}><ProfitValue profit={book.daily}/></dd></div>
      <div><dt>累计盈亏</dt><dd className={tone(book.cumulative?.amount)}><ProfitValue profit={book.cumulative}/></dd></div>
    </dl>
    <small>模拟持仓，非实盘。{book.label}</small>
    <div className="dc-owner__grid">
      <div><h3>偏离目标最多</h3>
        {waiting ? <p>{waiting}</p> : <ul>{book.seats.slice(0, 3).map(seat =>
          <li key={seat.label}><b>{seat.label}</b>{driftText(seat)}</li>)}</ul>}
      </div>
      <div><h3>超过单仓上限 {SEAT_CAP_PCT}%</h3>
        {waiting ? <p>{waiting}</p> : book.over.length ? <ul>{book.over.map(seat =>
          <li key={seat.label}><b>{seat.label}</b>{seat.actual.toFixed(2)}%（{seat.codes.join('、')}）</li>)}</ul> : <p>没有仓位超过上限。</p>}
      </div>
      <div><h3>未来 {EARNINGS_WINDOW} 天财报</h3>
        {calendar.status !== 'ready' ? <p>{calendar.status === 'loading' ? '正在读取财报日历…' : '财报日历缺失或过期，请到公司官网核对。'}</p> : <>
          {calendar.soon.length ? <ul>{calendar.soon.map(r =>
            <li key={r.code}><b>{r.name}</b>{r.date}{r.estimate && '（预计）'} · {r.days ? r.days + ' 天后' : '今天'}</li>)}</ul>
            : <p>没有已知日期的持仓财报。{calendar.next && `最近一次是${calendar.next.name}，${calendar.next.date}${calendar.next.estimate ? '（预计）' : ''}。`}</p>}
          {!!calendar.unknown.length && <p>日期待公布：{calendar.unknown.join('、')}。</p>}
        </>}
        {!!reports.length && <p>最近已披露：{reports.map(r => `${r.name} ${r.date}`).join('、')}。<Link to="/invest/my-plan#ip-owner-books-title">对照持仓依据</Link></p>}
      </div>
      <div><h3>本月规则动作</h3><RuleActions plan={plan} monthEnd={monthEnd} cap={cap}/></div>
    </div>
  </section>
}
