// 按公司名查代码：先查站内公司库（company-index.json，用到时才下载），再补上游搜索。
import { loadDataJson } from '../../../utils/dataJson'
import type { StockLookupApi, SymbolHit } from '../types'
import { parseLookupSymbol } from './symbolParse'

export const hasChinese = (s: string): boolean => /[\u3400-\u9fff]/.test(s)

interface IndexRow { c: string; n: string; m: string }

function toHit(row: IndexRow): SymbolHit | null {
  let raw = row.c
  if (row.m === 'hk') raw = `hk${row.c}`
  if (row.m === 'cn') {
    const prefix = /^[69]/.test(row.c) ? 'sh' : /^[023]/.test(row.c) ? 'sz' : ''
    if (!prefix) return null
    raw = prefix + row.c
  }
  const parsed = parseLookupSymbol(raw)
  return parsed ? { symbol: parsed.symbol, name: row.n, market: parsed.market } : null
}

const MARKET_ORDER = { cn: 0, hk: 1, us: 2 } as const

/** 名称一样 > 「名称 + 控股/股份/集团」> 开头一样 > 包含；同档按 A 股、港股、美股 */
function score(name: string, q: string): number {
  if (name === q) return 0
  if (['控股', '股份', '集团'].some(tail => name === q + tail)) return 1
  if (name.startsWith(q)) return 2
  return name.includes(q) ? 3 : -1
}

export async function searchCompanyIndex(query: string): Promise<SymbolHit[]> {
  const q = query.replace(/\s+/g, '')
  if (!q) return []
  const data = await loadDataJson<{ items?: unknown }>('company-index.json')
  const rows = Array.isArray(data?.items) ? data.items as IndexRow[] : []
  const scored: { hit: SymbolHit; rank: number }[] = []
  for (const row of rows) {
    if (!row || typeof row.c !== 'string' || typeof row.n !== 'string') continue
    const rank = score(row.n.replace(/\s+/g, ''), q)
    if (rank < 0) continue
    const hit = toHit(row)
    if (hit) scored.push({ hit, rank })
  }
  scored.sort((a, b) => a.rank - b.rank || MARKET_ORDER[a.hit.market] - MARKET_ORDER[b.hit.market] || a.hit.name.length - b.hit.name.length)
  return dedupe(scored.map(x => x.hit)).slice(0, 8)
}

function dedupe(hits: SymbolHit[]): SymbolHit[] {
  const seen = new Set<string>()
  return hits.filter(h => !seen.has(h.symbol) && !!seen.add(h.symbol))
}

/** 中文名候选：站内的排前面；公司库或上游任何一边取不到，都用另一边。onLocal 让站内结果先显示 */
export async function searchByName(
  api: StockLookupApi,
  q: string,
  signal?: AbortSignal,
  onLocal?: (hits: SymbolHit[]) => void,
): Promise<SymbolHit[]> {
  const local = await searchCompanyIndex(q).catch(() => [])
  if (local.length) onLocal?.(local)
  const remote = await api.search(q, signal).catch(() => [])
  return dedupe([...local, ...remote]).slice(0, 12)
}

/** 回车或网址里直接是中文名时用：取最像的一个 */
export async function bestByName(api: StockLookupApi, q: string): Promise<SymbolHit | undefined> {
  const local = await searchCompanyIndex(q).catch(() => [])
  return local[0] ?? (await api.search(q).catch(() => []))[0]
}
