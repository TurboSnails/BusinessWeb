import { dividendReading } from './dividendReading'
import { afterCnClose, previousLimitUp } from '../short-term-theme/moodSource'
import type { Reading as ThemeReading } from '../short-term-theme/model'
import { decisionSources, evidenceIssues } from './evidence'
import { BROAD_EXECUTION_NOTE, broadSources, postureSources, premiumSources } from './ownerEvidence'
import { shortEvidenceIssues, shortObservationSources } from './shortEvidence'
import type { RegistryRow } from '../research-registry/model'
import {
  addDays, daysBetween, hasHolidayCalendar, isTradingDay, latestReadySession, localParts,
  marketDate, MARKETS, previousTradingDay, usCloseTime,
} from '../../../scripts/lib/trading-calendar.mjs'
import { datasetFreshness, isCalendarDate, parseDatasetMeta } from '../../utils/datasetEnvelope'
import { awaitingOfficial } from '../combined-strategy/freshness'
import { TIER_EQUITY_SHARE, tierLabel } from '../combined-strategy/labels'
import { monthEndOutlook, officialTier, type LoadedStrategy } from '../invest-desk/decisionMonthEnd'
import { broadAction, broadExecution, currentBroadReading } from '../investment-plan/broadSignals'
import { currentRefill, type RefillFile } from '../investment-plan/components/refillReading'
import { PREMIUM_LINE, premiumState, spActionPremiums, withinPremium } from '../investment-plan/ownerPlanDomestic'
import { bondAdvice, currentBondWindow } from '../cbond-guide/decision'
import { guideState } from '../cbond-guide/model'
import { forwardScheduleSchema } from '../cbond-guide/types'
import { CBOND_SCHEDULE } from '../investment-plan/ownerPlan'
import { allowSimulation, currentEvidence, forwardFile, forwardMap, reviewMessage, type ForwardEvidence, type ForwardMap } from './forwardEvidence'
import type { CompositeFile } from '../macro-posture/composite/types'

export const sources = {
  strategy: 'combined-strategy', macro: 'macro-posture', refill: forwardFile('refill'), cbond: forwardFile('cbond'),
  broad: 'etf-timing-broad', dividend: 'jixing-table', hk: 'jixing-global', bonds: 'cbond-guide/market',
  premium: 'qdii-funds', theme: 'short-term-theme', breadth: 'market-mood', issuance: 'ths-tab-cbond',
} as const
export type Snapshots = Partial<Record<keyof typeof sources, unknown>>
export type Reading = {
  state: '按计划' | '只观察' | '核对' | '暂缓' | '模拟' | '待更新' | '看公告'
  action: string
  why: string
  date: string
  lines?: string[]
  priority?: boolean
  availability?: 'missing' | 'scheduled'
}
export type Recommendation = Reading & { title: string; path: string; rule: string }

const pct = (n: number) => Math.round(n * 100) + '%'
const percent = (n: number) => Number.isFinite(n) && n >= 0 && n <= 100
const waiting = (date = '', why = '资料不完整或已过期。'): Reading =>
  ({ state: '待更新', date: typeof date === 'string' ? date : '', action: '暂停按此信号操作，等新数据。', why })

// 日线只接收已收盘的数据。估值和净值按各自发布滞后展示，开盘信号必须来自最近一次收盘。
function usable(raw: unknown, now: Date, requireCnClose = false) {
  const meta = parseDatasetMeta(raw)
  if (!meta.success || meta.data.status !== 'complete' || Date.parse(meta.data.generatedAt) > now.getTime()) return false
  if (requireCnClose && !afterCnClose(meta.data, now)) return false
  const risk = datasetFreshness(meta.data, now)
  return !risk.partial && !risk.stale
}

