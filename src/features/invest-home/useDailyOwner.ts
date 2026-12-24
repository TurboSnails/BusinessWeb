// 每日决策页与投资首页深色块共用的数据：同一来源、同一参数，再交给 dailyHero 取舍，两页说法才会一致。
import { useEffect, useMemo, useState } from 'react'
import { awaitingOfficial, beijingToday } from '../combined-strategy/freshness'
import { loadCombinedStrategyDataset } from '../combined-strategy/load'
import { evaluateQqqRisk, nyClock, QQQ_PRICES_FILE, type QqqRiskState } from '../combined-strategy/qqqRisk'
import { dailyFocus, officialPlan } from '../invest-desk/decision'
import { monthEndOutlook, officialTier, type LoadedStrategy } from '../invest-desk/decisionMonthEnd'
import { loadBoards, type Board } from '../invest-desk/model'
import { useDeskPosture } from '../invest-desk/posture'
import { useEarningsTrack } from '../investment-plan/components/OwnerBooksSectionReport'
import { useOwnerMarks } from '../investment-plan/components/useOwnerMarks'
import { useOwnerValuation } from '../investment-plan/components/useOwnerValuation'
import type { OwnerMarks } from '../investment-plan/ownerMarks'
import { OWNER_PLAN_STARTED } from '../investment-plan/ownerPlan'
import { spPremiums, type PremiumReading } from '../investment-plan/ownerPlanDomestic'
import { ownerPlanDocument } from '../investment-plan/ownerPortfolio'
import { computeTracking, trackInputs } from '../investment-plan/tracking'
import { useCompositePosture } from '../macro-posture/composite/load'
import { readEquityCap } from '../macro-posture/composite/useEquityCapInput'
import { loadDataJson } from '../../utils/dataJson'
import type { OwnerSummary } from './DailyTasks'
import { holdOffTask, ownerBook, ownerCalendar, ownerTasks, premiumTask, recentReports, swingExitTasks } from './ownerModel'

const SHORT = { us: 'SPY ', qqq: 'QQQ ', cn: 'A 股', hk: '港股' }

function useRules(day: string, attempt: number) {
  const [strategy, setStrategy] = useState<LoadedStrategy | null>()
  const { data } = useDeskPosture(true, day, attempt)
  const composite = useCompositePosture(undefined, attempt)
  useEffect(() => {
    let alive = true
    loadCombinedStrategyDataset(undefined, attempt > 0).then(v => { if (alive) setStrategy(v) })
      .catch(() => { if (alive) setStrategy(null) })
    return () => { alive = false }
  }, [attempt])
  const loading = strategy === undefined || data === undefined
  const cap = readEquityCap()
  const marketDay = nyClock(new Date()).date
  const plan = useMemo(() => strategy?.freshness?.stale === false && !strategy.freshness.partial && data
    ? officialPlan(strategy.data, data.summary, marketDay, cap) : null, [strategy, data, cap, marketDay])
  const file = composite.status === 'ready' ? composite.data : null
  const monthEnd = useMemo(() => loading || composite.status === 'loading' ? null
    : monthEndOutlook(file, plan ? officialTier(strategy) : null), [loading, composite.status, file, strategy, plan])
  const awaiting = strategy ? awaitingOfficial(strategy.data.current.official, marketDay, beijingToday()) : null
  return { loading, cap, plan, monthEnd, awaiting }
}

type Row = { board: Board; focus: ReturnType<typeof dailyFocus> }
/** 市场红色提醒的名称：已看到的照说；有来源没读到时为 null，不能当成没有 */
export function marketSignals(rows: Row[] | undefined, qqq: QqqRiskState): string[] | null {
  const alerts = rows?.filter(r => r.focus.tone === 'risk').map(r => SHORT[r.board.market] + r.focus.state) ?? []
  const complete = !!rows?.length && rows.every(r => !r.board.unavailable.length) && qqq.status === 'ready'
  return alerts.length || complete ? alerts : null
}

