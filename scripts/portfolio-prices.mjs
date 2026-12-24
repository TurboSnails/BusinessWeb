// Portfolio price pipeline: Yahoo adjusted history, Tencent raw-close cross-check.
// Local acceptance must use PORTFOLIO_YF_CMD with the offline fixture; do not query Yahoo locally.
import { readFile, mkdir } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { writeDataset } from './lib/dataset-envelope.mjs'
import { envelopeFor, serializeDataset } from './lib/dataset-specs.mjs'
import { isTradingDay, latestReadySession, previousTradingDay, recentTradingDays, usCloseTime } from './lib/trading-calendar.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const UNIVERSE_FILE = join(ROOT, 'scripts/portfolio-prices/universe.json')
const DEFAULT_OUT = join(ROOT, 'public/data/portfolio-prices')
const DAY = /^\d{4}-\d{2}-\d{2}$/
const lastTencentRequestAt = new WeakMap()
export const knownEvents = {
  HOOD: [{ date: '2021-08-04', min: 0.45, max: 0.55, note: 'HOOD 首个交易周的单日约 +50% 波动' }],
  // 腾讯不复权日线同日 27.31 → 42.62（+56.1%），中概股集体暴涨日
  PDD: [{ date: '2022-03-16', min: 0.5, max: 0.6, note: 'PDD 2022-03-16 单日约 +56%' }],
}
const round6 = n => Number(Number(n).toPrecision(6))
const utcToday = () => new Date().toISOString().slice(0, 10)
const nextDay = d => new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
/** 美股只留收盘后的日线。GitHub 排程常晚几小时，会撞上盘中：当天那根还在变，两家来源对不上，也不能当收盘价存。 */
export const usCloseBefore = (now = new Date()) => nextDay(latestReadySession('us', now, '16:30'))
const errorText = e => String(e?.message ?? e).slice(0, 180)

/** 腾讯不复权收盘价 ÷ 所有 date > d 的拆股比率之积，对齐 Yahoo Close（已按拆股调整）。 */
export function adjustTencentClose(close, date, splits = []) {
  let factor = 1
  for (const split of splits) {
    if (!Array.isArray(split) || !DAY.test(split[0]) || !(Number(split[1]) > 0)) continue
    if (split[0] > date) factor *= Number(split[1])
  }
  return close / factor
}

/** 近 10 个交易日里 Yahoo 没给收盘的日子（2026-12-22 全部美股都是空值）。缺得多说明 Yahoo 整体有问题，不逐日补。 */
export function missingSessions(rows, through, { lookback = 10, max = 3 } = {}) {
  const have = new Set(rows.map(r => r[0]))
  const first = rows[0]?.[0]
  const missing = recentTradingDays('us', through, lookback).filter(d => first && d > first && !have.has(d)).sort()
  return missing.length <= max ? missing : []
}

/** 腾讯实时行情里的「昨收」→ [上一交易日, 收盘]。日线接口常返回空，但同一份响应里带着它。 */
export function tencentPrevClose(quote) {
  const date = String(quote?.[30] ?? '').slice(0, 10), price = Number(quote?.[3]), prev = Number(quote?.[4])
  // 现价等于昨收时，可能是新一天还没开盘、昨收已经换成了当天收盘，分不清是哪天的，不用
  if (!DAY.test(date) || !(prev > 0) || !(price > 0) || price === prev) return null
  return [previousTradingDay('us', date), prev]
}

/** 当天收盘后，行情里的「现价」就是当天收盘 → [日期, 收盘]。Yahoo 晚上常把当天留空（2026-12-23 全部美股），靠它补。 */
export function tencentLastClose(quote, now = new Date()) {
  const [date, time = ''] = String(quote?.[30] ?? '').split(' '), price = Number(quote?.[3])
  if (!DAY.test(date) || !(price > 0) || date !== latestReadySession('us', now, '16:30') || time < usCloseTime(date)) return null
  return [date, price]
}

/** 一份行情里能确定日期的收盘：昨收，收盘后再加当天 */
const quoteCloses = (quote, now) => [tencentPrevClose(quote), tencentLastClose(quote, now)].filter(Boolean)

