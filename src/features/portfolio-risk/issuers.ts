import { issuerKey } from '../investment-plan/diversification'
import raw from './issuers.json'

/** 跨市场同一发行人（A+H、ADR+港股、三地）。key：cn:六码 / hk:五码 / us:issuerKey。 */
export type IssuerGroup = { name: string; keys: string[]; source: string }

const CN_RE = /^cn:\d{6}$/
const HK_RE = /^hk:\d{5}$/
const US_RE = /^us:[A-Z0-9]+(-[A-Z0-9]+)?$/

function normKey(k: unknown): string | null {
  if (typeof k !== 'string') return null
  const i = k.indexOf(':')
  if (i < 0) return null
  const m = k.slice(0, i)
  const v = k.slice(i + 1)
  const out = m === 'us' ? `us:${issuerKey(v)}` : k
  return (m === 'cn' && CN_RE.test(out)) || (m === 'hk' && HK_RE.test(out)) || (m === 'us' && US_RE.test(out)) ? out : null
}

/** 明确排除的对子：同名/同集团但不是同一法人。 */
export const excludedIssuerPairs: { keys: [string, string]; reason: string }[] = [
  { keys: ['cn:600050', 'hk:00762'], reason: '中国联通 A 股（中国联合网络通信）与 H 股（中国联通（香港））不是同一法人，security-master 虽记 A+H，ths-tab-hk.json 对照表无此对，排除' },
]

/** 校验：键合法、组内每市场至多一只；任一 key 被多个组共用时这些组全部拒绝；排除对子整组拒绝。 */
export function sanitizeIssuerGroups(input: unknown): IssuerGroup[] {
  if (!Array.isArray(input)) return []
  const cands: IssuerGroup[] = []
  for (const g of input) {
    if (!g || typeof g !== 'object') continue
    const { name, keys, source } = g as { name?: unknown; keys?: unknown; source?: unknown }
    if (typeof name !== 'string' || !name.trim() || typeof source !== 'string' || !source.trim() || !Array.isArray(keys)) continue
    const ks = keys.map(normKey)
    if (ks.some(k => k === null)) continue
    const list = ks as string[]
    const markets = new Set(list.map(k => k.slice(0, 2)))
    if (list.length < 2 || markets.size !== list.length || new Set(list).size !== list.length) continue
    if (excludedIssuerPairs.some(e => e.keys.every(k => list.includes(k)))) continue
    cands.push({ name: name.trim(), keys: list, source: source.trim() })
  }
  const count = new Map<string, number>()
  for (const g of cands) for (const k of g.keys) count.set(k, (count.get(k) ?? 0) + 1)
  return cands.filter(g => g.keys.every(k => count.get(k) === 1))
}

export const issuerGroups: IssuerGroup[] = sanitizeIssuerGroups(raw)
