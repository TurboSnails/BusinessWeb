// FINRA 做空比例 / 暗池两份数据共用的股票范围：标普 500 + 纳斯达克 100 + 站内美股公司库（含 ADR）。
// 全部读仓库里已有的名单文件，不另外联网；名单本身由各自的刷新脚本维护：
// - public/data/sp500-members.json（scripts/refresh-sp500-membership.mjs）
// - src/data/ndx100.ts 的 NDX_CODES（Invesco QQQ 持仓代理，见文件头）
// - public/data/company-index.json 里 m = us / adr / ndx 的条目（中文名也取自这里）
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export const UNIVERSE_FILES = {
  sp500: 'public/data/sp500-members.json',
  ndx: 'src/data/ndx100.ts',
  library: 'public/data/company-index.json',
}

/** 统一代码写法：大写，类别股用点号（FINRA 日文件写 BRK/B，Yahoo 写 BRK-B，站内写 BRK.B） */
export function normalizeSymbol(value) {
  const symbol = String(value ?? '').trim().toUpperCase().replace(/[/-]/g, '.')
  return /^[A-Z][A-Z0-9.]{0,9}$/.test(symbol) && !/\.\.|\.$/.test(symbol) ? symbol : null
}

/** Yahoo 行情代码：类别股点号换连字符 */
export const yahooSymbol = symbol => symbol.replaceAll('.', '-')

/** 从 ndx100.ts 源码里取 NDX_CODES 数组（避免在 Node 脚本里执行 TypeScript） */
export function parseNdxCodes(source) {
  const block = String(source).match(/NDX_CODES[^=]*=\s*\[([\s\S]*?)\]/)?.[1]
  if (!block) throw new Error('src/data/ndx100.ts 里找不到 NDX_CODES')
  return [...block.matchAll(/'([^']+)'|"([^"]+)"/g)].map(m => m[1] ?? m[2])
}

/**
 * 合并三份名单 → { symbols: Map(symbol → { name, groups }), counts }。
 * groups 取值 sp500 / ndx / library；name 只在公司库里有中文名时给出。
 */
export function buildUniverse({ sp500 = [], ndx = [], library = [] }) {
  const symbols = new Map()
  const add = (raw, group, name) => {
    const symbol = normalizeSymbol(raw)
    if (!symbol) return
    const entry = symbols.get(symbol) ?? { name: null, groups: [] }
    if (!entry.groups.includes(group)) entry.groups.push(group)
    if (name && !entry.name) entry.name = name
    symbols.set(symbol, entry)
  }
  for (const s of sp500) add(s, 'sp500')
  for (const s of ndx) add(s, 'ndx')
  for (const item of library) {
    if (!item || !['us', 'adr', 'ndx'].includes(item.m) || typeof item.c !== 'string') continue
    add(item.c, 'library', typeof item.n === 'string' && item.n !== item.c ? item.n : null)
  }
  const count = group => [...symbols.values()].filter(v => v.groups.includes(group)).length
  return { symbols, counts: { total: symbols.size, sp500: count('sp500'), ndx: count('ndx'), library: count('library') } }
}

export function loadUniverse(root) {
  const read = rel => readFileSync(join(root, rel), 'utf8')
  const sp500 = JSON.parse(read(UNIVERSE_FILES.sp500)).symbols ?? []
  const ndx = parseNdxCodes(read(UNIVERSE_FILES.ndx))
  const library = JSON.parse(read(UNIVERSE_FILES.library)).items ?? []
  if (sp500.length < 400) throw new Error(`标普 500 名单只有 ${sp500.length} 只，疑似文件损坏`)
  if (ndx.length < 90) throw new Error(`纳斯达克 100 名单只有 ${ndx.length} 只，疑似文件损坏`)
  return buildUniverse({ sp500, ndx, library })
}

/** 写进数据文件的范围说明（读者在页面上看到的口径） */
export function universeMeta(universe) {
  return {
    description: '标普 500 + 纳斯达克 100 + 站内美股公司库（含 ADR）去重',
    counts: universe.counts,
    files: Object.values(UNIVERSE_FILES),
  }
}

/** 并发池：fn 抛错记为 { error }，不影响其他项 */
export async function mapPool(items, concurrency, fn) {
  const out = new Array(items.length)
  let cursor = 0
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++
      try { out[index] = { value: await fn(items[index], index) } } catch (error) { out[index] = { error: error?.message ?? String(error) } }
    }
  }))
  return out
}

/**
 * 写 JSON；除 fetchedAt 外内容没变就不写，避免重跑时产生只改取数时间的提交。
 * 带统一外壳的文件同时忽略外壳的 generatedAt 与 source[].fetchedAt（每次运行都会变）。
 */
export function sameExceptFetchedAt(a, b) {
  if (!a || !b) return false
  const strip = ({ fetchedAt: _fetchedAt, generatedAt: _generatedAt, source, ...rest }) => JSON.stringify({
    ...rest,
    source: Array.isArray(source) ? source.map(s => (s && typeof s === 'object' ? { ...s, fetchedAt: null } : s)) : source,
  })
  return strip(a) === strip(b)
}

export const round = (value, digits = 2) => (Number.isFinite(value) ? Math.round(value * 10 ** digits) / 10 ** digits : null)