/** 一次请求取全部代码的最近收盘。日线接口对 GitHub 常返回 501，批量行情是另一个域名。返回 代码（同 universe.tencent）→ [[日期, 收盘], …] */
export async function fetchTencentCloses(symbols, { fetchImpl = fetch, warn = console.warn, now = new Date() } = {}) {
  try {
    const list = symbols.map(s => s.replace(/\.(OQ|N|AM|PS)$/, ''))
    const response = await fetchImpl('https://qt.gtimg.cn/q=' + list.join(','), { headers: { 'user-agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(20_000) })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const rows = [...(await response.text()).matchAll(/v_us[^=]*="([^"]*)"/g)].map(m => m[1].split('~'))
    return new Map(rows.map(f => ['us' + f[2], quoteCloses(f, now)]).filter(r => r[1].length))
  } catch (e) {
    warn(`腾讯批量行情读取失败：${errorText(e)}`)
    return new Map()
  }
}

/**
 * 把 Yahoo 缺的日子补成 [日期, 收盘, 复权收盘]。closes：日期 → 不复权原价。
 * 复权价按后一个交易日的复权比例推；后一天若除息，再乘 (1 − 每股分红 ÷ 当日收盘)，与 Yahoo 的算法一致。
 */
export function fillSessions(rows, dates, closes, { splits = [], dividends = [] } = {}) {
  const out = [...rows].sort((a, b) => a[0].localeCompare(b[0]))
  const filled = []
  for (const date of [...dates].sort().reverse()) {
    const raw = Number(closes.get(date))
    if (!(raw > 0)) continue
    const close = adjustTencentClose(raw, date, splits)
    const at = out.findIndex(r => r[0] > date)
    const next = at < 0 ? null : out[at]
    const factor = next ? next[2] / next[1] * dividends.filter(d => d[0] > date && d[0] <= next[0]).reduce((f, d) => f * (1 - Number(d[1]) / close), 1) : 1
    out.splice(at < 0 ? out.length : at, 0, [date, close, close * factor])
    filled.unshift([date, raw])
  }
  return { rows: out, filled }
}

export function crossCheck(yahooRows, tencentRows, { asOf = null, splits = [] } = {}) {
  const cutoff = asOf ? `${Number(asOf.slice(0, 4)) - 2}${asOf.slice(4)}` : null
  const yf = new Map(yahooRows.filter(r => DAY.test(r[0]) && Number.isFinite(Number(r[1])) && (!cutoff || r[0] >= cutoff)).map(r => [r[0], Number(r[1])]))
  const tq = new Map(tencentRows.filter(r => DAY.test(r[0]) && Number.isFinite(Number(r[1])) && (!cutoff || r[0] >= cutoff)).map(r => [r[0], adjustTencentClose(Number(r[1]), r[0], splits)]))
  if (!yf.size || !tq.size) return { ok: false, mismatches: 1, reason: '交叉核对：最近两年没有可比较的日线' }
  let mismatches = 0
  for (const [date, close] of yf) {
    if (!tq.has(date) || Math.abs(close - tq.get(date)) / Math.max(Math.abs(close), 1e-9) > 0.005) mismatches++
  }
  for (const date of tq.keys()) if (!yf.has(date)) mismatches++
  return { ok: mismatches === 0, mismatches, reason: mismatches ? `交叉核对：最近两年 ${mismatches} 个日期缺失或收盘差异超过 0.5%` : null }
}
const crossCheckRows = (yahooRows, tencentRows, asOf, splits) => crossCheck(yahooRows, tencentRows, { asOf, splits })
function yahooRowsInRecentWindow(rows, asOf) {
  const cutoff = `${Number(asOf.slice(0, 4)) - 2}${asOf.slice(4)}`
  return new Set(rows.filter(r => DAY.test(r[0]) && r[0] >= cutoff && r[0] <= asOf).map(r => r[0])).size
}

/**
 * validFrom：早于这天的行丢弃。before：只留早于这天的行——加密资产（BTC-USD 这类 7×24 交易、按 UTC 自然日出日线）
 * 传当天 UTC 日期，丢掉还没收完的当天那根；日线照原样按自然日存，页面对比美股时再对齐到美股交易日。
 */
export function buildSeries(rows, { validFrom, before } = {}) {
  const byDate = new Map()
  for (const row of rows ?? []) {
    if (!Array.isArray(row) || !DAY.test(row[0])) continue
    if (before && row[0] >= before) continue
    const close = Number(row[1]), adjClose = Number(row[2])
    if (Number.isFinite(close) && close > 0 && Number.isFinite(adjClose) && adjClose > 0 && (!validFrom || row[0] >= validFrom)) byDate.set(row[0], { date: row[0], close: round6(close), adjClose: round6(adjClose) })
  }
  return Object.values(Object.fromEntries([...byDate].sort(([a], [b]) => a.localeCompare(b))))
    .reduce((out, row) => { out.dates.push(row.date); out.close.push(row.close); out.adjClose.push(row.adjClose); return out }, { dates: [], close: [], adjClose: [] })
}

export function assessSeries(series, events = []) {
  for (let i = 1; i < series.adjClose.length; i++) {
    const ret = series.adjClose[i] / series.adjClose[i - 1] - 1
    if (Math.abs(ret) > 0.5) {
      const event = events.find(e => e.date === series.dates[i] && ret >= (e.min ?? -Infinity) && ret <= (e.max ?? Infinity))
      if (!event) return { status: 'stale', statusNote: `单日复权收益 ${(ret * 100).toFixed(1)}% 超过 ±50%，未列入已知事件` }
    }
  }
  return { status: 'ok', statusNote: null }
}

export function dividendState(previous, dividends) {
  const hadDividends = Boolean(previous?.dividends?.length || previous?.dividendStatus === 'ok' || previous?.dividendStatus === 'missing')
  if (dividends?.length) return 'ok'
  return hadDividends ? 'missing' : 'none'
}

export function mergeIndex(previous = { schemaVersion: 1, items: [] }, results = []) {
  const old = new Map((previous.items ?? []).map(x => [x.symbol, x]))
  for (const result of results) {
    const prior = old.get(result.symbol)
    const first = result.first ?? prior?.first ?? ''
    // 新代码首次失败且无旧条目：不写入 index，避免 first:'' 让页面整份判非法
    if (result.status === 'stale' && !prior && !first) {
      console.warn(`跳过写入 index：${result.symbol} 首次采集失败（${result.statusNote ?? '无原因'}）`)
      continue
    }
    const base = { symbol: result.symbol, name: result.name, group: result.group, first, last: result.last ?? prior?.last ?? '', asOf: result.asOf ?? prior?.asOf ?? '', status: result.status, ...(result.statusNote ? { statusNote: result.statusNote } : {}), ...(result.crossCheck ? { crossCheck: result.crossCheck } : {}), dividendStatus: result.dividendStatus ?? prior?.dividendStatus ?? 'none', ...(result.holders ? { holders: result.holders } : {}) }
    old.set(result.symbol, base)
  }
  return { schemaVersion: 1, generatedAt: new Date().toISOString(), items: [...old.values()] }
}

function runCommand(command, input) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, { cwd: ROOT, shell: true, stdio: ['pipe', 'pipe', 'pipe'] })
    let stdout = '', stderr = ''
    child.stdout.setEncoding('utf8').on('data', x => { stdout += x })
    child.stderr.setEncoding('utf8').on('data', x => { stderr += x })
    child.on('error', reject)
    child.on('close', code => code === 0 ? resolvePromise(stdout) : reject(new Error(`采集命令退出 ${code}: ${stderr.slice(-300)}`)))
    child.stdin.end(JSON.stringify(input))
  })
}

