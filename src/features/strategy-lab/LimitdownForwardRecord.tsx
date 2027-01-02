import React, { useCallback, useEffect, useState } from 'react'
import { decisionIssueForDisplay } from '../strategy-health/decisions'
import { LoadError, TableWrap } from '../../components/ui'
import { DataJsonError, isAbortError, loadDataJson } from '../../utils/dataJson'
import { fmtPct } from './LabTable'

/**
 * L-087 前推记录：A 股「跌停潮半仓」（L-047 C1）2026-12-01 起的逐日读数、当前仓位与逐次半仓窗口。
 * 数据由 scripts/limitdown-forward-record.mjs 每个 A 股交易日收盘后写入 public/data/limitdown-forward/l087.json；
 * 口径与判定见 docs/research/limitdown-forward-2026-11-30/SPEC.md。
 */

export const LIMITDOWN_FORWARD_FILE = 'limitdown-forward/l087.json'
const FORWARD_START = '2026-12-01'
const DECISION_EVENTS = 10
const FINAL = '2036-11-30'

/** [日期, 跌停占比, 跌停家数, 样本家数, 是否触发, 东财跌停池旁证家数] */
export type LimitdownReading = [string, number, number, number, 0 | 1, number | null]
export interface LimitdownEvent {
  firstTrigger: string | null
  lastTrigger: string | null
  triggers: number
  start: string | null
  end: string | null
  restored: string | null
  days: number
  status: 'open' | 'closed'
  through: string | null
  remainingDays: number
  strategyReturn: number | null
  holdReturn: number | null
  diff: number | null
}
interface Gates { bigDrop: boolean; E1: boolean; D1: boolean; D2: boolean; D3: boolean; events: number; relative: number }
interface Stats {
  through: string
  days: number
  strategyAnnual: number
  holdAnnual: number
  constantAnnual: number
  avgExposure: number
  strategyMaxDrawdown: number
  holdMaxDrawdown: number
}
export interface LimitdownForwardFile {
  since?: string
  readings: LimitdownReading[]
  missing: string[]
  /** 东财快照取不到、当天改用新浪快照的日子（CLARIFY-4）；只出现过东财时没有这个字段 */
  readingSources?: Record<string, string>
  state: { asOf: string | null; exposureNext: number; exposureAfter: number; lastTrigger: string | null; halfDaysLeft: number }
  summary: (Stats & { from: string; closedEvents: number }) | null
  current: Gates | null
  decision: (Gates & { kind: 'first' | 'final'; date: string; verdict: string }) | null
  events: LimitdownEvent[]
}

type State = { kind: 'loading' } | { kind: 'error'; message: string; invalid?: boolean } | { kind: 'ready'; data: LimitdownForwardFile }

