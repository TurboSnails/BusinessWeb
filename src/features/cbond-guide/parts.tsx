import { useState, type ReactNode } from 'react'
import { Details } from '../../components/ui/Details'
import { Link } from 'react-router-dom'
import PlainFold from '../../components/PlainFold'
import { TableWrap } from '../../components/ui'
import { useWide } from '../../hooks/useWide'
import { monthDay } from '../../utils/monthDay'
import { FEES } from './allocation'
import { beijingDate, beijingTime, covered, GUIDE_CLOSE, urgentName, type guideState } from './model'
import type { Backtest, Bond, BondAlert, Forward } from './types'

const weekdays = '日一二三四五六'
const number = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const money = (cents: number) => `¥${number.format(cents / 100)}`
export const pct = (ratio: number) => `${(ratio * 100).toFixed(2)}%`
export const dateLabel = (date: string) => `${date}（周${weekdays[new Date(`${date}T00:00:00Z`).getUTCDay()]}）`
export function timeLabel(instant: Date) {
  const beijing = new Date(instant.getTime() + 8 * 3_600_000).toISOString()
  return `${dateLabel(beijingDate(instant))} ${beijing.slice(11, 16)}`
}

const weekStart = (date: string) => {
  const day = new Date(`${date}T00:00:00Z`)
  return day.getTime() - ((day.getUTCDay() + 6) % 7) * 86_400_000
}
function dayLabel(date: string, today: string) {
  if (date === today) return `今天（${monthDay(date)}）`
  const next = weekStart(date) - weekStart(today) === 7 * 86_400_000
  return `${monthDay(date)}（${next ? '下' : ''}周${weekdays[new Date(`${date}T00:00:00Z`).getUTCDay()]}）`
}

/** 强赎的券还来得及转股时，说清不转会怎样；过了最后转股日不再出现 */
function redeemWarning({ kind, lastTradeDate: trade, lastConvertDate: convert, redeemPrice }: BondAlert, now: Date, last?: { price: number | null; priceDate: string | null }) {
  if (kind !== 'redeem' || !convert || beijingDate(now) > convert || now.getTime() >= beijingTime(convert, GUIDE_CLOSE)) return null
  const stopped = trade && now.getTime() >= beijingTime(trade, GUIDE_CLOSE)
  const loss = redeemPrice == null ? '不转会亏钱，先问券商。' : <>不转只能拿回每张 {number.format(redeemPrice)} 元。
    {stopped && last?.price && last.priceDate && last.priceDate >= trade && `停止交易前是每张 ${last.price} 元（${monthDay(trade)}）。`}
    怎么转股，问券商。没买过就不用管。</>
  return <>{dayLabel(convert, beijingDate(now))}收盘前要转成股票。{loss}</>
}

export function noticeSummary(alert: BondAlert, now: Date, last?: { price: number | null; priceDate: string | null }) {
  const { lastTradeDate: trade, lastConvertDate: convert } = alert
  const holder = `若你持有${alert.name}，`
  if (alert.dateSource === 'rule' || !trade || !covered(trade)) {
    return { title: holder + '先核对公告。', detail: '请向券商核对办理期限。' }
  }
  const tradePassed = now.getTime() >= beijingTime(trade, GUIDE_CLOSE)
  const title = holder + (tradePassed ? '卖出期限已过。' : `最后卖出日是 ${monthDay(trade)}。`)
  if (!convert || !covered(convert)) return { title, detail: '请向券商核对后续安排。' }
  const convertPassed = now.getTime() >= beijingTime(convert, GUIDE_CLOSE)
  const warning = redeemWarning(alert, now, last)
  return {
    title: tradePassed && convertPassed ? holder + '卖出和转股期限都已过。' : title,
    detail: warning ?? <>最后转股日是 <span className="nowrap-unit">{monthDay(convert)}</span>。{convertPassed ? '请向券商核对后续安排。' : '请向券商核对能否转股。'}</>,
  }
}

