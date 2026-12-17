#!/usr/bin/env node
/**
 * 离线不可回写的财报预期 / 实际快照 → public/data/earnings-track.json
 *
 * 只从 earnings-calendar 的 consensus / result 取数；拒绝 carried、过期回填、未来观察、
 * 已出结果后冒充事前预期、混财期；绝不使用 result.epsEstimate 或 history。
 *
 *   node scripts/earnings-track.mjs [--backfill] [--out FILE] [--calendar FILE]
 *
 * 默认增量：读现有 calendar + 上次产物合并。--backfill：按 git log 全量历史（旧→新）重播后再与
 * 当前文件合并。滚出窗口的事件保留；结果首见不改；预期按 asOf 去重，连续相同可稀疏化但保留首尾
 * 真实日期。日期边界只用文件内 today / generatedAt，且必须是真实日历日，不用墙上时钟。
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const DEFAULT_CALENDAR = resolve(ROOT, 'public/data/earnings-calendar.json')
const DEFAULT_OUT = resolve(ROOT, 'public/data/earnings-track.json')
const CALENDAR_GIT_PATH = 'public/data/earnings-calendar.json'

const DAY = /^\d{4}-\d{2}-\d{2}$/
const isDayShape = v => typeof v === 'string' && DAY.test(v)
const isNum = v => typeof v === 'number' && Number.isFinite(v)
const nullNum = v => (isNum(v) ? v : null)
const nullStr = v => (typeof v === 'string' && v.trim() ? v.trim() : null)

/** 真实日历日（拒 2026-02-30 等形状合法但历法非法的串） */
export function isValidCalendarDay(v) {
  if (!isDayShape(v)) return false
  const y = Number(v.slice(0, 4))
  const m = Number(v.slice(5, 7))
  const d = Number(v.slice(8, 10))
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

export function parseArgs(argv = process.argv.slice(2)) {
  const out = { backfill: false, out: null, calendar: null }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--backfill') out.backfill = true
    else if (a === '--out') out.out = argv[++i]
    else if (a === '--calendar') out.calendar = argv[++i]
    else throw new Error(`未知参数: ${a}`)
  }
  return out
}

// 财报日历的 today 和 consensus.asOf 均按北京时间生成。UTC 日期直接截断会误丢美股盘后快照。
export function observationDay(calendar) {
  const today = isValidCalendarDay(calendar?.today) ? calendar.today : null
  const generated = calendar?.generatedAt
  if (generated == null) return today
  const ms = Date.parse(generated)
  if (typeof generated !== "string" || !Number.isFinite(ms) || !isValidCalendarDay(generated.slice(0, 10))) return null
  const day = new Date(ms + 8 * 3600000).toISOString().slice(0, 10)
  return today && day !== today ? null : day
}

export function eventKey(market, code, date) {
  return `${market}:${code}:${date}`
}

/** 两侧 period / periodEnd 都有值且不一致 → 混财期，拒绝配对 */
export function periodsConflict(a, b) {
  if (a?.period != null && b?.period != null && a.period !== b.period) return true
  if (a?.periodEnd != null && b?.periodEnd != null && a.periodEnd !== b.periodEnd) return true
  return false
}

/** EPS 可比：两边币种非空且一致 */
export function canCompareEps(forecast, result) {
  const fc = nullStr(forecast?.currency)
  const rc = nullStr(result?.currency)
  return !!(fc && rc && fc === rc)
}

/** 营收可比：币种一致，且事件 periodEnd 与 result.revenuePeriodEnd 一致 */
export function canCompareRevenue(event, forecast, result) {
  if (!canCompareEps(forecast, result)) return false
  const pe = nullStr(event?.periodEnd)
  const rpe = nullStr(result?.revenuePeriodEnd)
  return !!(pe && rpe && pe === rpe && forecast?.revenue != null && result?.revenueActual != null)
}

/** 历史结果缺 period：同披露日仍可比 EPS（调用方注明「按披露日匹配」） */
export function epsMatchByDisclosureDate(event) {
  return event?.period == null && event?.periodEnd == null && event?.result?.epsActual != null
}

/**
 * 营收仅在 item.periodEnd 与 result.revenuePeriodEnd 均非空且相等时采纳
 * （cnReport 等已证实报告期）；否则丢弃该营收，防止上季营收冒充本期已披露。
 */
