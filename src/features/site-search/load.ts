// 全站索引与全文分片的懒加载：只在打开 ⌘K / 进入 /explore 时取，不占首屏。
// 底层用 loadDataJson（同文件并发只发一次、会话缓存、失败不缓存可重试）。
import { DataJsonError, dataJsonUrl, loadDataJson, loadDataText } from '../../utils/dataJson'
import { prepareShard, type PreparedChunk } from './search'
import { FILTER_BYTES } from './textFilter'
import type { SiteIndex, SiteTextShard } from './types'

/** fresh：跳过会话缓存（「重新载入」按钮用） */
export function loadSiteIndex({ fresh = false }: { fresh?: boolean } = {}): Promise<SiteIndex> {
  return loadDataJson<SiteIndex>('site-index.json', { fresh }).then(data => {
    if (!data || data.version !== 1 || !Array.isArray(data.entries) || !Array.isArray(data.clusters) || !Array.isArray(data.text)) throw new Error('站点索引格式不对')
    return data
  })
}

// 同一份索引只留处理后的分片。关闭搜索后保留已经完成的部分，换版本时不混用。
let prepared = new WeakMap<SiteIndex, Map<string, PreparedChunk[]>>()
const CONCURRENCY = 3

/** 筛选表只是加速手段。拿不到、版本不匹配或损坏时，沿用全量检索。 */
export async function loadTextFilter(index: SiteIndex, signal: AbortSignal): Promise<string[] | null> {
  const file = index.textFilter
  if (!file || !/^site-text-pairs-[a-f0-9]{16}\.json$/.test(file) || !globalThis.crypto?.subtle) return null
  try {
    const text = await loadDataText(file, { signal, priority: 'low', timeoutMs: 4000 })
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
    const id = Array.from(new Uint8Array(digest, 0, 8), n => n.toString(16).padStart(2, '0')).join('')
    if (file !== `site-text-pairs-${id}.json`) return null
    const data = JSON.parse(text)
    const filters = index.text.map(ref => atob(data[ref.file]))
    return filters.every(bits => bits.length === FILTER_BYTES) ? filters : null
  } catch {
    return null
  }
}

async function fetchShard(file: string, signal: AbortSignal): Promise<PreparedChunk[]> {
  const ctl = new AbortController()
  const abort = () => ctl.abort()
  const timer = setTimeout(abort, 30_000)
  signal.addEventListener('abort', abort)
  try {
    const res = await fetch(dataJsonUrl(file), { cache: 'no-cache', priority: 'low', signal: ctl.signal })
    if (!res.ok) throw new DataJsonError(`HTTP ${res.status}`, res.status)
    const shard = await res.json() as SiteTextShard
    if (!Array.isArray(shard?.chunks)) throw new Error('全文索引格式不对')
    return prepareShard(shard)
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', abort)
  }
}

export type TextCorpus = { chunks: PreparedChunk[]; failed: number }

/** 一次搜索面板会话共享下载。换词只替换队列，已下载和正在下载的分片都能复用。 */
export function createTextLoader(index: SiteIndex, signal: AbortSignal) {
  const cache = prepared.get(index) ?? new Map<string, PreparedChunk[]>()
  prepared.set(index, cache)
  const pending = new Map<string, Promise<void>>()
  let latest = 0
  return async (selection?: string): Promise<TextCorpus> => {
    const request = ++latest
    const refs = selection ? index.text.filter((_, i) => selection[i] !== '0') : index.text
    const jobs = []
    for (const { file } of refs) {
      if (cache.has(file)) continue
      if (!pending.has(file) && pending.size >= CONCURRENCY) await Promise.race(pending.values())
      if (signal.aborted || request !== latest) break
      if (cache.has(file)) continue
      let job = pending.get(file)
      if (!job) {
        job = fetchShard(file, signal)
          .then(chunks => { cache.set(file, chunks) }, () => { /* 失败的文件不缓存，重试时再取 */ })
          .finally(() => pending.delete(file))
        pending.set(file, job)
      }
      jobs.push(job)
    }
    await Promise.all(jobs)
    if (signal.aborted) throw signal.reason
    if (request !== latest) throw new DOMException('搜索词已变更', 'AbortError')
    // 按清单顺序合并，避免网络快慢影响同分排序。单个文件失败仍能搜其余正文。
    const failed = refs.filter(ref => !cache.has(ref.file)).length
    return { chunks: refs.flatMap(ref => cache.get(ref.file) ?? []), failed }
  }
}

/** 测试用：清掉预处理缓存 */
export function resetSiteTextCache(): void {
  prepared = new WeakMap()
}
