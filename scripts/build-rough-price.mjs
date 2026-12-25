#!/usr/bin/env node
/**
 * 粗算便宜价（规则见 scripts/lib/rough-price.mjs），写 src/data/roughPrice.json，公司库构建时给没细看过的公司配一句话。
 * 用法：node scripts/build-rough-price.mjs [--market cn|us] [--cache <目录>]；跑完接着跑 node scripts/build-company-index.mjs。
 * 每季财报出齐后手动跑一次（A 股 5 月初、9 月初、11 月初，美股 2 月、5 月、8 月、11 月中）。约 20 分钟，逐个请求不并发。
 * 环境变量 SEC_USER_AGENT：访问 SEC 用的客户端名和联系方式，代码里不写。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fetchJson, sleep } from './lib/http.mjs'
import { padCik, secUserAgent } from './lib/sec-facts.mjs'
import { epsPeriods, fiscalYearOf, lastFourQuarters, roughPrice, steadyTtm } from './lib/rough-price.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = join(ROOT, 'src/data/roughPrice.json')
const arg = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined }
const CACHE = arg('--cache')
const YEARS = [2022, 2023, 2024, 2025]
const FINANCE_YEARS = [2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025]
const YEAR_END = { 2022: '2022-12-30', 2023: '2023-12-29', 2024: '2024-12-31', 2025: '2025-12-31' }
/** A 股最近一期累计报表与去年同期 */
const CN_LATEST = '2026-09-30'
const CN_PRIOR = '2025-09-30'

