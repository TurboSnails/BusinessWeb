// 「只在境内买」的逐笔清单（金额可以自己填，默认 100 万）：按 ownerPlan.ts 的比例换算成金额，只是示例，不改方案比例、信号和历史数字。
// 境内买不到 DBMF、KMLM，那部分放货币基金；标普溢价线用 L-112 事先写定的 3%（docs/research/qdii-premium-2026-11-30/RESULTS.md）。
import { addDays, daysBetween, hasHolidayCalendar, isTradingDay, latestReadySession, marketDate, tradingDaysBetween } from '../../../scripts/lib/trading-calendar.mjs'
import { datasetFreshness, isCalendarDate, parseDatasetMeta } from '../../utils/datasetEnvelope'
import { monthDay } from '../../utils/monthDay'
import { tierReadyText } from '../combined-strategy/freshness'
import { TIER_EQUITY_SHARE } from '../combined-strategy/labels'
import type { MonthEnd } from '../invest-desk/decisionMonthEnd'
import { PREMIUM_LINE_PCT } from '../plan/decisionLines'
import { CBOND_COUNT, OWNER_PLAN } from './ownerPlan'

export const DOMESTIC_CAPITAL = 1_000_000
export const PREMIUM_LINE = PREMIUM_LINE_PCT / 100
/**
 * 一直等不到 3% 时的后备办法（2026-12-26 加，是判断，不是历史证明出来的；理由与核算见 docs/research/sp500-premium-wait-2026-12-26/README.md）：
 * 到 from 还没等到，「一直持有」那份分 parts 份，每月最多买 1 份，最便宜的一只贵 line 以内才买。按月调整那份不用。上限写死，不往上改。
 */
export const FALLBACK = { from: '2027-04-01', line: 0.05, parts: 6 } as const
export const FALLBACK_REVIEW_NOTE = '先人工核对停用条件。若易方达 LOF 已恢复大额申购、连续三个月没有一天溢价在 5% 以内，或打算提高 5% 上限，暂停后备办法并复核。'
/** 报价由收盘价除以净值再减一。仅容忍最后一位舍入，不拿界面百分数做判定。 */
export const withinPremium = (premium: number, line = PREMIUM_LINE) =>
  Number.isFinite(premium) && premium <= line + Number.EPSILON
/** 后备办法是不是已经开始用：到了日子，而且长期那份还没买齐 */
export const fallbackOpen = (day: string, holdBought: boolean): boolean => day >= FALLBACK.from && !holdBought
export { CBOND_COUNT } from './ownerPlan'
/** 1 手 10 张转债大约要多少钱：双低名单里的转债价格多在 80–135 元 */
export const CBOND_LOT = 1_300
/** 场内货币基金 1 手 100 份，每份 100 元上下；511880 会涨到 101 元多，往高了算 */
export const CASH_LOT = 10_200
/** 自己填的本金范围（万元） */
export const CAPITAL_WAN = { min: 1, max: 100_000 } as const

/** 一份指当时计划长期预算的六分之一。记录月份后不因修改本金而把旧份额当成新金额。 */
export type Installment = { month: string; capital: number }
export type HoldProgress = {
  state: 'waiting' | 'eligible' | 'recorded' | 'complete' | 'review'
  used: number
  remaining: number
  reason: string
}

export function validInstallments(value: unknown): value is Installment[] {
  return Array.isArray(value) && value.length <= FALLBACK.parts && value.every(item =>
    typeof item?.month === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(item.month)
    && item.month >= FALLBACK.from.slice(0, 7)
    && Number.isSafeInteger(item.capital) && item.capital >= CAPITAL_WAN.min * 10_000
    && item.capital <= CAPITAL_WAN.max * 10_000)
    && new Set(value.map(item => item.month)).size === value.length
}

/** 仅判断本机进度。是否到达报价条件还须另行核对，错过的月份不累计。 */
export function longHoldProgress(day: string, bought: boolean, capital: number | null,
  installments: readonly Installment[] | null): HoldProgress {
  if (bought) return { state: 'complete', used: FALLBACK.parts, remaining: 0, reason: '长期份额已勾选买齐。' }
  if (!validInstallments(installments)) {
    return { state: 'review', used: 0, remaining: 0, reason: '本机分批记录无法核实，先核对成交记录。' }
  }
  const used = installments.length
  const counts = { used, remaining: FALLBACK.parts - used }
  const month = day.slice(0, 7)
  if (!isCalendarDate(day) || installments.some(part => part.month > month)) {
    return { ...counts, state: 'review', reason: '分批月份与当前日期不符，先核对成交月份。' }
  }
  if (!capital || installments.some(part => part.capital !== capital)) {
    return { ...counts, state: 'review', reason: '本金无效或与分批记录不一致，先核对本金和已买份额。' }
  }
  if (used === FALLBACK.parts) return { ...counts, state: 'complete', reason: '长期份额已分批记满。' }
  if (installments.some(part => part.month === month)) {
    return { ...counts, state: 'recorded', reason: '本月已记录一份，不重复安排。' }
  }
  return { ...counts, state: day < FALLBACK.from ? 'waiting' : 'eligible', reason: '' }
}

