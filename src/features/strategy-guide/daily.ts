import {
  addDays, daysBetween, hasHolidayCalendar, isTradingDay, latestReadySession, localParts,
  marketDate, MARKETS, previousTradingDay, usCloseTime,
} from '../../../scripts/lib/trading-calendar.mjs'
import { datasetFreshness, isCalendarDate, parseDatasetMeta } from '../../utils/datasetEnvelope'
import { awaitingOfficial } from '../combined-strategy/freshness'
import { TIER_EQUITY_SHARE, tierLabel } from '../combined-strategy/labels'
import { monthEndOutlook, officialTier, type LoadedStrategy } from '../invest-desk/decisionMonthEnd'
import { broadAction, broadExecution, broadLine, broadReading, type BroadFile } from '../investment-plan/broadSignals'
import { lastReading, type RefillFile } from '../investment-plan/components/refillReading'
import { BROAD_ETFS, PREMIUM_LINE, premiumState, spPremiums } from '../investment-plan/ownerPlanDomestic'
import { CBOND_SCHEDULE, CBOND_SWITCH_DAYS } from '../investment-plan/ownerPlan'
import type { CompositeFile } from '../macro-posture/composite/types'

export const sources = {
  strategy: 'combined-strategy', macro: 'macro-posture', refill: 'refill-shadow/l086',
  broad: 'etf-timing-broad', dividend: 'jixing-table', hk: 'jixing-global', bonds: 'cbond-guide/market',
  premium: 'qdii-funds', theme: 'short-term-theme', breadth: 'market-mood', issuance: 'ths-tab-cbond',
} as const
export type Snapshots = Partial<Record<keyof typeof sources, unknown>>
export type Reading = {
  state: '按计划' | '核对' | '暂缓' | '模拟' | '待更新' | '看公告'
  action: string
  why: string
  date: string
  lines?: string[]
  priority?: boolean
}
export type Recommendation = Reading & { title: string; path: string; rule: string }

const pct = (n: number) => Math.round(n * 100) + '%'
const percent = (n: number) => Number.isFinite(n) && n >= 0 && n <= 100
const waiting = (date = '', why = '资料不完整或已过期。'): Reading =>
  ({ state: '待更新', date: typeof date === 'string' ? date : '', action: '暂停按此信号操作，等新数据。', why })

// 日线只接收已收盘的数据。估值和净值按各自发布滞后展示，开盘信号必须来自最近一次收盘。
function usable(raw: unknown, now: Date) {
  const meta = parseDatasetMeta(raw)
  if (!meta.success || meta.data.status !== 'complete' || Date.parse(meta.data.generatedAt) > now.getTime()) return false
  const risk = datasetFreshness(meta.data, now)
  return !risk.partial && !risk.stale
}

function usRule(data: Snapshots, now: Date): Reading {
  const raw = data.strategy as LoadedStrategy['data']
  const meta = parseDatasetMeta(raw)
  if (!meta.success || !usable(raw, now) || !raw.current) return waiting()
  const official = raw.current.official
  const pending = awaitingOfficial(official, now)
  const tier = officialTier({ data: raw, freshness: datasetFreshness(meta.data, now) }, marketDate('us', now))
  if (pending || !tier || !Object.hasOwn(TIER_EQUITY_SHARE, tier)) {
    return waiting(official?.month, '等待美股月末正式定档，期间不按预估调仓。')
  }
  const action = `按月调整的资金中，股票目标 ${pct(TIER_EQUITY_SHARE[tier])}。`
  const base = `${official?.month} 月末定为${tierLabel(tier)}。仅适用于美股按月调整的部分，个股和长期底仓另计。`
  const macro = data.macro as CompositeFile
  const close = latestReadySession('us', now, usCloseTime(marketDate('us', now)))
  const mtd = macro?.current?.tactical?.mtd
  const outlook = usable(macro, now) && mtd?.lastClose?.date === close && [mtd.average, mtd.sma10].every(Number.isFinite)
    ? monthEndOutlook(macro, tier, now) : null
  if (!outlook || outlook.status === 'unknown' || !mtd) {
    return { state: '按计划', date: official!.month, action, why: base + '最新月内预估暂不可用。' }
  }
  const change = outlook.status === 'change' ? TIER_EQUITY_SHARE[outlook.to] : null
  const forecast = change ? `月底或调至 ${pct(change)}，等正式确认。` : '保持正式比例，月底复核。'
  return { state: change ? '核对' : '按计划', date: close, action: action + forecast,
    why: base + `标普本月均价 ${Math.round(mtd.average)} 点，预估十月均线 ${Math.round(mtd.sma10)} 点。` }
}

