/**
 * FRED / ALFRED（*.stlouisfed.org）请求统一换成中性的自定义 User-Agent。
 *
 * 2026-12-18 晚起 FRED 按 UA 拦截：Node 默认 UA、浏览器 UA（含 lib/http.mjs 的 DEFAULT_UA）
 * 在 GitHub 运行器上返回 403、本机报 HTTP/2 流错误；同一请求带自定义 UA 返回 200。
 * 同一 IP 短时间并发几十个请求后，连自定义 UA 也会被 403 一段时间（本机 2026-12-21 实测），
 * 所以同时把 FRED 请求排成一队、逐个发出，每次间隔 FRED_GAP_MS（环境变量可调）。
 * 抓 FRED 的脚本很多，fetch 又常以参数注入，所以在这里给全局 fetch 包一层：
 * 只改 stlouisfed.org 的请求，其他站点原样放行、不排队。按需在入口或库文件顶部
 * `import './lib/fred-user-agent.mjs'`（路径按所在目录调整），重复引入只包一次。
 * UA 不含个人或项目信息。
 *
 * 2026-12-21 实测：换 UA、排队之后 GitHub 运行器上 fredgraph.csv 仍全部 403（封的是 IP 段），
 * 官方 API（api.stlouisfed.org）不受影响。所以设置了 FRED_API_KEY 时，单个序列的
 * fredgraph.csv?id=X[&cosd=YYYY-MM-DD] 改走官方 API，再拼回同样格式的 CSV
 * （表头 observation_date,X；缺值留空），调用方无感。API 出错时退回原地址。
 * ALFRED 的 alfredgraph.csv 不改写（目前可达）。API 每分钟上限 120 次，排队间隔不低于 550ms。
 * 没有 key、或 API 也失败时，fredgraph.csv 返回 403 后再试 alfredgraph.csv 的最新版本
 * （本机实测 fred 被封时 alfred 仍可达，日频序列与 FRED 当前版本一致；SP500 等授权序列 ALFRED 没有），
 * 表头 observation_date,X_YYYYMMDD 改回 observation_date,X。
 * ALFRED 没有的授权序列（目前只有 SP500）再退到 Yahoo 同口径指数收盘（^GSPC，标普 500 价格指数），
 * 默认取近 10 年（FRED SP500 本身也只给约 10 年），有 cosd 时从 cosd 起。
 */

import { FRED_USER_AGENT } from './fred-user-agent-value.mjs'
import { yahooBarDate } from './yahoo-bar-date.mjs'

export { FRED_USER_AGENT }
const MARK = Symbol.for('fred-user-agent.wrapped')

export function isFredUrl(input) {
  try {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input?.url
    const host = new URL(raw).hostname
    return host === 'stlouisfed.org' || host.endsWith('.stlouisfed.org')
  } catch {
    return false
  }
}

const env = globalThis.process?.env ?? {}
const envGap = Number(env.FRED_GAP_MS)
export const FRED_GAP_MS = Number.isFinite(envGap) && envGap >= 0 ? envGap : 550
const FRED_API = 'https://api.stlouisfed.org/fred/series/observations'
const SERIES_RE = /^[A-Za-z0-9_]{1,40}$/
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/

/** fredgraph.csv?id=X[&cosd=…] → 官方 API 地址；批量 id、其他参数或非 fredgraph 地址返回 null */
export function fredApiUrl(input, apiKey) {
  if (!apiKey) return null
  let url
  try { url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input?.url) } catch { return null }
  if (url.hostname !== 'fred.stlouisfed.org' || url.pathname !== '/graph/fredgraph.csv') return null
  const id = url.searchParams.get('id') ?? ''
  const cosd = url.searchParams.get('cosd')
  if (!SERIES_RE.test(id) || [...url.searchParams.keys()].some(k => k !== 'id' && k !== 'cosd')) return null
  if (cosd !== null && !DAY_RE.test(cosd)) return null
  const api = new URL(FRED_API)
  api.searchParams.set('series_id', id)
  api.searchParams.set('api_key', apiKey)
  api.searchParams.set('file_type', 'json')
  if (cosd) api.searchParams.set('observation_start', cosd)
  return { api: api.href, id }
}

/** fredgraph.csv?id=X[&cosd=…] → alfredgraph.csv 同参数；不符合时返回 null */
export function alfredUrl(input) {
  const parsed = fredApiUrl(input, 'x')
  if (!parsed) return null
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
  url.hostname = 'alfred.stlouisfed.org'
  url.pathname = '/graph/alfredgraph.csv'
  return { url: url.href, id: parsed.id }
}

/** ALFRED 最新版本的表头 observation_date,X_YYYYMMDD → observation_date,X；格式不符时抛错 */
export function alfredToFredCsv(id, text) {
  const newline = text.indexOf('\n')
  const header = (newline < 0 ? text : text.slice(0, newline)).trim()
  if (!new RegExp(`^observation_date,${id}_\\d{8}$`).test(header)) throw new Error(`ALFRED 表头异常：${header.slice(0, 60)}`)
  return `observation_date,${id}` + (newline < 0 ? '\n' : text.slice(newline))
}

/** ALFRED 没有、但 Yahoo 有同口径指数的序列 */
export const YAHOO_FALLBACK = { SP500: '^GSPC' }

