// 站内静态数据 public/data/*.json 的共享读取器。
//
// 同一页面里常有几个模块读同一份大文件（如宏观攻守的旧版读数、大师读数都读 us-market-data.json，2 MB），
// 各自 fetch 会让手机上下载和解析都翻倍。这里统一：
// - 同一文件并发请求只发一次，调用方共享同一个进行中的请求；
// - 解析后的结果在本次页面会话内缓存（按条数有界，最久未用者先出）；
// - 断线或网关临时出错自动再试一次，仍失败才报错；
// - 失败不缓存，下一次调用（LoadError 的重试按钮）会重新请求；
// - HTTP 层用 cache:'no-cache'：每次向服务器按 ETag 确认，未变走 304，不重复下载，部署后也能拿到新文件。
//
// 共享结果是同一个对象：调用方只读，不得原地修改（需要改动时先复制）。
//
// 逐行留档（.jsonl）、Markdown 等文本文件用 loadDataText / loadSiteText，语义相同（缓存的是原文字符串）。
//
// 中止语义：调用方的 signal 只让「这个调用方」不再等待（立即以 AbortError 拒绝），
// 不会取消底层共享请求——别的调用方可能还在等，下载完的结果也会进缓存供下次使用。
// 底层请求只受自身超时约束（超时后拒绝并清掉进行中的记录，之后可重试）。

import { plainErrorText } from './errorText'
import { datasetFreshness, isCalendarDate, unwrapDataset, type DatasetFreshness, type DatasetMeta, type Unwrapped } from './datasetEnvelope'

type Fetcher = typeof fetch

export type LoadDataJsonOptions = {
  /** 调用方自己的中止信号（卸载、页面级超时）；只影响本调用方。 */
  signal?: AbortSignal
  priority?: RequestPriority
  /** 跳过会话缓存重新请求（仍走 HTTP 的 ETag 确认）；用于“刷新”按钮。进行中的请求仍会复用。 */
  fresh?: boolean
  /** 只复用最近这么多毫秒内读完的结果。不传时仍是整个会话；fresh 优先。 */
  maxAgeMs?: number
  /** 注入的 fetch（测试用）；每个 fetch 函数有各自独立的缓存。默认用调用时的全局 fetch。 */
  fetcher?: Fetcher
  /** 底层请求超时，仅在本次调用新建请求时生效。默认 60 秒（慢网下 2 MB 文件也够）。 */
  timeoutMs?: number
}

const DEFAULT_TIMEOUT_MS = 60_000
/** 会话缓存最多保留的文件数；页面实际用到的数据文件远少于此。 */
export const DATA_JSON_CACHE_LIMIT = 32

const BASE = (import.meta as { env?: Record<string, string | undefined> }).env?.BASE_URL ?? '/'
const ROOT = `${BASE.endsWith('/') ? BASE : `${BASE}/`}data/`

/** public/data 下文件的站内地址（带部署 base path）。name 形如 'macro-us.json' 或 'sub/x.json'。 */
export function dataJsonUrl(name: string): string {
  return `${ROOT}${name.replace(/^\/+/, '')}`
}

/** public 下任意静态文件的站内地址（带部署 base path）。path 形如 'notes/x.md'。 */
export function siteFileUrl(path: string): string {
  return `${BASE.endsWith('/') ? BASE : `${BASE}/`}${path.replace(/^\/+/, '')}`
}

/** 带 HTTP 状态的读取错误，便于调用方区分 404 与网络失败。 */
export class DataJsonError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message)
    this.name = 'DataJsonError'
  }
}

class DataJsonParseError extends SyntaxError {
  constructor(message: string, readonly htmlFallback: boolean) {
    super(message)
    this.name = 'DataJsonParseError'
  }
}

type Cached = { value: unknown; loadedAt: number }
type Store = {
  /** 已解析的结果；Map 的插入顺序即最近使用顺序（命中时重新插入）。 */
  done: Map<string, Cached>
  inflight: Map<string, Promise<unknown>>
}

