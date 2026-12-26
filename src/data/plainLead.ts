// 还没按最新财报重看过的公司，原来的结论多是「TTM PE 41.0×（板块中位 26.9×），基准 -1% ÷ 悲观 −68%，不成立」这类写法，外行看不懂。
// 这里拼一句大白话，不改评级，原来的写法照样留着：先用电脑粗算的便宜价（roughPrice.ts，用的是最新财报）；没有粗算的才用上次估的三档价。
// 12 月重看过的公司（hasHoldingReview）自己就有大白话结论，不走这里；12 月看过但只有三档价的（recentReview.ts），用那三档拼。
import type { Company } from './companies'
import { noteOverrideFor } from './noteOverrides'
import { ratingBucket } from '../features/signals/ratingBucket'
import { isPausedScenarioChange } from './scenarioPrice'
import { recentReviewOf, type RecentReview } from './recentReview'
import { pastYearPeOf, roughPriceOf, type RoughMiss, type RoughPrice } from './roughPrice'

/** 上次估的悲观价和基准价；停用、缺价、只有一头、和股价不是同一种钱时都不能拿来比 */
function lastEstimate(c: Company, currency: string | undefined): { bear: number; base: number } | null {
  const note = noteOverrideFor(c.market, c.code)
  if (note?.scenarios) return currency && note.currency !== currency ? null : { bear: note.scenarios[0], base: note.scenarios[1] }
  const pick = (re: RegExp): number | null => {
    const s = c.scenarios?.find(x => re.test(x.name))
    if (!s || isPausedScenarioChange(s.change) || s.price.status !== 'ok' || s.price.value == null || !(s.price.value > 0)) return null
    if (currency && s.price.currency && s.price.currency !== currency) return null
    return s.price.high != null ? (s.price.value + s.price.high) / 2 : s.price.value
  }
  const bear = pick(/悲观|Bear|熊/i)
  const base = pick(/基准|Base|基本/i)
  return bear != null && base != null && bear < base ? { bear, base } : null
}

const pct = (x: number): number => Math.max(1, Math.round(x * 100))

const UNIT: Record<string, string> = { CNY: '元', HKD: '港元', USD: '美元' }
const MISS: Record<RoughMiss, string> = {
  loss: '先不买。最近一年没赚到钱，没法按盈利算它值多少。',
  years: '先看着。过去几年赚的钱忽多忽少，算不准多少钱才便宜，还没有仔细看过。',
  spike: '先看着。最近一年利润比前三年平均多了六成以上，照现在的利润算会显得太便宜；要先弄清这么多利润能不能留住。',
  slump: '先看着。最近一年利润比前几年少了一大半，先等它稳住。',
}

const money = (value: number, currency: string): string => `${Number(value.toPrecision(3))} ${UNIT[currency] ?? currency}`

function recentVerdict(r: RecentReview, rating: string, price: number, currency: string): string {
  const [, month, day] = r.date.split('-')
  const seen = `${Number(month)} 月 ${Number(day)} 日按最新财报看过`
  if (ratingBucket(rating) === '回避') return `先别碰。${seen}，结论是避开。`
  if (/^等待证据/.test(rating)) return `先不碰。${seen}，还缺关键证据，说不准值多少。`
  if (price <= r.gate) return `可以留意，先别急着买。${seen}，约 ${money(r.gate, currency)}以下算够便宜，现在已经到了；先看有没有新的坏消息。`
  return `先不买。${seen}，约 ${money(r.gate, currency)}以下才够便宜，还要再跌约 ${pct(1 - r.gate / price)}%。`
}

function roughVerdict(rough: RoughPrice, price: number, currency: string): string {
  if (rough.why) return MISS[rough.why]
  const gate = money(rough.gate, currency)
  const [year, month] = rough.period.split('-')
  const how = `这是电脑用到 ${year} 年 ${Number(month)} 月的财报粗算的，误差常有两成。`
  if (price <= rough.gate) return `看着便宜，先别急着买。和它自己过去四年比，约 ${gate}以下算便宜，现在已经到了；便宜往往有原因，要先看最新财报。${how}`
  return `先不买。和它自己过去四年比，约 ${gate}以下才算便宜，还要再跌约 ${pct(1 - rough.gate / price)}%。${how}`
}

