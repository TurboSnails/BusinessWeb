// 开盘啦 · 资金：发布按交易日核验的沪深资金历史（东方财富），以及新浪口径的个股 / 行业主力排行（读 kpl-plates 同日写入的个股资金存档与板块主力净额）。
// FORCE=1 只探测历史接口，不写入文件。
import fs from 'node:fs'
import { resolve } from 'node:path'
import { SINA_FLOW_URL, buildHistorySnapshot, collectionWindow, historyUrl, sinaRankings } from './kpl-funds-lib.mjs'
import { readFlow } from './lib/stock-flow.mjs'
import { writeDatasetFile } from './lib/dataset-specs.mjs'

const RAW = 'data-raw/kpl-funds'
// 资金历史独立发布，旧的四张排行只在取得同日完整数据后更新。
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
    writeDatasetFile(resolve('public/data/kpl-funds-history.json'), data)
    console.log(`资金历史已发布至 ${data.asOf}`)
    // 完整文件（四张排行）：同日个股资金存档与板块主力净额都在才更新，否则保留上次完整排行
    try {
      const plates = JSON.parse(fs.readFileSync('public/data/kpl-plates.json', 'utf8'))
      const rankings = sinaRankings(readFlow(data.asOf), plates, data.asOf)
      const { unavailable: _unavailable, ...rest } = data
      writeDatasetFile(resolve('public/data/kpl-funds.json'), {
        ...rest, ...rankings,
        rankingSource: { id: 'sina', label: '新浪财经个股资金（主力净流入）；行业为申万二级，按成分股合计' },
        sources: [...data.sources, { id: 'sina-stock-flow', label: '新浪财经 · 个股资金流向（排行）', url: SINA_FLOW_URL }],
      })
      console.log(`个股 / 行业排行已更新至 ${data.asOf}（新浪口径）`)
    } catch (e) { console.log(`排行未更新，保留上次完整排行：${e.message}`) }
  } catch (e) {
    console.error(`资金采集失败，未更新历史：${e.message}`)
    process.exitCode = 1
  }
}
await main()