const EMPTY: LimitdownForwardFile = {
  readings: [], missing: [], events: [], summary: null, current: null, decision: null,
  state: { asOf: null, exposureNext: 1, exposureAfter: 1, lastTrigger: null, halfDaysLeft: 0 },
}
const pp = (v: number | null | undefined): string => (v == null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v * 100).toFixed(2)}`)
const yes = (ok: boolean): string => (ok ? '满足' : '不满足')

function positionText(s: LimitdownForwardFile['state']): string {
  if (s.exposureNext < 1 && s.exposureAfter < 1) return `半仓窗口中：最后一次触发 ${s.lastTrigger}，从下一交易日起还有 ${s.halfDaysLeft} 个交易日按半仓计。`
  if (s.exposureNext < 1) return `半仓窗口最后一天：下一交易日仍按半仓计，收盘恢复满仓（最后一次触发 ${s.lastTrigger}）。`
  if (s.exposureAfter < 1) return `刚触发：下一交易日收盘把仓位降到 50%，之后 ${s.halfDaysLeft} 个交易日按半仓计。`
  return '满仓：不在半仓窗口里。'
}

export default function LimitdownForwardRecord(): JSX.Element {
  const [state, setState] = useState<State>({ kind: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const retry = useCallback(() => setAttempt(n => n + 1), [])

  useEffect(() => {
    const controller = new AbortController()
    setState({ kind: 'loading' })
    loadDataJson<LimitdownForwardFile>(LIMITDOWN_FORWARD_FILE, { signal: controller.signal, fresh: attempt > 0 })
      .then(data => {
        if (controller.signal.aborted) return
        const issue = decisionIssueForDisplay('limitdown', data)
        setState(issue ? { kind: 'error', invalid: true, message: issue } : { kind: 'ready', data: { ...EMPTY, ...data } })
      })
      .catch(error => {
        if (controller.signal.aborted || isAbortError(error)) return
        if (error instanceof DataJsonError && error.status === 404) setState({ kind: 'ready', data: EMPTY })
        else setState({ kind: 'error', message: error instanceof Error ? error.message : String(error) })
      })
    return () => controller.abort()
  }, [attempt])

  if (state.kind === 'loading') return <p className="ss-p" data-testid="lab-limitdown-forward-loading">前推记录读取中…</p>
  if (state.kind === 'error') {
    return <LoadError testId="lab-limitdown-forward-error" reason={state.invalid ? '前推判定与冻结记录不符，暂不展示。' : 'L-087 前推记录暂时取不到，请稍后重试。'} detail={state.message} onRetry={retry} />
  }
  const { readings, missing, events, summary, current, decision, state: pos, readingSources } = state.data
  const latest = readings.at(-1)
  const closed = events.filter(e => e.status === 'closed')

  return (
    <div data-testid="lab-limitdown-forward">
      <p className="ss-p" data-testid="lab-limitdown-forward-latest">
        {latest
          ? <>最新读数 {latest[0]}：跌停占比 <strong>{fmtPct(latest[1], 2)}</strong>（样本 {latest[3]} 只中 {latest[2]} 只跌停{latest[5] != null ? `，东财跌停池旁证 ${latest[5]} 只` : ''}），{latest[4] ? <strong>触发</strong> : '未触发'}（门槛 5%）{readingSources?.[latest[0]] === 'sina' ? '。当日东财快照在境外取不到，改用新浪全市场行情，规则不变' : ''}。</>
          : `${FORWARD_START} 起每个 A 股交易日收盘后记录一行，目前还没有读数。`}
      </p>
      <p className="ss-p" data-testid="lab-limitdown-forward-position">
        <strong>当前仓位</strong>：{positionText(pos)}
        {' '}已结束的半仓窗口 {closed.length} 个，满 {DECISION_EVENTS} 个时判定，最迟 {FINAL} 描述。
      </p>
      {missing.length > 0 && (
        <p className="ss-p" data-testid="lab-limitdown-forward-missing">漏记交易日（按未触发处理，不补录）：{missing.join('、')}。</p>
      )}
      {summary && current && (
        <p className="ss-p" data-testid="lab-limitdown-forward-summary">
          前推以来（{summary.from} 至 {summary.through}，{summary.days} 个收益日）：半仓规则年化 {fmtPct(summary.strategyAnnual, 2)}，持有沪深 300 全收益 {fmtPct(summary.holdAnnual, 2)}，
          同平均仓位（{fmtPct(summary.avgExposure, 1)}）{fmtPct(summary.constantAnnual, 2)}；最大回撤 {fmtPct(summary.strategyMaxDrawdown, 2)} 对 {fmtPct(summary.holdMaxDrawdown, 2)}。
          按判定口径的当前读数（{decision ? '只作参考，判定以冻结日为准' : '未到判定时点，不下结论'}）：持有{current.bigDrop ? '已' : '未'}遇到 20% 以上的大跌；窗口合计相对满仓 {pp(current.relative)} 个百分点（E1 {yes(current.E1)}）；
          回撤浅 3 个百分点 {yes(current.D1)}；年化比持有少不超过 1 个百分点 {yes(current.D2)}；胜过同平均仓位 {yes(current.D3)}。
        </p>
      )}
      {decision && (
        <p className="ss-p" data-testid="lab-limitdown-forward-decision">
          <strong>{decision.kind === 'final' ? '最后一次判定' : '第一次判定'}（{decision.date}，{decision.events} 个窗口）：{decision.verdict}</strong>
        </p>
      )}
      {events.length > 0 && (
        <TableWrap label="L-087 逐次半仓窗口" className="lab-wrap">
          <table className="cs-table lab-table" data-testid="lab-limitdown-forward-events">
            <thead>
              <tr>
                <th scope="col" className="lab-sticky">首次触发</th>
                <th scope="col" className="num">触发天数</th>
                <th scope="col">半仓区间</th>
                <th scope="col" className="num">持有</th>
                <th scope="col" className="num">半仓</th>
                <th scope="col" className="num">半仓 − 持有<span className="lab-th-sub">百分点，正 = 少亏或多赚</span></th>
                <th scope="col">状态</th>
              </tr>
            </thead>
            <tbody>
              {events.map(e => (
                <tr key={e.firstTrigger ?? e.start ?? String(e.days)}>
                  <th scope="row" className="lab-sticky">{e.firstTrigger ?? '—'}</th>
                  <td className="num">{e.triggers}</td>
                  <td>{e.start ?? '下一交易日收盘调仓后'} 至 {e.end ?? (e.through ? `${e.through}（进行中）` : '—')}，共 {e.days} 个交易日</td>
                  <td className="num">{fmtPct(e.holdReturn, 2)}</td>
                  <td className="num">{fmtPct(e.strategyReturn, 2)}</td>
                  <td className="num">{pp(e.diff)}</td>
                  <td>{e.status === 'closed' ? `已结束（${e.restored} 恢复满仓）` : `进行中，还剩 ${e.remainingDays} 个交易日`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
    </div>
  )
}
