import { useIdleAfter } from '../../hooks/useIdleAfter'
import { useMinuteClock } from '../../utils/useMinuteClock'
// 每日决策页与投资首页深色块共用的数据：同一来源、同一参数，再交给 dailyHero 取舍，两页说法才会一致。
import { useEffect, useMemo, useState } from 'react'
import { awaitingOfficial } from '../combined-strategy/freshness'
import { loadCombinedStrategyDataset } from '../combined-strategy/load'
import { evaluateQqqRisk, nyClock, QQQ_PRICES_FILE, type QqqRiskState } from '../combined-strategy/qqqRisk'
import { prices } from '../invest-desk/structure'
import { dailyFocus, officialPlan } from '../invest-desk/decision'
import { monthEndOutlook, officialTier, type LoadedStrategy, type MonthEnd } from '../invest-desk/decisionMonthEnd'
import type { Board } from '../invest-desk/model'
import { loadMarketBoards } from '../invest-desk/loadMarketBoards'
import { useDeskPosture } from '../invest-desk/posture'
import { useEarningsTrack } from '../investment-plan/components/OwnerBooksSectionReport'
import { useOwnerMarks } from '../investment-plan/components/useOwnerMarks'
import { useOwnerValuation } from '../investment-plan/components/useOwnerValuation'
import type { OwnerMarks } from '../investment-plan/ownerMarks'
import type { MacroSnapshot } from '../macro/indicators'
import { riskAssessment, STAGE_PLAIN } from '../macro/riskStage'
import { useDomesticProgress } from '../investment-plan/domesticProgress'
import { alertsSchema, forwardSchema } from '../cbond-guide/types'
import { broadReading, type BroadFile } from '../investment-plan/broadSignals'
import { lastReading, quality, refillShares, useRuleFile, type RefillFile } from '../investment-plan/components/refillReading'
import { previousTradingDay, latestReadySession } from '../../../scripts/lib/trading-calendar.mjs'
import { cautiousShare, spPremiums, type PremiumReading } from '../investment-plan/ownerPlanDomestic'
import { ownerPlanDocument } from '../investment-plan/ownerPortfolio'
import { computeTracking, trackInputs } from '../investment-plan/tracking'
import { useCompositePosture } from '../macro-posture/composite/load'
import { readEquityCap } from '../macro-posture/composite/useEquityCapInput'
import { loadDataJson } from '../../utils/dataJson'
import { loadDataSlice } from '../../utils/dataSlice'
import type { OwnerSummary } from './DailyTasks'
import type { Task } from './dailyHero'
import { BIG_DROP_TASK, broadTasks, cbondTasks, holdOffTask, ownerBook, ownerCalendar, ownerTasks, premiumTask, recentReports, startTask, swingExitTasks, yearlyTask } from './ownerModel'
import { nextDates } from './dateList'

const SHORT = { us: 'SPY ', qqq: 'QQQ ', cn: 'A 股', hk: '港股' }

function useRules(day: string, attempt: number, recentPosture: boolean) {
  const [strategy, setStrategy] = useState<LoadedStrategy | null>()
  const { data } = useDeskPosture(true, day, attempt, recentPosture)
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
  const awaiting = strategy ? awaitingOfficial(strategy.data.current.official) : null
  const spDrop = !!data && !data.summary.stale && !data.summary.partial &&
    monthDrop(data.file.rows, marketDay)
  return { loading, cap, plan, monthEnd, awaiting, spDrop }
}

/** 没有高点读数时，用当月收盘与上月最后一个收盘比。 */
export function monthDrop(rows: readonly (readonly [string, number, ...unknown[]])[], day: string) {
  const latest = rows.at(-1)
  if (!latest || latest[0].slice(0, 7) !== day.slice(0, 7) || latest[0] > day) return false
  const priorDay = previousTradingDay('us', day.slice(0, 7) + '-01')
  const prior = rows.find(r => r[0] === priorDay)
  return !!prior && latest[1] < prior[1] * 0.9
}

export const belowDropLine = (change: number) => change < -0.1 - Number.EPSILON

type Row = { board: Board; focus: ReturnType<typeof dailyFocus> }
/** 市场红色提醒的名称：已看到的照说；有来源没读到时为 null，不能当成没有 */
export function marketSignals(rows: Row[] | undefined, qqq: QqqRiskState): string[] | null {
  const alerts = rows?.filter(r => r.focus.tone === 'risk').map(r => SHORT[r.board.market] + r.focus.state) ?? []
  const complete = !!rows?.length && rows.every(r => !r.board.unavailable.length) && qqq.status === 'ready'
  return alerts.length || complete ? alerts : null
}

