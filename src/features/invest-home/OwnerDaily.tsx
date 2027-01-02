import { monthDay } from '../../utils/monthDay'
import { SEAT_CAP_NOTE } from '../investment-plan/ownerKelly'
import { DOMESTIC_TABLE } from '../investment-plan/domesticProgress'
import { Link } from 'react-router-dom'
import { ChevronRight, ListChecks, Wallet } from 'lucide-react'
import { CompanyIcon } from '../../components/CompanyIcon'
import { tierReadyText } from '../combined-strategy/freshness'
import type { officialPlan } from '../invest-desk/decision'
import { pct, usd } from '../investment-plan/components/profitFormat'
import type { Profit } from '../investment-plan/ownerProfit'
import { EARNINGS_WINDOW, signed, type Calendar, type OwnerBook, type Report, type Seat } from './ownerModel'

type Plan = ReturnType<typeof officialPlan>
const NO_MARK = { loading: '正在读取行情…', missing: '行情暂缺，暂不判断。', stale: '行情已过期，暂不判断。' }

function ProfitCell({ label, profit }: { label: string; profit: Profit | null }) {
  const tone = !profit || Math.abs(profit.amount) < 1e-9 ? '' : profit.amount > 0 ? ' rf-up' : ' rf-down'
  return <div className="rf-metric rf-metric--lg"><dt className="rf-sub">{label}</dt>
    <dd>{profit ? <><b className={tone.trim() || undefined}>{profit.amount > 0 && '+'}{usd(profit.amount, 2)}</b><span className={'rf-pill' + tone}>{pct(profit.rate, 2)}</span></> : <b>—</b>}</dd></div>
}

/** 细条：深色为当前占比，金色刻度为目标 */
function DriftBar({ seat, scale }: { seat: Seat; scale: number }) {
  const at = (value: number) => (value / scale * 100).toFixed(1) + '%'
  return <li className="dr-holding">
    {/* 模拟持仓都在美股；一个仓位有两只时用第一只的图标，代码全部列出 */}
    <CompanyIcon market="us" code={seat.codes[0]}/>
    <div className="dr-holding__main"><div className="dr-holding__line"><b>{seat.label} <small>{seat.codes.join('、')}</small></b><span className="rf-sub">{seat.actual.toFixed(2)}% · 目标 {seat.target}% · 偏离 {signed(seat.drift)}</span></div>
    <svg className="dr-bar" width="100%" height="14" aria-hidden="true">
      <rect className="dr-bar__track" y="4" width="100%" height="6" rx="3"/>
      <rect className="dr-bar__fill" y="4" width={at(seat.actual)} height="6" rx="3"/>
      <rect className="dr-bar__mark" x={at(seat.target)} width="2" height="14" rx="1"/>
    </svg></div>
  </li>
}

function ReportRow({ report, note }: { report: Report; note?: string }) {
  return <li className="dr-holding"><CompanyIcon market="us" code={report.code}/>
    <span><b>{report.name} <small>{report.code}</small></b><small>{report.date}{report.estimate && '（预计）'}{note && ' · ' + note}</small></span></li>
}

function Earnings({ calendar }: { calendar: Calendar }) {
  if (calendar.status !== 'ready') return <p>{calendar.status === 'loading' ? '正在读取财报日历…' : '财报日历缺失或过期，请到公司官网核对。'}</p>
  const { soon, next, unknown } = calendar
  return <>
    {soon.length ? <ul>{soon.map(r => <ReportRow key={r.code} report={r} note={r.days ? r.days + ' 天后' : '今天'}/>)}</ul>
      : <p>未来 {EARNINGS_WINDOW} 天内，已公布的日程里没有持仓公司发财报。{next && <>下一份是{next.name}的财报，{next.estimate && '预计'}在 <span className="nowrap-unit">{next.date.slice(0, 4)} 年 {monthDay(next.date)}</span>公布。</>}</p>}
    {unknown.length > 0 && <p>日期待公布：{unknown.join('、')}。</p>}
  </>
}