let stores = new WeakMap<Fetcher, Store>()

function storeFor(fetcher: Fetcher): Store {
  let store = stores.get(fetcher)
  if (!store) {
    store = { done: new Map(), inflight: new Map() }
    stores.set(fetcher, store)
  }
  return store
}

function remember(store: Store, url: string, value: Cached): void {
  store.done.delete(url)
  store.done.set(url, value)
  while (store.done.size > DATA_JSON_CACHE_LIMIT) {
    const oldest = store.done.keys().next().value as string
    store.done.delete(oldest)
  }
}

function abortError(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException('The operation was aborted.', 'AbortError')
}

/** 让 promise 可被调用方的 signal 提前放弃等待，底层 promise 不受影响。 */
function untilAborted<T>(promise: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) return promise
  if (signal.aborted) return Promise.reject(abortError(signal))
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortError(signal))
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      value => { signal.removeEventListener('abort', onAbort); resolve(value) },
      (error: unknown) => { signal.removeEventListener('abort', onAbort); reject(error) },
    )
  })
}

type Kind = 'json' | 'text'

/** 断线重试前等多久 */
export const RETRY_DELAY_MS = 400

/**
 * 网络抖一下（连接断开，浏览器报 TypeError）或网关临时出错（502 / 503 / 504）时，自动再请求一次。
 * 不重试的话，页面会把一次断线说成「档位缺失」，直到用户手动刷新。超时、404 和内容损坏不重试。
 */
async function fetchOnceMore(fetcher: Fetcher, url: string, signal: AbortSignal, priority?: RequestPriority): Promise<Response> {
  const once = () => fetcher(url, { cache: 'no-cache', signal, priority })
  try {
    const response = await once()
    if (![502, 503, 504].includes(response.status)) return response
  } catch (error) {
    if (!(error instanceof TypeError) || signal.aborted) throw error
  }
  await new Promise(resolve => setTimeout(resolve, RETRY_DELAY_MS))
  if (signal.aborted) throw signal.reason
  try {
    return await once()
  } catch (error) {
    // 页面会把 message 直接显示出来，断网的英文报错先换成中文；仍是 TypeError，调用方的判断不变
    throw error instanceof TypeError && !signal.aborted ? new TypeError(plainErrorText(error.message)) : error
  }
}

async function request(url: string, kind: Kind, fetcher: Fetcher, timeoutMs: number, priority?: RequestPriority): Promise<unknown> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(new DOMException('请求超时', 'TimeoutError')), timeoutMs)
  try {
    const response = await fetchOnceMore(fetcher, url, controller.signal, priority)
    if (!response.ok) throw new DataJsonError(`HTTP ${response.status}`, response.status)
    if (kind === 'text') return await response.text()
    // 只有 json() 的响应（部分测试替身、旧适配层）照旧直接解析
    if (typeof (response as { text?: unknown }).text !== 'function') {
      try {
        return await response.json()
      } catch (error) {
        // 拿不到原文就分不清 HTML 回退与损坏，沿用旧口径按「文件缺失」处理（真实浏览器响应走上面的 text() 分支）
        throw new DataJsonParseError(plainErrorText(error instanceof Error ? error.message : String(error)), error instanceof SyntaxError)
      }
    }
    const text = await response.text()
    try {
      return JSON.parse(text)
    } catch (error) {
      const startsHtml = /^\s*(?:<!doctype\s+html\b|<(?:html|head|body)\b)/i.test(text)
      const htmlFallback = startsHtml || (/text\/html/i.test(response.headers?.get?.('content-type') ?? '') && /^\s*</.test(text))
      throw new DataJsonParseError(plainErrorText(error instanceof Error ? error.message : String(error)), htmlFallback)
    }
  } finally {
    clearTimeout(timer)
  }
}

/**
 * 读取 public/data/<name> 并解析为 JSON（不校验结构，调用方自行校验）。
 * 并发共享、会话缓存、失败不缓存；见文件头注释。
 */
