import React, { useCallback, useEffect, useState } from 'react'
import { decisionIssueForDisplay } from '../strategy-health/decisions'
import { LoadError, TableWrap } from '../../components/ui'
import { DataJsonError, isAbortError, loadDataJson } from '../../utils/dataJson'
import { fmtPct } from './LabTable'

/**
 * L-139 前推记录：可转债「BS 模型偏离排名与双低排名取平均」（L-137 探索格 X4）2026-12-31 起的月度名单、当前持仓、逐期收益与判定读数，
 * 另报同期 L-093 双低前推。数据由 scripts/cbond-bsdl-forward-record.mjs 每个 A 股交易日收盘后写入 public/data/cbond-bsdl-forward/l139.json；
 * 口径与判定见 docs/research/cbond-bs-dl-forward-2026-12-06/SPEC.md。
 */

export const CBOND_BSDL_FORWARD_FILE = 'cbond-bsdl-forward/l139.json'
const FIRST_RANK = '2026-12-31'
const DECISION_MONTHS = 36
const FINAL_MONTHS = 60

/** [代码, 简称, 收盘, 转股溢价率 %, 双低值, BS 理论价, 偏离 %, 两排名平均, 年化波动率] */
export type BsdlPick = [string, string, number, number, number, number, number, number, number]
export interface BsdlRanking { rankDate: string; recordedAt: string; listed: number; rows: number; eligible: number; pool: number; picks: BsdlPick[] }
export interface BsdlHolding { code: string; name: string; rankClose: number; premium: number; score: number; last: number | null; ret: number | null; ended: { lb: string; kind: string } | null }
export interface BsdlPeriod { rankDate: string; execDate: string; until: string; closed: boolean; picks: number; turnover: number; stuck: string[]; strategyReturn: number; holdReturn: number }
interface Side { annual: number | null; maxDrawdown: number; sharpe: number | null; total: number }
interface Gates { O1: boolean; O2: boolean; O3: boolean; excess: number; ddDiff: number; sharpeDiff: number | null }
export interface CbondBsdlForwardFile {
  since?: string
  rankings: BsdlRanking[]
  missedRankings: string[]
  latestRanking: BsdlRanking | null
  holdings: BsdlHolding[]
  periods: BsdlPeriod[]
  summary: { from: string; through: string; days: number; months: number; strategy: Side; hold: Side; closedPeriods: number } | null
  current: Gates | null
  decision: (Gates & { kind: 'first' | 'final'; date: string; months: number; missed: number; strategy: Side; hold: Side; verdict: string }) | null
  versusL093: { from: string; through: string; strategy: Side; l093: Side; excess: number; ddDiff: number; sharpeDiff: number | null } | null
}

type State = { kind: 'loading' } | { kind: 'error'; message: string; invalid?: boolean } | { kind: 'ready'; data: CbondBsdlForwardFile }

const EMPTY: CbondBsdlForwardFile = { rankings: [], missedRankings: [], latestRanking: null, holdings: [], periods: [], summary: null, current: null, decision: null, versusL093: null }
const pp = (v: number | null | undefined): string => (v == null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v * 100).toFixed(2)}`)
const signed = (v: number): string => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v).toFixed(2)}`
const yes = (ok: boolean): string => (ok ? '满足' : '不满足')

