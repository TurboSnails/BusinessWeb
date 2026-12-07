import { useState } from 'react'
import { Link } from 'react-router-dom'
import { TableWrap } from '../../components/ui'
import { FEES } from './allocation'
import { beijingDate, beijingTime, covered, type guideState } from './model'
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

export function TodayAction({ state }: { state: ReturnType<typeof guideState> }) {
  const { key, schedule, days } = state
  if (!schedule) return <p className="cg-decision">交易日历待确认。先保留现有仓位，等交易日确认后再核对下期安排。</p>
  const r = dateLabel(schedule.rankDate)
  const e = dateLabel(schedule.execDate)
  const messages = {
    'before-close': `今天（${r}）收盘后出新名单，${e} 15:00 前调仓。`,
    'waiting-list': `等新名单。名单尚未生成，收盘后及次日早上、中午会重试；${e} 15:00 截止。`,
    'list-ready': `名单已生成，${e} 15:00 前调仓。`,
    'rebalance-today': `今天 15:00 前调仓（${e}）。`,
    'window-passed': `本期调仓窗口已过（${e}）。如果你还没调仓，之后再做已偏离规则，回测未覆盖。`,
    'missed': `${r} 的记录漏记，按规则继续持有上期，本期不调仓。`,
    'late': `${e} 15:00 已过，记录待确认。本期先不调仓，请稍后再看。`,
    'holding': `本月不用操作。下次 ${r} 收盘后出名单，${e} 15:00 前成交，还有 ${days} 个交易日。`,
    'unconfirmed': '交易日历待确认。',
  }
  return <p className="cg-decision" data-state={key}>{messages[key]}</p>
}

const alertNames = { redeem: '已公告强赎', maturity: '到期赎回', credit: '信用风险', delist: '退市风险' }

export function urgentName(alert: BondAlert) {
  return alert.kind ? alertNames[alert.kind] : '已公告风险'
}

export function RiskAlert({ code, alert, now }: { code: string; alert: BondAlert; now: Date }) {
  const trade = alert.lastTradeDate
  const convert = alert.lastConvertDate
  const stopped = trade && now.getTime() >= beijingTime(trade, '15:00')
  const convertible = convert && now.getTime() < beijingTime(convert, '15:00')
  const redeem = alert.kind === 'redeem' || alert.kind === 'maturity'
  const maturity = alert.kind === 'maturity'
  return (
    <article className="cg-danger" data-kind={alert.kind} role={maturity ? 'note' : 'alert'}>
      <h3>如你持有 {alert.name}（{code}）：{urgentName(alert)}</h3>
      {maturity && !stopped && <p>不用急：到期兑付价和现价通常很接近，可以拿到期，也可以在最后交易日前卖出。</p>}
      <p>{!trade || !covered(trade) ? '最后交易日待确认，请查公告。'
        : stopped ? `已停止交易（最后交易日 ${dateLabel(trade)}）。`
          : `最后交易日 ${dateLabel(trade)}，15:00 前可卖出。`}
      {' '}{convert && covered(convert) && `最后转股日 ${dateLabel(convert)}。`}
      {' '}{stopped && redeem && (convertible && covered(convert)
        ? `可在 ${dateLabel(convert)} 15:00 前转股，或等待兑付。` : '请按公告确认后续兑付。')}
      {' '}{redeem && alert.redeemPrice != null && (maturity
        ? `到期按 ${number.format(alert.redeemPrice)} 元/张（含税）兑付。`
        : `不处理将按 ${number.format(alert.redeemPrice)} 元/张（含税）赎回，通常明显低于市价。`)}</p>
      {alert.noticeDate && <p>公告日 {dateLabel(alert.noticeDate)}{alert.recordDate && `；登记日 ${dateLabel(alert.recordDate)}`}。</p>}
      {alert.dateSource === 'rule' && <p>最后交易日按交易所规则推算，以公告为准。</p>}
      {alert.officialUrl && <a href={alert.officialUrl} target="_blank" rel="noreferrer">查看公告</a>}
    </article>
  )
}

