// 美股数据中心「分析师评级变动」每日快照 → public/data/us-analyst-ratings.json
//
// 来源：Yahoo Finance quoteSummary 的 upgradeDowngradeHistory（与个股查询「分析师」页签同一接口，
// 解析直接复用 server/stockLookup.mjs 的 parseAnalystData）。覆盖范围 = 站内美股公司库
// （标普 500、纳指 100 补充、美股非标普，约 580 只，来自 public/data/company-index.json），
// 不是真正的全市场。只保留最近 WINDOW_DAYS 天的评级动作；评级与目标价都没变的「维持 / 重申」视为噪音剔除。
// 文件里公司名与所属分册放在 symbols 表，行内只留代码，控制文件体积。
// 失败代码超过 MAX_FAIL_SHARE 时不写文件并以退出码 1 结束（避免用半份数据覆盖）；少量失败照写并记录数量。
//
// 用法：node scripts/us-analyst-ratings.mjs [--out FILE] [--limit N]
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseAnalystData } from '../server/stockLookup.mjs'
import { readJson, writeJsonIfChanged } from './lib/json-io.mjs'
import { envelopeFor } from './lib/dataset-specs.mjs'
import { daysBetween, loadLibrary, mapPool, nyDate, yahooJson, yahooSession } from './lib/us-daily-common.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const OUT = resolve(ROOT, 'public/data/us-analyst-ratings.json')

export const WINDOW_DAYS = 10
export const MAX_FAIL_SHARE = 0.2
const ACTION_ORDER = { up: 0, down: 1, init: 2, main: 3, reit: 4, other: 5 }

export const yahooSymbol = code => code.replace(/\./g, '-')
const round2 = value => (Number.isFinite(value) ? Math.round(value * 100) / 100 : null)

/** 评级或目标价有变化才算一条「变动」；维持 / 重申且目标价不变（或没给目标价）的剔除。 */
export function isChange(row) {
  if (row.action !== 'main' && row.action !== 'reit') return true
  if (row.fromGrade && row.toGrade && row.fromGrade !== row.toGrade) return true
  return !!(row.priorTarget && row.target && row.priorTarget !== row.target)
}

/**
 * 单只股票的 quoteSummary 结果 → 窗口内的评级变动行。
 * Yahoo 的 priorPriceTarget 为 0 表示「此前没有目标价」（如首次覆盖），记为 null。
 */
export function ratingRows(code, quoteSummaryResult, { since }) {
  const data = parseAnalystData(code, quoteSummaryResult)
  return data.actions.filter(action => action.date >= since).map(action => ({
    date: action.date,
    symbol: code,
    firm: action.firm,
    action: action.action,
    fromGrade: action.fromGrade ?? null,
    toGrade: action.toGrade ?? null,
    priorTarget: action.priorTarget ? round2(action.priorTarget) : null,
    target: action.target ? round2(action.target) : null,
  })).filter(isChange)
}

/** 新到旧；同一天内上调、下调、首次覆盖排前面，再按代码。 */
export function sortRows(rows) {
  return [...rows].sort((a, b) => b.date.localeCompare(a.date)
    || (ACTION_ORDER[a.action] ?? 9) - (ACTION_ORDER[b.action] ?? 9)
    || a.symbol.localeCompare(b.symbol) || a.firm.localeCompare(b.firm))
}

export function summarize(rows) {
  const counts = { up: 0, down: 0, init: 0, targetUp: 0, targetDown: 0 }
  for (const row of rows) {
    if (row.action in counts) counts[row.action]++
    if (row.priorTarget && row.target) {
      if (row.target > row.priorTarget) counts.targetUp++
      else if (row.target < row.priorTarget) counts.targetDown++
    }
  }
  return counts
}

export function buildSnapshot({ rows, library, universe, failed, failedSymbols = [], requested, fetchedAt, windowDays = WINDOW_DAYS }) {
  const sorted = sortRows(rows)
  // 已按时间筛选。保留窗口内全部明细，确保按券商或代码检索时可以复算顶部计数。
  // symbols 只含有评级行的代码，不能用来判断「某只股票有没有被采集」；要判断覆盖请用 universe.requestedSymbols（本次实际请求的代码）。
  const symbols = {}
  for (const row of sorted) {
    const entry = library.get(row.symbol)
    if (entry) symbols[row.symbol] = { m: entry.m, n: entry.n || '' }
  }
  return {
    schemaVersion: 1,
    source: 'Yahoo Finance 分析师评级变动（upgradeDowngradeHistory）',
    sourceUrl: 'https://finance.yahoo.com/',
    fetchedAt,
    asOf: sorted[0]?.date ?? null,
    windowDays,
    universe: {
      label: '站内美股公司库（标普 500、纳指 100 补充、美股非标普）', count: universe, failed, failedSymbols: [...failedSymbols].sort(),
      // 可选：本次实际请求的代码（含 --limit 截取后的、含失败的）。旧快照没有这一项，读取方只能如实说「无法判定是否已采集」
      ...(Array.isArray(requested) ? { requestedSymbols: [...new Set(requested)].sort() } : {}),
    },
    truncated: false,
    counts: summarize(sorted),
    symbols,
    rows: sorted,
  }
}