/** 四个市场各一行；QQQ 的 200 日线回撤提醒单独读取 */
function useMarkets(day: string, attempt: number, enabled: boolean, near: boolean) {
  const [fallbackDrop, setFallbackDrop] = useState(false)
  const [boards, setBoards] = useState<Board[] | null>()
  const [qqq, setQqq] = useState<QqqRiskState>({ status: 'loading' })
  useEffect(() => {
    if (!enabled || !near) return
    const c = new AbortController()
    loadMarketBoards('global', day, c.signal, attempt > 0).then(v => { if (!c.signal.aborted) setBoards(v) })
      .catch(() => { if (!c.signal.aborted) setBoards(null) })
    return () => c.abort()
  }, [day, attempt, enabled, near])
  useEffect(() => {
    if (!enabled) return
    const c = new AbortController()
    loadDataSlice<unknown>('portfolio-prices-recent/QQQ.json', QQQ_PRICES_FILE, body => Array.isArray(body.dates), { signal: c.signal, fresh: attempt > 0, timeoutMs: 20_000 })
      .then(raw => {
        if (c.signal.aborted) return
        const risk = evaluateQqqRisk(raw, new Date())
        if (risk.status !== 'ready') {
          const daily = prices('qqq', { 'portfolio-prices/QQQ': raw }).filter(([date]) => date <= day)
          setFallbackDrop(!!daily.length && daily.at(-1)![0] >= latestReadySession('us') && monthDrop(daily, nyClock(new Date()).date))
        }
        setQqq(risk)
      })
      .catch(() => { if (!c.signal.aborted) setQqq({ status: 'error', message: '' }) })
    return () => c.abort()
  }, [day, attempt, enabled])
  return useMemo(() => {
    const rows = boards?.map(board => ({ board, focus: dailyFocus(board, qqq) }))
    const qqqDrop = qqq.status === 'ready' ? belowDropLine(qqq.reading.drawdown)
      : fallbackDrop
    return { loading: boards === undefined, riskLoading: qqq.status === 'loading', rows, qqqDrop, signals: marketSignals(rows, qqq) }
  }, [boards, qqq, fallbackDrop])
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
function useSpPremium(attempt: number, enabled: boolean) {
  const [list, setList] = useState<PremiumReading[]>()
  useEffect(() => {
    let alive = true
    if (!enabled) return
    loadDataJson<unknown>('qdii-funds.json', { fresh: attempt > 0, timeoutMs: 15_000 })
      .then(body => { if (alive) setList(spPremiums(body)) }).catch(() => { if (alive) setList([]) })
    return () => { alive = false }
  }, [attempt, enabled])
  return list
}

/** 境内方案里规则②③④要做的事：只在自己记过买入以后才去读信号 */
function useDomesticTasks(attempt: number, enabled: boolean, monthEnd: MonthEnd | null, plan: ReturnType<typeof officialPlan>) {
  const { bought, held, capital, started } = useDomesticProgress()
  const now = useMinuteClock()
  const monthlyBought = bought.includes('refill')
  const bothBought = monthlyBought && bought.includes('hold')
  const premiums = useSpPremium(attempt, enabled && !bothBought)
  const file = (path: string, wanted: boolean) => enabled && wanted ? path : null
  const refill = useRuleFile<RefillFile>(file('refill-shadow/l086.json', true), undefined, attempt)
  const broadFile = useRuleFile<BroadFile>(file('etf-timing-broad.json', started), undefined, attempt)
  const cbondBought = bought.includes('cbond')
  const forward = useRuleFile<unknown>(file('cbond-forward/l093.json', cbondBought), undefined, attempt)
  const alerts = useRuleFile<unknown>(file('cbond-guide/alerts.json', cbondBought), undefined, attempt)
  const premium = useMemo(() => bothBought || !premiums ? null
    : premiumTask(premiums, now, { careful: cautiousShare(monthEnd, lastReading(refill)?.next?.refill === 1), capital, holdBought: bought.includes('hold') }), [bothBought, premiums, now, monthEnd, refill, capital, bought])
  const shares = useMemo(() => monthlyBought && plan ? refillShares(refill, plan.date) : null, [monthlyBought, plan, refill])
  const domestic = useMemo(() => [
    yearlyTask(started, now),
    ...broadTasks({ file: broadFile && broadReading(broadFile), stale: quality(broadFile) === '待更新', held, started, capital, now }),
    ...cbondTasks({ bought, started, capital, now, forward: forwardSchema.safeParse(forward).data, alerts: alertsSchema.safeParse(alerts).data }),
    startTask(bought, now),
  ].filter(task => task !== null), [started, now, broadFile, held, capital, bought, forward, alerts])
  return { now, bought, held, capital, shares, premium, domestic, monthlyBought, loading: enabled && !bothBought && !premiums || (started && broadFile === undefined) }
}

/** 市场快览首屏的个股预警也列进每日决策，两页说法才对得上 */
export function stockWarning(snap: MacroSnapshot | null | undefined): Task | null {
  if (!snap?.series) return null
  const { stage, valid } = riskAssessment(snap)
  if (!stage || !valid || !stage.level) return null
  const { title, action } = STAGE_PLAIN[stage.level]
  return { title, note: `${action}只管新买个股，不改股票比例。`, to: '/watch', tone: 'info' }
}

/** 个股预警只看最新读数 */
function useLatestMacro(enabled: boolean, attempt: number) {
  const [snap, setSnap] = useState<MacroSnapshot | null>()
  useEffect(() => {
    let alive = true
    setSnap(undefined)
    if (!enabled) return
    loadDataSlice<MacroSnapshot>('macro-us-latest.json', 'macro-us.json', body => !!body.series, { fresh: attempt > 0, timeoutMs: 15_000 })
      .then(body => { if (alive) setSnap(body ?? null) }).catch(() => { if (alive) setSnap(null) })
    return () => { alive = false }
  }, [enabled, attempt])
  return snap
}

/**
 * attempt 大于 0 表示用户点了刷新，绕过缓存重读。
 * lazyMarkets：首页只在没有要处理的事时才需要市场提醒，到那时再读四个市场的数据；个股预警也只在每日决策页读。
 */
export function useDailyOwner(day: string, { attempt = 0, lazyMarkets = false, nearMarkets = true, recentPosture = false }: { attempt?: number; lazyMarkets?: boolean; nearMarkets?: boolean; recentPosture?: boolean } = {}) {
  const { loading, cap, plan, monthEnd, awaiting, spDrop } = useRules(day, attempt, recentPosture)
  const rulesReady = useIdleAfter(!loading && monthEnd !== null)
  const marks = useOwnerMarks(rulesReady)
  const valuation = useOwnerValuation(rulesReady)
  const track = useEarningsTrack(rulesReady, true)
  const { now, bought, held, capital, shares, premium, domestic, monthlyBought, loading: domesticLoading } = useDomesticTasks(attempt, rulesReady, monthEnd, plan)
  const book = useMemo(() => ownerBook(marks), [marks])
  const value = useMemo(() => ownerValue(marks), [marks])
  const calendar = useMemo(() => ownerCalendar(valuation.status === 'done' ? valuation.file : valuation.status === 'loading' ? undefined : null, day), [valuation, day])
  const reports = useMemo(() => recentReports(track.status === 'done' ? track.file : null, day), [track, day])
  const tasks = useMemo(() => ownerTasks({ book, calendar, reports, monthEnd, cap, trackFailed: track.status === 'error', noPlan: !loading && !plan, plan, day, holdOff: holdOffTask(), exits: swingExitTasks(marks, day), premium, domestic, bought, capital, shares }),
    [premium, domestic, bought, capital, shares, day, marks, book, calendar, reports, monthEnd, cap, loading, track.status, plan])
  const ownerPending = !rulesReady || !!marks?.historyPending || domesticLoading || book.status === 'loading' || calendar.status === 'loading' || track.status === 'loading'
  const needsSignals = !lazyMarkets || (!ownerPending && !tasks.some(t => t.tone === 'risk' || t.tone === 'watch' || t.kind === 'month-end'))
  const markets = useMarkets(day, attempt, rulesReady && needsSignals, nearMarkets && !ownerPending)
  const checking = ownerPending || (needsSignals && markets.riskLoading && !spDrop)
  const { signals } = markets
  const macro = useLatestMacro(rulesReady && !lazyMarkets, attempt)
  const stock = useMemo(() => stockWarning(macro), [macro])
  const { month: awaitMonth = '', ready = '' } = awaiting ?? {}
  const bigDrop = spDrop || markets.qqqDrop
  const owner = useMemo((): OwnerSummary => ({
    tasks: [...tasks, ...(stock ? [stock] : []), ...(bigDrop ? [BIG_DROP_TASK] : [])], checking, nextReview: plan?.review ?? null,
    rules: { loading, monthlyBought, plan, monthEnd, cap, signals, awaiting: ready ? { month: awaitMonth, ready } : null },
  }), [tasks, stock, bigDrop, checking, loading, plan, monthEnd, cap, signals, awaitMonth, ready, monthlyBought])
  const dates = useMemo(() => checking ? null : nextDates({
    now, officialMonth: awaitMonth || (plan?.review?.slice(0, 7) ?? null), monthEnd, bought, capital, premiumReady: premium?.tone === 'watch',
    report: calendar.status === 'ready' ? calendar.next : null,
  }), [checking, now, awaitMonth, plan, monthEnd, bought, capital, premium, calendar])
  return { owner, dates, rulesReady, book, value, calendar, reports, plan, loading, markets, boughtCount: bought.length, heldCount: held.length }
}