export async function tencentRows(symbol, start, end, options = {}) {
  const { fetchImpl = fetch, sleep = ms => new Promise(r => setTimeout(r, ms)), retryDelayMs = 3000, now = () => Date.now(), warn = console.warn } = options
  const rows = []
  let from = start
  while (from <= end) {
    const nextYear = `${Number(from.slice(0, 4)) + 1}${from.slice(4)}`
    const to = nextYear < end ? nextYear : end
    const url = new URL('https://web.ifzq.gtimg.cn/appstock/app/fqkline/get')
    url.searchParams.set('param', `${symbol},day,${from},${to},2000,`)
    let daily
    let lastError
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const previousRequestAt = lastTencentRequestAt.get(fetchImpl)
        const gap = previousRequestAt === undefined ? 0 : 1000 - (now() - previousRequestAt)
        if (gap > 0) await sleep(gap)
        lastTencentRequestAt.set(fetchImpl, now())
        const response = await fetchImpl(url, { headers: { 'user-agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(20_000) })
        const text = await response.text()
        if (!response.ok) {
          warn(`腾讯行情请求失败：HTTP ${response.status}，响应：${text.slice(0, 200)}`)
          throw new Error(`腾讯行情 HTTP ${response.status}`)
        }
        let body
        try { body = JSON.parse(text) }
        catch (e) {
          warn(`腾讯行情响应非 JSON：HTTP ${response.status}，响应：${text.slice(0, 200)}`)
          throw e
        }
        const entry = body.data?.[symbol]
        if (entry?.qt?.[symbol]) options.onQuote?.(entry.qt[symbol])
        daily = entry?.day ?? entry?.qfqday ?? []
        if (!daily.length) {
          warn(`腾讯行情数据为空：HTTP ${response.status}，响应：${text.slice(0, 200)}`)
          throw new Error(`腾讯行情没有 ${symbol} 日线`)
        }
        break
      } catch (e) {
        lastError = e
        if (!(e instanceof SyntaxError) && !String(e?.message ?? e).startsWith('腾讯行情 HTTP ')) warn(`腾讯行情读取失败：${errorText(e)}`)
        if (attempt < 2) await sleep(retryDelayMs)
      }
    }
    if (!daily?.length) throw new Error(`腾讯行情 ${symbol} 重试 2 次仍失败：${errorText(lastError)}`)
    rows.push(...daily.map(r => [r[0], Number(r[2])]).filter(r => DAY.test(r[0]) && Number.isFinite(r[1])))
    if (to >= end) break
    from = `${Number(to.slice(0, 4))}-01-01`
    await sleep(1000)
  }
  return rows
}

/** Configured Tencent symbol first, followed by the three known US suffixes. */
export async function fetchTencentWithFallback(configured, start, end, options = {}) {
  // us + 字母数字与点，最后一段为交易所后缀；回退只替换后缀（如 usBRK.B.N → usBRK.B.OQ）
  const match = /^(us[A-Z0-9.]+)\.(OQ|N|AM)$/.exec(configured)
  const candidates = [configured]
  if (match) for (const suffix of ['OQ', 'N', 'AM']) {
    const candidate = `${match[1]}.${suffix}`
    if (!candidates.includes(candidate)) candidates.push(candidate)
  }
  let lastError
  for (const candidate of candidates) {
    try {
      const rows = await tencentRows(candidate, start, end, options)
      if (!rows.length) throw new Error(`腾讯行情 ${candidate} 没有可用日线`)
      if (candidate !== configured) (options.log ?? console.log)(`腾讯代码回退：${configured} → ${candidate}`)
      return { symbol: candidate, rows }
    } catch (e) { lastError = e }
  }
  const message = `${configured} 及后缀回退均无数据：${errorText(lastError)}`
  ;(options.warn ?? console.warn)(message)
  return { symbol: null, rows: [], unavailable: true, error: message }
}

/**
 * 按 public/data/portfolio-prices/<name> 的统一外壳规则写文件（规则见 scripts/lib/dataset-specs/us.mjs；
 * --out 指到别的目录时也用同一规则）。除生成 / 取数时间外没变就不动文件。
 */
function writePriceFile(outDir, name, payload) {
  const key = `portfolio-prices/${name}`
  return writeDataset(join(outDir, name), envelopeFor(key, payload), { serialize: env => serializeDataset(key, env) })
}

// 价格起点：2007 年起，让 2008 全球金融危机（压力测试窗口 2008-01-02 起）和 2007 年高点进入回测与压力测试
export const PRICE_HISTORY_START = '2007-01-01'
// 文件超过约 150KB 时不再存不复权收盘价 close（只有复权价 adjClose 参与计算）；例外：
// - SPY：美股数据中心看跌/看涨比例面板按 SPY 的 close 对齐（public/data/portfolio-prices/SPY.json）
// - QQQ：综合策略的 QQQ 风险提醒按 200/250 日均线判断，要用非分红复权的收盘价 close，不能用 adjClose
const KEEP_CLOSE = new Set(['SPY', 'QQQ'])
const CLOSE_SIZE_LIMIT = 150_000
export function shouldDropClose(symbol, bytes) { return bytes > CLOSE_SIZE_LIMIT && !KEEP_CLOSE.has(symbol) }

async function readJson(path, fallback) { try { return JSON.parse(await readFile(path, 'utf8')) } catch (e) { if (e.code === 'ENOENT') return fallback; throw e } }

export async function main(args = process.argv.slice(2), options = {}) {
  const { fetchImpl = fetch, sleep, warn, log, now = new Date() } = options
  const fixtureWithoutTencent = Boolean(process.env.PORTFOLIO_YF_CMD) && !Object.hasOwn(options, 'fetchImpl')
  const outArg = args.indexOf('--out')
  const outDir = resolve(outArg >= 0 ? args[outArg + 1] : DEFAULT_OUT)
  let universe = await readJson(UNIVERSE_FILE, [])
  const start = PRICE_HISTORY_START
  const yfCommand = process.env.PORTFOLIO_YF_CMD || 'uv run --python 3.12 --with yfinance==1.8.0 python scripts/portfolio-prices-yf.py'
  let raw
  try { raw = JSON.parse(await runCommand(yfCommand, { symbols: universe.map(x => x.symbol), start })) }
  catch (e) { console.error(errorText(e)); process.exitCode = 1; return }
  // Offline fixtures may intentionally return a small subset of the production universe.
  if (process.env.PORTFOLIO_YF_CMD) universe = universe.filter(item => Object.hasOwn(raw, item.symbol))
  await mkdir(outDir, { recursive: true })
  const priorIndex = await readJson(join(outDir, 'index.json'), { schemaVersion: 1, items: [] })
  const results = []
  let failures = 0
  let recentCloses
  for (const item of universe) {
    const yf = raw[item.symbol]
    const previous = await readJson(join(outDir, `${item.symbol}.json`), null)
    let reason = yf?.error || (!yf ? 'Yahoo 未返回此代码' : null), tq = [], series = { dates: [], close: [], adjClose: [] }, quality = { status: 'ok' }, filled = []
    let crossCheckStatus = 'ok'
    let crossCheckDescription = null
    if (!reason) {
      try {
        const isCrypto = item.type === 'crypto'
        const before = isCrypto ? utcToday() : usCloseBefore(now)
        let rows = yf.rows.filter(r => r[0] < before)
        let clean = buildSeries(rows, { validFrom: item.validFrom })
        if (clean.dates.length < 2) throw new Error('有效日线不足')
        // 上次补过的先留着：腾讯这次可能取不到，也免得过几天又变回缺口
        const known = new Map((previous?.sourceDetail?.filled ?? []).filter(r => Array.isArray(r) && DAY.test(r[0])))
        const have = new Set(rows.map(r => r[0]))
        const missing = isCrypto ? [] : [...new Set([...known.keys(), ...missingSessions(rows, latestReadySession('us', now, '16:30'))])].filter(d => !have.has(d) && d < before)
        const patch = () => {
          const result = fillSessions(rows, missing, known, yf)
          if (!result.filled.length) return
          filled = result.filled
          rows = result.rows
          clean = buildSeries(rows, { validFrom: item.validFrom })
        }
        const from = clean.dates.at(-1) < '2024-01-01' ? '2024-01-01' : `${Number(clean.dates.at(-1).slice(0, 4)) - 2}${clean.dates.at(-1).slice(4)}`
        // A supplied collector command is reserved for offline fixtures and integration checks.
        let crossCheck
        if (!item.tencent) {
          // 腾讯没有这类代码（加密资产）：不做交叉核对，只用 Yahoo，并在 sourceDetail 里写明
          crossCheckStatus = 'unavailable'
          crossCheckDescription = '交叉核对不适用（腾讯行情没有此代码），仅 Yahoo'
        } else if (fixtureWithoutTencent) {
          tq = clean.dates.map((date, i) => [date, clean.close[i]])
          crossCheck = crossCheckRows(rows, tq, clean.dates.at(-1), yf.splits)
        } else {
          // 腾讯 fqkline 的结束日等于最新一根日线时不返回这根（收盘后要等到次日才补上）；多查一天，再丢掉 Yahoo 最新日之后的行
          const lastDay = [clean.dates.at(-1), ...missing].sort().at(-1)
          const loadRecentCloses = async () => {
            recentCloses ??= await fetchTencentCloses(universe.map(x => x.tencent).filter(Boolean), { fetchImpl, warn, now })
            for (const [date, close] of recentCloses.get(item.tencent) ?? []) if (!known.has(date)) known.set(date, close)
          }
          if (missing.length) await loadRecentCloses()
          const onQuote = quote => { for (const [date, close] of quoteCloses(quote, now)) known.set(date, close) }
          const tencent = await fetchTencentWithFallback(item.tencent, from, nextDay(lastDay), { fetchImpl, sleep, warn, log, onQuote })
          // 更早的缺口：腾讯有、Yahoo 中间没有的交易日；个别几天才补，多了按两家对不上处理
          const gaps = isCrypto ? [] : tencent.rows.map(r => r[0]).filter(d => d > rows[0][0] && d < clean.dates.at(-1) && !have.has(d) && !missing.includes(d) && isTradingDay('us', d))
          if (gaps.length <= 3) missing.push(...new Set(gaps))
          for (const [date, close] of tencent.rows) if (missing.includes(date)) known.set(date, close)
          patch()
          const asOfDay = clean.dates.at(-1)
          if (tencent.unavailable) {
            crossCheckStatus = 'unavailable'
            crossCheckDescription = '交叉核对暂不可用（腾讯无响应），仅 Yahoo'
          } else {
            tq = tencent.rows.filter(r => r[0] <= asOfDay)
            // 腾讯日线有时第二天才补上最新一根（2026-12-23 TCEHY）：用行情里的收盘来核对，不当成缺一天。
            // 同一份响应里的行情也可能是空的，再去批量行情取一次
            if (tq.length && !tq.some(r => r[0] === asOfDay)) {
              if (!known.has(asOfDay)) await loadRecentCloses()
              if (known.has(asOfDay)) tq.push([asOfDay, known.get(asOfDay)])
            }
            crossCheck = crossCheckRows(rows, tq, asOfDay, yf.splits)
            if (!crossCheck.ok) reason = crossCheck.reason
            else crossCheckDescription = `腾讯不复权日线，最近 2 年 ${yahooRowsInRecentWindow(rows, clean.dates.at(-1))} 日一致`
          }
        }
        if (filled.length) crossCheckDescription += `；Yahoo 缺 ${filled.map(r => r[0]).join('、')} 收盘，用腾讯补`
        series = clean
        quality = assessSeries(series, knownEvents[item.symbol] ?? [])
        if (quality.status !== 'ok') reason = quality.statusNote
      } catch (e) { reason = errorText(e) }
    }
    if (reason) {
      failures++
      results.push({ ...item, status: 'stale', statusNote: reason, asOf: previous?.asOf })
      continue // preserve previous series file
    }
    const asOf = series.dates.at(-1)
    const dividendStatus = dividendState(previous, yf.dividends)
    const body = { schemaVersion: 1, symbol: item.symbol, name: item.name, type: item.type, currency: 'USD', asOf, fetchedAt: new Date().toISOString(), sourceDetail: { prices: 'Yahoo Finance（yfinance 1.8.0），复权收盘价含拆股与分红', crossCheck: crossCheckDescription ?? `腾讯不复权日线，最近 2 年 ${yahooRowsInRecentWindow(yf.rows, asOf)} 日一致`, ...(filled.length ? { filled } : {}) }, seriesStatus: 'ok', dividendStatus, splits: yf.splits ?? [], dividends: yf.dividends ?? [], dates: series.dates, adjClose: series.adjClose, close: series.close }
    const bytes = JSON.stringify(body).length
    if (shouldDropClose(item.symbol, bytes)) delete body.close
    writePriceFile(outDir, `${item.symbol}.json`, body)
    results.push({ ...item, first: asOf && series.dates[0], last: asOf, asOf, status: 'ok', dividendStatus, crossCheck: crossCheckStatus })
  }
  writePriceFile(outDir, 'index.json', mergeIndex(priorIndex, results))
  if (failures) process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main()