function usRule(data: Snapshots, now: Date): Reading {
  const raw = data.strategy as LoadedStrategy['data']
  const meta = parseDatasetMeta(raw)
  if (!meta.success || !usable(raw, now) || !raw.current) return waiting()
  const official = raw.current.official
  const pending = awaitingOfficial(official, now, meta.data.generatedAt)
  const tier = officialTier({ data: raw, freshness: datasetFreshness(meta.data, now) }, now)
  if (pending) return {
    state: '待更新', availability: 'scheduled', date: pending.month,
    action: `${Number(pending.month.slice(5))} 月档位预计北京时间 ${pending.ready}公布，先等正式结果。`,
    why: '月末正在核对数据，期间不按旧比例或月内预估调仓。',
  }
  if (!tier || !Object.hasOwn(TIER_EQUITY_SHARE, tier)) {
    return waiting(official?.month, '等待美股月末正式定档，期间不按预估调仓。')
  }
  const action = `作者模拟方案中，月调资金的股票目标 ${pct(TIER_EQUITY_SHARE[tier])}。`
  const base = `${official?.month} 月末定为${tierLabel(tier)}。仅适用于美股按月调整的部分，个股和长期底仓另计。单独择时仍在观察。`
  const macro = data.macro as CompositeFile
  const close = latestReadySession('us', now, usCloseTime(marketDate('us', now)))
  const mtd = macro?.current?.tactical?.mtd
  const outlook = usable(macro, now) && mtd?.lastClose?.date === close && [mtd.average, mtd.sma10].every(Number.isFinite)
    ? monthEndOutlook(macro, tier, now) : null
  if (!outlook || outlook.status === 'unknown' || !mtd) {
    return { state: '模拟', date: official!.month, action, why: base + '最新月内预估暂不可用。' }
  }
  const change = outlook.status === 'change' ? TIER_EQUITY_SHARE[outlook.to] : null
  const forecast = change ? `月底或调至 ${pct(change)}，等正式确认。` : '保持正式比例，月底复核。'
  return { state: change ? '核对' : '模拟', date: close, action: action + forecast,
    why: base + `标普本月均价 ${Math.round(mtd.average)} 点，预估十月均线 ${Math.round(mtd.sma10)} 点。` }
}

function broadRule(raw: unknown, now: Date, held: readonly string[]): Reading {
  const file = currentBroadReading(raw, now)
  if (!file) {
    const day = latestReadySession('cn', now, '15:00')
    const date = (raw as { asOf?: string } | null)?.asOf
    return waiting(isCalendarDate(date) ? date : '', `需要 ${day} 同一天的四只 ETF 完整收盘信号。旧信号不顺延。`)
  }
  const day = file.asOf
  // 个人计划里的交易指令不直接搬到研究模拟清单。
  const lines = file.items.map(item => {
    const label = item.index + '（' + item.code + '）'
    const action = broadAction(item, held.includes(item.code), now)
    const note = action === 'buy' ? '模拟入场，限下次开盘' : action === 'missed' ? '已错过模拟入场时点'
      : action === 'sell' ? '已勾选持有，核对与模拟退出记录的差异'
        : item.holding ? '模型持有中' : '模型空仓'
    return label + ' · ' + note
  })
  const reminders = file.items.flatMap(i => {
    const act = broadAction(i, held.includes(i.code), now)
    if (!act) return []
    const run = broadExecution(i, now)
    const when = run && !run.passed ? run.day.slice(5) + ' 开盘' : ''
    if (act === 'missed') return [i.code + ' 已错过开盘，不追买']
    return [i.code + ' ' + when + (act === 'buy' ? '模拟买入' : '核对退出')]
  })
  return {
    state: '模拟', date: day, lines, priority: !!reminders.length,
    action: reminders.join('；') || (held.length ? '已勾选的持仓暂不变，不追买。' : '没有可执行的新买点，择时资金继续等。'),
    why: `${BROAD_EXECUTION_NOTE}原检验为部分确认，页面归不通过。站点比值${file.hs300Bull ? '高于' : '未高于'} 20 日均线。仅在高于均线时接受新金叉，死叉退出。按本机「我的策略」勾选的持仓模拟。`,
  }
}

function pause(review?: ForwardEvidence): Reading {
  const why = reviewMessage(review)
  return review?.state === 'failed' || review?.state === 'limited'
    ? { state: '暂缓', date: review.asOf, action: '暂停按此策略新增或调整模拟仓位。', why, priority: review.state === 'failed' }
    : waiting(review?.asOf, why)
}

function refillRule(raw: unknown, now: Date, review?: ForwardEvidence): Reading {
  if (!allowSimulation(review)) return pause(review)
  const r = currentRefill(raw as RefillFile, now)
  if (!r?.next || !usable(raw, now)) return waiting(review?.asOf, reviewMessage(review) + '。缺少当月有效的模拟配置。')
  const { eq, mf, cash } = r.next.R2
  return { state: '模拟', date: r.next.t, priority: !!r.next.refill, action: r.next.refill ? '回补已触发，模拟补足股票，不加杠杆。' : `满足 ${r.P + r.D + r.F + r.T}/4 项，暂不回补。`,
    why: reviewMessage(review) + `。本月模拟比例为股票 ${pct(eq)}、管理期货 ${pct(mf)}、现金 ${pct(cash)}。与美股宏观攻守共用预算，不能叠加。` }
}

