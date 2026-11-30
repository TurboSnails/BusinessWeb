// FINRA Reg SHO 每日卖空成交量 → public/data/finra-short-volume.json（美股数据中心「做空比例」页签）。
//
// 数据源：FINRA 每个交易日晚上（美东约 18:00 前）在 CDN 发布的合并文件 CNMSshvolYYYYMMDD.txt，
//   https://cdn.finra.org/equity/regsho/daily/CNMSshvolYYYYMMDD.txt（免费、免密钥；目录说明见 SOURCE_URL）。
//   每行：Date|Symbol|ShortVolume|ShortExemptVolume|TotalVolume|Market，最后一行是记录条数。
//   只含向 FINRA 交易报告设施（TRF / ADF / ORF）报告的场外成交，不含交易所内成交；类别股写成 BRK/B。
//   2026 年起成交量带小数（零股），这里四舍五入到整数股。
//
// 口径：做空比例 = ShortVolume ÷ TotalVolume。5 日、20 日均值按成交量加权（窗口内卖空量合计 ÷ 成交量合计，
//   含当天）；「较 20 日」= 当天比例 − 20 日均值（百分点）。这是当天卖空成交占比，包含做市商对冲卖空，
//   不等于空头持仓（交易所每月两次公布的 short interest）。
//
// 范围：scripts/lib/finra-universe.mjs（标普 500 + 纳斯达克 100 + 站内美股公司库），控制文件体积。
//
// 用法：node scripts/finra-short-volume.mjs [--out public/data/finra-short-volume.json] [--now ISO]
// 取不到任何一天（如 FINRA 防火墙拦截）时退出码 1，保留旧文件；新结果比旧文件日期还早时不覆盖。
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { addDays, isTradingDay, localParts } from './lib/trading-calendar.mjs'
import { loadUniverse, mapPool, normalizeSymbol, round, sameExceptFetchedAt, universeMeta } from './lib/finra-universe.mjs'
import { envelopeFor } from './lib/dataset-specs.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
export const OUT_FILE = 'public/data/finra-short-volume.json'
/** 外壳规则登记名（--out 写到别处时也按它加外壳） */
const DATASET = 'finra-short-volume.json'
export const CDN_BASE = 'https://cdn.finra.org/equity/regsho/daily'
export const SOURCE_URL = 'https://www.finra.org/finra-data/browse-catalog/short-sale-volume-data/daily-short-sale-volume-files'
export const WINDOW = 20
const LOOKBACK_DAYS = 45
const HEADER = /^Date\|Symbol\|ShortVolume\|ShortExemptVolume\|TotalVolume\|Market/
// FINRA 拒绝伪装成浏览器的整套请求头（见 scripts/us-market-data.mjs），这里只带简短 UA
const HEADERS = { 'User-Agent': 'Mozilla/5.0 (compatible; BusinessWeb-data/1.0)', Accept: 'text/plain,*/*' }

export class BlockedError extends Error {}

export const fileUrl = (date, base = CDN_BASE) => `${base}/CNMSshvol${date.replaceAll('-', '')}.txt`

/** 解析一天的合并文件 → { date, rows: Map(symbol → { short, total }) }；只保留 keep 里的代码（不传则全保留） */
export function parseRegShoFile(text, keep = null) {
  const lines = String(text ?? '').split(/\r?\n/)
  if (!HEADER.test(lines[0] ?? '')) throw new Error('FINRA 文件表头不符（格式可能已变）')
  const rows = new Map()
  let date = null
  for (const line of lines.slice(1)) {
    const parts = line.split('|')
    if (parts.length < 5) continue // 末行记录数、空行
    const [rawDate, rawSymbol, shortText, , totalText] = parts
    if (!/^\d{8}$/.test(rawDate)) continue
    const day = `${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}-${rawDate.slice(6, 8)}`
    date ??= day
    if (day !== date) throw new Error(`同一文件出现两个日期 ${date} / ${day}`)
    const symbol = normalizeSymbol(rawSymbol)
    if (!symbol || (keep && !keep.has(symbol))) continue
    const short = Number(shortText), total = Number(totalText)
    if (!Number.isFinite(short) || !Number.isFinite(total) || short < 0 || total <= 0) continue
    const prior = rows.get(symbol)
    rows.set(symbol, prior ? { short: prior.short + short, total: prior.total + total } : { short, total })
  }
  if (!date) throw new Error('FINRA 文件没有数据行')
  return { date, rows }
}

/** 取一天：发布了返回原文；未发布 / 休市（403、404）返回 null；被防火墙拦截抛 BlockedError */
export async function fetchDay(date, { fetchImpl = fetch, base = CDN_BASE } = {}) {
  const url = fileUrl(date, base)
  const response = await fetchImpl(url, { headers: HEADERS, redirect: 'manual', signal: AbortSignal.timeout(30_000) })
  if (response.status >= 300 && response.status < 400) {
    const location = response.headers.get('location') ?? ''
    if (/waf/i.test(location)) throw new BlockedError(`FINRA 防火墙拦截了本机请求（${response.status} → ${location}）`)
    throw new Error(`FINRA 重定向 ${response.status} → ${location}`)
  }
  if (response.status === 403 || response.status === 404) return null
  if (!response.ok) throw new Error(`FINRA HTTP ${response.status}`)
  const text = await response.text()
  if (!HEADER.test(text)) {
    if (/waf|Temporary Redirect|cloudflare/i.test(text.slice(0, 2000))) throw new BlockedError('FINRA 防火墙拦截了本机请求')
    return null
  }
  return text
}