export type ChecklistRow = Bond & {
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

export function Checklist({ title, rows }: { title: string; rows: ChecklistRow[] }) {
  if (!rows.length) return null
  return (
    <section className="cg-list">
      <h3>{title} <small>{rows.length} 只</small></h3>
      <ul>
        {rows.map(row => (
          <li key={row.code}>
            <div className="cg-identity"><strong>{row.name}</strong><CopyCode code={row.code} /></div>
            <dl className="cg-quote">
              <dt>{row.priceDate && row.price ? `${dateLabel(row.priceDate)}收盘参考` : '收盘参考'}</dt>
              <dd>{row.price && row.priceDate ? `${row.price.toFixed(3)} 元/张` : '待确认'}</dd>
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
    </section>
  )
}

export function BeginnerNotes({ initial }: { initial: boolean }) {
  return (
    <details className="cg-details" open={initial}>
      <summary>第一次买之前</summary>
      <ul>
        <li>先确认券商权限。个人投资者一般需在开通前 20 个交易日日均资产至少 10 万元，并参与证券交易满 2 年，以券商核验为准。<a href="https://www.sse.com.cn/lawandrules/sselawsrules2025/bond/convertible/trading/c/c_20250606_10782994.shtml">上交所通知</a>、<a href="https://docs.static.szse.cn/www/lawrules/rule/memberty/W020250327575720498353.pdf">深交所通知</a>。</li>
        <li>在券商 App 搜代码。1 手是 10 张，转债面值通常为 100 元/张，页面报价按每张，金额等于价格乘张数。</li>
        <li>先卖后买，用限价单。部分成交就按成交回报更新张数和可用现金；遇到停牌、未成交或超时，先核对订单和公告。</li>
        <li>强赎是发行人提前按公告价格赎回剩余转债。过了交易和转股期限，持有人可能只能按赎回价兑付，低于当时的市价。</li>
        <li>分散到 20 只可降低单只信用风险。只用亏得起的专项资金，别借钱。</li>
      </ul>
    </details>
  )
}

const RESEARCH = '/invest/strategy-lab#lab-cbond-double-low'
const FORWARD = '/invest/strategy-lab#lab-cbond-double-low-forward'

export function ResearchNotes({ summary, backtest }: { summary: Forward['summary']; backtest: Backtest | null }) {
  return (
    <details className="cg-details">
      <summary>这套方法靠谱吗</summary>
      <p>2018 年 1 月至 2026 年 11 月，双低年化 12.40%，最大回撤 −22.53%；中证转债分别为 4.78% 和 −21.85%。后半段年化超额约为前半段的一半，信用违约仍可能造成亏损。</p>
      <p>历史结论「部分成立」。前推观察预计于 2029 年 12 月第一次判定。</p>
      {summary && <p>前推累计至 {dateLabel(summary.through)}，双低 {pct(summary.strategy.total)}，中证转债 {pct(summary.hold.total)}。</p>}
      {backtest && <BacktestResults data={backtest} />}
      <p><Link to={RESEARCH}>查看双低研究</Link> · <Link to={FORWARD}>查看前推记录</Link></p>
    </details>
  )
}

export const SMALL_BUDGET_NOTE = '历史整手回测中，3 万元约有四分之一资金留在现金里。想减少整手限制，建议至少用 5 万元作为配置参考。'

function BacktestResults({ data }: { data: Backtest }) {
  const percent = (points: number) => `${points.toFixed(2)}%`
  const difference = (points: number) => `${points > 0 ? '+' : ''}${points.toFixed(2)} 个百分点`
  const examples = data.scenarios.filter(s => s.method === 'A' && s.fee === 'w1min1')
  return (
    <div className="cg-backtest">
      <h3>小资金整手回测</h3>
      <p>{dateLabel(data.period.from)} 至 {dateLabel(data.period.to)}。分数仓基准年化 {percent(data.baseline.annual)}，最大回撤 {percent(data.baseline.maxDrawdown)}；中证转债 {percent(data.index.annual)}、{percent(data.index.maxDrawdown)}。</p>
      {examples.length > 0 && <ul>{examples.map(s => (
        <li key={s.capital}>{money(s.capital * 100)} 每期拉回等权，按万 1 最低 1 元计算，年化 {percent(s.annual)}，平均现金占比 {percent(s.avgCashShare)}，相对分数仓基准 {difference(s.gapVsBaseline)}。</li>
      ))}</ul>}
      <p>{SMALL_BUDGET_NOTE}</p>
      <p>10 万元及以上的年化超过原来的 12.40%，主要来自更低的佣金假设。整手本身会留下现金。</p>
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