function premiumRule(raw: unknown, now: Date): Reading {
  const { pick } = premiumState(spActionPremiums(raw, now), now)
  if (!pick) return waiting((raw as { asOf?: string } | null)?.asOf, '标普基金价格或净值无法核对，或报价已过期。')
  const high = !withinPremium(pick.premium)
  return { state: high ? '暂缓' : '核对', date: pick.date,
    action: `${pick.code} 参考溢价 ${(pick.premium * 100).toFixed(2)}%，${high ? '常规新增单先等。' : '下单前复核实时价。'}`,
    why: `标普场内基金按${pick.navDate ? pick.navDate + ' 净值' : '收盘参考净值'}估算。常规上限 ${pct(PREMIUM_LINE)}，核实最新净值、汇率与停牌公告。旧收盘价不能直接挂单，已有底仓不因溢价自动卖出。` }
}

function dividendRule(raw: unknown, now: Date, market: 'cn' | 'hk'): Reading {
  const reading = usable(raw, now) && dividendReading(raw, now, market)
  return reading || waiting('', '未取得最近收盘的完整估值，或分位与原始数据不符。')
}

function bondRule(raw: unknown, ledger: unknown, now: Date, bought: boolean, review?: ForwardEvidence): Reading {
  const advice = bondAdvice(raw, now, review)
  const { latest } = advice
  const window = currentBondWindow(now)
  const blocked = !allowSimulation(review)
  const why = reviewMessage(review) + '。' + (latest
    ? `转股溢价率中位数 ${latest.medPremium}%，历史分位 ${latest.pctPremium}%。90% 分位是风险提示，不改变原换仓规则。`
    : '资料不完整或已过期，不能判断当前估值。')
  const date = latest?.date ?? ''
  const result: Reading = {
    state: advice.state, date: date || review?.asOf || '', action: advice.action,
    why: blocked ? why : why + CBOND_SCHEDULE,
    availability: !latest || !review || review.state === 'checking' || review.state === 'invalid' ? 'missing' : undefined,
    priority: !!window || review?.state === 'failed',
  }
  const schedule = !blocked && window ? forwardScheduleSchema.safeParse(ledger) : null
  const current = schedule?.success ? guideState(schedule.data, now) : null
  const waitingList = '本期名单待公布，等名单冻结后再核对。'
  if (schedule && !current) {
    result.state = '待更新'
    result.action = '本期名单记录待核对，暂停新增和换仓。'
    result.availability = 'missing'
  } else if (current?.key === 'missed' || current?.key === 'late') {
    result.state = '暂缓'
    result.action = (current.key === 'missed' ? '本期名单已漏记' : '本期名单未在截止前核实') + '，本期不调仓。'
  } else if (current?.key === 'waiting-list') {
    result.action = advice.state === '模拟' ? waitingList : advice.action + '本期名单待公布。'
    if (advice.state === '模拟') {
      result.state = '待更新'
      result.availability = 'scheduled'
    }
  }
  // 已有持仓始终保留风险核查。模拟换仓提示只使用当期按时冻结的名单。
  if (bought) return {
    ...result, state: '核对', date, priority: !!window || blocked,
    availability: result.availability === 'scheduled' ? undefined : result.availability,
    action: (blocked ? '已勾选持有，先查强赎与信用风险。暂停新增和按名单换仓。'
      : window && current?.pending ? `${window.start} 至 ${window.end} 核对模拟换仓进度，先查名单、强赎与信用。`
        : window ? '已勾选持有，先查强赎与信用风险。' + (current?.key === 'waiting-list' ? waitingList : result.action)
          : '已勾选持有，先查强赎与信用风险。')
      + (latest ? '' : '估值待更新。'),
  }
  return result
}

