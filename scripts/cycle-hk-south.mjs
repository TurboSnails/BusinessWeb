// 周期位置页（/monitor?tab=cycles）港股卡用的南向资金月度汇总：public/data/cycle-hk-south.json（统一外壳，规则见
// scripts/lib/dataset-specs/cycle-views.mjs）。
// 来源：东方财富数据中心 RPT_MUTUAL_DEAL_HISTORY，MUTUAL_TYPE 006（港股通沪深合计），2014-11-17 起逐日成交。
// 金额单位按百万港元读取（scripts/ths-hk-lib.mjs 已与港交所港股通每日统计核对近两年数据一致；更早年份未逐日核对），
// 发布时换成亿港元。只汇总已走完的月份（当月未走完不发布），只描述成交规模与净买入，不算占港股成交比例
// （分母的币种、ETF 与深港通口径未核实）。
// 运行：node scripts/cycle-hk-south.mjs [--out public/data/cycle-hk-south.json]
// 由 .github/workflows/cycle-hk-south.yml 每月 3 日跑一次；任一页取数失败则不写文件、退出码 1（保留上一份）。
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { writeDatasetFile } from './lib/dataset-specs.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const DEFAULT_OUT = join(ROOT, 'public/data/cycle-hk-south.json')
export const SOURCE_URL = 'https://datacenter-web.eastmoney.com/api/data/v1/get'
const PAGE_SIZE = 500
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'

export const pageUrl = page => `${SOURCE_URL}?${new URLSearchParams({
  reportName: 'RPT_MUTUAL_DEAL_HISTORY', columns: 'MUTUAL_TYPE,TRADE_DATE,NET_DEAL_AMT,BUY_AMT,SELL_AMT,DEAL_AMT',
  filter: '(MUTUAL_TYPE="006")', sortColumns: 'TRADE_DATE', sortTypes: '1', pageSize: String(PAGE_SIZE), pageNumber: String(page), source: 'WEB', client: 'WEB',
})}`

const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const round = (v, d = 1) => Math.round(v * 10 ** d) / 10 ** d

/** 东财逐日行 → { date, turnover, net }（百万港元）；字段异常或净买入 ≠ 买入 − 卖出时抛错 */
export function parseDays(rows) {
  const out = new Map()
  for (const r of rows) {
    const date = typeof r?.TRADE_DATE === 'string' ? r.TRADE_DATE.slice(0, 10) : null
    if (r?.MUTUAL_TYPE !== '006' || !date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('南向成交历史字段异常')
    const net = num(r.NET_DEAL_AMT), buy = num(r.BUY_AMT), sell = num(r.SELL_AMT), turnover = num(r.DEAL_AMT)
    if (net !== null && buy !== null && sell !== null && Math.abs(net - (buy - sell)) > 0.05) throw new Error(`南向净买入口径校验失败：${date}`)
    if (turnover === null && net === null) continue
    out.set(date, { date, turnover, net })
  }
  return [...out.values()].sort((a, b) => a.date.localeCompare(b.date))
}

/**
 * 逐日 → 逐月：成交额、净买入合计（亿港元）、交易日数、日均成交额。today（YYYY-MM-DD，北京时间）所在月份及之后不发布。
 * 首月（2014-11）从 17 日开通起算，只有半个月，日均成交额可比、合计不可比。
 */
export function monthly(days, today) {
  const cur = today.slice(0, 7)
  const by = new Map()
  for (const d of days) {
    const month = d.date.slice(0, 7)
    if (month >= cur) continue
    const m = by.get(month) ?? { month, days: 0, turnover: 0, net: 0, netDays: 0, lastDate: d.date }
    if (d.turnover !== null) { m.days += 1; m.turnover += d.turnover }
    if (d.net !== null) { m.netDays += 1; m.net += d.net }
    m.lastDate = d.date
    by.set(month, m)
  }
  return [...by.values()].sort((a, b) => a.month.localeCompare(b.month)).map(m => ({
    month: m.month, lastDate: m.lastDate, days: m.days,
    turnover: round(m.turnover / 100), avgDaily: m.days ? round(m.turnover / 100 / m.days) : null,
    net: m.netDays ? round(m.net / 100) : null,
  }))
}

export function buildPayload(days, today, fetchedAt) {
  const months = monthly(days, today)
  if (months.length < 24) throw new Error(`南向月度汇总不足 24 个月：${months.length}`)
  return {
    definition: '港股通（沪深合计，东财 MUTUAL_TYPE 006）逐日成交按自然月汇总；只含已走完的月份；金额为亿港元',
    note: '只描述南向成交规模与净买入；占港股总成交的比例需要统一币种、ETF 与深港通口径，本站尚未核实，不发布。2014-11 从 17 日开通起算。',
    sourceUrl: SOURCE_URL,
    fetchedAt,
    firstDate: days[0]?.date ?? null,
    lastDate: days.at(-1)?.date ?? null,
    months,
  }
}

async function getJson(fetchImpl, url, tries = 3) {
  let last
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(30_000), headers: { 'User-Agent': UA, Accept: 'application/json,*/*', Referer: 'https://data.eastmoney.com/' } })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const body = await res.json()
      if (body?.success !== true || !Array.isArray(body?.result?.data)) throw new Error(`接口返回异常：${body?.message ?? 'no data'}`)
      return body.result
    } catch (e) { last = e; await new Promise(r => setTimeout(r, 1500 * (i + 1))) }
  }
  throw last
}

export async function fetchAllDays(fetchImpl = fetch) {
  const first = await getJson(fetchImpl, pageUrl(1))
  const rows = [...first.data]
  for (let p = 2; p <= (first.pages ?? 1); p++) rows.push(...(await getJson(fetchImpl, pageUrl(p))).data)
  if (typeof first.count === 'number' && rows.length < first.count) throw new Error(`南向成交历史不完整：${rows.length}/${first.count}`)
  return parseDays(rows)
}

const beijingToday = (now = new Date()) => new Date(now.getTime() + 8 * 3600_000).toISOString().slice(0, 10)

async function main() {
  const i = process.argv.indexOf('--out')
  const out = i > 0 ? resolve(process.argv[i + 1]) : DEFAULT_OUT
  const fetchedAt = new Date().toISOString()
  const days = await fetchAllDays()
  const payload = buildPayload(days, beijingToday(), fetchedAt)
  writeDatasetFile(out, payload, {}, { key: 'cycle-hk-south.json' })
  const last = payload.months.at(-1)
  console.log(`cycle-hk-south: ${payload.months.length} 个月，最新 ${last.month} 成交 ${last.turnover} 亿港元，净买入 ${last.net} 亿港元 → ${out}`)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch(e => { console.error(`cycle-hk-south 失败：${e.message}`); process.exit(1) })
}