/** fredgraph.csv?id=X[&cosd=…] → Yahoo 日线地址；不在 YAHOO_FALLBACK 里返回 null */
export function yahooFallbackUrl(input, now = Date.now()) {
  const parsed = fredApiUrl(input, 'x')
  const symbol = parsed && YAHOO_FALLBACK[parsed.id]
  if (!symbol) return null
  const cosd = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url).searchParams.get('cosd')
  const start = cosd ? Date.parse(`${cosd}T00:00:00Z`) : now - 10 * 366 * 86400_000
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?period1=${Math.floor(start / 1000)}&period2=${Math.floor(now / 1000)}&interval=1d`
  return { url, id: parsed.id, symbol }
}

/** Yahoo chart JSON → fredgraph.csv 格式（收盘价，缺值行跳过） */
export function yahooToFredCsv(id, body) {
  const r = body?.chart?.result?.[0]
  const ts = r?.timestamp
  const close = r?.indicators?.quote?.[0]?.close
  if (!Array.isArray(ts) || !Array.isArray(close) || !ts.length) throw new Error('Yahoo 返回缺少日线')
  const lines = [`observation_date,${id}`]
  ts.forEach((t, i) => {
    const v = close[i]
    if (typeof v === 'number' && Number.isFinite(v)) lines.push(`${yahooBarDate(t, r.meta)},${Math.round(v * 100) / 100}`)
  })
  return lines.join('\n') + '\n'
}

/** 官方 API 的 JSON → 与 fredgraph.csv 同格式的文本 */
export function observationsToCsv(id, body) {
  const rows = Array.isArray(body?.observations) ? body.observations : null
  if (!rows) throw new Error('FRED API 返回缺少 observations')
  const lines = [`observation_date,${id}`]
  for (const row of rows) {
    if (typeof row?.date !== 'string' || !DAY_RE.test(row.date)) continue
    const value = typeof row.value === 'string' && row.value !== '.' ? row.value : ''
    lines.push(`${row.date},${value}`)
  }
  return lines.join('\n') + '\n'
}
/** 排到之后单个请求的超时。调用方的 AbortSignal.timeout 从排队时就开始计时，排久了会误判超时，所以另计。 */
export const FRED_REQUEST_TIMEOUT_MS = 30_000

const isTimeout = signal => signal?.reason?.name === 'TimeoutError'

/** 调用方主动取消（不是超时）才转给请求；调用方的超时由 FRED_REQUEST_TIMEOUT_MS 代替 */
function requestSignal(callerSignal, timeoutMs) {
  const own = AbortSignal.timeout(timeoutMs)
  if (!callerSignal) return own
  const controller = new AbortController()
  const forward = source => () => { if (source === own || !isTimeout(callerSignal)) controller.abort(source.reason) }
  if (callerSignal.aborted && !isTimeout(callerSignal)) controller.abort(callerSignal.reason)
  callerSignal.addEventListener('abort', forward(callerSignal), { once: true })
  own.addEventListener('abort', forward(own), { once: true })
  return controller.signal
}

export function withFredUserAgent(fetchImpl, {
  gapMs = FRED_GAP_MS, timeoutMs = FRED_REQUEST_TIMEOUT_MS, sleep = ms => new Promise(r => setTimeout(r, ms)),
  apiKey = env.FRED_API_KEY,
} = {}) {
  if (typeof fetchImpl !== 'function' || fetchImpl[MARK]) return fetchImpl
  // 上一个 FRED 请求的响应头到达之后再等 gapMs，才发下一个；失败不阻塞队列
  let queue = Promise.resolve()
  const wrapped = function fredAwareFetch(input, init) {
    if (!isFredUrl(input)) return fetchImpl(input, init)
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
    headers.set('User-Agent', FRED_USER_AGENT)
    const run = queue.then(async () => {
      const signal = requestSignal(init?.signal, timeoutMs)
      if (signal.aborted) throw signal.reason
      const viaApi = fredApiUrl(input, apiKey)
      if (viaApi) {
        try {
          const response = await fetchImpl(viaApi.api, { headers, signal })
          if (response.ok) {
            return new Response(observationsToCsv(viaApi.id, await response.json()), {
              status: 200, headers: { 'content-type': 'text/csv; charset=utf-8' },
            })
          }
          console.warn(`FRED API ${viaApi.id}: HTTP ${response.status}，退回 fredgraph.csv`)
        } catch (error) {
          if (signal.aborted) throw error
          console.warn(`FRED API ${viaApi.id}: ${error?.message ?? error}，退回 fredgraph.csv`)
        }
      }
      const response = await fetchImpl(input, { ...init, headers, signal })
      const alfred = response.status === 403 ? alfredUrl(input) : null
      if (!alfred) return response
      try {
        const backup = await fetchImpl(alfred.url, { headers, signal })
        if (backup.ok) {
          const text = alfredToFredCsv(alfred.id, await backup.text())
          console.warn(`FRED ${alfred.id}: HTTP 403，改用 ALFRED 最新版本`)
          return new Response(text, { status: 200, headers: { 'content-type': 'text/csv; charset=utf-8' } })
        }
      } catch (error) {
        if (signal.aborted) throw error
      }
      const yahoo = yahooFallbackUrl(input)
      if (yahoo) {
        try {
          const backup = await fetchImpl(yahoo.url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal })
          if (backup.ok) {
            const text = yahooToFredCsv(yahoo.id, await backup.json())
            console.warn(`FRED ${yahoo.id}: HTTP 403 且 ALFRED 无此序列，改用 Yahoo ${yahoo.symbol} 收盘`)
            return new Response(text, { status: 200, headers: { 'content-type': 'text/csv; charset=utf-8' } })
          }
        } catch (error) {
          if (signal.aborted) throw error
        }
      }
      return response
    })
    queue = run.then(() => sleep(gapMs), () => sleep(gapMs))
    return run
  }
  wrapped[MARK] = true
  return wrapped
}

if (typeof globalThis.fetch === 'function') globalThis.fetch = withFredUserAgent(globalThis.fetch)