/** 四个市场各一行；QQQ 的 200 日线回撤提醒单独读取 */
function useMarkets(day: string, attempt: number, enabled: boolean) {
  const [boards, setBoards] = useState<Board[] | null>()
  const [qqq, setQqq] = useState<QqqRiskState>({ status: 'loading' })
  useEffect(() => {
    if (!enabled) return
    const c = new AbortController()
    loadBoards('global', day, c.signal, attempt > 0).then(v => { if (!c.signal.aborted) setBoards(v) })
      .catch(() => { if (!c.signal.aborted) setBoards(null) })
    loadDataJson<unknown>(QQQ_PRICES_FILE, { signal: c.signal, fresh: attempt > 0, timeoutMs: 20_000 })
      .then(raw => { if (!c.signal.aborted) setQqq(evaluateQqqRisk(raw, new Date())) })
      .catch(() => { if (!c.signal.aborted) setQqq({ status: 'error', message: '' }) })
    return () => c.abort()
  }, [day, attempt, enabled])
  return useMemo(() => {
    const rows = boards?.map(board => ({ board, focus: dailyFocus(board, qqq) }))
    return { loading: boards === undefined, rows, signals: marketSignals(rows, qqq) }
  }, [boards, qqq])
}
export type DailyMarkets = ReturnType<typeof useMarkets>

/** 含现金的当前市值；有证券缺价时为 null，不拿部分合计冒充总额 */
export function ownerValue(marks: OwnerMarks | undefined): number | null {
  if (!marks?.hasMark) return null
  const { positions, cashUsd } = trackInputs(ownerPlanDocument().research)
  const result = computeTracking({ positions, cashUsd, book: marks.book, opening: marks.opening })
  return result.state === 'ok' && !result.excluded.length ? result.nav.at(-1) ?? null : null
}

/** 还没按方案买之前才需要盯标普基金的溢价；读不到就不提醒，不影响其他内容 */
function useSpPremium(attempt: number) {
  const [list, setList] = useState<PremiumReading[]>([])
  useEffect(() => {
    if (OWNER_PLAN_STARTED) return
    let alive = true
    loadDataJson<unknown>('qdii-funds.json', { fresh: attempt > 0, timeoutMs: 15_000 })
      .then(body => { if (alive) setList(spPremiums(body)) }).catch(() => {})
    return () => { alive = false }
  }, [attempt])
  return list
}

/**
 * attempt 大于 0 表示用户点了刷新，绕过缓存重读。
 * lazyMarkets：首页只在没有要处理的事时才需要市场提醒，到那时再读四个市场的数据。
 */
export function useDailyOwner(day: string, { attempt = 0, lazyMarkets = false }: { attempt?: number; lazyMarkets?: boolean } = {}) {
  const { loading, cap, plan, monthEnd, awaiting } = useRules(day, attempt)
  const marks = useOwnerMarks()
  const valuation = useOwnerValuation()
  const track = useEarningsTrack()
  const premiums = useSpPremium(attempt)
  const book = useMemo(() => ownerBook(marks), [marks])
  const value = useMemo(() => ownerValue(marks), [marks])
  const calendar = useMemo(() => ownerCalendar(valuation.status === 'done' ? valuation.file : valuation.status === 'loading' ? undefined : null, day), [valuation, day])
  const reports = useMemo(() => recentReports(track.status === 'done' ? track.file : null, day), [track, day])
  const tasks = useMemo(() => ownerTasks({ book, calendar, reports, monthEnd, cap, trackFailed: track.status === 'error', noPlan: !loading && !plan, plan, day, holdOff: holdOffTask(), exits: swingExitTasks(marks, day), premium: premiumTask(premiums, day) }),
    [premiums, day, marks, book, calendar, reports, monthEnd, cap, loading, track.status, plan])
  const checking = loading || !monthEnd || book.status === 'loading' || calendar.status === 'loading' || track.status === 'loading'
  const markets = useMarkets(day, attempt, !lazyMarkets || (!checking && !tasks.some(t => t.tone === 'risk' || t.tone === 'watch' || t.kind === 'month-end')))
  const { signals } = markets
  const { month: awaitMonth = '', ready = '' } = awaiting ?? {}
  const owner = useMemo((): OwnerSummary => ({
    tasks, checking, nextReview: plan?.review ?? null,
    rules: { loading, plan, monthEnd, cap, signals, awaiting: ready ? { month: awaitMonth, ready } : null },
  }), [tasks, checking, loading, plan, monthEnd, cap, signals, awaitMonth, ready])
  return { owner, book, value, calendar, reports, plan, loading, markets }
}