async function cached(name, load) {
  const file = CACHE && join(CACHE, name.replace(/[^\w.-]/g, '_') + '.json')
  if (file && existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'))
  const body = await load()
  if (file) { mkdirSync(CACHE, { recursive: true }); writeFileSync(file, JSON.stringify(body)) }
  return body
}

const round = v => Number(v.toPrecision(4))
const itemOf = (r, period) => r.why ? { why: r.why, d: period } : { g: round(r.gate), lo: round(r.bear), b: round(r.base), d: period }

// ---------- A 股：东财数据中心，按报告期批量取 ----------
async function emTable(report, columns, dateField, date, codes) {
  return cached(`em-${report}-${date}`, async () => {
    const rows = []
    for (let i = 0; i < codes.length; i += 80) {
      const filter = `(${dateField}='${date}')(SECURITY_CODE in (${codes.slice(i, i + 80).map(c => `"${c}"`).join(',')}))`
      const url = `https://datacenter-web.eastmoney.com/api/data/v1/get?${new URLSearchParams({ reportName: report, columns, filter, pageSize: '200', pageNumber: '1' })}`
      for (let n = 0; ; n++) {
        const body = await fetchJson(url, { retries: 4, retryDelayMs: 5000 })
        if (body.success || body.code === 9201) { rows.push(...(body.result?.data ?? [])); break } // 9201：这一批没有数据
        if (n >= 6) throw new Error(`东财数据中心：${body.message}（${report} ${date}）`)
        await sleep(15_000 * (n + 1))
      }
      await sleep(1200)
    }
    console.log(`[rough-price] ${report} ${date}：${rows.length} 行`)
    return rows
  })
}

/** 主业利润；没有单列的（部分银行保险）用账面净利润 */
const profitOf = r => r ? r.DEDUCT_PARENT_NETPROFIT ?? r.PARENT_NETPROFIT ?? null : null

export function cnInput(code, { latest, prior, annual, values, now }) {
  const [a, b, full] = [profitOf(latest.get(code)), profitOf(prior.get(code)), profitOf(annual[2025].get(code))]
  const shares = now.get(code)?.TOTAL_SHARES
  if ([a, b, full].some(v => v == null) || !(shares > 0)) return null
  const perShare = {}, yearEndPe = {}
  for (const y of FINANCE_YEARS) { const p = profitOf(annual[y].get(code)); if (p != null) perShare[y] = p / shares }
  // 年底倍数用总市值除以当年利润：送股、增发都不会算错
  for (const y of YEARS) { const cap = values[y].get(code)?.TOTAL_MARKET_CAP, p = profitOf(annual[y].get(code)); if (cap > 0 && p > 0) yearEndPe[y] = cap / p }
  return { ttm: (full + a - b) / shares, annual: perShare, yearEndPe }
}

async function buildCn(codes, quoteDate) {
  const F = 'SECURITY_CODE,PARENT_NETPROFIT,DEDUCT_PARENT_NETPROFIT', V = 'SECURITY_CODE,TOTAL_MARKET_CAP,TOTAL_SHARES'
  const byCode = rows => new Map(rows.map(r => [r.SECURITY_CODE, r]))
  const fin = async d => byCode(await emTable('RPT_DMSK_FN_INCOME', F, 'REPORT_DATE', d, codes))
  const val = async d => byCode(await emTable('RPT_VALUEANALYSIS_DET', V, 'TRADE_DATE', d, codes))
  const ctx = { latest: await fin(CN_LATEST), prior: await fin(CN_PRIOR), annual: {}, values: {}, now: await val(quoteDate) }
  for (const y of FINANCE_YEARS) ctx.annual[y] = await fin(`${y}-12-31`)
  for (const y of YEARS) ctx.values[y] = await val(YEAR_END[y])
  return codes.flatMap(code => { const input = cnInput(code, ctx); return input ? [[`cn:${code}`, itemOf(roughPrice(input), CN_LATEST)]] : [] })
}

// ---------- 美股：SEC 每股盈利 + Yahoo 月线（已按拆股复权，没有按分红复权） ----------
async function epsFacts(cik, headers) {
  for (const tag of ['EarningsPerShareDiluted', 'EarningsPerShareBasicAndDiluted']) {
    const rows = await cached(`sec-${cik}-${tag}`, async () => {
      await sleep(220)
      try {
        const body = await fetchJson(`https://data.sec.gov/api/xbrl/companyconcept/CIK${padCik(cik)}/us-gaap/${tag}.json`, { headers })
        return Object.values(body.units ?? {})[0]?.filter(f => f.end >= '2018-01-01').map(({ start, end, val, filed }) => ({ start, end, val, filed })) ?? []
      } catch (error) { if (error.status === 404) return []; throw error }
    })
    if (rows.some(f => f.end >= '2026-06-01')) return rows
  }
  return []
}

async function yahooMonthly(symbol) {
  return cached(`yahoo-${symbol}`, async () => {
    await sleep(450)
    try {
      const body = await fetchJson(`https://query1.finance.yahoo.com/v8/finance/chart/${symbol}?period1=1640000000&period2=${Math.floor(Date.now() / 1000)}&interval=1mo&events=split`, { headers: { 'User-Agent': 'Mozilla/5.0' }, retries: 4, retryDelayMs: 8000 })
      const r = body.chart.result[0], decembers = {}
      // 月线的时间戳是当月 1 日（美东零点）；加两天再取年月，避开时区
      r.timestamp.forEach((t, i) => { const d = new Date((t + 2 * 86400) * 1000), c = r.indicators.quote[0].close[i]; if (d.getUTCMonth() === 11 && c > 0) decembers[d.getUTCFullYear()] = c })
      return { decembers, splits: Object.values(r.events?.splits ?? {}).map(s => ({ date: new Date(s.date * 1000).toISOString().slice(0, 10), ratio: s.numerator / s.denominator })) }
    } catch (error) { if (error.status === 404) return null; throw error }
  })
}

export function usInput(facts, prices, asOf) {
  const periods = epsPeriods(facts, prices.splits), last = lastFourQuarters(periods)
  if (!last || Date.parse(asOf) - Date.parse(last[3].end) > 150 * 86400e3) return null
  const annual = Object.fromEntries(periods.years.map(y => [fiscalYearOf(y.end), y.val]).filter(([y]) => y >= 2018 && y <= 2025))
  const yearEndPe = Object.fromEntries(YEARS.filter(y => prices.decembers[y] > 0 && annual[y] > 0).map(y => [y, prices.decembers[y] / annual[y]]))
  return { period: last[3].end, ttm: steadyTtm(last.map(q => q.val)).ttm, annual, yearEndPe }
}

async function buildUs(keys, asOf) {
  const headers = { 'User-Agent': secUserAgent() }
  const { rows } = JSON.parse(readFileSync(join(ROOT, 'public/data/screener/us-fundamentals.json'), 'utf8'))
  const cikOf = new Map(rows.tickers.flatMap((list, i) => list.map(t => [t.replace('-', '.'), rows.issuer[i]])))
  const out = []
  for (const key of keys) {
    const code = key.split(':')[1], cik = cikOf.get(code)
    if (!cik) continue
    const prices = await yahooMonthly(code.replace('.', '-')), facts = prices && await epsFacts(cik, headers)
    const input = facts?.length ? usInput(facts, prices, asOf) : null
    if (input) out.push([key, itemOf(roughPrice(input), input.period)])
  }
  return out
}

async function main() {
  const refs = JSON.parse(readFileSync(join(ROOT, 'public/data/company-refs.json'), 'utf8'))
  // 房东类公司（REIT）看的是租金现金，不是每股盈利，不粗算
  const index = JSON.parse(readFileSync(join(ROOT, 'public/data/company-index.json'), 'utf8')).items
  const landlords = new Set(index.filter(i => i.m !== 'cn' && i.s === '房地产').map(i => `${i.m}:${i.c}`))
  const keys = Object.keys(refs.items), only = arg('--market')
  const old = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : { items: {} }
  const built = [
    ...(only === 'us' ? [] : await buildCn(keys.filter(k => k.startsWith('cn:')).map(k => k.slice(3)), refs.asOfByMarket.cn)),
    ...(only === 'cn' ? [] : await buildUs(keys.filter(k => /^(us|ndx):/.test(k) && !landlords.has(k)), refs.asOfByMarket.us)),
  ]
  const kept = only ? Object.entries(old.items).filter(([k]) => (only === 'cn') !== k.startsWith('cn:')) : []
  const items = Object.fromEntries([...kept, ...built].sort(([a], [b]) => a < b ? -1 : 1))
  const generatedAt = new Date().toISOString().slice(0, 10)
  // 每股数按哪天的股数算：之后再送股、拆股，页面按 companySplits.json 折算
  const basis = { ...old.basis, ...(only === 'us' ? {} : { cn: refs.asOfByMarket.cn }), ...(only === 'cn' ? {} : { us: generatedAt }) }
  writeFileSync(OUT, `{"generatedAt":"${generatedAt}","basis":${JSON.stringify(basis)},"source":["东方财富数据中心（A 股利润、年底市值）","SEC companyconcept（美股每股盈利）","Yahoo 月线（美股年底价、拆股）"],"items":{\n${Object.entries(items).map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`).join(',\n')}\n}}\n`)
  const n = Object.values(items)
  console.log(`[rough-price] ${n.length} 家，算出 ${n.filter(x => x.g).length} 家；算不了：${JSON.stringify(n.reduce((s, x) => x.why ? { ...s, [x.why]: (s[x.why] ?? 0) + 1 } : s, {}))}`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