/** 输入已由 premiumState 选过可用报价。分月期内的上一月收盘价不能再开启本月额度。 */
export function holdQuote(pick: Pick<PremiumReading, 'date' | 'premium'> | null | undefined,
  day: string, progress: HoldProgress): 'regular' | 'installment' | null {
  if (!pick || !isCalendarDate(day) || !isCalendarDate(pick.date) || pick.date > day || !Number.isFinite(pick.premium)) return null
  if (progress.remaining <= 0 || (progress.state !== 'waiting' && progress.state !== 'eligible')) return null
  if (day >= FALLBACK.from && pick.date.slice(0, 7) !== day.slice(0, 7)) return null
  if (withinPremium(pick.premium)) return 'regular'
  return day >= FALLBACK.from && progress.state === 'eligible' && withinPremium(pick.premium, FALLBACK.line) ? 'installment' : null
}
export const BROAD_ETFS = [
  { code: '510300', name: '沪深 300' }, { code: '510500', name: '中证 500' },
  { code: '512100', name: '中证 1000' }, { code: '159915', name: '创业板' },
] as const
/** 没有触发谷底回补时，规则①五档对应的规则③配置；管理期货最多 15% */
export const DOMESTIC_TIERS = [100, 85, 70, 50, 30] as const

const share = (id: string, capital: number): number => {
  const part = OWNER_PLAN.find(p => p.id === id)
  if (!part) throw new Error(`方案里没有 ${id}`)
  return Math.round((capital * part.pct) / 100)
}

/** eq：规则③本月的股票比例（0–1）；其余（管理期货、现金）在境内都放货币基金 */
export function domesticAmounts(eq: number, capital = DOMESTIC_CAPITAL) {
  const refill = share('us-refill', capital)
  const refillStock = Math.round(refill * eq)
  const hold = share('us-hold', capital)
  const cbond = share('cbond', capital)
  const broad = share('cn-broad', capital)
  return {
    hold, refillStock, spTotal: hold + refillStock,
    /** 标普买齐以后仍留在货币基金的规则③部分 */
    refillCash: refill - refillStock,
    cbond, cbondEach: cbond / CBOND_COUNT,
    lowvol: share('cn-lowvol', capital),
    broad, broadEach: broad / BROAD_ETFS.length,
    /** 标普溢价没降、规则④没信号时，先放货币基金的全部金额：和档位无关 */
    parked: hold + refill + broad,
  }
}

/** 输入框里的「多少万」；填得不对返回 null */
export function parseCapital(text: string): number | null {
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(text.trim())) return null
  const n = Number(text.trim())
  return Number.isFinite(n) && n >= CAPITAL_WAN.min && n <= CAPITAL_WAN.max ? Math.round(n * 10_000) : null
}

/**
 * 境内场内能买到的标普 500 基金，2026-12-24 逐只核对过；fee 是每年管理费加托管费（%），来自天天基金基本概况。
 * 名单要和 scripts/lib/qdii-funds.mjs 一致，漏一只就可能错过溢价先降下来的那只。
 */
export const SP500_FUNDS: Readonly<Record<string, { name: string; fee: number; kind: 'etf' | 'lof' }>> = {
  513650: { name: '南方标普 500 ETF', fee: 0.75, kind: 'etf' },
  159655: { name: '华夏标普 500 ETF', fee: 0.75, kind: 'etf' },
  159612: { name: '国泰标普 500 ETF', fee: 0.75, kind: 'etf' },
  513500: { name: '博时标普 500 ETF', fee: 0.8, kind: 'etf' },
  161125: { name: '易方达标普 500 LOF', fee: 1, kind: 'lof' },
}

export interface PremiumReading { code: string; name: string; kind: 'etf' | 'lof'; date: string; premium: number; base?: number; stale?: boolean; navDate?: string }

/**
 * 从 qdii-funds.json 取标普 500 场内基金的溢价，低的在前；缺数据或格式不对的跳过，旧价交给两页共用的检查。
 * ETF 用收盘时的参考净值；LOF 没有参考净值，用收盘前最新一份净值，两种算法收盘时几乎一样。
 */
export function spPremiums(file: unknown): PremiumReading[] {
  const funds = (file as { funds?: unknown } | null | undefined)?.funds
  if (!Array.isArray(funds)) return []
  return funds.flatMap((f): PremiumReading[] => {
    const l = f?.latest
    if ((f?.kind !== 'etf' && f?.kind !== 'lof') || f.tracks !== '标普 500' || (!Number.isFinite(l?.close) || l.close <= 0) || !isCalendarDate(l.date)) return []
    const lag = isCalendarDate(l.navDate) && l.navDate <= l.date ? daysBetween(l.navDate, l.date) : NaN
    // 沿用净值与收盘最多相差六天的检查。长假后首日仍可用上个交易日净值。
    const navUsable = lag >= 0 && (lag <= 6 || tradingDaysBetween('cn', l.navDate, l.date) <= 1)
    const hasIopv = f.kind === 'etf' && Number.isFinite(l.iopv) && l.iopv > 0
    // 备用日线和纯日线没有收盘参考净值。来源自相矛盾时不能拿这笔报价排序。
    if (hasIopv && (f.closeSource === 'sina' || (l.quoteSource !== undefined && l.quoteSource !== 'quote'))) return []
    const base = hasIopv ? l.iopv : Number.isFinite(l.nav) && l.nav > 0 && navUsable ? l.nav : null
    if (!base) return []
    return [{ code: f.code, name: SP500_FUNDS[f.code]?.name ?? f.name, kind: f.kind, date: l.date, stale: !!f.stale, navDate: hasIopv ? undefined : l.navDate, premium: l.close / base - 1, base }]
  }).sort((a, b) => a.premium - b.premium)
}

