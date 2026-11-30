import { readFile, rename, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { datasetPayload } from './dataset-envelope.mjs'
import { envelopeFor } from './dataset-specs.mjs'

export const DEFAULT_ARCHIVE = fileURLToPath(new URL('../../public/data/daily-analysis.json', import.meta.url))

/** daily-analysis.json → daily-analysis-latest.json（同目录） */
export function latestPath(file) {
  return file.replace(/\.json$/, '-latest.json')
}

// 统一外壳（scripts/lib/dataset-specs.mjs）：外壳字段与 schemaVersion / snapshots 并列，数据日为最新快照日。
// 生成时间沿用最新快照的 fetchedAt，同样内容重跑得到同样的文件。
async function writeAtomic(file, body) {
  const latest = body.snapshots?.[0]
  const envelope = envelopeFor(file, body, latest?.fetchedAt ? { generatedAt: latest.fetchedAt } : {})
  const temporary = `${file}.${process.pid}.tmp`
  try {
    await writeFile(temporary, JSON.stringify(envelope, null, 2) + '\n')
    await rename(temporary, file)
  } finally { await rm(temporary, { force: true }) }
}

/**
 * 写每日复盘归档（最多 60 个快照，新日期在前），同时写只含最新一个快照的 -latest.json：
 * 观察盘只用最新快照，不必下载近 1 MB 的完整归档。两个文件格式相同（schemaVersion + snapshots）。
 */
export async function writeDailyArchive(file, snapshots) {
  await writeAtomic(file, { schemaVersion: 1, snapshots })
  await writeAtomic(latestPath(file), { schemaVersion: 1, snapshots: snapshots.slice(0, 1) })
}

/** 只从现有归档重写 -latest.json（不联网）：node scripts/lib/daily-analysis-archive.mjs */
export async function syncLatest(file = DEFAULT_ARCHIVE) {
  const body = datasetPayload(JSON.parse(await readFile(file, 'utf8')))
  if (body.schemaVersion !== 1 || !Array.isArray(body.snapshots)) throw new Error('归档格式无效')
  await writeAtomic(latestPath(file), { schemaVersion: 1, snapshots: body.snapshots.slice(0, 1) })
  return body.snapshots[0]?.dataDate ?? null
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  syncLatest().then(date => console.log(`已写 daily-analysis-latest.json（${date ?? '空'}）`)).catch(error => {
    console.error(`写最新快照失败：${error.message}`)
    process.exitCode = 1
  })
}
