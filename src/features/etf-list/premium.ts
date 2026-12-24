import { z } from 'zod'
import useFetch from '../../hooks/useFetch'
import { loadDataset } from '../../utils/dataJson'
import { isCalendarDate } from '../../utils/datasetEnvelope'

/** 跨境基金的收盘价、参考净值和单位净值，来自每日收盘后的 qdii-funds.json */
export const PREMIUM_FILE = 'qdii-funds.json'
/** 比净值贵出 3% 以上算「加价」，和我的规则页的标普溢价线一致 */
export const PRICEY = 0.03
/** 净值日比收盘日早这么多个自然日以上就不拿来算 */
const NAV_LAG_DAYS = 6

const date = z.string().refine(isCalendarDate)
const price = z.number().positive().nullish()
const snapshot = z.object({
  funds: z.array(z.object({
    kind: z.string(), code: z.string().regex(/^\d{6}$/), name: z.string().nullish(),
    stale: z.boolean().optional(),
    latest: z.object({ date: date.nullish(), close: price, iopv: price, nav: price, purchase: z.string().nullish(), navDate: date.nullish() }),
    // 只取同一历史行的日期、场内收盘和单位净值，避免与其他日期的净值配对。
    history: z.array(z.tuple([date, price, price]).rest(z.unknown())),
  })),
  failures: z.array(z.string()).optional(),
  navCheck: z.object({
    mismatches: z.array(z.object({ code: z.string(), date })),
    unavailable: z.array(z.string()),
  }).optional(),
})
export type PremiumFile = z.infer<typeof snapshot>

const fetchSnapshot = () => loadDataset(PREMIUM_FILE, snapshot, { fresh: true, timeoutMs: 15000 })
export const usePremiumFile = () => useFetch(fetchSnapshot)
export type PremiumState = ReturnType<typeof usePremiumFile>

export interface Premium { code: string; name: string; date: string; premium: number }

/**
 * 每只场内跨境基金现在比净值贵多少，贵的在前。优先用收盘时的参考净值，没有就用收盘前最新一份单位净值；
 * 数据滞后或缺净值的跳过，不当成 0。
 */
export function premiumList(file: Pick<PremiumFile, 'funds'> | null | undefined): Premium[] {
  return (file?.funds ?? []).flatMap((f): Premium[] => {
    const { date: day, close, iopv, nav, navDate } = f.latest
    if (f.kind === 'otc' || f.stale || !day || !close) return []
    const lag = navDate ? (Date.parse(day) - Date.parse(navDate)) / 86_400_000 : NaN
    const base = iopv ?? (lag >= 0 && lag <= NAV_LAG_DAYS ? nav : null)
    return base ? [{ code: f.code, name: f.name ?? f.code, date: day, premium: close / base - 1 }] : []
  }).sort((a, b) => b.premium - a.premium)
}
