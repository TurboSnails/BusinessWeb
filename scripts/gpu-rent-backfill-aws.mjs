import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { parseAwsStream } from './lib/gpu-rent/sources/aws.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const OUTPUT = resolve(ROOT, 'data-raw/gpu-rent/aws-history.json')
const DONE = resolve(ROOT, 'data-raw/gpu-rent/aws-history-done.json')
const INDEX_URL = 'https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonEC2/index.json'
const OFFER_BASE = 'https://pricing.us-east-1.amazonaws.com'
const START_DATE = '2023-07-01'
const REQUEST_GAP_MS = 2200
const USER_AGENT = 'BusinessWeb-gpu-rent/1.0 (+https://github.com/TurboSnails/BusinessWeb)'
const sleep = milliseconds => new Promise(resolveSleep => setTimeout(resolveSleep, milliseconds))

let lastRequestAt = 0
async function throttledFetch(url, timeout) {
  const wait = Math.max(0, REQUEST_GAP_MS - (Date.now() - lastRequestAt))
  if (wait) await sleep(wait)
  lastRequestAt = Date.now()
  const response = await fetch(url, {
    headers: { 'user-agent': USER_AGENT, accept: 'application/json' },
    signal: AbortSignal.timeout(timeout),
  })
  if (!response.ok) throw new Error(`AWS HTTP ${response.status}: ${url}`)
  return response
}

function quarterlyVersions(index) {
  // 用区域文件（~480MB），不要跟 offerVersionUrl 去下全球 9GB 大包。
  const byDate = new Map()
  for (const [version, details] of Object.entries(index.versions ?? {})) {
    const date = details.versionEffectiveBeginDate?.slice(0, 10)
    if (!date || date < START_DATE || ![1, 4, 7, 10].includes(Number(date.slice(5, 7)))) continue
    byDate.set(date, {
      date,
      version,
      url: `${OFFER_BASE}/offers/v1.0/aws/AmazonEC2/${version}/us-east-1/index.json`,
    })
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date))
}

async function readJson(path, fallback) {
  try {
    return JSON.parse(await readFile(path, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return fallback
    throw error
  }
}

async function readRows() {
  const rows = await readJson(OUTPUT, [])
  if (!Array.isArray(rows) || rows.some(row => !Array.isArray(row) || row.length !== 3)) {
    throw new Error('AWS history must be an array of [date, seriesId, value]')
  }
  return rows
}

async function writeJson(path, value) {
  await mkdir(dirname(path), { recursive: true })
  const temporary = `${path}.tmp`
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`)
  await rename(temporary, path)
}

async function writeRows(rows) {
  rows.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]))
  await writeJson(OUTPUT, rows)
}

async function main() {
  const rows = await readRows()
  const doneList = await readJson(DONE, [])
  if (!Array.isArray(doneList) || doneList.some(date => typeof date !== 'string')) {
    throw new Error('AWS history done file must be a string[] of YYYY-MM-DD')
  }
  const completedDates = new Set([...doneList, ...rows.map(row => row[0])])
  const index = await (await throttledFetch(INDEX_URL, 60000)).json()
  const versions = quarterlyVersions(index)
  console.log(`AWS quarterly versions: ${versions.length}; already complete: ${completedDates.size}`)

  for (const version of versions) {
    if (completedDates.has(version.date)) {
      console.log(`skip ${version.date} (${version.version})`)
      continue
    }
    console.log(`fetch ${version.date} (${version.version})`)
    const response = await throttledFetch(version.url, 600000)
    if (!response.body) throw new Error(`AWS ${version.version} response has no stream`)
    const result = await parseAwsStream(response.body, { now: response.headers.get('date') ?? undefined, requireAll: false })
    if (result.series.length) {
      const point = new Map(rows.map(row => [`${row[0]}|${row[1]}`, row]))
      for (const item of result.series) point.set(`${version.date}|${item.id}`, [version.date, item.id, item.value])
      rows.splice(0, rows.length, ...point.values())
      await writeRows(rows)
      console.log(`${version.date}: ${result.series.map(item => `${item.id}=${item.value}`).join(', ')}`)
    } else {
      console.log(`empty ${version.date} (${version.version}): no target on-demand prices yet`)
    }
    completedDates.add(version.date)
    await writeJson(DONE, [...completedDates].sort())
  }
  console.log(`wrote ${rows.length} rows to ${OUTPUT}`)
}

main().catch(error => {
  console.error(error)
  process.exitCode = 1
})