/** 账户、方案和策略指南只用同一批可核对的报价。生成脚本允许净值冲突的完整快照，不能仅看 status。 */
export function spActionPremiums(file: unknown, now = new Date()): PremiumReading[] {
  const meta = parseDatasetMeta(file)
  if (!meta.success || !meta.data.asOf || meta.data.status !== 'complete') return []
  const day = meta.data.asOf
  const generated = Date.parse(meta.data.generatedAt)
  if (meta.data.calendar !== 'cn' || meta.data.frequency !== 'daily' || (meta.data.currency && meta.data.currency !== 'CNY') ||
    !hasHolidayCalendar('cn', day) || !hasHolidayCalendar('cn', marketDate('cn', now)) || !isTradingDay('cn', day) ||
    generated < Date.parse(day + 'T15:00:00+08:00') || generated > now.getTime()) return []
  const { navCheck } = file as { navCheck?: { mismatches?: unknown[] } }
  if (navCheck !== undefined && (!Array.isArray(navCheck?.mismatches) || navCheck.mismatches.length)) return []
  const freshness = datasetFreshness(meta.data, now)
  if (freshness.partial) return []
  const quotes = spPremiums(file).filter(p => p.date === day && Number.isFinite(p.premium)
    && typeof p.code === 'string' && Object.hasOwn(SP500_FUNDS, p.code) && SP500_FUNDS[p.code].kind === p.kind)
  if (new Set(quotes.map(p => p.code)).size !== quotes.length) return []
  // 旧价可以解释停在哪一天，但不能进入限价或后备买入判断。
  return freshness.stale ? quotes.map(p => ({ ...p, stale: true })) : quotes
}

/** 该看哪只：有 ETF 在溢价线以内就选其中最低的（长期费用低），否则看溢价最低的一只 */
export const spPick = (list: readonly PremiumReading[]): PremiumReading | undefined =>
  list.find(p => p.kind === 'etf' && withinPremium(p.premium)) ?? list[0]

/** 限价单最高写多少：净值加 3%（后备办法用 5%），往低取到分以下三位 */
export const maxPrice = (p: PremiumReading, line = PREMIUM_LINE): string | null => p.base ? (Math.floor(p.base * (1 + line) * 1000) / 1000).toFixed(3) : null
export const limitText = (p: PremiumReading, line = PREMIUM_LINE): string => {
  const price = maxPrice(p, line)
  return price ? `下单写限价，最高 ${price} 元，超过就不买。前一晚美股跌了，就等这里更新再买。` : ''
}

/** 月底很快要定档、又可能降档时，按月那份先按较低的比例买，免得刚买就要卖。补仓生效时比例不看档位，不受影响 */
export function cautiousShare(outlook: MonthEnd | null | undefined, refilling: boolean): { share: number; ready: string } | null {
  if (refilling || outlook?.status !== 'change' || outlook.direction !== 'down' || outlook.remaining > CAUTION_DAYS) return null
  return { share: TIER_EQUITY_SHARE[outlook.to], ready: tierReadyText(outlook.asOf.slice(0, 7)) }
}
const CAUTION_DAYS = 5

/** 定档后，规则③新一月的配置要等当月第一个美股交易日收盘才算得出来：给出能看到的那天（北京时间） */
export function sharesReadyDay(officialDay: string): string {
  let day = addDays(officialDay, 1)
  while (!isTradingDay('us', day)) day = addDays(day, 1)
  return addDays(day, 1)
}

export const wan = (n: number): string => `${Number((n / 10_000).toFixed(2))} 万`

export const OLD_PREMIUM = '这个价旧了，等更新。'

export function premiumState(list: readonly PremiumReading[], now: Date) {
  const expected = latestReadySession('cn', now)
  const close = latestReadySession('cn', now, '15:00')
  const fresh = list.filter(p => !p.stale && isCalendarDate(p.date) && p.date <= close
    && tradingDaysBetween('cn', p.date, expected) < 3)
  const pick = spPick(fresh)
  return { pick, old: !pick && list.length > 0, reference: pick ?? list[0] }
}

export function premiumDate(p: PremiumReading) {
  return `按 ${monthDay(p.date)}收盘价算。` + (p.navDate ? `基金净值用 ${monthDay(p.navDate)}的数。` : '')
}