function moodRule(data: Snapshots, now: Date): Reading {
  const f = data.theme as ThemeReading
  const m = f?.mood
  if (!m || !usable(f, now, true) || f.asOf !== latestReadySession('cn', now, '15:00') || m.score == null || !percent(m.score)
    || typeof m.ice !== 'boolean' || typeof m.iceFirst !== 'boolean' || (m.iceFirst && !m.ice)) return waiting(f?.asOf)
  const prev = previousLimitUp(m, f.asOf)
  if (!prev?.usable) return waiting(f.asOf, '昨涨停股样本数量或日期待核对。')
  const performance = prev.label + '，' + prev.note + (prev.value === null ? '' : `，平均涨跌 ${prev.value}%`)
  const b = data.breadth as { asOf: string; latest?: { date: string; up: number; down: number } }
  const row = b?.latest
  const breadth = usable(b, now, true) && b.asOf === f.asOf && row?.date === f.asOf && [row.up, row.down].every(n => Number.isInteger(n) && n >= 0)
    ? `上涨 ${row.up} 家，下跌 ${row.down} 家。` : '涨跌家数待同日更新。'
  return { state: '模拟', date: f.asOf,
    action: m.ice ? `${m.iceFirst ? '本轮首次' : '仍在'}冰点，观察修复，不抢反弹。` : '未触发冰点，仅记录情绪变化。',
    why: `情绪分 ${m.score}。${performance}。${breadth}下一交易日看跌停是否减少、昨日涨停股是否转强。七项研究均未通过。` }
}

function nextSession(day: string) {
  let d = addDays(day, 1)
  while (!isTradingDay('cn', d)) d = addDays(d, 1)
  return d
}

function issueRule(raw: unknown, now: Date, problem: string): Reading {
  type Issue = { name: string; applyCode: string | null; applyDate: string | null; lotDate: string | null; listDate: string | null }
  const f = raw as { asOf: string; issues: Issue[] }
  const { date, time } = localParts(now, MARKETS.cn.tz)
  if (!usable(f, now) || !Array.isArray(f.issues) || f.asOf < latestReadySession('cn', now) || f.asOf > date) {
    return waiting(f?.asOf, '发行日历待更新，直接核对券商与发行人公告。')
  }
  const events = f.issues.flatMap(i => {
    if (!i?.name || typeof i.name !== 'string') return []
    const events: string[] = []
    if (i.lotDate === date) events.push(i.name + ' 今日公布中签号，已申购请立即查缴款状态')
    if (i.listDate === date) events.push(i.name + ' 今日上市，核对到账与成交')
    if (i.applyDate === date && time < '15:00') events.push(i.name + ' 今日可查申购公告')
    return events
  })
  const next = f.issues.filter(i => isCalendarDate(i?.applyDate) && i.applyDate > date)
    .sort((a, b) => a.applyDate!.localeCompare(b.applyDate!))[0]
  return {
    state: '看公告', date: f.asOf, priority: !!events.length,
    action: events[0] || (next ? `${next.applyDate} 核对${next.name}申购公告。` : '日历暂无待申购新债，等发行公告。'),
    lines: events.slice(1),
    why: '日历可能滞后，以发行公告与券商通知为准。先查申购资格、信用和备款，不为配债买正股。' + (problem ? problem + '，仅保留发行日历。' : '首日开盘卖出仅作模拟，可能破发。'),
  }
}

function repoRule(now: Date, problem: string): Reading {
  const { date, time } = localParts(now, MARKETS.cn.tz)
  const open = isTradingDay('cn', date) && time < '15:30'
  const order = open ? date : nextSession(date)
  const use = nextSession(order)
  const withdraw = nextSession(use)
  if (![date, order, use, withdraw].every(d => hasHolidayCalendar('cn', d))) return waiting(date, '交易日历待补全，请向券商核实。')
  if (problem) return {
    state: '核对', date: order, action: `仅查交收日，一天期预计计息 ${daysBetween(use, withdraw)} 天。`,
    why: `${problem}，暂停时段比较。按交易日历估算，${order} 成交预计 ${use} 可用、${withdraw} 可取。以券商为准。`,
  }
  const live = open && time >= '13:00'
  return { state: live ? '核对' : '只观察', date: order, priority: live,
    action: `${live ? '午后可比价' : order.slice(5) + ' 午后再看'}，一天期预计计息 ${daysBetween(use, withdraw)} 天。`,
    why: `按北京时间，${order} 成交预计 ${use} 可用、${withdraw} 可取。只比较确定闲置的现金，核对 GC001 与 R-001 扣费后利息及券商交收日。没有实时利率，午后比价未验证实际成交。` }
}