function verdict(c: Company, price: number): string {
  if (/^\*?ST/.test(c.name)) return '先别碰。这只股票挂着 ST，交易所已经提示风险。'
  const recent = recentReviewOf(c)
  if (recent) return recentVerdict(recent, c.rating, price, c.marketRefresh?.currency ?? '')
  const rough = roughPriceOf(c)
  if (rough) return ratingBucket(c.rating) === '回避' ? '先别碰。上次看完的结论是避开。' : roughVerdict(rough, price, c.marketRefresh?.currency ?? '')
  const est = lastEstimate(c, c.marketRefresh?.currency)
  const avoid = ratingBucket(c.rating) === '回避'
  if (!est) return avoid ? '先别碰。这家还没有能用的估价。' : '先看着。这家还没有能用的估价，说不准贵还是便宜。'
  if (price >= est.base) return `${avoid ? '先别碰' : '先不买'}。股价已经不低于上次估的合理价。`
  if (price <= est.bear) return '先查清楚。股价比上次最差的估价还低，可能出了新情况，不要当成捡便宜。'
  const up = est.base / price - 1
  const down = 1 - est.bear / price
  const gap = `照上次的估价，往上约 ${pct(up)}%，往下约 ${pct(down)}%`
  if (avoid) return `先别碰。${gap}，但上次看完的结论是避开。`
  return up >= 2 * down ? `可以留意，先别急着买。${gap}；估价旧了，要先看新财报。` : `先不买。${gap}，不够划算。`
}

function priceFacts(c: Company, mr: NonNullable<Company['marketRefresh']>): string {
  const facts: string[] = []
  const pe = pastYearPeOf(c)
  if (pe) facts.push(pe >= 100 ? '股价超过过去一年利润的 100 倍，很贵' : `股价约是过去一年利润的 ${pe < 10 ? Math.round(pe * 10) / 10 : Math.round(pe)} 倍`)
  if (mr.high52 && mr.high52 > 0) {
    const off = 1 - mr.price / mr.high52
    if (off >= 0.2) facts.push(`比一年里最高的时候低 ${pct(off)}%`)
    else if (off <= 0.03) facts.push('接近一年里最高的价')
  }
  return facts.length ? `${facts.join('，')}。` : ''
}

export function plainLeadOf(c: Company): string | undefined {
  const mr = c.marketRefresh
  // 没有核实过的股价就不下结论
  if (!mr || !(mr.price > 0) || mr.tradability === 'unverified') return undefined
  return verdict(c, mr.price) + priceFacts(c, mr)
}

/** 公司页股价下面那一行：先说买不买，再说差多少。c 要是公司库合并后的（plainLead 已经配好） */
export function shortVerdictDetails(c: Company): { text: string; drop?: number } | undefined {
  const mr = c.marketRefresh
  if (!mr || !(mr.price > 0) || mr.tradability === 'unverified') return undefined
  if (/^\*?ST/.test(c.name) || ratingBucket(c.rating) === '回避' || /^等待证据/.test(c.rating)) return { text: '先不碰' }
  const say = (gate: number, rough: boolean) => {
    const at = `（${money(gate, mr.currency ?? '')}）`, drop = pct(1 - gate / mr.price)
    if (mr.price <= gate) return { text: rough ? `看着便宜，先查原因${at}` : `到便宜价了，先看最新消息${at}` }
    return { drop, text: `先不买 · ${rough ? '粗算' : ''}再跌${rough ? '约' : ''} ${drop}% 才便宜${at}` }
  }
  // 没有 plainLead 的，是按最新财报重看过、自己带三档价的
  const est = c.plainLead ? recentReviewOf(c) : lastEstimate(c, mr.currency)
  if (est) return say((est.base + 2 * ('bear' in est ? est.bear : est.low)) / 3, false)
  if (!c.plainLead) return undefined
  const gate = roughPriceOf(c)?.gate
  if (gate) return say(gate, true)
  const text = /^[^。，]+/.exec(c.plainLead)?.[0]
  return text ? { text } : undefined
}

export function shortVerdictOf(c: Company): string | undefined {
  return shortVerdictDetails(c)?.text
}
