// 开盘啦 · 资金：发布按交易日核验的沪深资金历史。主力资金排行暂不可用。
// FORCE=1 只探测历史接口，不写入文件。
import fs from 'node:fs'
import { resolve } from 'node:path'
import { buildHistorySnapshot, collectionWindow, historyUrl } from './kpl-funds-lib.mjs'
import { writeDatasetFile } from './lib/dataset-specs.mjs'

const RAW = 'data-raw/kpl-funds'
// 现有页面要求四个排行都齐备。先保留它可读的历史版本，将新口径快照存档。
const HISTORY_ONLY = resolve(RAW, 'history-only', 'kpl-funds.json')
const window = collectionWindow()
const force = process.env.FORCE === '1'
async function get(url) {
  const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0', referer: 'https://quote.eastmoney.com/' }, signal: AbortSignal.timeout(15000) })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json()
}
async function main() {
  if (!window.ready && !force) { console.log(`${window.today} 非交易日或北京尚未到 15:10，跳过`); return }
  try {
    const history = await get(historyUrl)
    const data = buildHistorySnapshot(history, window.date, new Date().toISOString())
    if (force) { console.log('FORCE 探测通过，未写入任何文件'); return }
    fs.mkdirSync(`${RAW}/days`, { recursive: true })
    fs.mkdirSync(`${RAW}/history-only`, { recursive: true })
    fs.writeFileSync(`${RAW}/days/${data.asOf}.json`, JSON.stringify({ history, unavailable: data.unavailable, capturedAt: data.generatedAt }, null, 2) + '\n')
    fs.writeFileSync(`${RAW}/history.json`, JSON.stringify(data.history, null, 2) + '\n')
    writeDatasetFile(HISTORY_ONLY, data)
    console.log(`资金历史已更新：${data.asOf}；主力资金排行暂不可用，保留页面可读的上一版`)
  } catch (e) {
    console.error(`资金采集失败，未更新历史：${e.message}`)
    process.exitCode = 1
  }
}
await main()
