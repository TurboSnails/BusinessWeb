#!/usr/bin/env node
// 转债双低操作指南 CONTRACT §0、§3：只读 L-093 和公告核对表；成功抓取后原子替换提醒，失败退出 1。
import { readFileSync } from 'node:fs'
import { setTimeout } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { buildAlerts, EASTMONEY_DATA, monitorCodes } from './lib/cbond-guide-alerts.mjs'
import { writeDatasetFile } from './lib/dataset-specs.mjs'
import { localParts, MARKETS } from './lib/trading-calendar.mjs'

const readJson = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
const OUT = fileURLToPath(new URL('../public/data/cbond-guide/alerts.json', import.meta.url))
const HEADERS = {
  'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',
  referer: 'https://data.eastmoney.com/',
}
const FIELDS = ['NOTICE_DATE_SH', 'RECORD_DATE_SH', 'EXECUTE_REASON_SH', 'EXECUTE_PRICE_SH', 'TRANSFER_END_DATE', 'DELIST_DATE', 'EXPIRE_DATE']
const BATCH_SIZE = 100

async function listBatch(codes) {
  const filter = `(SECURITY_CODE in (${codes.map(code => JSON.stringify(code)).join(',')}))`
  const params = new URLSearchParams({
    reportName: 'RPT_BOND_CB_LIST', columns: 'ALL', source: 'WEB', client: 'WEB', filter,
    sortColumns: 'PUBLIC_START_DATE', sortTypes: '-1', pageNumber: '1', pageSize: '500',
  })
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(`${EASTMONEY_DATA}/v1/get?${params}`, { headers: HEADERS, signal: AbortSignal.timeout(30000) })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const body = await response.json()
      // 东财用 9201 表示按代码过滤没有匹配行；这些代码仍要记入 coverage.failed。
      if (body.code === 9201 && body.result === null && body.message === '返回数据为空') return []
      const result = body.result
      if (body.success !== true || result?.pages !== 1 || !Array.isArray(result.data) || result.data.length !== result.count
          || result.data.some(row => !row || !codes.includes(row.SECURITY_CODE) || !FIELDS.every(field => Object.hasOwn(row, field)))
          || new Set(result.data.map(row => row.SECURITY_CODE)).size !== result.data.length) {
        throw new Error('东财转债清单响应不完整')
      }
      return result.data
    } catch (error) {
      if (attempt >= 3) throw error
      await setTimeout(2000 * attempt)
    }
  }
}

async function main() {
  const ledger = readJson('../public/data/cbond-forward/l093.json')
  const overrides = readJson('../data-raw/cbond-guide/overrides.json')
  const codes = monitorCodes(ledger)
  if (!codes.length) throw new Error('L-093 没有可检查的转债')
  const rows = []
  for (let start = 0; start < codes.length; start += BATCH_SIZE) {
    rows.push(...await listBatch(codes.slice(start, start + BATCH_SIZE)))
  }
  const checked = new Date()
  const payload = buildAlerts({
    ledger, rows, overrides, asOf: localParts(checked, MARKETS.cn.tz).date,
    checkedAt: checked.toISOString(), generatedAt: new Date().toISOString(),
  })
  // 外壳的 calendar 是巡检用的市场代码。CONTRACT §3 的 calendar 对象保留在完整 data 载荷里。
  writeDatasetFile(OUT, payload)
  const unknown = Object.values(payload.bonds).filter(bond => bond.status === 'unknown').length
  console.log(`转债提醒已更新：核查 ${codes.length} 只，清单缺失 ${payload.coverage.failed.length} 只，待核实 ${unknown} 只。`)
}

await main().catch(error => {
  console.error(`转债提醒更新失败：${error.message}`)
  process.exitCode = 1
})
