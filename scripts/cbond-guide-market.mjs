#!/usr/bin/env node
// 默认更新最近已收盘交易日。--backfill 从研究快照生成一次历史底稿；--date YYYY-MM-DD 可手动补齐遗漏的交易日。
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { buildMarketUpdate, historyFromSnapshot, listedRows, marketDay } from './lib/cbond-guide-market.mjs'
import { parseDailyRows } from './lib/cbond-forward.mjs'
import { isCalendarDate, readDatasetPayload } from './lib/dataset-envelope.mjs'
import { writeDatasetFile } from './lib/dataset-specs.mjs'
import { fetchJson } from './lib/http.mjs'
import { readJson, writeJsonIfChanged } from './lib/json-io.mjs'
import { latestReadySession } from './lib/trading-calendar.mjs'

const SEED = fileURLToPath(new URL('../data-raw/cbond-guide/market-history.json', import.meta.url))
const OUT = fileURLToPath(new URL('../public/data/cbond-guide/market.json', import.meta.url))
const SNAPSHOT = new URL('../docs/research/cbond-double-low-2026-11-30/inputs.json.gz', import.meta.url)
const DC = 'https://datacenter-web.eastmoney.com/api/data/get'

async function dailyRows(date) {
  const qs = new URLSearchParams({
    sty: 'ALL', token: '894050c76af8597a853f5b408b759f5d', st: 'zcode', sr: '1',
    source: 'WEB', type: 'RPTA_WEB_KZZ_LS', filter: `(DATE='${date}')`, p: '1', ps: '8000',
  })
  const body = await fetchJson(`${DC}?${qs}`, { headers: { Referer: 'https://data.eastmoney.com/' } })
  const rows = parseDailyRows(body, date)
  if (body?.result?.pages > 1 || (Number.isInteger(body?.result?.count) && body.result.count !== rows.length)) {
    throw new Error(`${date} 转债日行情返回不完整`)
  }
  return rows
}

async function cbList() {
  const rows = []
  for (let page = 1; ; page++) {
    const qs = new URLSearchParams({
      sortColumns: 'PUBLIC_START_DATE', sortTypes: '-1', pageSize: '500', pageNumber: String(page),
      reportName: 'RPT_BOND_CB_LIST', columns: 'SECURITY_CODE,LISTING_DATE,DELIST_DATE', source: 'WEB', client: 'WEB',
    })
    const body = await fetchJson(`https://datacenter-web.eastmoney.com/api/data/v1/get?${qs}`, { headers: { Referer: 'https://data.eastmoney.com/' } })
    if (!Array.isArray(body?.result?.data)) throw new Error('转债清单返回异常')
    rows.push(...body.result.data)
    if (page >= body.result.pages) break
  }
  if (rows.length < 1000) throw new Error(`转债清单只有 ${rows.length} 行`)
  return new Map(rows.map(row => [String(row.SECURITY_CODE), row]))
}

async function main(args) {
  if (args.length === 1 && args[0] === '--backfill') {
    const history = historyFromSnapshot(JSON.parse(gunzipSync(readFileSync(SNAPSHOT)).toString('utf8')))
    writeJsonIfChanged(SEED, history)
    console.log(`转债市场历史底稿：${history[0][0]} 至 ${history.at(-1)[0]}，${history.length} 个交易日。`)
    return
  }

  const lastClosed = latestReadySession('cn', new Date(), '15:10')
  const date = args.length ? args[1] : lastClosed
  if ((args.length && (args.length !== 2 || args[0] !== '--date')) || !isCalendarDate(date) || date < '2018-01-02' || date > lastClosed) {
    throw new Error('用法：node scripts/cbond-guide-market.mjs [--backfill | --date 已收盘日期]')
  }

  const observation = marketDay(date, listedRows(await dailyRows(date), await cbList(), date))
  if (!observation) {
    console.log(`${date} 没有可用的转债收盘行情，保留上次发布。`)
    return
  }

  const history = readJson(SEED)
  if (!history?.length) throw new Error('缺少市场历史底稿，请先运行 --backfill')
  const previous = readDatasetPayload(OUT, null)?.history ?? []
  const { source, ...payload } = buildMarketUpdate(history, previous, observation, new Date().toISOString())
  const written = writeDatasetFile(OUT, payload, { source })
  console.log(`${written ? '更新' : '无需更新'}转债市场位置：${JSON.stringify(payload.latest)}`)
}

await main(process.argv.slice(2)).catch(error => {
  console.error(`转债市场位置更新失败：${error.message}`)
  process.exitCode = 1
})