export function TodayAction({ state }: { state: ReturnType<typeof guideState> }) {
  const { key, schedule } = state
  if (!schedule) return <span>交易日历待确认。先保留现有仓位，等交易日确认后再核对下期安排。</span>
  const r = dateLabel(schedule.rankDate)
  const e = dateLabel(schedule.execDate)
  const last = state.end ? `${monthDay(state.end)}收盘（${GUIDE_CLOSE}）前` : `${monthDay(schedule.execDate)} ${GUIDE_CLOSE} 前`
  const messages = {
    'before-close': `今天（${r}）是月末最后一个交易日，收盘后出新名单；${e} 开始换仓，最晚 ${last}换完。`,
    'waiting-list': `新名单还没出来，先等。只有在 ${e} 15:00 前出了名单才换；到点还没有，这个月就不换，继续拿上期的。`,
    'list-ready': `新名单出来了。${e} 开始换，最晚 ${last}换完，先看看下面的清单。`,
    'rebalance-today': `今天（${e}）开始换仓，最晚 ${last}换完。先卖后买，照下面的清单一只一只来。`,
    'switching': `还没换完的，最晚 ${last}换完；已经换完就不用动。`,
    'missed': `${r} 的记录漏记，按规则继续持有上期，本期不调仓。`,
    'late': `${e} 15:00 已过，记录待确认。本期先不调仓，请稍后再看。`,
    'holding': `这个月不用换仓。下次 ${r} 收盘后出名单，${e} 开始换，最晚 ${last}换完。`,
    'unconfirmed': '交易日历待确认。',
  }
  return <span data-state={key}>{messages[key]}</span>
}

export function RiskAlert({ code, alert, now }: { code: string; alert: BondAlert; now: Date }) {
  const { lastTradeDate: trade, lastConvertDate: convert, dateSource, paymentDate, officialUrl } = alert
  const maturity = alert.kind === 'maturity'
  const redeem = alert.kind === 'redeem' || maturity
  const rule = dateSource === 'rule'
  const knownTrade = trade && covered(trade) ? trade : null
  const knownConvert = convert && covered(convert) ? convert : null
  const passed = knownTrade && now.getTime() >= beijingTime(knownTrade, '15:00')
  const lastSession = knownTrade === beijingDate(now) && !passed
  const source = rule ? '规则推算' : dateSource === 'override' ? '公告' : ''
  const search = officialUrl?.includes('/fulltextSearch?')
  return (
    <article className="cg-danger" data-kind={alert.kind} role={maturity ? 'note' : 'alert'}>
      <h3>如你持有 {alert.name}（{code}）：{urgentName(alert)}</h3>
      <p>
        {!knownTrade ? '最后交易日待确认，请查公告。'
          : lastSession
            ? `${source ? '按' + source + '，' : ''}今天${rule ? '可能' : ''}是最后交易日（${dateLabel(knownTrade)}），能否交易以盘面与公告为准。`
            : `${source}最后交易日 ${dateLabel(knownTrade)}${passed ? '（已过当日 15:00）' : ''}。`}
        {rule && '推算日期以交易所和发行人公告为准。'}
        {knownConvert ? `最后转股日 ${dateLabel(knownConvert)}。` : convert && '最后转股日待确认，请查公告。'}
        {passed && knownConvert && now.getTime() < beijingTime(knownConvert, '15:00') &&
          '交易与转股截止时间不同，能否转股请核对公告及券商安排。'}
      </p>
      {redeem && alert.redeemPrice != null && (
        <p>{maturity ? '到期兑付' : '强制赎回'}价格 {number.format(alert.redeemPrice)} 元/张（含税）。
          {paymentDate && `${maturity ? '兑付资金发放日' : '投资者赎回款到账日'} ${dateLabel(paymentDate)}。`}
        </p>
      )}
      {alert.noticeDate && <p>公告日 {dateLabel(alert.noticeDate)}{alert.recordDate && `，登记日 ${dateLabel(alert.recordDate)}`}。</p>}
      {officialUrl && <a href={officialUrl} target="_blank" rel="noreferrer">{search ? '检索公告' : '查看公告'}</a>}
    </article>
  )
}

export type ChecklistRow = Bond & {
  /** 已停止交易的券：最后交易日 */
  stoppedOn?: string
  label: string
  tone?: 'danger' | 'warning' | 'action'
  shares?: number
  targetShares?: number
  amount?: number
  weight?: number
}

function CopyCode({ code }: { code: string }) {
  const [feedback, setFeedback] = useState('')
  async function copy() {
    try {
      await navigator.clipboard.writeText(code)
      setFeedback('已复制')
    } catch {
      setFeedback('请手动复制')
    }
  }
  return (
    <span className="cg-code">
      <button type="button" onClick={() => { void copy() }} aria-label={`复制代码 ${code}`}>{code}</button>
      <small aria-live="polite">{feedback}</small>
    </span>
  )
}

