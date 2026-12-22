// 投资首页深色块的数据：与每日决策页读同样的来源、同样的参数，再交给 dailyHero 取舍，两页说法才会一致。
import { useEffect, useMemo, useState } from 'react'
import { beijingToday } from '../combined-strategy/freshness'
import { loadCombinedStrategyDataset } from '../combined-strategy/load'
import { evaluateQqqRisk, QQQ_PRICES_FILE, type QqqRiskState } from '../combined-strategy/qqqRisk'
import { dailyFocus, officialPlan } from '../invest-desk/decision'
import { monthEndOutlook, officialTier, type LoadedStrategy } from '../invest-desk/decisionMonthEnd'
import { loadBoards, type Board } from '../invest-desk/model'
import { useDeskPosture } from '../invest-desk/posture'
import { useEarningsTrack } from '../investment-plan/components/OwnerBooksSectionReport'
import { ownerTargetShares } from '../investment-plan/components/OwnerRulesCard'
import { useOwnerMarks } from '../investment-plan/components/useOwnerMarks'
import { useOwnerValuation } from '../investment-plan/components/useOwnerValuation'
import type { OwnerMarks } from '../investment-plan/ownerMarks'
import { ownerPlanDocument } from '../investment-plan/ownerPortfolio'
import { computeTracking, trackInputs } from '../investment-plan/tracking'
import { useCompositePosture } from '../macro-posture/composite/load'
import { readEquityCap } from '../macro-posture/composite/useEquityCapInput'
import { loadDataJson } from '../../utils/dataJson'
import type { OwnerSummary } from './DailyTasks'
import { ownerBook, ownerCalendar, ownerTasks, recentReports } from './ownerModel'

const SHORT = { us: 'SPY ', qqq: 'QQQ ', cn: 'A 股', hk: '港股' }

function useRules(day: string) {
  const [strategy, setStrategy] = useState<LoadedStrategy | null>()
  const { data } = useDeskPosture(true, day, 0)
  const composite = useCompositePosture(undefined, 0)
  useEffect(() => {
    let alive = true
    loadCombinedStrategyDataset(undefined, false).then(v => { if (alive) setStrategy(v) })
      .catch(() => { if (alive) setStrategy(null) })
    return () => { alive = false }
  }, [])
  const loading = strategy === undefined || data === undefined
  const cap = readEquityCap()
  const plan = useMemo(() => strategy?.freshness?.stale === false && !strategy.freshness.partial && data
    ? officialPlan(strategy.data, data.summary, beijingToday(), cap) : null, [strategy, data, cap])
  const file = composite.status === 'ready' ? composite.data : null
  const monthEnd = useMemo(() => loading || composite.status === 'loading' ? null
    : monthEndOutlook(file, plan ? officialTier(strategy) : null), [loading, composite.status, file, strategy, plan])
  return { loading, cap, plan, monthEnd }
}

/** 市场红色提醒的名称；没读全时为 null，不能当成没有 */
function useSignals(day: string): string[] | null {
  const [boards, setBoards] = useState<Board[] | null>()
  const [qqq, setQqq] = useState<QqqRiskState>({ status: 'loading' })
  useEffect(() => {
    const c = new AbortController()
    loadBoards('global', day, c.signal, false).then(v => { if (!c.signal.aborted) setBoards(v) })
      .catch(() => { if (!c.signal.aborted) setBoards(null) })
    loadDataJson<unknown>(QQQ_PRICES_FILE, { signal: c.signal, timeoutMs: 20_000 })
      .then(raw => { if (!c.signal.aborted) setQqq(evaluateQqqRisk(raw, new Date())) })
      .catch(() => { if (!c.signal.aborted) setQqq({ status: 'error', message: '' }) })
    return () => c.abort()
  }, [day])
  return useMemo(() => {
    const alerts = boards?.flatMap(board => {
      const focus = dailyFocus(board, qqq)
      return focus.tone === 'risk' ? [SHORT[board.market] + focus.state] : []
    }) ?? []
    return alerts.length || (boards?.length && qqq.status === 'ready') ? alerts : null
  }, [boards, qqq])
}

/** 含现金的当前市值；有证券缺价时为 null，不拿部分合计冒充总额 */
export function ownerValue(marks: OwnerMarks | undefined): number | null {
  if (!marks?.hasMark) return null
  const { positions, cashUsd } = trackInputs(ownerPlanDocument().research)
  const result = computeTracking({ positions, cashUsd, book: marks.book, opening: marks.opening })
  return result.state === 'ok' && !result.excluded.length ? result.nav.at(-1) ?? null : null
}

export function useDailyOwner(day: string) {
  const { loading, cap, plan, monthEnd } = useRules(day)
  const signals = useSignals(day)
  const marks = useOwnerMarks()
  const valuation = useOwnerValuation()
  const track = useEarningsTrack()
  const book = useMemo(() => ownerBook(marks), [marks])
  const value = useMemo(() => ownerValue(marks), [marks])
  const calendar = useMemo(() => ownerCalendar(valuation.status === 'done' ? valuation.file : valuation.status === 'loading' ? undefined : null, day), [valuation, day])
  const reports = useMemo(() => recentReports(track.status === 'done' ? track.file : null, day), [track, day])
  const owner = useMemo((): OwnerSummary => ({
    tasks: ownerTasks({ book, calendar, reports, monthEnd, cap, trackFailed: track.status === 'error', noPlan: !loading && !plan }),
    checking: loading || !monthEnd || book.status === 'loading' || calendar.status === 'loading' || track.status === 'loading',
    nextReview: plan?.review ?? null,
    rules: { loading, plan, monthEnd, cap, stocks: ownerTargetShares().stocks, signals },
  }), [book, calendar, reports, monthEnd, cap, loading, track.status, plan, signals])
  return { owner, book, value }
}
