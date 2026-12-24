// 「只在境内买」的逐笔清单（金额可以自己填，默认 100 万）：按 ownerPlan.ts 的比例换算成金额，只是示例，不改方案比例、信号和历史数字。
// 境内买不到 DBMF、KMLM，那部分放货币基金；标普溢价线用 L-112 事先写定的 3%（docs/research/qdii-premium-2026-11-30/RESULTS.md）。
import { PREMIUM_LINE_PCT } from '../plan/decisionLines'
import { OWNER_PLAN } from './ownerPlan'

export const DOMESTIC_CAPITAL = 1_000_000
export const PREMIUM_LINE = PREMIUM_LINE_PCT / 100
export const CBOND_COUNT = 20
/** 1 手 10 张转债大约要多少钱：双低名单里的转债价格多在 80–135 元 */
export const CBOND_LOT = 1_300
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
  const n = Number(text.trim())
  return text.trim() && Number.isFinite(n) && n >= CAPITAL_WAN.min && n <= CAPITAL_WAN.max ? Math.round(n * 10_000) : null
}

export interface PremiumReading { code: string; name: string; date: string; premium: number }

/** 从 qdii-funds.json 取标普 500 场内 ETF 收盘对参考净值的溢价，低的在前；数据缺失或格式不对返回空 */
export function spPremiums(file: unknown): PremiumReading[] {
  const funds = (file as { funds?: unknown } | null | undefined)?.funds
  if (!Array.isArray(funds)) return []
  return funds.flatMap((f): PremiumReading[] => {
    const l = f?.latest
    if (f?.kind !== 'etf' || f.tracks !== '标普 500' || !(l?.close > 0) || !(l?.iopv > 0) || typeof l.date !== 'string') return []
    return [{ code: f.code, name: f.name, date: l.date, premium: l.close / l.iopv - 1 }]
  }).sort((a, b) => a.premium - b.premium)
}

export const wan = (n: number): string => `${Number((n / 10_000).toFixed(2))} 万`