export function OwnerDaily({ book, calendar, reports, plan, loading = false, ready, planIssue, boughtCount = 0, heldCount = 0, installmentCount = 0, installmentIssue }: {
  book: OwnerBook; calendar: Calendar; reports: Report[]; plan: Plan
  /** 正式档位还在读取 */
  loading?: boolean
  planIssue?: string | null
  /** 境内方案记了买好几笔、A 股四只拿着几只 */
  boughtCount?: number; heldCount?: number
  installmentCount?: number; installmentIssue?: string | null
  /** 月底已收盘、结果还没出来：哪天能看到 */
  ready?: string
}) {
  const waiting = book.status === 'ready' ? null : NO_MARK[book.status]
  const seats = book.seats.slice(0, 3)
  const scale = Math.max(18, ...seats.map(s => Math.max(s.actual, s.target) * 1.1))
  return <div className="rf-grid2 dr-two">
    <section className="rf-panel rf-panel--pad" aria-label="作者模拟组合">
      <div className="rf-panel__head"><Wallet className="rf-icon" aria-hidden="true"/><h2>模拟组合</h2>
        <Link className="rf-link dr-end" to="/invest/my-plan">作者的模拟持仓<ChevronRight size={15} aria-hidden="true"/></Link></div>
      <p className="rf-sub">作者模拟持仓，非实盘{book.label && ' · ' + book.label}</p>
      <dl className="dr-metrics">
        <ProfitCell label="当日盈亏" profit={book.daily}/>
        <ProfitCell label="累计盈亏" profit={book.cumulative}/>
      </dl>
      <h3 className="rf-sub">偏离目标最多（百分点）</h3>
      {waiting ? <p>{waiting}</p> : <ul className="dr-positions">{seats.map(seat => <DriftBar key={seat.label} seat={seat} scale={scale}/>)}</ul>}
      <h3 className="rf-sub">单个仓位是否触发提醒</h3>
      <p>{waiting ?? (book.over.length ? book.over.map(s => s.label).join('、') + '已触发提醒。' : '目前没有触发提醒。')}{!waiting && SEAT_CAP_NOTE}</p>
    </section>
    <section className="rf-panel rf-panel--pad" aria-label="本月规则">
      <div className="rf-panel__head"><ListChecks className="rf-icon" aria-hidden="true"/><h2>本月规则</h2></div>
      <div className="dr-rule"><h3>美股股票比例</h3><p>{plan
        ? `按月调整的那部分钱，股票放 ${plan.target}%。月中不调${plan.review ? `，${tierReadyText(plan.review.slice(0, 7))}看新的` : ''}，个股不跟着动。`
        : loading ? '核对正式档位中…' : planIssue ? '研究证据待复核，暂停提供比例。'
          : ready ? `月底的结果还没出来，先不变，${ready}再看。` : '正式档位暂缺，先不判断。'}</p></div>
      <div className="dr-rule"><h3>境内方案买到哪了</h3><p>{boughtCount || heldCount || installmentCount
        ? `前 5 笔买好了 ${boughtCount} 笔。${heldCount ? `A 股四只拿着 ${heldCount} 只。` : ''}${installmentCount ? `长期标普已分批记了 ${installmentCount} 份。` : ''}`
        : installmentIssue ? '本机进度待核对。' : '还没开始买。'}<Link className="rf-link" to={DOMESTIC_TABLE}>看逐笔金额表</Link></p>
        {installmentIssue && <p>{installmentIssue}</p>}</div>
      <div className="dr-rule"><h3>未来 {EARNINGS_WINDOW} 天财报</h3><Earnings calendar={calendar}/></div>
      {reports.length > 0 && <div className="dr-rule"><h3>最近已披露</h3>
        <ul>{reports.map(r => <ReportRow key={r.code} report={r}/>)}</ul>
        <p><Link className="rf-link" to="/invest/my-plan#ip-owner-books-title">对照持仓依据</Link></p></div>}
    </section>
  </div>
}