function broadRule(raw: unknown, now: Date, held: readonly string[]): Reading {
  const file = broadReading(raw as BroadFile)
  const day = latestReadySession('cn', now, '15:00')
  if (!file || !usable(raw, now) || file.asOf !== day || typeof file.hs300Bull !== 'boolean'
      || file.items.length !== BROAD_ETFS.length || !BROAD_ETFS.every(e => file.items.some(i => i.code === e.code))
      || file.items.some(i => i.date !== day || (i.pending && (i.lastSignal?.date !== day || i.lastSignal.side !== i.pending))
        || (i.pending === 'buy' && (!file.hs300Bull || i.holding)) || (i.pending === 'sell' && !i.holding))) {
    return waiting(file?.asOf, `需要 ${day} 同一天的四只 ETF 完整收盘信号。旧信号不顺延。`)
  }
  const lines = file.items.map(i => broadLine(i, day, held.includes(i.code), now))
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
    why: `沪深 300 ETF 与红利 ETF 的比值${file.hs300Bull ? '高于' : '未高于'} 20 日均线。仅在高于均线时接受新金叉，死叉退出。按本机「我的策略」勾选的持仓模拟。`,
  }
}

function refillRule(raw: unknown, now: Date): Reading {
  const r = lastReading(raw as RefillFile)
  if (!r?.next || !usable(raw, now) || r.next.t !== marketDate('us', now).slice(0, 7)) return waiting(r?.m)
  const { eq, mf, cash } = r.next.R2
  return { state: '模拟', date: r.next.t, priority: !!r.next.refill, action: r.next.refill ? '回补已触发，模拟补足股票，不加杠杆。' : `满足 ${r.P + r.D + r.F + r.T}/4 项，暂不回补。`,
    why: `本月模拟比例为股票 ${pct(eq)}、管理期货 ${pct(mf)}、现金 ${pct(cash)}。与美股宏观攻守共用预算，不能叠加。` }
}

function premiumRule(raw: unknown, now: Date): Reading {
  const q = raw as { asOf: string; navCheck?: { mismatches?: unknown[] } }
  if (!usable(q, now) || q.navCheck?.mismatches?.length) return waiting(q?.asOf)
  const { pick } = premiumState(spPremiums(q).filter(p => p.date === q.asOf && Number.isFinite(p.premium)), now)
  if (!pick) return waiting(q.asOf)
  const high = pick.premium > PREMIUM_LINE
  return { state: high ? '暂缓' : '核对', date: pick.date,
    action: `${pick.code} 参考溢价 ${(pick.premium * 100).toFixed(2)}%，${high ? '常规新增单先等。' : '下单前复核实时价。'}`,
    why: `标普场内基金按${pick.navDate ? pick.navDate + ' 净值' : '收盘参考净值'}估算。常规上限 ${pct(PREMIUM_LINE)}，核实最新净值、汇率与停牌公告。旧收盘价不能直接挂单，已有底仓不因溢价自动卖出。` }
}

