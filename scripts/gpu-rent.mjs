#!/usr/bin/env node
// GPU 租价汇总：按 cadence 调度各源 → latest.json + history.json。
// 用法：node scripts/gpu-rent.mjs [--all] [--dry-run]
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { readDatasetPayload } from './lib/dataset-envelope.mjs'
import { writeDatasetFile } from './lib/dataset-specs.mjs'
import {
  appendHistory, liveSeriesForHistory, loadAwsHistoryRows, loadBackfill, loadIndexSeries, mergeLatest, shouldSkip,
} from './lib/gpu-rent/history.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const LATEST = join(ROOT, 'public/data/gpu-rent/latest.json')
const HISTORY = join(ROOT, 'public/data/gpu-rent/history.json')

/** Cursor 负责的 4 源 + Kimi 5 源（缺失则跳过） */
const SOURCE_SPECS = [
  { id: 'vast', path: './lib/gpu-rent/sources/vast.mjs', optional: false },
  { id: 'runpod', path: './lib/gpu-rent/sources/runpod.mjs', optional: false },
  { id: 'shadeform', path: './lib/gpu-rent/sources/shadeform.mjs', optional: false },
  { id: 'nebius', path: './lib/gpu-rent/sources/nebius.mjs', optional: false },
  { id: 'azure', path: './lib/gpu-rent/sources/azure.mjs', optional: true },
  { id: 'oci', path: './lib/gpu-rent/sources/oci.mjs', optional: true },
  { id: 'aws', path: './lib/gpu-rent/sources/aws.mjs', optional: true },
  { id: 'gcp', path: './lib/gpu-rent/sources/gcp.mjs', optional: true },
  { id: 'gcp-tpu', path: './lib/gpu-rent/sources/gcp-tpu.mjs', optional: true },
  { id: 'semianalysis', path: './lib/gpu-rent/sources/semianalysis.mjs', optional: false },
]

export async function loadSources(specs = SOURCE_SPECS, importer = (p) => import(p)) {
  const loaded = []
  for (const spec of specs) {
    try {
      const mod = await importer(spec.path)
      if (!mod?.SOURCE || typeof mod.collect !== 'function') {
        console.warn(`[gpu-rent] 跳过 ${spec.id}：未导出 SOURCE/collect`)
        continue
      }
      loaded.push(mod)
    } catch (error) {
      const msg = error?.message ?? String(error)
      if (spec.optional || /Cannot find module|ERR_MODULE_NOT_FOUND/i.test(msg)) {
        console.warn(`[gpu-rent] 跳过缺失源模块 ${spec.id}（${spec.path}）`)
        continue
      }
      throw error
    }
  }
  return loaded
}

export async function runCollect(modules, { previous, force = false, now = new Date(), fetchImpl } = {}) {
  const prevSources = previous?.sources ?? {}
  const results = []
  for (const mod of modules) {
    const source = mod.SOURCE
    const skip = shouldSkip(source, prevSources[source.id], { now, force })
    if (skip) {
      console.log(`[gpu-rent] ${source.id}: cadence 跳过`)
      results.push({ source, result: { status: 'ok', note: `距上次未满 ${source.cadenceHours}h`, fetchedAt: prevSources[source.id]?.fetchedAt }, skipped: true })
      continue
    }
    console.log(`[gpu-rent] ${source.id}: 采集中…`)
    const result = await mod.collect({ fetch: fetchImpl, now })
    console.log(`[gpu-rent] ${source.id}: ${result.status} series=${result.series?.length ?? 0}${result.note ? ` (${result.note})` : ''}`)
    results.push({ source, result, skipped: false })
  }
  return results
}

export function buildOutputs({ previousLatest, previousHistory, results, now = new Date() }) {
  const { allPoints, latest: indexLatest } = loadIndexSeries(undefined, { now })
  const latest = mergeLatest({ previous: previousLatest, results, indexLatest, now })
  // 带全量日线的源（SemiAnalysis）把 historyRows 一并交上来，和 AWS 回补一样并进 history
  const sourceRows = results.flatMap(({ result }) => (result?.status === 'ok' && Array.isArray(result.historyRows) ? result.historyRows : []))
  // latest.series 含失败/cadence 沿用的旧点，不能整包进 history，否则会冒充今天
  const history = appendHistory(previousHistory, {
    liveSeries: liveSeriesForHistory(results),
    indexAllPoints: allPoints,
    awsRows: [...loadAwsHistoryRows(), ...sourceRows],
    backfill: loadBackfill(),
    now,
  })
  return { latest, history }
}

async function main(argv = process.argv.slice(2)) {
  const force = argv.includes('--all')
  const dry = argv.includes('--dry-run')
  const now = new Date()

  // --history-only：不抓任何源，只把回补文件（data-raw/gpu-rent/backfill/*.json）、AWS 回补和手工指数并进 history
  if (argv.includes('--history-only')) {
    const previousHistory = readDatasetPayload(HISTORY, null)
    const { allPoints } = loadIndexSeries(undefined, { now })
    const backfill = loadBackfill()
    const history = appendHistory(previousHistory, { indexAllPoints: allPoints, awsRows: loadAwsHistoryRows(), backfill, now })
    for (const f of backfill.files) console.log(`[gpu-rent] 回补 ${f.name}: series=${f.series} rows=${f.rows}`)
    if (dry) {
      console.log(JSON.stringify({ historyRows: history.rows.length }, null, 2))
      return { history, wrote: false }
    }
    const wroteHistory = writeDatasetFile(HISTORY, history)
    console.log(`[gpu-rent] history ${wroteHistory ? '已写' : '无实质变化'}；rows=${history.rows.length}`)
    return { history, wrote: wroteHistory }
  }

  const modules = await loadSources()
  if (!modules.length) throw new Error('没有任何可用源模块')

  const previousLatest = readDatasetPayload(LATEST, null)
  const previousHistory = readDatasetPayload(HISTORY, null)

  const results = await runCollect(modules, { previous: previousLatest, force, now })
  const { latest, history } = buildOutputs({ previousLatest, previousHistory, results, now })

  if (dry) {
    console.log(JSON.stringify({ sources: latest.sources, seriesCount: latest.series.length, historyRows: history.rows.length }, null, 2))
    return { latest, history, wrote: false }
  }

  const wroteLatest = writeDatasetFile(LATEST, latest)
  const wroteHistory = writeDatasetFile(HISTORY, history)
  console.log(`[gpu-rent] latest ${wroteLatest ? '已写' : '无实质变化'}；history ${wroteHistory ? '已写' : '无实质变化'}；series=${latest.series.length} rows=${history.rows.length}`)
  return { latest, history, wrote: wroteLatest || wroteHistory }
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]
if (isMain) {
  main().catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
}

export { LATEST, HISTORY, SOURCE_SPECS, main }
