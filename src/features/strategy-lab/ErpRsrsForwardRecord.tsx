import React, { useCallback, useEffect, useState } from 'react'
import { decisionIssueForDisplay } from '../strategy-health/decisions'
import { LoadError, TableWrap } from '../../components/ui'
import { DataJsonError, isAbortError, loadDataJson } from '../../utils/dataJson'
import { fmtPct } from './LabTable'

/**
 * L-140 前推记录：沪深 300「股债性价比便宜时满仓，否则听光大 RSRS」（L-135 探索格 E9）2026-12-07 起的逐日信号、逐月收益与判定读数。
 * 数据由 scripts/erp-rsrs-forward-record.mjs 每个 A 股交易日收盘后写入 public/data/erp-rsrs-forward/l140.json；
 * 口径与判定见 docs/research/erp-rsrs-forward-2026-12-06/SPEC.md。
 */

export const ERP_RSRS_FORWARD_FILE = 'erp-rsrs-forward/l140.json'
const BASE = '2026-12-07'
const FIRST = '2029-12-07'
const FINAL = '2031-12-08'

/** [日期, 最高, 最低, 收盘, H00300, β, R², RSRS 值, RSRS 状态, V 所属月份, z, V, G, 标记] */
export type ErpRsrsDay = [string, number, number, number, number, number, number, number | null, 0 | 1, string, number | null, 0 | 1, 0 | 1, string[]]
interface Stat { total: number | null; annual: number | null; maxDrawdown: number | null }
interface Gates { bigDrop: boolean; D1: boolean; D2: boolean; D3: boolean; fails: boolean; verdict: string }
export interface ErpRsrsForwardFile {
  basePoint?: string
  days: ErpRsrsDay[]
  erp: Array<{ month: string; decisionDate: string; z: number | null; cheap: 0 | 1; status: 'ok' | 'missing'; note?: string }>
  nav: { dates: string[]; E9: number[]; RSRS: number[]; HOLD: number[]; K: number[] }
  summary: {
    from: string; through: string; tradingDays: number; months: number
    strategies: { E9: Stat; RSRS: Stat; HOLD: Stat; K: Stat }
    avgPosition: number; trades: number; cheapDays: number; lateRows: number; erpMissingMonths: number
  } | null
  current: Gates | null
  decision: (Gates & { kind: 'first' | 'final'; date: string }) | null
  state: {
    asOf: string | null; fromWarmup: boolean; score: number | null; rsrs: 0 | 1; erpMonth: string | null; erpZ: number | null
    cheap: 0 | 1; signal: 0 | 1; positionNext: number | null; positionAfter: number | null
  }
}

type State = { kind: 'loading' } | { kind: 'error'; message: string; invalid?: boolean } | { kind: 'ready'; data: ErpRsrsForwardFile }

const EMPTY: ErpRsrsForwardFile = {
  days: [], erp: [], nav: { dates: [], E9: [], RSRS: [], HOLD: [], K: [] }, summary: null, current: null, decision: null,
  state: { asOf: null, fromWarmup: true, score: null, rsrs: 0, erpMonth: null, erpZ: null, cheap: 0, signal: 0, positionNext: null, positionAfter: null },
}
const yes = (ok: boolean): string => (ok ? '满足' : '不满足')
const pos = (w: number | null | undefined): string => (w == null ? '—' : w >= 1 ? '满仓' : w <= 0 ? '空仓' : fmtPct(w, 0))
const z2 = (z: number | null | undefined): string => (z == null ? '—' : `${z < 0 ? '−' : ''}${Math.abs(z).toFixed(2)}`)

/** 逐月收益：每月最后一个净值点 ÷ 上月最后一个净值点（第一个月从基点起） */
export function monthlyReturns(nav: ErpRsrsForwardFile['nav']): Array<{ month: string; E9: number; RSRS: number; HOLD: number }> {
  const out: Array<{ month: string; E9: number; RSRS: number; HOLD: number }> = []
  let prev = 0
  for (let i = 1; i < nav.dates.length; i++) {
    const last = i === nav.dates.length - 1 || nav.dates[i + 1].slice(0, 7) !== nav.dates[i].slice(0, 7)
    if (!last) continue
    out.push({
      month: nav.dates[i].slice(0, 7),
      E9: nav.E9[i] / nav.E9[prev] - 1, RSRS: nav.RSRS[i] / nav.RSRS[prev] - 1, HOLD: nav.HOLD[i] / nav.HOLD[prev] - 1,
    })
    prev = i
  }
  return out
}

