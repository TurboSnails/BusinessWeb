// 候选池的市场与代码换算：纯函数、只依赖 validation，站内与服务端每日提醒邮件共用。
import type { CandidateMarket } from './validation.js'
import { normalizeHkCode } from '../../../scripts/lib/security-id.mjs'

export const MARKET_LABEL: Record<CandidateMarket, string> = { us: '标普500', ndx: '纳指100', adr: '美股非标普', hk: '港股', cn: 'A股' }

/** 交易地：标普、纳指、非标普都在美股交易 */
export type Venue = 'cn' | 'hk' | 'us'
export const venueOf = (market: CandidateMarket): Venue => (market === 'cn' ? 'cn' : market === 'hk' ? 'hk' : 'us')
export const VENUE_LABEL: Record<Venue, string> = { cn: 'A股', hk: '港股', us: '美股' }

const normCode = (code: string): string => code.trim().toUpperCase()
/**
 * 交易地内的代码写法（自动 DCF 预填库、估值记录的键）：港股统一成 5 位（0700 / 00700 / 0700.HK 视为同一家，规则取 security-id.mjs），
 * 其余大写。判断「是不是同一家候选」请用 identity.ts 的 candidateIdentity（证券主键）。
 */
export function codeKey(venue: Venue, code: string): string {
  return (venue === 'hk' ? normalizeHkCode(code) : null) ?? normCode(code).replace(/\.HK$/, '')
}