/** limit：手机上先露出几只，其余点开看（名单名次不变）；电脑上一次列全 */
export function Checklist({ title, rows, limit = rows.length }: { title: string; rows: ChecklistRow[]; limit?: number }) {
  const first = useWide() ? rows.length : limit
  if (!rows.length) return null
  const rest = rows.slice(first)
  return (
    <section className="cg-list">
      <h3>{title} <small>{rows.length} 只</small></h3>
      {first > 0 && <ChecklistItems rows={rows.slice(0, first)} />}
      {rest.length > 0 && <Details foldId="parts-a" className="cg-details">
        <summary>{first > 0 ? `还有 ${rest.length} 只，点开看` : `${rest.length} 只都在这里，点开看`}</summary>
        <ChecklistItems rows={rest} />
      </Details>}
    </section>
  )
}

function ChecklistItems({ rows }: { rows: ChecklistRow[] }) {
  return (
      <ul>
        {rows.map(row => (
          <li key={row.code}>
            <div className="cg-identity"><strong>{row.name}</strong><CopyCode code={row.code} /></div>
            <dl className="cg-quote">
              <dt>{row.stoppedOn ? `${monthDay(row.stoppedOn)}停止交易` : row.priceDate && row.price ? `${dateLabel(row.priceDate)}收盘参考` : '收盘参考'}</dt>
              <dd>{row.price && row.priceDate && (!row.stoppedOn || row.priceDate >= row.stoppedOn) ? `${row.stoppedOn ? '最后价格 ' : ''}${row.price.toFixed(3)} 元/张` : '待确认'}</dd>
            </dl>
            <div className="cg-order">
              <span className="cg-tag" data-tone={row.tone}>{row.label}</span>
              {row.shares !== undefined && <strong>{row.shares} 张</strong>}
              {row.amount !== undefined && <small>{money(row.amount)}{row.targetShares === undefined && row.weight !== undefined && ` · 占 ${pct(row.weight)}`}</small>}
              {row.targetShares !== undefined && <small>整手目标 {row.targetShares} 张{row.weight !== undefined && ` · 占 ${pct(row.weight)}`}</small>}
            </div>
          </li>
        ))}
      </ul>
  )
}

export function BeginnerNotes() {
  return (
    <PlainFold id="cg-beginner" title="第一次买之前" plain="先看券商让不让买：一般要有 10 万元、做股票满 2 年。">
      <ul className="cg-notes">
        <li>先确认券商权限。个人投资者一般需在开通前 20 个交易日日均资产至少 10 万元，并参与证券交易满 2 年，以券商核验为准。<a href="https://www.sse.com.cn/lawandrules/sselawsrules2025/bond/convertible/trading/c/c_20250606_10782994.shtml">上交所通知</a>、<a href="https://docs.static.szse.cn/www/lawrules/rule/memberty/W020250327575720498353.pdf">深交所通知</a>。</li>
        <li>在券商 App 搜代码。1 手是 10 张，转债面值通常为 100 元/张，页面报价按每张，金额等于价格乘张数。</li>
        <li>先卖后买，用限价单。部分成交就按成交回报更新张数和可用现金；遇到停牌、未成交或超时，先核对订单和公告。</li>
        <li>强赎是发行人提前按公告价格赎回剩余转债。过了交易和转股期限，持有人可能只能按赎回价兑付，低于当时的市价。</li>
        <li>分散到 20 只可降低单只信用风险。只用亏得起的专项资金，别借钱。</li>
      </ul>
    </PlainFold>
  )
}

const RESEARCH = '/invest/strategy-lab#lab-cbond-double-low'
const FORWARD = '/invest/strategy-lab#lab-cbond-double-low-forward'

