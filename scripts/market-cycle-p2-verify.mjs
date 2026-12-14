// P2 验收核对：恒指/恒科官方当期名单、深市宽基 ETF、沪深300 周报宽度连续周。
// 只读已发布数据与白名单常量，不联网；官方接口失败时的“保留上次名单并告警”由 breadth / auto 既有路径覆盖。
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { SZSE_ETF_WHITELIST } from './market-cycle-auto.mjs'
import { isOfficialHkSource } from './market-cycle-hk-universe.mjs'

export const UNIVERSE_FILE = fileURLToPath(new URL('../public/data/market-cycle-universes.json', import.meta.url))
export const AUTO_FILE = fileURLToPath(new URL('../public/data/market-cycle-auto.json', import.meta.url))
export const REPORT_FILE = fileURLToPath(new URL('../public/data/market-cycle-report.json', import.meta.url))

const isDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s
const daysBetween = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5

/** 相邻 weekEnding 须恰好差 7 天；返回缺口列表。 */
export function consecutiveWeekGaps(weekEndings) {
  const sorted = [...new Set(weekEndings.filter(isDate))].sort()
  const gaps = []
  for (let i = 1; i < sorted.length; i++) {
    const days = daysBetween(sorted[i - 1], sorted[i])
    if (days !== 7) gaps.push({ from: sorted[i - 1], to: sorted[i], days })
  }
  return { weeks: sorted, gaps }
}

/** 从周报取出某市场宽度实际计票的 weekEnding（available 且有观测日）。 */
export function breadthWeekEndings(report, market) {
  return (Array.isArray(report?.records) ? report.records : [])
    .filter(r => {
      const row = r?.markets?.[market]?.rows?.find(x => x?.id === 'breadth')
      return row?.available && isDate(row.date) && isDate(r.weekEnding)
    })
    .map(r => r.weekEnding)
}

/**
 * 落盘 universes：沪深300=300；恒指/恒科须官方白名单 URL、状态 ok、成分数落在合理区间。
 * 恒科自 2026-12-07 起按新方法论固定 50（此前 30；见恒生 2026-10-07 咨询结论与 2026-11-20 检讨公告）。
 */
export function verifyPublishedUniverses(universes) {
  const u = universes?.universes ?? universes ?? {}
  const problems = []
  const csi = u.csi300
  if (csi?.status !== 'ok' || !Array.isArray(csi.codes) || csi.codes.length !== 300) {
    problems.push(`csi300 名单未完整：status=${csi?.status} count=${csi?.codes?.length ?? 0}`)
  } else if (!String(csi.source ?? '').includes('csindex.com.cn') || !String(csi.source).includes('000300cons')) {
    problems.push(`csi300 来源非中证官方 xls：${csi.source}`)
  }
  for (const market of ['hsi', 'hstech']) {
    const list = u[market]
    if (list?.status !== 'ok' || !Array.isArray(list.codes)) {
      problems.push(`${market} 名单缺失或非 ok`)
      continue
    }
    if (!isOfficialHkSource(list, market)) problems.push(`${market} 来源不在恒生官方白名单：${list.source}`)
    if (market === 'hstech' && list.codes.length !== 50) problems.push(`hstech 成分数 ${list.codes.length}≠50`)
    if (market === 'hsi' && (list.codes.length < 80 || list.codes.length > 120)) problems.push(`hsi 成分数异常 ${list.codes.length}`)
  }
  return { ok: problems.length === 0, problems, counts: { csi300: csi?.codes?.length, hsi: u.hsi?.codes?.length, hstech: u.hstech?.codes?.length } }
}

/** 深市白名单每只须在 auto facts 里至少有一条 etf_shares_* 观测。 */
export function verifySzseEtfFacts(facts, whitelist = SZSE_ETF_WHITELIST) {
  const byId = new Map()
  for (const f of Array.isArray(facts) ? facts : []) {
    if (!String(f?.metricId ?? '').startsWith('etf_shares_')) continue
    const prev = byId.get(f.metricId)
    if (!prev || String(f.observationDate) > String(prev.observationDate)) byId.set(f.metricId, f)
  }
  const missing = []
  const present = []
  for (const w of whitelist) {
    const f = byId.get(`etf_shares_${w.code}`)
    if (!f || typeof f.value !== 'number' || !isDate(f.observationDate)) missing.push(w.code)
    else present.push({ code: w.code, market: w.market, observationDate: f.observationDate, value: f.value, source: f.source })
  }
  return { ok: missing.length === 0, missing, present, whitelistSize: whitelist.length }
}

/** 沪深300：最近至少 minWeeks 个连续周报周均有可用宽度。 */
export function verifyCsi300ContinuousWeeks(report, { minWeeks = 4 } = {}) {
  const endings = breadthWeekEndings(report, 'csi300').sort()
  const recent = endings.slice(-Math.max(minWeeks, 1))
  const { gaps } = consecutiveWeekGaps(recent)
  return {
    ok: recent.length >= minWeeks && gaps.length === 0,
    weekCount: recent.length,
    weeks: recent,
    gaps,
    minWeeks,
  }
}

export function verifyP2FromDisk({
  universeFile = UNIVERSE_FILE,
  autoFile = AUTO_FILE,
  reportFile = REPORT_FILE,
  minWeeks = 4,
} = {}) {
  const universes = JSON.parse(readFileSync(universeFile, 'utf8'))
  const auto = JSON.parse(readFileSync(autoFile, 'utf8'))
  const report = JSON.parse(readFileSync(reportFile, 'utf8'))
  const universe = verifyPublishedUniverses(universes)
  const szse = verifySzseEtfFacts(auto.facts ?? [])
  const weeks = verifyCsi300ContinuousWeeks(report, { minWeeks })
  return {
    ok: universe.ok && szse.ok && weeks.ok,
    universe,
    szse,
    weeks,
  }
}