/** 失败占比是否超限（超过就不写文件） */
export const tooManyFailures = (failed, universe) => universe === 0 || failed / universe > MAX_FAIL_SHARE
/** 覆盖很多只却一条评级都没有：源站对云端 IP 返回空历史时会这样（2026-11-29 GitHub 运行即如此），不能覆盖原文件 */
export const suspiciousEmpty = (rowCount, universe) => rowCount === 0 && universe >= 50

// 单只没有历史可能是新上市或无人覆盖；全库统计时，与网络失败合并检查可用覆盖率。
export const missingCoverage = (empty, failed, total) => total >= 50 && tooManyFailures(empty + failed, total)

export function checkObservation(asOf, previous, today) {
  if (!asOf || asOf > today || (previous && asOf < previous))
    throw new Error(`评级观测日 ${asOf} 无效、超前或倒退，保留原文件（${previous ?? '无'}）`)
}

async function main() {
  const args = process.argv.slice(2)
  const out = args.includes('--out') ? resolve(args[args.indexOf('--out') + 1]) : OUT
  const limit = args.includes('--limit') ? Number(args[args.indexOf('--limit') + 1]) : Infinity
  const libraryMap = loadLibrary(resolve(ROOT, 'public/data/company-index.json'))
  const library = [...libraryMap.entries()].slice(0, limit)
  const now = new Date()
  const since = new Date(Date.parse(`${nyDate(now)}T00:00:00Z`) - WINDOW_DAYS * 86_400_000).toISOString().slice(0, 10)
  const session = await yahooSession()
  const failedSymbols = []
  const failures = []
  let emptyHistory = 0
  const perTicker = await mapPool(library, 4, async ([code]) => {
    try {
      const json = await yahooJson(session, `https://query2.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(yahooSymbol(code))}?modules=upgradeDowngradeHistory`, { timeoutMs: 15_000, retries: 2 })
      const result = json?.quoteSummary?.result?.[0]
      if (!result) throw new Error('无结果')
      if (!result.upgradeDowngradeHistory?.history?.length) emptyHistory++
      return ratingRows(code, result, { since })
    } catch (error) {
      failedSymbols.push(code)
      if (failures.length < 10) failures.push(`${code}: ${String(error.message).split('?')[0]}`)
      return []
    }
  })
  const failed = failedSymbols.length
  const rows = perTicker.flat()
  console.log(`覆盖 ${library.length} 只，失败 ${failed} 只，空历史 ${emptyHistory} 只，窗口内 ${rows.length} 条（自 ${since}）`)
  if (failures.length) console.error(failures.join('\n'))
  if (tooManyFailures(failed, library.length)) { console.error('失败占比过高，保留原文件'); process.exit(1) }
  const missing = missingCoverage(emptyHistory, failed, library.length)
  if (missing || suspiciousEmpty(rows.length, library.length)) {
    // Yahoo 对云端机房 IP 返回空评级历史（2026-11-19 起 GitHub 运行器每次如此；本机家用网络正常，由 szse-local-refresh.sh 每日补跑）。
    // 云端设 ANALYST_RATINGS_EMPTY_OK=1：只打警告、不判失败，避免工作流天天标红；数据是否过期由 data-freshness 巡检兜底。
    const reason = missing ? '评级历史缺失过多，疑似源站异常' : '窗口内没有评级变动'
    const warning = `${now.toISOString()} ${reason}（空历史 ${emptyHistory} 只，失败 ${failed} 只），保留原文件`
    if (process.env.ANALYST_RATINGS_EMPTY_OK === '1') { console.log(`::warning::${warning}，等本机刷新`); return }
    throw new Error(warning)
  }
  const snapshot = buildSnapshot({ rows, library: libraryMap, universe: library.length, failed, failedSymbols, requested: library.map(([code]) => code), fetchedAt: now.toISOString() })
  checkObservation(snapshot.asOf, readJson(out, null)?.asOf, nyDate(now))
  if (daysBetween(snapshot.asOf ?? since, nyDate(now)) > 7) console.error(`警告：最新评级日期 ${snapshot.asOf} 偏旧`)
  // 加统一外壳（规则见 scripts/lib/dataset-specs/us.mjs）；除时间戳外没变不写
  console.log(writeJsonIfChanged(out, envelopeFor('us-analyst-ratings.json', snapshot)) ? `已写入 ${out}（观测日 ${snapshot.asOf}）` : '内容未变')
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch(error => { console.error(error); process.exit(1) })
}