export function matchedRevenue(item, raw) {
  const revenueActual = nullNum(raw?.revenueActual)
  const revenuePeriodEnd = nullStr(raw?.revenuePeriodEnd)
  const itemPe = nullStr(item?.periodEnd)
  if (revenueActual == null) return { revenueActual: null, revenuePeriodEnd: null }
  if (itemPe && revenuePeriodEnd && itemPe === revenuePeriodEnd) {
    return { revenueActual, revenuePeriodEnd }
  }
  return { revenueActual: null, revenuePeriodEnd: null }
}

/** 可入档的实际：有 EPS，或有 periodEnd 对齐的营收 */
export function hasReportableActual(item, raw) {
  if (!raw || typeof raw !== 'object') return false
  if (nullNum(raw.epsActual) != null) return true
  return matchedRevenue(item, raw).revenueActual != null
}

function forecastAsOf(item, calendar, obsDay) {
  const c = item?.consensus
  if (isValidCalendarDay(c?.asOf)) return c.asOf
  if (isValidCalendarDay(item?.asOf)) return item.asOf
  if (isValidCalendarDay(calendar?.asOf)) return calendar.asOf
  if (isValidCalendarDay(obsDay)) return obsDay
  return null
}

function resultAsOf(item, calendar, obsDay) {
  const r = item?.result
  if (isValidCalendarDay(r?.asOf)) return r.asOf
  if (isValidCalendarDay(item?.asOf)) return item.asOf
  if (isValidCalendarDay(calendar?.asOf)) return calendar.asOf
  if (isValidCalendarDay(obsDay)) return obsDay
  return null
}

/**
 * 从日历条目抽出事前预期。返回 { forecast } 或 { reject }。
 * obs >= 披露日一律拒绝（哪怕 consensus.asOf 更早，也不能证明该快照曾在公告前存档）。
 */
export function extractForecast(item, calendar) {
  if (!item || !isValidCalendarDay(item.date)) return { reject: 'bad-item' }
  if (item.carried) return { reject: 'carried' }
  if (hasReportableActual(item, item.result)) return { reject: 'post-result' }
  const obs = observationDay(calendar)
  if (!obs) return { reject: 'no-observation-day' }
  if (obs >= item.date) return { reject: 'stale-backfill' }
  const consensus = item.consensus
  if (!consensus || typeof consensus !== 'object') return { reject: 'no-consensus' }
  const asOf = forecastAsOf(item, calendar, obs)
  if (!asOf) return { reject: 'no-asOf' }
  if (asOf > obs) return { reject: 'future-observation' }
  if (!(asOf < item.date)) return { reject: 'not-before-disclosure' }
  const eps = nullNum(consensus.eps)
  const revenue = nullNum(consensus.revenue)
  if (eps == null && revenue == null) return { reject: 'empty' }
  return {
    forecast: {
      asOf,
      eps,
      revenue,
      currency: nullStr(consensus.currency),
      source: nullStr(consensus.source) || 'unknown',
      analysts: nullNum(consensus.analysts),
      revenueAnalysts: nullNum(consensus.revenueAnalysts),
    },
  }
}

/** 从日历条目抽出实际结果。不用 epsEstimate / history；字段不跨时间捏造。 */
export function extractResult(item, calendar) {
  if (!item || !isValidCalendarDay(item.date)) return { reject: 'bad-item' }
  if (item.carried) return { reject: 'carried' }
  const raw = item.result
  if (!raw || typeof raw !== 'object') return { reject: 'no-result' }
  const epsActual = nullNum(raw.epsActual)
  const { revenueActual, revenuePeriodEnd } = matchedRevenue(item, raw)
  if (epsActual == null && revenueActual == null) {
    // 仅有未对齐营收时不入结果，留给后续真 EPS
    return { reject: nullNum(raw.revenueActual) != null ? 'unmatched-revenue' : 'no-result' }
  }
  const obs = observationDay(calendar)
  if (!obs) return { reject: 'no-observation-day' }
  const asOf = resultAsOf(item, calendar, obs)
  if (!asOf) return { reject: 'no-asOf' }
  if (asOf > obs) return { reject: 'future-observation' }
  if (asOf < item.date) return { reject: 'before-disclosure' }
  return {
    result: {
      asOf,
      epsActual,
      revenueActual,
      currency: nullStr(raw.currency),
      source: nullStr(raw.source) || 'unknown',
      revenuePeriodEnd,
    },
  }
}

