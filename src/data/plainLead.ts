// 还没按最新财报重看过的公司，原来的结论多是「TTM PE 41.0×（板块中位 26.9×），基准 -1% ÷ 悲观 −68%，不成立」这类写法，外行看不懂。
// 这里只用页面上已有的数（评级、上次估的三档价、12 月行情）拼一句大白话，不新算估值、不改评级；原来的写法照样留着。
// 12 月重看过的公司（hasHoldingReview）自己就有大白话结论，不走这里。
import type { Company } from './companies'
import { noteOverrideFor } from './noteOverrides'
import { ratingBucket } from '../features/signals/ratingBucket'
import { isPausedScenarioChange } from './scenarioPrice'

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

function verdict(c: Company, price: number): string {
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

function priceFacts(mr: NonNullable<Company['marketRefresh']>): string {
  const facts: string[] = []
  const pe = mr.trailingPE
  if (pe != null && pe > 0) facts.push(pe >= 100 ? '股价超过过去一年利润的 100 倍，很贵' : `股价约是过去一年利润的 ${pe < 10 ? Math.round(pe * 10) / 10 : Math.round(pe)} 倍`)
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
  return verdict(c, mr.price) + priceFacts(mr)
}