/** 纽约当天往前 LOOKBACK_DAYS 天内的候选交易日（降序）；当天文件晚上才发布，取不到会自动跳过 */
export function candidateDays(now = new Date(), lookback = LOOKBACK_DAYS) {
  const today = localParts(now, 'America/New_York').date
  const out = []
  for (let i = 0; i <= lookback; i++) {
    const day = addDays(today, -i)
    if (isTradingDay('us', day)) out.push(day)
  }
  return out
}

const ratioOf = entries => {
  const short = entries.reduce((sum, e) => sum + e.short, 0)
  const total = entries.reduce((sum, e) => sum + e.total, 0)
  return total > 0 ? short / total * 100 : null
}

/**
 * days：[{ date, rows }]，任意顺序；取最近 WINDOW 天计算。
 * 每只股票：当天比例、5 日 / 20 日加权均值（至少 3 / 10 天有数据才给）、较 20 日变化、近 20 日逐日比例。
 */
export function buildShortVolume({ days, universe, fetchedAt, fileUrlOf = fileUrl }) {
  const sorted = [...days].sort((a, b) => b.date.localeCompare(a.date)).slice(0, WINDOW)
  if (!sorted.length) throw new Error('没有可用的 FINRA 日文件')
  const latest = sorted[0]
  const dates = sorted.map(d => d.date).reverse()
  const rows = []
  const missingToday = []
  for (const [symbol, meta] of [...universe.symbols.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const today = latest.rows.get(symbol)
    if (!today) { missingToday.push(symbol); continue }
    const window = n => sorted.slice(0, n).map(d => d.rows.get(symbol)).filter(Boolean)
    const w5 = window(5), w20 = window(WINDOW)
    const ratio = ratioOf([today])
    const avg5 = w5.length >= 3 ? ratioOf(w5) : null
    const avg20 = w20.length >= 10 ? ratioOf(w20) : null
    rows.push({
      symbol,
      ...(meta.name && { name: meta.name }),
      ratio: round(ratio, 1),
      avg5: round(avg5, 1),
      avg20: round(avg20, 1),
      change: avg20 === null ? null : round(ratio - avg20, 1),
      shortVolume: Math.round(today.short),
      totalVolume: Math.round(today.total),
      days: w20.length,
      history: dates.map(date => {
        const e = sorted.find(d => d.date === date).rows.get(symbol)
        return e ? round(e.short / e.total * 100, 1) : null
      }),
    })
  }
  return {
    schemaVersion: 1,
    asOf: latest.date,
    dates,
    source: 'FINRA Reg SHO 每日卖空成交量（CNMS 合并文件）',
    sourceUrl: SOURCE_URL,
    fileUrl: fileUrlOf(latest.date),
    fetchedAt,
    method: '做空比例 = 卖空成交量 ÷ 向 FINRA 报告的总成交量；5 日、20 日均值含当天并按成交量加权；较 20 日 = 当天 − 20 日均值（百分点）',
    universe: { ...universeMeta(universe), covered: rows.length, missingToday: missingToday.length },
    rows,
  }
}

export async function collectDays({ now = new Date(), keep, fetchImpl = fetch, base = CDN_BASE, log = () => {} } = {}) {
  const candidates = candidateDays(now).slice(0, WINDOW + 6)
  const results = await mapPool(candidates, 4, async date => {
    const text = await fetchDay(date, { fetchImpl, base })
    return text ? parseRegShoFile(text, keep) : null
  })
  const blocked = results.find(r => r.error && /防火墙/.test(r.error))
  const days = []
  results.forEach((r, i) => {
    if (r.error) log(`${candidates[i]}: ${r.error}`)
    else if (!r.value) log(`${candidates[i]}: 未发布或休市`)
    else days.push(r.value)
  })
  if (!days.length) throw new Error(blocked ? blocked.error : '最近 45 天没有取到任何 FINRA 日文件')
  return days.sort((a, b) => b.date.localeCompare(a.date)).slice(0, WINDOW)
}

function readPrevious(file) {
  try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return null }
}

/** 写盘规则：日期倒退不覆盖；除 fetchedAt 外没变化不写。返回是否写入 */
export function shouldWrite(previous, next) {
  if (previous?.asOf && next.asOf < previous.asOf) return false
  return !sameExceptFetchedAt(previous, next)
}

async function main(argv = process.argv.slice(2)) {
  const arg = name => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined }
  const out = resolve(ROOT, arg('--out') ?? OUT_FILE)
  const now = arg('--now') ? new Date(arg('--now')) : new Date()
  const universe = loadUniverse(ROOT)
  const keep = new Set(universe.symbols.keys())
  const days = await collectDays({ now, keep, log: message => console.log(`  ${message}`) })
  const document = buildShortVolume({ days, universe, fetchedAt: new Date().toISOString() })
  if (document.rows.length < universe.symbols.size * 0.5) throw new Error(`只覆盖 ${document.rows.length}/${universe.symbols.size} 只，疑似文件不完整，不写盘`)
  const previous = readPrevious(out)
  // 加统一外壳（规则见 scripts/lib/dataset-specs/us.mjs；source 改名 sourceNote），与旧文件比较时忽略生成 / 取数时间
  const enveloped = envelopeFor(DATASET, document)
  if (!shouldWrite(previous, enveloped)) {
    console.log(`finra-short-volume: 无变化或日期未前进（旧 ${previous?.asOf ?? '无'}，新 ${document.asOf}），不写盘`)
    return
  }
  writeFileSync(out, JSON.stringify(enveloped) + '\n')
  console.log(`finra-short-volume: ${document.asOf} · ${document.rows.length}/${universe.symbols.size} 只 · ${days.length} 个交易日 → ${out}`)
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch(error => { console.error(`finra-short-volume: ${error.message}`); process.exit(1) })
}