function dividendRule(raw: unknown, now: Date, hk: boolean): Reading {
  type Row = { code?: string; key?: string; date: string; pePct: number; pe: number; status: string; state: string; dy: number; carried?: boolean }
  const input = raw as { asOf: string; rows?: Row[]; hk?: { rows: Row[] } }
  const row = hk ? input?.hk?.rows?.find(r => r.key === 'hshdyi') : input?.rows?.find(r => r.code === 'H30269')
  const market = hk ? 'hk' : 'cn'
  if (!row || !usable(input, now) || row.date !== input.asOf || row.carried || !isCalendarDate(row.date)
    || row.date > latestReadySession(market, now, hk ? '16:00' : '15:00')) return waiting(row?.date)
  if (hk) {
    if (!Number.isFinite(row.dy) || !['正常', '高估', '低估'].includes(row.state)) return waiting(row.date)
    return { state: row.state === '高估' ? '暂缓' : '核对', date: row.date,
      action: row.state === '高估' ? '保留原有港股额度，暂不追高。' : '只在已有港股额度内比较基金成本。',
      why: `恒生高股息率指数股息率 ${row.dy}%，站内估值为${row.state}。与 A 股红利合并核对行业集中度，分红可能下调。` }
  }
  if (!Number.isFinite(row.pe) || !percent(row.pePct * 100) || !['high', 'normal', 'low'].includes(row.status)) return waiting(row.date)
  return { state: row.status === 'high' ? '暂缓' : '核对', date: row.date,
    action: row.status === 'high' ? '512890 底仓按计划持有，新增不追高。' : '低于原定比例时再分批补足，不超配。',
    why: `红利低波指数市盈率 ${row.pe} 倍，历史分位 ${(row.pePct * 100).toFixed(1)}%。L-152 各半组合仍在探索，估值仅供复核。` }
}

function bondRule(raw: unknown, now: Date, bought: boolean): Reading {
  const file = raw as { asOf: string; latest?: { date: string; medPremium: number; pctPremium: number } }
  const b = file?.latest
  if (!b || !usable(file, now) || b.date !== file.asOf || b.date !== latestReadySession('cn', now, '15:00')
    || !Number.isFinite(b.medPremium) || !percent(b.pctPremium)) return waiting(b?.date)
  const expensive = b.pctPremium >= 90
  const day = marketDate('cn', now)
  const first = day.slice(0, 7) + '-01'
  const start = nextSession(previousTradingDay('cn', first))
  let end = start
  for (let i = 1; i < CBOND_SWITCH_DAYS; i++) end = nextSession(end)
  const switching = bought && day <= end && b.date < end && hasHolidayCalendar('cn', first)
  const monthEnd = nextSession(b.date).slice(0, 7) !== b.date.slice(0, 7)
  const action = switching ? `${start} 至 ${end} 核对换仓进度，先查名单、强赎与信用。`
    : bought ? '已勾选持有，按月核对名单、强赎与信用。'
      : expensive ? '估值偏高，新开仓先等，已有仓按月复核。' : '月底核对名单、强赎与信用，只用预留额度。'
  return { state: expensive && !bought ? '暂缓' : '核对', date: b.date, priority: switching || monthEnd,
    action,
    why: `转股溢价率中位数 ${b.medPremium}%，历史分位 ${b.pctPremium}%。90% 分位是风险提示，不改变原换仓规则。${CBOND_SCHEDULE}` }
}

function moodRule(data: Snapshots, now: Date): Reading {
  const f = data.theme as { asOf: string; mood: { score: number; ice: boolean; iceFirst: boolean; prevLimitUpToday: number } }
  const m = f?.mood
  if (!m || !usable(f, now) || f.asOf !== latestReadySession('cn', now, '15:00') || !percent(m.score)
    || typeof m.ice !== 'boolean' || !Number.isFinite(m.prevLimitUpToday)) return waiting(f?.asOf)
  const b = data.breadth as { asOf: string; latest?: { date: string; up: number; down: number } }
  const row = b?.latest
  const breadth = usable(b, now) && b.asOf === f.asOf && row?.date === f.asOf && [row.up, row.down].every(Number.isInteger)
    ? `上涨 ${row.up} 家，下跌 ${row.down} 家。` : '涨跌家数待同日更新。'
  return { state: '模拟', date: f.asOf,
    action: m.ice ? `${m.iceFirst ? '本轮首次' : '仍在'}冰点，观察修复，不抢反弹。` : '未触发冰点，仅记录情绪变化。',
    why: `情绪分 ${m.score}，昨日涨停股平均涨跌 ${m.prevLimitUpToday}%。${breadth}下一交易日看跌停是否减少、昨日涨停股是否转强。七项研究均未通过。` }
}