export function ResearchNotes({ summary, backtest, chart }: { summary: Forward['summary']; backtest: Backtest | null; chart?: ReactNode }) {
  return (
    <PlainFold id="cg-record" title="过去 9 年的成绩" plain="回测每年约 12.2%，中途最多跌过 22.6%；还在观察中。">
    <div className="cg-stack">
      <p className="cg-eyebrow">这套方法靠谱吗</p>
      <p>2018 年 1 月到 2026 年 11 月，这段回测的总收益折合每年 <strong>12.2%</strong>，各年有涨有跌；从高点到低点最多跌了 <strong>22.6%</strong>（在 2022 到 2024 年）。同期中证转债指数折合每年 4.78%，最多跌 21.85%。全期最深跌幅和指数接近，部分是因为指数 2026 年自己也跌得深；只看到 2025 年底，指数最深只跌了 16.99%。这两个数 2026 年 12 月更正过（原来写 12.40%、22.53%）：挑债时改为只用当时已经公告的日期。分两三天换完，实际每年大约 11%。</p>
      {chart}
      <p>研究的结论是「部分成立」：多数年份赚得比指数多，但 2020 年秋到 2021 年初那段双低一度跌了约 21%，指数跌得很少；单看回测前半段，两边各自的最大跌幅差了约 8.4 个百分点，超过了事先定的 6 个。所以从 2026 年 11 月底开始，用新行情记一本模拟账（不是真下单），预计 2029 年 12 月第一次检验，结果不确定就再记两年；漏记太多时只公布记录、不下结论。</p>
      {summary && <p>模拟账{summary.from ? `从 ${dateLabel(summary.from)}收盘算起` : ''}记到 {dateLabel(summary.through)}{summary.days ? `，已走过 ${summary.days} 个交易日` : ''}：双低 {pct(summary.strategy.total)}，中证转债 {pct(summary.hold.total)}。{(summary.months ?? 0) < 12 ? '时间还太短，说明不了什么。' : ''}</p>}
      {backtest && <Details foldId="parts-b" className="cg-details"><summary>小资金照着做，能拿到多少</summary><BacktestResults data={backtest} /></Details>}
      <p><Link to={RESEARCH}>查看完整研究</Link> · <Link to={FORWARD}>看每月名单和模拟账</Link></p>
    </div>
    </PlainFold>
  )
}

export const SMALL_BUDGET_NOTE = '历史整手回测中，3 万元约有四分之一资金留在现金里。想减少整手限制，建议至少用 5 万元作为配置参考。'

function BacktestResults({ data }: { data: Backtest }) {
  const percent = (points: number) => `${points.toFixed(2)}%`
  const difference = (points: number) => `${points > 0 ? '+' : ''}${points.toFixed(2)} 个百分点`
  const examples = data.scenarios.filter(s => s.method === 'A' && s.fee === 'w1min1')
  return (
    <div className="cg-backtest">
      <p>{dateLabel(data.period.from)} 至 {dateLabel(data.period.to)}。这组对照是更正前算的。下面的「分数仓」是假设能按金额精确买、不受一手 10 张限制的理想情况：年化 {percent(data.baseline.annual)}，最大回撤 {percent(data.baseline.maxDrawdown)}；中证转债 {percent(data.index.annual)}、{percent(data.index.maxDrawdown)}。</p>
      {examples.length > 0 && <ul>{examples.map(s => (
        <li key={s.capital}>{money(s.capital * 100)} 每期拉回等权，按万 1 最低 1 元计算，年化 {percent(s.annual)}，平均现金占比 {percent(s.avgCashShare)}，比理想情况 {difference(s.gapVsBaseline)}。</li>
      ))}</ul>}
      <p>{SMALL_BUDGET_NOTE}</p>
      <p>10 万元及以上的年化超过这组的理想情况，主要来自更低的佣金假设。整手本身会留下现金。</p>
      <details className="cg-details">
        <summary>查看其他佣金与做法的对照</summary>
        <TableWrap label="不同资金和佣金下的整手回测">
          <table className="cs-table">
            <thead><tr>{['资金', '做法', '佣金', '年化', '最大回撤', '对指数', '对分数仓', '平均现金占比', '最差一年'].map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
            <tbody>{data.scenarios.map(s => (
              <tr key={`${s.capital}:${s.method}:${s.fee}`}>
                <th scope="row">{money(s.capital * 100)}</th>
                <td>{s.method === 'A' ? '拉回等权' : '只换不调（偏离规则的做法）'}</td>
                <td>{s.fee === 'pct15' ? '单边 0.15%' : FEES[s.fee].label}</td>
                <td>{percent(s.annual)}</td><td>{percent(s.maxDrawdown)}</td><td>{difference(s.excessVsIndex)}</td>
                <td>{difference(s.gapVsBaseline)}</td><td>{percent(s.avgCashShare)}</td><td>{s.worstYear.year} 年 · {percent(s.worstYear.ret)}</td>
              </tr>
            ))}</tbody>
          </table>
        </TableWrap>
      </details>
      <p>用排序日收盘价定张数，下一交易日收盘成交。现金按 1.5% 年化计算。两档佣金估算未计入买卖价差、冲击和成交失败。</p>
    </div>
  )
}