function forecastContentKey(f) {
  return JSON.stringify([f.eps, f.revenue, f.currency, f.source, f.analysts, f.revenueAnalysts])
}

/** 同 asOf 保留首见；连续内容相同则只留首尾（保留最后一个真实日期） */
export function mergeForecasts(existing = [], incoming = []) {
  const byAsOf = new Map()
  for (const f of existing) {
    if (!f || !isValidCalendarDay(f.asOf)) continue
    if (!byAsOf.has(f.asOf)) byAsOf.set(f.asOf, f)
  }
  for (const f of incoming) {
    if (!f || !isValidCalendarDay(f.asOf)) continue
    if (!byAsOf.has(f.asOf)) byAsOf.set(f.asOf, f)
  }
  const sorted = [...byAsOf.values()].sort((a, b) => a.asOf.localeCompare(b.asOf))
  if (sorted.length <= 2) return sorted
  const out = []
  for (let i = 0; i < sorted.length; i++) {
    const cur = sorted[i]
    const prev = sorted[i - 1]
    const next = sorted[i + 1]
    const samePrev = prev && forecastContentKey(prev) === forecastContentKey(cur)
    const sameNext = next && forecastContentKey(next) === forecastContentKey(cur)
    if (samePrev && sameNext) continue
    out.push(cur)
  }
  return out
}

/**
 * 补 period / periodEnd。已有预测且 periodEnd 为空时，禁止用结果侧 periodEnd 回填，
 * 避免来源不明的预测营收被错配到事后报告期。
 */
function fillPeriod(dst, src, { blockPeriodEndFromResult = false } = {}) {
  if (dst.period == null && src.period != null) dst.period = src.period
  if (dst.periodEnd == null && src.periodEnd != null && !blockPeriodEndFromResult) {
    dst.periodEnd = src.periodEnd
  }
}

function emptyEvent(item, { periodEnd = null } = {}) {
  return {
    market: String(item.market),
    code: String(item.code),
    name: String(item.name ?? item.code),
    date: item.date,
    period: item.period ?? null,
    periodEnd,
    forecasts: [],
    result: null,
  }
}

function bumpReject(stats, reason) {
  if (!stats || !reason) return
  stats.rejects[reason] = (stats.rejects[reason] ?? 0) + 1
}

/**
 * 把一份日历增量并入 events Map；返回本文件观测日。
 * carried / 完全无证据：不建空事件、不改已有事件的名称或 period。
 */
export function ingestCalendar(events, calendar, stats = null) {
  const obs = observationDay(calendar)
  if (!obs) {
    if (stats) stats.badCalendar += 1
    return null
  }
  const items = Array.isArray(calendar?.items) ? calendar.items : []
  for (const item of items) {
    if (!item || !isValidCalendarDay(item.date) || item.market == null || item.code == null) {
      if (stats) stats.skipped += 1
      continue
    }
    if (item.carried) {
      bumpReject(stats, 'carried')
      continue
    }

    const fc = extractForecast(item, calendar)
    const rs = extractResult(item, calendar)
    if (!fc.forecast) bumpReject(stats, fc.reject)
    if (!rs.result && rs.reject && rs.reject !== 'no-result') bumpReject(stats, rs.reject)

    if (!fc.forecast && !rs.result) {
      if (stats) stats.noEvidence += 1
      continue
    }

    const key = eventKey(item.market, item.code, item.date)
    const existing = events.get(key)
    if (existing && periodsConflict(existing, item)) {
      if (stats) stats.periodConflict += 1
      continue
    }

    // 事件 periodEnd：预测带来的可写；仅结果时只在「对齐营收且尚无预测」时写入。
    // 禁止把实际/上季期末写到已有预测的空 periodEnd 上。
    let ev = existing
    if (!ev) {
      let periodEnd = null
      if (fc.forecast && item.periodEnd != null) periodEnd = item.periodEnd
      else if (!fc.forecast && rs.result?.revenueActual != null && item.periodEnd != null) periodEnd = item.periodEnd
      ev = emptyEvent(item, { periodEnd })
      events.set(key, ev)
    } else {
      if (item.name) ev.name = String(item.name)
      const blockPeriodEndFromResult = !!rs.result && (
        ev.forecasts.length > 0 || !fc.forecast
      ) && ev.periodEnd == null
      fillPeriod(ev, item, { blockPeriodEndFromResult })
    }

    if (fc.forecast) {
      ev.forecasts = mergeForecasts(ev.forecasts, [fc.forecast])
      if (stats) stats.forecasts += 1
    }
    if (rs.result) {
      if (!ev.result) {
        ev.result = rs.result
        if (stats) stats.results += 1
      } else if (stats) {
        stats.resultKeptFirst += 1
      }
    }
  }
  return obs
}

