// 综合估值页 URL 预填：?market=<cn|hk|us|adr|ndx>&code=<code>
// 用候选身份 / 证券主键识别公司；识别不了就返回提示，页面保持空白草稿。
import { canonicalCandidateCode, candidateSecurityId } from '../candidates/identity'
import { MARKET_LABEL, venueOf, type Venue } from '../candidates/markets'
import type { CandidateMarket } from '../candidates/validation'

const MARKETS = new Set<CandidateMarket>(['cn', 'hk', 'us', 'adr', 'ndx'])
const CURRENCY: Record<Venue, string> = { cn: 'CNY', hk: 'HKD', us: 'USD' }

export type CompanyPrefill =
  | { ok: true; market: CandidateMarket; code: string; company: string; currency: string }
  | { ok: false; notice: string }

/** 无参数 → null；有参数但无效 → notice；有效 → 预填公司与币种 */
export function parseCompanyPrefill(marketRaw: string | null, codeRaw: string | null): CompanyPrefill | null {
  const market = (marketRaw ?? '').trim().toLowerCase()
  const code = (codeRaw ?? '').trim()
  if (!market && !code) return null
  if (!MARKETS.has(market as CandidateMarket) || !code) {
    return { ok: false, notice: '链接参数无效：需要 market（cn / hk / us / adr / ndx）与 code。已打开空白页。' }
  }
  const m = market as CandidateMarket
  if (!candidateSecurityId(m, code)) {
    return { ok: false, notice: `无法识别 ${m}:${code}，已打开空白页。` }
  }
  const canonical = canonicalCandidateCode(m, code)
  return {
    ok: true,
    market: m,
    code: canonical,
    company: `${m === 'us' ? '美股' : MARKET_LABEL[m]} ${canonical}`,
    currency: CURRENCY[venueOf(m)],
  }
}