export default function CbondBsdlForwardRecord(): JSX.Element {
  const [state, setState] = useState<State>({ kind: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const retry = useCallback(() => setAttempt(n => n + 1), [])

  useEffect(() => {
    const controller = new AbortController()
    setState({ kind: 'loading' })
    loadDataJson<CbondBsdlForwardFile>(CBOND_BSDL_FORWARD_FILE, { signal: controller.signal, fresh: attempt > 0 })
      .then(data => {
        if (controller.signal.aborted) return
        const issue = decisionIssueForDisplay('cbondBsdl', data)
        setState(issue ? { kind: 'error', invalid: true, message: issue } : { kind: 'ready', data: { ...EMPTY, ...data } })
      })
      .catch(error => {
        if (controller.signal.aborted || isAbortError(error)) return
        if (error instanceof DataJsonError && error.status === 404) setState({ kind: 'ready', data: EMPTY })
        else setState({ kind: 'error', message: error instanceof Error ? error.message : String(error) })
      })
    return () => controller.abort()
  }, [attempt])

  if (state.kind === 'loading') return <p className="ss-p" data-testid="lab-cbond-bsdl-forward-loading">前推记录读取中…</p>
  if (state.kind === 'error') {
    return <LoadError testId="lab-cbond-bsdl-forward-error" reason={state.invalid ? '前推判定与冻结记录不符，暂不展示。' : '转债「模型价 + 双低」前推记录暂时取不到，请稍后重试。'} detail={state.message} onRetry={retry} />
  }
  const { latestRanking: latest, holdings, periods, summary, current, decision, missedRankings, versusL093: vs } = state.data
  const lastExecuted = periods.at(-1)
  const pending = latest && (!lastExecuted || latest.rankDate > lastExecuted.rankDate) ? latest : null
  const pickOf = new Map((pending ?? latest)?.picks.map(p => [p[0], p]) ?? [])

  return (
    <div data-testid="lab-cbond-bsdl-forward">
      <p className="ss-p" data-testid="lab-cbond-bsdl-forward-latest">
        {latest
          ? <>最新名单 {latest.rankDate}（在市 {latest.listed} 只、可入选 {latest.eligible} 只、能算模型价的 {latest.pool} 只）：{pending ? <strong>下一个交易日收盘买入</strong> : <>已于 {lastExecuted?.execDate} 收盘买入</>}。</>
          : `${FIRST_RANK} 起每月最后一个交易日收盘后写下一份 20 只的名单，目前还没有名单。`}
        {' '}满 {DECISION_MONTHS} 个月时判定一次，没定论的满 {FINAL_MONTHS} 个月再判。
      </p>
      {missedRankings.length > 0 && (
        <p className="ss-p" data-testid="lab-cbond-bsdl-forward-missing">没能在成交前写下名单的月份（这个月不调仓，继续持有上个月的，不补录）：{missedRankings.join('、')}。</p>
      )}
      {summary && current && (
        <p className="ss-p" data-testid="lab-cbond-bsdl-forward-summary">
          前推以来（{summary.from} 至 {summary.through}）：模型价 + 双低 {fmtPct(summary.strategy.total, 2)}，中证转债 {fmtPct(summary.hold.total, 2)}；
          最大回撤 {fmtPct(summary.strategy.maxDrawdown, 2)} 对 {fmtPct(summary.hold.maxDrawdown, 2)}。
          按判定口径的当前读数（{decision ? '只作参考，判定以冻结日为准' : '未到判定时点，不下结论'}）：年化多 {pp(current.excess)} 个百分点（要求至少 +2，{yes(current.O1)}）；
          回撤差 {pp(current.ddDiff)} 个百分点（不能深 3 个以上，{yes(current.O2)}）；夏普{current.sharpeDiff == null ? '月数不够，暂不比较' : `差 ${signed(current.sharpeDiff)}（不能更低，${yes(current.O3)}）`}。
        </p>
      )}
      {vs && (
        <p className="ss-p" data-testid="lab-cbond-bsdl-forward-vs-l093">
          同期对照已在前推的双低（只报告，不参与判定）：{vs.from} 至 {vs.through} 模型价 + 双低 {fmtPct(vs.strategy.total, 2)}、双低 {fmtPct(vs.l093.total, 2)}；
          年化差 {pp(vs.excess)} 个百分点，回撤差 {pp(vs.ddDiff)} 个百分点。
        </p>
      )}
      {decision && (
        <p className="ss-p" data-testid="lab-cbond-bsdl-forward-decision">
          <strong>{decision.kind === 'final' ? '最后一次判定' : '第一次判定'}（{decision.date}，满 {decision.months} 个月）：{decision.verdict}</strong>
          ——模型价 + 双低年化 {fmtPct(decision.strategy.annual, 2)}、回撤 {fmtPct(decision.strategy.maxDrawdown, 2)}；中证转债 {fmtPct(decision.hold.annual, 2)}、{fmtPct(decision.hold.maxDrawdown, 2)}。
        </p>
      )}
      {(pending || holdings.length > 0) && (
        <TableWrap label="转债模型价 + 双低前推当前名单" className="lab-wrap">
          <table className="cs-table lab-table" data-testid="lab-cbond-bsdl-forward-picks">
            <caption>{pending ? `${pending.rankDate} 名单（下一个交易日收盘买入）` : `当前持有（${lastExecuted?.execDate} 买入）`}</caption>
            <thead>
              <tr>
                <th scope="col" className="lab-sticky">转债</th>
                <th scope="col" className="num">排序日收盘</th>
                <th scope="col" className="num">模型价</th>
                <th scope="col" className="num">比模型价</th>
                <th scope="col" className="num">双低值</th>
                <th scope="col" className="num">两排名平均</th>
                {!pending && <th scope="col" className="num">买入以来</th>}
              </tr>
            </thead>
            <tbody>
              {pending
                ? pending.picks.map(p => (
                  <tr key={p[0]}>
                    <th scope="row" className="lab-sticky">{p[1]}（{p[0]}）</th>
                    <td className="num">{p[2].toFixed(2)}</td>
                    <td className="num">{p[5].toFixed(2)}</td>
                    <td className="num">{signed(p[6])}%</td>
                    <td className="num">{p[4].toFixed(2)}</td>
                    <td className="num">{p[7].toFixed(1)}</td>
                  </tr>
                ))
                : holdings.map(h => {
                  const p = pickOf.get(h.code)
                  return (
                    <tr key={h.code}>
                      <th scope="row" className="lab-sticky">{h.name}（{h.code}）{h.ended ? `，${h.ended.lb} 后停止交易` : ''}</th>
                      <td className="num">{h.rankClose.toFixed(2)}</td>
                      <td className="num">{p ? p[5].toFixed(2) : '—'}</td>
                      <td className="num">{p ? `${signed(p[6])}%` : '—'}</td>
                      <td className="num">{h.score.toFixed(2)}</td>
                      <td className="num">{p ? p[7].toFixed(1) : '—'}</td>
                      <td className="num">{fmtPct(h.ret, 2, true)}</td>
                    </tr>
                  )
                })}
            </tbody>
          </table>
        </TableWrap>
      )}
      {periods.length > 0 && (
        <TableWrap label="转债模型价 + 双低前推逐期收益" className="lab-wrap">
          <table className="cs-table lab-table" data-testid="lab-cbond-bsdl-forward-periods">
            <thead>
              <tr>
                <th scope="col" className="lab-sticky">排序日</th>
                <th scope="col">持有区间（收盘到收盘）</th>
                <th scope="col" className="num">模型价 + 双低</th>
                <th scope="col" className="num">中证转债</th>
                <th scope="col" className="num">差<span className="lab-th-sub">百分点</span></th>
                <th scope="col" className="num">单边换手</th>
              </tr>
            </thead>
            <tbody>
              {[...periods].reverse().map(p => (
                <tr key={p.rankDate}>
                  <th scope="row" className="lab-sticky">{p.rankDate}</th>
                  <td>{p.execDate} 至 {p.until}{p.closed ? '' : '（进行中）'}</td>
                  <td className="num">{fmtPct(p.strategyReturn, 2, true)}</td>
                  <td className="num">{fmtPct(p.holdReturn, 2, true)}</td>
                  <td className="num">{pp(p.strategyReturn - p.holdReturn)}</td>
                  <td className="num">{fmtPct(p.turnover / 2, 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
    </div>
  )
}
