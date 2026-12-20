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
 */

import { FRED_USER_AGENT } from './fred-user-agent-value.mjs'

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

const envGap = Number(globalThis.process?.env?.FRED_GAP_MS)
export const FRED_GAP_MS = Number.isFinite(envGap) && envGap >= 0 ? envGap : 500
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
} = {}) {
  if (typeof fetchImpl !== 'function' || fetchImpl[MARK]) return fetchImpl
  // 上一个 FRED 请求的响应头到达之后再等 gapMs，才发下一个；失败不阻塞队列
  let queue = Promise.resolve()
  const wrapped = function fredAwareFetch(input, init) {
    if (!isFredUrl(input)) return fetchImpl(input, init)
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
    headers.set('User-Agent', FRED_USER_AGENT)
    const run = queue.then(() => {
      const signal = requestSignal(init?.signal, timeoutMs)
      if (signal.aborted) throw signal.reason
      return fetchImpl(input, { ...init, headers, signal })
    })
    queue = run.then(() => sleep(gapMs), () => sleep(gapMs))
    return run
  }
  wrapped[MARK] = true
  return wrapped
}

if (typeof globalThis.fetch === 'function') globalThis.fetch = withFredUserAgent(globalThis.fetch)
