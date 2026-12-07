// Vercel 函数：默认抓 Ramp AI Index；?view=gpu-live 实时打轻量 GPU 租价源（15 分钟缓存）。
import { fetchRampAiIndex } from '../ramp-ai-index.mjs'

const GPU_LIVE_TTL_MS = 15 * 60 * 1000
// 静态 import：Vercel 按静态依赖打包，动态拼路径的 import 可能漏带文件（线上就会变成「模块未就绪」）
import * as runpod from '../../scripts/lib/gpu-rent/sources/runpod.mjs'
import * as vast from '../../scripts/lib/gpu-rent/sources/vast.mjs'
import * as oci from '../../scripts/lib/gpu-rent/sources/oci.mjs'
import * as azure from '../../scripts/lib/gpu-rent/sources/azure.mjs'

const LIVE_SOURCES = { runpod, vast, oci, azure }

let gpuLiveCache = { at: 0, body: null }

/** 四个轻量源并行抓（单源失败不影响其他），总耗时取最慢的一家 */
export async function collectGpuLive({ fetchImpl = globalThis.fetch, now = new Date(), modules = LIVE_SOURCES } = {}) {
  const series = []
  const sources = {}
  const results = await Promise.allSettled(Object.entries(modules).map(async ([id, mod]) => [id, mod, await mod.collect({ fetch: fetchImpl, now })]))
  results.forEach((r, i) => {
    const [id, mod] = Object.entries(modules)[i]
    if (r.status === 'rejected') {
      sources[id] = { status: 'error', note: r.reason?.message ?? String(r.reason), label: mod.SOURCE?.label ?? id }
      return
    }
    const result = r.value[2]
    sources[id] = { status: result.status, fetchedAt: result.fetchedAt, note: result.note ?? null, label: mod.SOURCE?.label ?? id }
    if (result.status === 'ok' && Array.isArray(result.series)) series.push(...result.series)
  })
  const ok = Object.values(sources).some((s) => s.status === 'ok')
  return { status: ok ? 'ok' : 'error', asOf: new Date(now).toISOString(), sources, series }
}

export function createAiTokenEconomics({
  fetchImpl = globalThis.fetch,
  now = () => new Date(),
  cache = { get: () => gpuLiveCache, set: (v) => { gpuLiveCache = v } },
  collectLive = collectGpuLive,
  fetchRamp = fetchRampAiIndex,
} = {}) {
  return async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS')
    if (req.method === 'OPTIONS') return res.status(200).end()
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET, OPTIONS')
      return res.status(405).json({ error: '只支持 GET 请求' })
    }

    const view = typeof req.query?.view === 'string' ? req.query.view : Array.isArray(req.query?.view) ? req.query.view[0] : undefined

    if (view === 'gpu-live') {
      try {
        const t = now().getTime()
        const hit = cache.get()
        if (hit?.body && t - hit.at < GPU_LIVE_TTL_MS) {
          res.setHeader('Cache-Control', 's-maxage=900, stale-while-revalidate=3600')
          res.setHeader('X-Gpu-Live-Cache', 'hit')
          return res.status(200).json(hit.body)
        }
        const body = await collectLive({ fetchImpl, now: now() })
        if (body.status === 'error') {
          res.setHeader('Cache-Control', 'no-store')
          return res.status(200).json(body)
        }
        cache.set({ at: t, body })
        res.setHeader('Cache-Control', 's-maxage=900, stale-while-revalidate=3600')
        res.setHeader('X-Gpu-Live-Cache', 'miss')
        return res.status(200).json(body)
      } catch (error) {
        res.setHeader('Cache-Control', 'no-store')
        return res.status(200).json({ status: 'error', error: '数据源暂时不可用', series: [] })
      }
    }

    if (view != null && view !== '') {
      return res.status(400).json({ error: `未知 view：${view}`, allowed: ['gpu-live'] })
    }

    try {
      // Ramp：数据按周更新，CDN 缓存 1 小时
      res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=86400')
      return res.status(200).json(await fetchRamp())
    } catch (error) {
      res.setHeader('Cache-Control', 'no-store')
      return res.status(502).json({ error: '数据源暂时不可用' })
    }
  }
}

export default createAiTokenEconomics()
