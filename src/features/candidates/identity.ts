// 候选身份（docs/TODO-投资工具优化.md 6.2）：同一证券只认证券主数据主键（scripts/lib/security-id.mjs），
// us（标普500）/ ndx（纳指100）/ adr（美股非标普）都落到 US.*，港股 700 / 0700 / 00700 都是 HK.00700。
// 纯函数，站内与服务端（api/candidates-sync.ts、每日提醒邮件）共用；不读主数据文件，只用代码规则。
//
// 候选条目仍存 market + code：market 只是「加入时所在的研究池分组」，用来显示与回退链接；
// 判断是不是同一家、去重、查找一律用 candidateIdentity。能识别的代码在 v2 里存规范写法（canonicalCandidateCode）。
import { fromLegacyKey, isSecurityId, toVenueKey } from '../../../scripts/lib/security-id.mjs'

const CANDIDATE_MARKETS = new Set(['us', 'cn', 'hk', 'adr', 'ndx'])
/** 研究池里的三个美股分组：都在美股交易，只是指数归属不同 */
export const US_GROUPS = ['us', 'ndx', 'adr'] as const
const US_GROUP_SET = new Set<string>(US_GROUPS)
export const isUsGroup = (market: string): boolean => US_GROUP_SET.has(market)

/** 候选市场 + 代码 → 主键（US.NVDA / HK.00700 / CN.SH.600519）；不能识别（非 6 位 A 股、带外国后缀的代码等）返回 null */
export function candidateSecurityId(market: string, code: string): string | null {
  if (!CANDIDATE_MARKETS.has(market)) return null
  return fromLegacyKey(`${market}:${code}`)?.id ?? null
}

/**
 * 身份键：能识别的用主键；不能识别的保留原写法 market:code（原样保留，不改代码）。
 * 主键不含冒号，两种写法不会相撞。
 */
export const candidateIdentity = (item: { market: string; code: string }): string =>
  candidateSecurityId(item.market, item.code) ?? `${item.market}:${item.code}`

export const sameCandidate = (a: { market: string; code: string }, b: { market: string; code: string }): boolean =>
  candidateIdentity(a) === candidateIdentity(b)

/**
 * 规范代码：港股 5 位（700 → 00700）、美股类别股用点号（brk-b → BRK.B，与公司库、研究池键一致）、A 股原样。
 * 不能识别的代码原样返回。
 */
export function canonicalCandidateCode(market: string, code: string): string {
  const id = candidateSecurityId(market, code)
  const venueKey = id ? toVenueKey(id) : null
  return venueKey ? venueKey.slice(venueKey.indexOf(':') + 1) : code
}

/**
 * 别处存的候选引用 → 身份键。接受旧写法 market:code（「我的计划」的 candidateRef、提醒邮件指纹等，
 * us/ndx/adr、700/00700 都能对上）与主键（US.NVDA）。都不是返回 null。
 */
export function identityOfRef(ref: string | { market: string; code: string } | null | undefined): string | null {
  if (!ref) return null
  if (typeof ref === 'object') return candidateIdentity(ref)
  const s = ref.trim()
  if (isSecurityId(s)) return s
  const m = /^([a-z]+):(.+)$/.exec(s)
  return m ? candidateIdentity({ market: m[1], code: m[2] }) : null
}

/** 在候选列表里按身份找条目；ref 可以是 { market, code }、旧写法 market:code 或主键 */
export function findCandidate<T extends { market: string; code: string }>(list: readonly T[], ref: string | { market: string; code: string } | null | undefined): T | undefined {
  const id = identityOfRef(ref)
  return id === null ? undefined : list.find(i => candidateIdentity(i) === id)
}

/**
 * 研究池旧键的候选写法：自己的 market:code 在前，再补规范代码（港股 700 → 00700）；
 * 美股再补上另外两个分组（同一只美股在研究池里只会在其中一组）。
 * 用来查以 market:code 为键的公司参考数据（company-refs.json、公司列表）。
 */
export function researchKeysOf(item: { market: string; code: string }): string[] {
  const own = `${item.market}:${item.code}`
  const code = canonicalCandidateCode(item.market, item.code)
  const keys = [own, `${item.market}:${code}`]
  if (isUsGroup(item.market)) for (const g of US_GROUPS) keys.push(`${g}:${code}`)
  return [...new Set(keys)]
}

/** 在以研究池旧键（market:code）为键的表里找这条候选：先找自己的写法，美股再找另外两个分组 */
export function lookupByResearchKey<V>(map: ReadonlyMap<string, V> | undefined, item: { market: string; code: string }): V | undefined {
  if (!map) return undefined
  for (const k of researchKeysOf(item)) if (map.has(k)) return map.get(k)
  return undefined
}