export function sortEvents(events) {
  const order = { us: 0, ndx: 1, adr: 2, hk: 3, cn: 4 }
  return [...events].sort((a, b) =>
    a.date.localeCompare(b.date)
    || (order[a.market] ?? 9) - (order[b.market] ?? 9)
    || String(a.code).localeCompare(String(b.code)))
}

export function parseTrack(raw) {
  if (raw == null || typeof raw !== 'object') return { ok: false, error: 'not-object' }
  if (raw.schemaVersion !== 1) return { ok: false, error: 'schemaVersion' }
  if (!isValidCalendarDay(raw.asOf)) return { ok: false, error: 'asOf' }
  if (!Array.isArray(raw.events)) return { ok: false, error: 'events' }
  for (const ev of raw.events) {
    if (!ev || !isValidCalendarDay(ev.date) || typeof ev.market !== 'string' || typeof ev.code !== 'string') {
      return { ok: false, error: 'bad-event' }
    }
    if (!Array.isArray(ev.forecasts)) return { ok: false, error: 'forecasts' }
    for (const f of ev.forecasts) {
      if (!f || !isValidCalendarDay(f.asOf)) return { ok: false, error: 'bad-forecast' }
    }
    if (ev.result && !isValidCalendarDay(ev.result.asOf)) return { ok: false, error: 'bad-result' }
  }
  return { ok: true, track: raw }
}

export function readTrackFile(path) {
  if (!existsSync(path)) return { ok: true, track: null, missing: true }
  let raw
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'))
  } catch (err) {
    return { ok: false, error: `json: ${err.message}` }
  }
  return parseTrack(raw)
}

export function eventsToMap(events) {
  const map = new Map()
  for (const ev of events ?? []) {
    if (!ev || !isValidCalendarDay(ev.date)) continue
    map.set(eventKey(ev.market, ev.code, ev.date), {
      market: ev.market,
      code: ev.code,
      name: ev.name ?? ev.code,
      date: ev.date,
      period: ev.period ?? null,
      periodEnd: ev.periodEnd ?? null,
      forecasts: Array.isArray(ev.forecasts) ? [...ev.forecasts] : [],
      result: ev.result ?? null,
    })
  }
  return map
}

/**
 * 按时间顺序吞入多份日历（旧→新），再可选并入 previous track（滚出窗口不丢）。
 * previous 已在 map 种子里时，日历只追加不删。
 */
export function buildTrack({ calendars, previous = null, asOf = null } = {}) {
  const stats = {
    calendars: 0, forecasts: 0, results: 0, resultKeptFirst: 0,
    periodConflict: 0, skipped: 0, noEvidence: 0, badCalendar: 0, rejects: {},
  }
  const events = eventsToMap(previous?.events)
  let lastObs = isValidCalendarDay(previous?.asOf) ? previous.asOf : null
  for (const cal of calendars ?? []) {
    if (!cal || cal.schemaVersion !== 1 || !Array.isArray(cal.items)) {
      stats.badCalendar += 1
      continue
    }
    if (!observationDay(cal)) {
      stats.badCalendar += 1
      continue
    }
    const obs = ingestCalendar(events, cal, stats)
    stats.calendars += 1
    if (obs && (!lastObs || obs > lastObs)) lastObs = obs
  }
  const trackAsOf = isValidCalendarDay(asOf) ? asOf : lastObs
  if (!isValidCalendarDay(trackAsOf)) throw new Error('无法确定 asOf：日历缺少合法 today/generatedAt')
  // 丢掉仍无任何证据的壳（理论上不应出现）
  const cleaned = [...events.values()].filter(ev => (ev.forecasts?.length > 0) || ev.result)
  const track = {
    schemaVersion: 1,
    asOf: trackAsOf,
    events: sortEvents(cleaned),
  }
  const checked = parseTrack(track)
  if (!checked.ok) throw new Error(`产物校验失败: ${checked.error}`)
  return { track, stats }
}