export function loadDataJson<T = unknown>(name: string, options: LoadDataJsonOptions = {}): Promise<T> {
  return load<T>('json', dataJsonUrl(name), options)
}

/**
 * 读取 public/data/<name> 的原文（.jsonl 逐行留档等）。与 loadDataJson 同样并发共享、会话缓存、失败不缓存。
 * 静态托管在文件缺失时可能回退成 index.html（200），调用方按内容自行判断（如以 '<' 开头视为缺失）。
 */
export function loadDataText(name: string, options: LoadDataJsonOptions = {}): Promise<string> {
  return load<string>('text', dataJsonUrl(name), options)
}

/** 读取 public 下任意静态文本文件（如 notes/x.md）的原文；语义同 loadDataText。 */
export function loadSiteText(path: string, options: LoadDataJsonOptions = {}): Promise<string> {
  return load<string>('text', siteFileUrl(path), options)
}

function load<T>(kind: Kind, href: string, options: LoadDataJsonOptions): Promise<T> {
  const { signal, fresh = false, timeoutMs = DEFAULT_TIMEOUT_MS } = options
  const fetcher = options.fetcher ?? globalThis.fetch
  // 同一地址按 JSON 与原文分别缓存
  const url = kind === 'json' ? href : `text:${href}`
  const store = storeFor(fetcher)

  let pending = store.inflight.get(url)
  const cached = store.done.get(url)
  if (!fresh && cached) {
    const age = Date.now() - cached.loadedAt
    if (options.maxAgeMs === undefined || (!pending && age >= 0 && age < options.maxAgeMs)) {
      remember(store, url, cached)
      return untilAborted(Promise.resolve(cached.value as T), signal)
    }
  }
  if (!pending) {
    const created = request(href, kind, fetcher, timeoutMs, options.priority)
    pending = created
    store.inflight.set(url, created)
    created.then(
      value => {
        if (store.inflight.get(url) === created) store.inflight.delete(url)
        remember(store, url, { value, loadedAt: Date.now() })
      },
      () => {
        // 失败不进缓存，下次调用重新请求
        if (store.inflight.get(url) === created) store.inflight.delete(url)
      },
    )
  }
  return untilAborted(pending as Promise<T>, signal)
}

/** 判断错误是否只是调用方自己放弃等待（卸载等），这类错误不应显示给用户。 */
export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError'
}

/**
 * 判断错误是否表示「数据文件尚未生成」：HTTP 404，或静态托管回退成 index.html 导致 JSON 解析失败。
 * 供原先把这两种情况显示为「暂无数据」而不是报错的页面使用。
 */
export function isMissingDataError(error: unknown): boolean {
  return (error instanceof DataJsonError && error.status === 404) || (error instanceof DataJsonParseError && error.htmlFallback)
}

/** 测试用：清空所有会话缓存与进行中记录。 */
export function resetDataJsonCache(): void {
  stores = new WeakMap()
}

// ───────── 带外壳的数据集读取（docs/TODO-投资工具优化.md 3.3；外壳规范见 ./datasetEnvelope.ts）─────────

/** 读数据集失败的原因：missing = 文件缺失（404 或静态托管回退成 HTML）；invalid = 外壳或结构不合规；http / network 其余。 */
export type DatasetErrorKind = 'missing' | 'invalid' | 'http' | 'network'

export class DatasetLoadError extends Error {
  constructor(message: string, readonly kind: DatasetErrorKind, readonly dataset: string, readonly status?: number, readonly reason?: 'invalid-json') {
    super(message)
    this.name = 'DatasetLoadError'
  }
}

/** 旧文件（还没有外壳）的过期判断依据：过渡期给页面显示日期用 */
export type LegacyDatasetMeta = Pick<DatasetMeta, 'asOf' | 'expectedLagDays' | 'calendar'>

export type LoadDatasetOptions = LoadDataJsonOptions & {
  /** 判断过期用的当前时间（测试用）；默认现在 */
  now?: Date
  /** 旧文件的数据日推算；返回 null 表示不知道 */
  legacyMeta?: (data: unknown) => LegacyDatasetMeta | null
}

