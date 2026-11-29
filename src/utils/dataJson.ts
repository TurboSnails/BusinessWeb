// 站内静态数据 public/data/*.json 的共享读取器。
//
// 同一页面里常有几个模块读同一份大文件（如宏观攻守的旧版读数、大师读数都读 us-market-data.json，2 MB），
// 各自 fetch 会让手机上下载和解析都翻倍。这里统一：
// - 同一文件并发请求只发一次，调用方共享同一个进行中的请求；
// - 解析后的结果在本次页面会话内缓存（按条数有界，最久未用者先出）；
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

type Fetcher = typeof fetch

export type LoadDataJsonOptions = {
  /** 调用方自己的中止信号（卸载、页面级超时）；只影响本调用方。 */
  signal?: AbortSignal
  /** 跳过会话缓存重新请求（仍走 HTTP 的 ETag 确认）；用于“刷新”按钮。进行中的请求仍会复用。 */
  fresh?: boolean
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

type Store = {
  /** 已解析的结果；Map 的插入顺序即最近使用顺序（命中时重新插入）。 */
  done: Map<string, unknown>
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

function remember(store: Store, url: string, value: unknown): void {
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

async function request(url: string, kind: Kind, fetcher: Fetcher, timeoutMs: number): Promise<unknown> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(new DOMException('请求超时', 'TimeoutError')), timeoutMs)
  try {
    const response = await fetcher(url, { cache: 'no-cache', signal: controller.signal })
    if (!response.ok) throw new DataJsonError(`HTTP ${response.status}`, response.status)
    return kind === 'json' ? await response.json() : await response.text()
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

  if (!fresh && store.done.has(url)) {
    const value = store.done.get(url)
    remember(store, url, value)
    return untilAborted(Promise.resolve(value as T), signal)
  }

  let pending = store.inflight.get(url)
  if (!pending) {
    const created = request(href, kind, fetcher, timeoutMs)
    pending = created
    store.inflight.set(url, created)
    created.then(
      value => {
        if (store.inflight.get(url) === created) store.inflight.delete(url)
        remember(store, url, value)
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
  return (error instanceof DataJsonError && error.status === 404) || error instanceof SyntaxError
}

/** 测试用：清空所有会话缓存与进行中记录。 */
export function resetDataJsonCache(): void {
  stores = new WeakMap()
}