// 沿用已公布的春节休市区间，只计算观察日期，不生成期货委托。
function springRule(now: Date): Reading {
  const day = marketDate('cn', now)
  for (const [start, end] of MARKETS.cn.closed) {
    if (Number(start.slice(5, 7)) > 2 || daysBetween(start, end) < 5) continue
    let enter = start, exit = end
    for (let i = 0; i < 3; i++) enter = previousTradingDay('cn', enter)
    for (let i = 0; i < 4; i++) exit = nextSession(exit)
    if (day > exit) continue
    return { state: '模拟', date: enter, action: day < enter ? '未到春节窗口，暂不参与。' : '仅复盘两腿同步成交与滑点。',
      why: `按 A 股日历估算，观察 ${enter} 至 ${exit} 的开盘价差。做多中证 500、做空沪深 300 仅有 11 次历史样本，须另核对中金所日历。` }
  }
  return { ...waiting('', '下一次春节休市安排待公布。'), availability: 'scheduled' } as const
}

// 等待公布的休市日不是数据故障。已有持仓即使缺估值，也仍要核对换仓。
export const needsUpdate = (item: Reading) => item.availability === 'missing'
  || (item.state === '待更新' && item.availability !== 'scheduled')

export function dailyRecommendations(data: Snapshots, now: Date, held: readonly string[] = [], bought = false,
  evidence: ForwardMap = forwardMap(data, now, ['refill', 'cbond']),
  registry?: { rows: readonly RegistryRow[]; issue?: string }) {
  function problem(ids: readonly number[] | 265 | 267 | 354) {
    if (!registry || registry.issue) return registry?.issue || '尚未核对研究登记'
    const issues = typeof ids === 'number'
      ? shortEvidenceIssues(registry.rows, shortObservationSources(ids)) : evidenceIssues(registry.rows, ids)
    return issues.join('，')
  }
  function row(title: string, rule: string, path: string, read: () => Reading, ids?: readonly number[] | 267): Recommendation {
    const issue = ids && problem(ids)
    if (issue) return { title, rule: '查看原始资料', path, ...waiting('', issue + '，暂停引用原判断。') }
    let result: Reading
    try { result = read() } catch { result = waiting() }
    return { title, rule, path, ...result }
  }
  const short = '/invest/short-term-theme#st-ranking'
  // 交收日历和中签缴款独立于研究。研究失效时不能撤掉现有义务。
  const repoIssue = problem(265), issuanceIssue = problem(354)
  return {
    long: [
      row('美股宽基 · 宏观攻守', '作者模拟规则 v2.2', '/invest/strategy', () => usRule(data, now), postureSources),
      row('四宽基择时', 'L-004 部分通过 / L-056 页面归不通过', '/invest/my-rules#rule-broad', () => broadRule(data.broad, now, held), broadSources),
      row('红利低波底仓', 'L-149 描述 / L-152 探索', '/invest/strategy-lab?tab=all#lab-rank-l152', () => dividendRule(data.dividend, now, 'cn'), [53, 149, ...decisionSources.cn]),
      row('可转债双低', 'L-093 · 历史部分成立', '/invest/strategy-health?strategy=cbond-l093', () => bondRule(data.bonds, data.cbond, now, bought, currentEvidence('cbond', evidence.cbond, registry))),
      row('谷底回补与管理期货', 'L-078 / L-086 · 分项核对', '/invest/strategy-health?strategy=refill-l086', () => refillRule(data.refill, now, currentEvidence('refill', evidence.refill, registry))),
      row('港股高股息', 'L-098 · 限港股额度', '/invest/verified?tab=hk-dividend', () => dividendRule(data.hk, now, 'hk'), decisionSources.hk),
    ],
    short: [
      row('跨境基金溢价', '标普 500 · 下单检查', '/invest/my-rules#ip-owner-plan-domestic-title', () => premiumRule(data.premium, now), premiumSources),
      row('A 股冰点修复', 'L-159 · 未通过', '/invest/short-term-theme', () => moodRule(data, now), [159]),
      row('闲钱逆回购', repoIssue ? '仅核对交收日' : 'L-265 · 交易日历', short, () => repoRule(now, repoIssue)),
      row('可转债信用申购', issuanceIssue ? '仅核对发行日历' : 'L-354 · 核对发行日历', '/ths-mood/cbond', () => issueRule(data.issuance, now, issuanceIssue)),
      row('春节期指配对', 'L-267 · 观察日历', short, () => springRule(now), 267),
    ],
  }
}