/** 全量 git 历史（旧→新）。limit 仅测试注入用，默认不截断。 */
export function listCalendarCommits({ root = ROOT, limit = null, gitLog } = {}) {
  if (typeof gitLog === 'function') return gitLog({ limit })
  const args = ['log', '--reverse', '--format=%H', '--', CALENDAR_GIT_PATH]
  if (limit != null) args.splice(2, 0, `--max-count=${limit}`)
  const out = execFileSync('git', args, { cwd: root, encoding: 'utf8' })
  return out.trim().split('\n').filter(Boolean)
}

export function loadCalendarAtCommit(hash, { root = ROOT, gitShow } = {}) {
  if (typeof gitShow === 'function') return gitShow(hash)
  const text = execFileSync('git', ['show', `${hash}:${CALENDAR_GIT_PATH}`], {
    cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
  })
  return JSON.parse(text)
}

export function loadCalendarsForBackfill(opts = {}) {
  const hashes = listCalendarCommits(opts)
  return hashes.map(h => loadCalendarAtCommit(h, opts))
}

export function writeTrackAtomic(path, track, { forceCorruptOverwrite = false } = {}) {
  const existing = readTrackFile(path)
  if (!existing.missing && !existing.ok) {
    if (!forceCorruptOverwrite) {
      const err = new Error(`拒绝覆盖损坏的产物: ${path} (${existing.error})`)
      err.code = 'CORRUPT_OUT'
      throw err
    }
  }
  const body = `${JSON.stringify(track)}\n`
  if (!existing.missing && existing.ok) {
    const prev = `${JSON.stringify(existing.track)}\n`
    if (prev === body) return { written: false, track }
  }
  mkdirSync(dirname(path), { recursive: true })
  const tmp = `${path}.${process.pid}.tmp`
  writeFileSync(tmp, body)
  renameSync(tmp, path)
  return { written: true, track }
}

/** 测试与 CLI 共用：读 previous → 合并日历 → 安全写入 */
export function runEarningsTrack({
  backfill = false,
  outPath = DEFAULT_OUT,
  calendarPath = DEFAULT_CALENDAR,
  previousPath = null,
  calendars = null,
  root = ROOT,
  gitLog,
  gitShow,
} = {}) {
  const prevFile = previousPath ?? outPath
  const prevRead = readTrackFile(prevFile)
  if (!prevRead.missing && !prevRead.ok) {
    const err = new Error(`已有产物损坏，拒绝继续以免覆盖: ${prevFile} (${prevRead.error})`)
    err.code = 'CORRUPT_OUT'
    throw err
  }

  let series
  if (Array.isArray(calendars)) {
    series = calendars
  } else if (backfill) {
    series = loadCalendarsForBackfill({ root, gitLog, gitShow })
    if (!existsSync(calendarPath)) throw new Error(`缺少日历: ${calendarPath}`)
    series = [...series, JSON.parse(readFileSync(calendarPath, 'utf8'))]
  } else {
    if (!existsSync(calendarPath)) throw new Error(`缺少日历: ${calendarPath}`)
    series = [JSON.parse(readFileSync(calendarPath, 'utf8'))]
  }

  const { track, stats } = buildTrack({ calendars: series, previous: prevRead.track })
  const result = writeTrackAtomic(outPath, track)
  return { ...result, stats, track }
}

async function main() {
  const args = parseArgs()
  const outPath = resolve(ROOT, args.out ?? DEFAULT_OUT)
  const calendarPath = resolve(ROOT, args.calendar ?? DEFAULT_CALENDAR)
  const { written, stats, track } = runEarningsTrack({
    backfill: args.backfill,
    outPath,
    calendarPath,
  })
  const rejectSummary = Object.entries(stats.rejects).map(([k, v]) => `${k}=${v}`).join(',') || 'none'
  console.log(JSON.stringify({
    written,
    out: outPath,
    backfill: args.backfill,
    asOf: track.asOf,
    events: track.events.length,
    stats: {
      calendars: stats.calendars,
      forecasts: stats.forecasts,
      results: stats.results,
      periodConflict: stats.periodConflict,
      noEvidence: stats.noEvidence,
      badCalendar: stats.badCalendar,
      rejects: rejectSummary,
    },
  }))
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  main().catch(err => {
    console.error(err.message || err)
    process.exitCode = err.code === 'CORRUPT_OUT' ? 2 : 1
  })
}