export default function ErpRsrsForwardRecord(): JSX.Element {
  const [state, setState] = useState<State>({ kind: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const retry = useCallback(() => setAttempt(n => n + 1), [])

  useEffect(() => {
    const controller = new AbortController()
    setState({ kind: 'loading' })
    loadDataJson<ErpRsrsForwardFile>(ERP_RSRS_FORWARD_FILE, { signal: controller.signal, fresh: attempt > 0 })
      .then(data => {
        if (controller.signal.aborted) return
        const issue = decisionIssueForDisplay('erpRsrs', data)
        setState(issue ? { kind: 'error', invalid: true, message: issue } : { kind: 'ready', data: { ...EMPTY, ...data } })
      })
      .catch(error => {
        if (controller.signal.aborted || isAbortError(error)) return
        if (error instanceof DataJsonError && error.status === 404) setState({ kind: 'ready', data: EMPTY })
        else setState({ kind: 'error', message: error instanceof Error ? error.message : String(error) })
      })
    return () => controller.abort()
  }, [attempt])

  if (state.kind === 'loading') return <p className="ss-p" data-testid="lab-erp-rsrs-forward-loading">前推记录读取中…</p>
  if (state.kind === 'error') {
    return <LoadError testId="lab-erp-rsrs-forward-error" reason={state.invalid ? '前推判定与冻结记录不符，暂不展示。' : 'L-140 前推记录暂时取不到，请稍后重试。'} detail={state.message} onRetry={retry} />
  }
  const { days, erp, nav, summary, current, decision, state: s } = state.data
  const months = monthlyReturns(nav).slice(-24).reverse()
  const missingErp = erp.filter(e => e.status === 'missing')
  const late = days.filter(d => d[13]?.includes('late')).map(d => d[0])

  return (
    <div data-testid="lab-erp-rsrs-forward">
      <p className="ss-p" data-testid="lab-erp-rsrs-forward-latest">
        {days.length
          ? <>最新信号 {s.asOf}：RSRS 值 <strong>{z2(s.score)}</strong>（{s.rsrs ? '持有' : '空仓'}，门槛 ±0.7），{s.erpMonth} 月末股债性价比 z {z2(s.erpZ)}（{s.cheap ? '便宜，满仓' : '不便宜，听 RSRS'}），目标仓位 <strong>{pos(s.signal)}</strong>。</>
          : <>{BASE} 起每个 A 股交易日收盘后记录一行，目前还没有前推读数。冻结起点（{s.asOf ?? '2026-12-04'} 收盘）：RSRS 值 {z2(s.score)}（{s.rsrs ? '持有' : '空仓'}），{s.erpMonth ?? '2026-11'} 月末股债性价比 z {z2(s.erpZ)}（{s.cheap ? '便宜' : '不便宜'}），目标仓位 {pos(s.signal)}。</>}
      </p>
      <p className="ss-p" data-testid="lab-erp-rsrs-forward-position">
        <strong>当前持仓</strong>：下一交易日按 {pos(s.positionNext)} 计{s.positionAfter != null ? `，再下一个交易日按 ${pos(s.positionAfter)} 计（收盘出信号、次日收盘调仓）` : ''}。
        满 36 个月（第一条日期不早于 {FIRST} 的记录）第一次判定，「暂未证伪」或「不确定」的满 60 个月（{FINAL} 起）再判一次。
      </p>
      {(missingErp.length > 0 || late.length > 0) && (
        <p className="ss-p" data-testid="lab-erp-rsrs-forward-flags">
          {missingErp.length > 0 && <>股债性价比没按时取得的月份（当月只听 RSRS，不补录）：{missingErp.map(e => e.month).join('、')}。</>}
          {late.length > 0 && <>晚于时限写入的交易日（信号照规则算，超过 1/10 时只描述不判定）：{late.join('、')}。</>}
        </p>
      )}
      {summary && (
        <p className="ss-p" data-testid="lab-erp-rsrs-forward-summary">
          前推以来（{summary.from} 收盘至 {summary.through}，{summary.tradingDays} 个收益日）：本规则累计 {fmtPct(summary.strategies.E9.total, 2, true)}，
          单独 RSRS {fmtPct(summary.strategies.RSRS.total, 2, true)}，持有沪深 300 全收益 {fmtPct(summary.strategies.HOLD.total, 2, true)}，
          同平均仓位（{fmtPct(summary.avgPosition, 0)}）{fmtPct(summary.strategies.K.total, 2, true)}；最大回撤 {fmtPct(summary.strategies.E9.maxDrawdown, 2)} 对持有 {fmtPct(summary.strategies.HOLD.maxDrawdown, 2)}。
          {summary.strategies.E9.annual != null && <> 年化 {fmtPct(summary.strategies.E9.annual, 2)} 对 {fmtPct(summary.strategies.HOLD.annual, 2)}。</>}
          {current && <> 按判定口径的当前读数（{decision ? '只作参考，判定以冻结日为准' : '未到判定时点，不下结论'}）：持有{current.bigDrop ? '已' : '未'}遇到 20% 以上的回撤；回撤浅 10 个百分点 {yes(current.D1)}；年化比持有少不超过 1 个百分点 {yes(current.D2)}；胜过同平均仓位 {yes(current.D3)}。</>}
        </p>
      )}
      {decision && (
        <p className="ss-p" data-testid="lab-erp-rsrs-forward-decision">
          <strong>{decision.kind === 'final' ? '最后一次判定' : '第一次判定'}（{decision.date}）：{decision.verdict}</strong>
        </p>
      )}
      {months.length > 0 && (
        <TableWrap label="L-140 逐月收益" className="lab-wrap">
          <table className="cs-table lab-table" data-testid="lab-erp-rsrs-forward-months">
            <thead>
              <tr>
                <th scope="col" className="lab-sticky">月份</th>
                <th scope="col" className="num">本规则</th>
                <th scope="col" className="num">单独 RSRS</th>
                <th scope="col" className="num">持有沪深 300</th>
              </tr>
            </thead>
            <tbody>
              {months.map(m => (
                <tr key={m.month}>
                  <th scope="row" className="lab-sticky">{m.month}</th>
                  <td className="num">{fmtPct(m.E9, 2, true)}</td>
                  <td className="num">{fmtPct(m.RSRS, 2, true)}</td>
                  <td className="num">{fmtPct(m.HOLD, 2, true)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
    </div>
  )
}