export type DatasetResult<T> = {
  data: T
  /** 外壳；旧文件为 null */
  meta: DatasetMeta | null
  /** 按 expectedLagDays + 交易日历算出的新鲜度；没有外壳也没有 legacyMeta 时为 null */
  freshness: DatasetFreshness | null
}

/** 载荷校验：zod schema 或任何有同样 safeParse 的对象 */
export type DatasetSchema<T> = {
  safeParse: (data: unknown) => { success: true; data: T } | { success: false; error: { issues: readonly { path: readonly PropertyKey[]; message: string }[] } }
}

/**
 * 读 public/data/<name>：拆外壳（旧文件照常读）→ 用 schema（zod，可省略）校验载荷 → 按外壳算新鲜度。
 * 与 loadDataJson 共用请求去重与会话缓存。失败统一抛 DatasetLoadError，调用方的中止照常抛 AbortError。
 * 文件缺失（404、HTML 回退）报「文件缺失」，不要显示成「暂无数据」。
 */
export async function loadDataset<T = unknown>(name: string, schema?: DatasetSchema<T> | null, options: LoadDatasetOptions = {}): Promise<DatasetResult<T>> {
  const { now, legacyMeta, ...loadOptions } = options
  let raw: unknown
  try {
    raw = await loadDataJson<unknown>(name, loadOptions)
  } catch (error) {
    if (isAbortError(error)) throw error
    if (error instanceof DataJsonParseError && error.htmlFallback) throw new DatasetLoadError(`文件缺失：data/${name}（服务器返回的是 HTML）`, 'missing', name)
    if (error instanceof SyntaxError) throw new DatasetLoadError(`数据文件损坏：data/${name}（JSON 解析失败）`, 'invalid', name, undefined, 'invalid-json')
    if (error instanceof DataJsonError) {
      if (error.status === 404) throw new DatasetLoadError(`文件缺失：data/${name}`, 'missing', name, 404)
      throw new DatasetLoadError(`读取 data/${name} 失败：HTTP ${error.status ?? '未知'}`, 'http', name, error.status)
    }
    throw new DatasetLoadError(`读取 data/${name} 失败：${error instanceof Error ? error.message : String(error)}`, 'network', name)
  }
  let unwrapped: Unwrapped
  try {
    unwrapped = unwrapDataset(raw)
  } catch (error) {
    throw new DatasetLoadError(`data/${name} ${error instanceof Error ? error.message : String(error)}`, 'invalid', name)
  }
  let data = unwrapped.data as T
  if (schema) {
    const parsed = schema.safeParse(unwrapped.data)
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      const where = issue ? issue.path.map(String).join('.') || '(顶层)' : ''
      throw new DatasetLoadError(`data/${name} 结构不符：${issue ? `${where} ${issue.message}` : '校验失败'}`, 'invalid', name)
    }
    data = parsed.data
  }
  const basis = unwrapped.meta ?? legacyMeta?.(unwrapped.data) ?? null
  try {
    if (basis?.asOf != null && !isCalendarDate(basis.asOf)) throw new Error('数据日不是真实存在的日历日期')
    return { data, meta: unwrapped.meta, freshness: basis ? datasetFreshness(basis, now) : null }
  } catch (error) {
    throw new DatasetLoadError(`data/${name} 新鲜度字段无效：${error instanceof Error ? error.message : String(error)}`, 'invalid', name)
  }
}

/** 页面提示用的短语：文件缺失 / JSON 损坏 / 结构异常 / 读取失败 */
export function datasetErrorText(error: unknown): string {
  if (error instanceof DatasetLoadError) {
    if (error.kind === 'missing') return '数据文件缺失'
    if (error.kind === 'invalid') return error.reason === 'invalid-json' ? '数据文件损坏' : '数据结构异常'
    return '数据读取失败'
  }
  return '数据读取失败'
}