function nextSession(day: string) {
  let d = addDays(day, 1)
  while (!isTradingDay('cn', d)) d = addDays(d, 1)
  return d
}

function issueRule(raw: unknown, now: Date): Reading {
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
    why: '日历可能滞后，以发行公告与券商通知为准。先查申购资格、信用和备款，不为配债买正股。首日开盘卖出仅作模拟，可能破发。',
  }
}

function repoRule(now: Date): Reading {
  const { date, time } = localParts(now, MARKETS.cn.tz)
  const open = isTradingDay('cn', date) && time < '15:30'
  const order = open ? date : nextSession(date)
  const use = nextSession(order)
  const withdraw = nextSession(use)
  if (![date, order, use, withdraw].every(d => hasHolidayCalendar('cn', d))) return waiting(date, '交易日历待补全，请向券商核实。')
  const live = open && time >= '13:00'
  return { state: live ? '核对' : '按计划', date: order, priority: live,
    action: `${live ? '午后可比价' : order.slice(5) + ' 午后再看'}，一天期预计计息 ${daysBetween(use, withdraw)} 天。`,
    why: `按北京时间，${order} 成交预计 ${use} 可用、${withdraw} 可取。只比较确定闲置的现金，核对 GC001 与 R-001 扣费后利息及券商交收日。无实时利率。` }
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
  return waiting('', '下一次春节休市安排待公布。')
}

export function dailyRecommendations(data: Snapshots, now: Date, held: readonly string[] = [], bought = false) {
  function row(title: string, rule: string, path: string, read: () => Reading): Recommendation {
    let result: Reading
    try { result = read() } catch { result = waiting() }
    return { title, rule, path, ...result }
  }
  const short = '/invest/short-term-theme#st-ranking'
  return {
    long: [
      row('美股宽基 · 宏观攻守', '正式月度规则 v2.2', '/invest/strategy', () => usRule(data, now)),
      row('四宽基择时', 'L-004 / L-056 · 验证中', '/invest/my-rules#rule-broad', () => broadRule(data.broad, now, held)),
      row('红利低波底仓', 'L-152 · 探索', '/invest/strategy-lab?tab=all#lab-rank-l152', () => dividendRule(data.dividend, now, false)),
      row('可转债双低', 'L-093 · 部分成立', '/invest/cbond-double-low-guide', () => bondRule(data.bonds, now, bought)),
      row('谷底回补与管理期货', 'L-078 / L-086 · 前推中', '/invest/strategy-health?strategy=refill-l086', () => refillRule(data.refill, now)),
      row('港股高股息', 'L-098 · 限港股额度', '/invest/verified?tab=hk-dividend', () => dividendRule(data.hk, now, true)),
    ],
    short: [
      row('跨境基金溢价', '标普 500 · 下单检查', '/invest/my-rules#ip-owner-plan-domestic-title', () => premiumRule(data.premium, now)),
      row('A 股冰点修复', 'L-159 · 未通过', '/invest/short-term-theme', () => moodRule(data, now)),
      row('闲钱逆回购', 'L-265 · 交易日历', short, () => repoRule(now)),
      row('可转债信用申购', 'L-354 · 核对发行日历', '/ths-mood/cbond', () => issueRule(data.issuance, now)),
      row('春节期指配对', 'L-267 · 观察日历', short, () => springRule(now)),
    ],
  }
}
