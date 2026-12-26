// 「只在境内买」的逐笔清单（金额可以自己填，默认 100 万）：按 ownerPlan.ts 的比例换算成金额，只是示例，不改方案比例、信号和历史数字。
// 境内买不到 DBMF、KMLM，那部分放货币基金；标普溢价线用 L-112 事先写定的 3%（docs/research/qdii-premium-2026-11-30/RESULTS.md）。
import { addDays, daysBetween, isTradingDay, latestReadySession, tradingDaysBetween } from '../../../scripts/lib/trading-calendar.mjs'
import { isCalendarDate } from '../../utils/datasetEnvelope'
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
/** 后备办法是不是已经开始用：到了日子，而且长期那份还没买齐 */
export const fallbackOpen = (day: string, holdBought: boolean): boolean => day >= FALLBACK.from && !holdBought
export { CBOND_COUNT } from './ownerPlan'
/** 1 手 10 张转债大约要多少钱：双低名单里的转债价格多在 80–135 元 */
export const CBOND_LOT = 1_300
/** 场内货币基金 1 手 100 份，每份 100 元上下；511880 会涨到 101 元多，往高了算 */
export const CASH_LOT = 10_200
/** 自己填的本金范围（万元） */
export const CAPITAL_WAN = { min: 1, max: 100_000 } as const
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
export const SP500_FUNDS: Readonly<Record<string, { name: string; fee: number }>> = {
  513650: { name: '南方标普 500 ETF', fee: 0.75 },
  159655: { name: '华夏标普 500 ETF', fee: 0.75 },
  159612: { name: '国泰标普 500 ETF', fee: 0.75 },
  513500: { name: '博时标普 500 ETF', fee: 0.8 },
  161125: { name: '易方达标普 500 LOF', fee: 1 },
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
    if ((f?.kind !== 'etf' && f?.kind !== 'lof') || f.tracks !== '标普 500' || !(l?.close > 0) || !isCalendarDate(l.date)) return []
    const lag = isCalendarDate(l.navDate) && l.navDate <= l.date ? daysBetween(l.navDate, l.date) : NaN
    // 沿用净值与收盘最多相差六天的检查。长假后首日仍可用上个交易日净值。
    const navUsable = lag >= 0 && (lag <= 6 || tradingDaysBetween('cn', l.navDate, l.date) <= 1)
    const base = l.iopv > 0 ? l.iopv : l.nav > 0 && navUsable ? l.nav : null
    if (!base) return []
    return [{ code: f.code, name: SP500_FUNDS[f.code]?.name ?? f.name, kind: f.kind, date: l.date, stale: !!f.stale, navDate: l.iopv > 0 ? undefined : l.navDate, premium: l.close / base - 1, base }]
  }).sort((a, b) => a.premium - b.premium)
}

/** 该看哪只：有 ETF 在溢价线以内就选其中最低的（长期费用低），否则看溢价最低的一只 */
export const spPick = (list: readonly PremiumReading[]): PremiumReading | undefined =>
  list.find(p => p.kind === 'etf' && p.premium <= PREMIUM_LINE) ?? list[0]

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
