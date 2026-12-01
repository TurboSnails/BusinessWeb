// 全站索引与全文分片的懒加载：只在打开 ⌘K / 进入 /explore 时取，不占首屏。
// 底层用 loadDataJson（同文件并发只发一次、会话缓存、失败不缓存可重试）。
import { DataJsonError, dataJsonUrl, loadDataJson } from '../../utils/dataJson'
import { prepareShard, type PreparedChunk } from './search'
import type { SiteIndex, SiteTextShard } from './types'

/** fresh：跳过会话缓存（「重新载入」按钮用） */
export function loadSiteIndex({ fresh = false }: { fresh?: boolean } = {}): Promise<SiteIndex> {
  return loadDataJson<SiteIndex>('site-index.json', { fresh }).then(data => {
    if (!data || data.version !== 1 || !Array.isArray(data.entries)) throw new Error('站点索引格式不对')
    return data
  })
}

// 只缓存预处理后的分片（不经 loadDataJson，免得原始对象和预处理结果各占一份内存）
let prepared: Promise<PreparedChunk[]> | null = null
const CONCURRENCY = 3

async function fetchShard(file: string): Promise<PreparedChunk[]> {
  const res = await fetch(dataJsonUrl(file), { cache: 'no-cache' })
  if (!res.ok) throw new DataJsonError(`HTTP ${res.status}`, res.status)
  const shard = await res.json() as SiteTextShard
  return Array.isArray(shard?.chunks) ? prepareShard(shard) : []
}

/** 取全部全文分片并合并（同时最多 3 个请求）；任一分片失败则整体失败，下次调用重试 */
export function loadSiteTextChunks(index: SiteIndex): Promise<PreparedChunk[]> {
  if (!prepared) {
    const files = index.text.map(ref => ref.file)
    const out: PreparedChunk[][] = new Array(files.length)
    let next = 0
    const worker = async () => {
      while (next < files.length) {
        const i = next++
        out[i] = await fetchShard(files[i])
      }
    }
    prepared = Promise.all(Array.from({ length: Math.min(CONCURRENCY, files.length) }, worker)).then(() => out.flat())
    prepared.catch(() => { prepared = null })
  }
  return prepared
}

/** 测试用：清掉预处理缓存 */
export function resetSiteTextCache(): void {
  prepared = null
}
