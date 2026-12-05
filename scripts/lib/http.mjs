/**
 * 抓数脚本通用 HTTP 工具：超时 + 重试 + 统一 UA + 可选 GBK 解码。
 *
 * 用法：
 *   import { fetchJson, fetchText, fetchWithRetry, sleep } from './lib/http.mjs'
 *   const body = await fetchJson(url, { headers: { Referer: 'https://data.eastmoney.com/' } })
 *   const html = await fetchText(url, { encoding: 'gbk', timeoutMs: 15_000, retries: 3 })
 *
 * 约定：新脚本必须用本模块，不再自写 fetch / 重试 / UA / sleep；
 *       旧脚本动到时再迁移（迁移时用参数还原原语义，不要顺手改请求头、超时、重试次数）。
 *
 * 选项（均可选）：
 *   timeoutMs     单次尝试超时（含读完响应体），默认 30000
 *   retries       失败后额外重试次数，默认 2（共最多 3 次尝试）；0 表示不重试
 *   retryDelayMs  退避基数毫秒，默认 1000；数字时按 base * 2^n 指数退避并 ±20% 抖动；
 *                 也可传函数 (n) => ms（n 为已失败次数 - 1，从 0 起），此时不加抖动
 *   retryOn       ({ error, status, kind, attempt }) => boolean；默认：网络错误、超时、
 *                 408 / 429 / 5xx 重试，其余 4xx 与解析失败不重试
 *   headers       额外请求头；若自带 user-agent（不分大小写）则覆盖 userAgent
 *   userAgent     默认 DEFAULT_UA
 *   encoding      fetchText 专用，如 'gbk'；设置后按字节读取并用 TextDecoder 解码
 *   init          透传给 fetch 的其余参数（method / body 等）
 *   fetchImpl     注入 fetch（测试用），默认全局 fetch
 *   sleepImpl     注入 sleep（测试用）；random 注入随机数（测试用）
 *
 * 错误：Error 上带 url、status（HTTP 错误时）、kind（'http' | 'timeout' | 'network' | 'parse'），
 *       message 内含 URL；底层异常放在 cause。
 */

/** 通用桌面浏览器 UA，不含任何个人信息 */
export const DEFAULT_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const RETRY_STATUS = new Set([408, 429])

function defaultRetryOn({ kind, status }) {
  if (kind === 'network' || kind === 'timeout') return true
  if (kind === 'http') return RETRY_STATUS.has(status) || status >= 500
  return false
}

function buildHeaders(headers, userAgent) {
  const out = { ...(headers ?? {}) }
  if (!Object.keys(out).some((k) => k.toLowerCase() === 'user-agent')) out['User-Agent'] = userAgent
  return out
}

function makeError(message, url, kind, extra = {}) {
  return Object.assign(new Error(message), { url, kind, ...extra })
}

/** 单次尝试：发请求并用 reader 读完响应体，整个过程受同一个超时约束 */
async function attemptOnce(url, { fetchImpl, timeoutMs, headers, init }, reader) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetchImpl(url, { ...init, headers, signal: controller.signal })
    if (!res.ok) throw makeError(`HTTP ${res.status} ${url}`, url, 'http', { status: res.status })
    return await reader(res)
  } catch (e) {
    if (e?.kind) throw e
    if (controller.signal.aborted) throw makeError(`请求超时（${timeoutMs}ms）${url}`, url, 'timeout', { cause: e })
    throw makeError(`请求失败 ${url}：${e?.cause?.code ?? e?.message ?? e}`, url, 'network', { cause: e })
  } finally {
    clearTimeout(timer)
  }
}

async function run(url, opts, reader) {
  const {
    timeoutMs = 30_000, retries = 2, retryDelayMs = 1000, retryOn = defaultRetryOn,
    headers, userAgent = DEFAULT_UA, init, fetchImpl = globalThis.fetch,
    sleepImpl = sleep, random = Math.random,
  } = opts
  const ctx = { fetchImpl, timeoutMs, headers: buildHeaders(headers, userAgent), init }
  for (let attempt = 0; ; attempt++) {
    try {
      return await attemptOnce(url, ctx, reader)
    } catch (error) {
      if (attempt >= retries || !retryOn({ error, status: error.status, kind: error.kind, attempt })) throw error
      const wait = typeof retryDelayMs === 'function'
        ? retryDelayMs(attempt)
        : Math.round(retryDelayMs * 2 ** attempt * (0.8 + 0.4 * random()))
      await sleepImpl(wait)
    }
  }
}

/** 返回 ok 的 Response（响应体未读；超时只覆盖到拿到响应头）。要读 body 请用 fetchJson / fetchText */
export function fetchWithRetry(url, opts = {}) {
  return run(url, opts, async (res) => res)
}

/** 取文本；encoding 如 'gbk' 时按字节读取再解码 */
export function fetchText(url, opts = {}) {
  const { encoding } = opts
  return run(url, opts, async (res) => (encoding
    ? new TextDecoder(encoding).decode(await res.arrayBuffer())
    : res.text()))
}

/** 取 JSON；解析失败抛 kind='parse' 的错误（默认不重试） */
export function fetchJson(url, opts = {}) {
  return run(url, opts, async (res) => {
    const text = await res.text()
    try {
      return JSON.parse(text)
    } catch (e) {
      throw makeError(`JSON 解析失败 ${url}：${e.message}（开头：${text.slice(0, 60).replace(/\s+/g, ' ')}）`, url, 'parse', { cause: e })
    }
  })
}
