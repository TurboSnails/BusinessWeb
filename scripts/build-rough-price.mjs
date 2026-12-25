#!/usr/bin/env node
/**
 * 粗算便宜价（规则见 scripts/lib/rough-price.mjs），写 src/data/roughPrice.json，公司库构建时给没细看过的公司配一句话。
 * 用法：node scripts/build-rough-price.mjs [--market cn|us|hk|adr] [--cache <目录>]；跑完接着跑 node scripts/build-company-index.mjs。
 * 每季财报出齐后手动跑一次（A 股 5 月初、9 月初、11 月初，美股 2 月、5 月、8 月、11 月中，港股 4 月初、9 月初）。约 30 分钟，逐个请求不并发。
 * 环境变量 SEC_USER_AGENT：访问 SEC 用的客户端名和联系方式，代码里不写。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fetchJson, sleep } from './lib/http.mjs'
import { padCik, secUserAgent } from './lib/sec-facts.mjs'
import { cumulativeEps, epsPeriods, fiscalYearOf, lastFourQuarters, roughPrice, steadyTtm } from './lib/rough-price.mjs'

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
/** e：最近十二个月每股盈利（报价币种，去掉离谱的一季），页面写「股价约是过去一年利润的几倍」用；亏损没有 */
const itemOf = (r, period, ttm) => ({ ...(r.why ? { why: r.why } : { g: round(r.gate), lo: round(r.bear), b: round(r.base) }), ...(ttm > 0 ? { e: round(ttm) } : {}), d: period })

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
  return codes.flatMap(code => { const input = cnInput(code, ctx); return input ? [[`cn:${code}`, itemOf(roughPrice(input), CN_LATEST, input.ttm)]] : [] })
}

// ---------- 美股：SEC 每股盈利 + Yahoo 月线（已按拆股复权，没有按分红复权） ----------
/** 有的公司多年前误填过「pure」等单位，排在前面：优先取「美元/股」，没有就取条数最多的 */
export const epsUnit = (units = {}) => units['USD/shares'] ?? Object.values(units).sort((a, b) => b.length - a.length)[0]

async function epsFacts(cik, headers) {
  for (const tag of ['EarningsPerShareDiluted', 'EarningsPerShareBasicAndDiluted']) {
    const rows = await cached(`sec-${cik}-${tag}`, async () => {
      await sleep(220)
      try {
        const body = await fetchJson(`https://data.sec.gov/api/xbrl/companyconcept/CIK${padCik(cik)}/us-gaap/${tag}.json`, { headers })
        return epsUnit(body.units)?.filter(f => f.end >= '2018-01-01').map(({ start, end, val, filed }) => ({ start, end, val, filed })) ?? []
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
      const body = await fetchJson(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?period1=1640000000&period2=${Math.floor(Date.now() / 1000)}&interval=1mo&events=split`, { headers: { 'User-Agent': 'Mozilla/5.0' }, retries: 4, retryDelayMs: 8000 })
      const r = body.chart.result[0], decembers = {}
      // 月线的时间戳是当月 1 日（美东零点）；加两天再取年月，避开时区
      r.timestamp.forEach((t, i) => { const d = new Date((t + 2 * 86400) * 1000), c = r.indicators.quote[0].close[i]; if (d.getUTCMonth() === 11 && c > 0) decembers[d.getUTCFullYear()] = c })
      return { decembers, last: r.meta?.regularMarketPrice, splits: Object.values(r.events?.splits ?? {}).map(s => ({ date: new Date(s.date * 1000).toISOString().slice(0, 10), ratio: s.numerator / s.denominator })) }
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

// ---------- 东财 F10 主要指标：港股全部；SEC 接口里缺最近几季的美股（和 SEC 口径对过 25 家，几乎一样） ----------
/** 按累计报告期给每股盈利的行 { end, kind: 'q1'|'h1'|'q3'|'fy', eps }，新的在前 */
const KIND = { '001': 'fy', '002': 'h1', '003': 'q1', '004': 'q3' }
async function emEps(reports, id) {
  for (const [report, field, basic] of reports) {
    const rows = await cached(`f10-${report}-${id}`, async () => {
      await sleep(700)
      const filter = `(${report.startsWith('RPT_HK') ? 'SECUCODE' : 'SECURITY_CODE'}="${id}")(DATE_TYPE_CODE in ("001","002","003","004"))`
      const url = `https://datacenter-web.eastmoney.com/api/data/v1/get?${new URLSearchParams({ reportName: report, columns: ['REPORT_DATE', 'DATE_TYPE_CODE', field, basic, ...(report.endsWith('_GMAININDICATOR') ? ['CURRENCY_ABBR'] : [])].filter(Boolean).join(','), filter, pageSize: '60', pageNumber: '1', sortColumns: 'REPORT_DATE', sortTypes: '-1' })}`
      const body = await fetchJson(url, { retries: 4, retryDelayMs: 5000 })
      if (!body.success && body.code !== 9201) throw new Error(`东财 F10：${body.message}（${id}）`)
      return body.result?.data ?? []
    })
    const list = rows.map(r => ({ end: r.REPORT_DATE.slice(0, 10), kind: KIND[r.DATE_TYPE_CODE], eps: r[field] ?? (basic ? r[basic] : null), cur: r.CURRENCY_ABBR })).filter(r => r.eps != null)
    if (list.length) return list
  }
  return []
}

/** 累计每股盈利 → 粗算要的数；prices.decembers、fx.decembers 按年给，fx 是「1 单位财报币种换多少报价币种」，同币种不传 */
export function cumulativeInput(rows, prices, asOf, fx) {
  const at = cumulativeEps(rows, prices.splits)
  if (!at || Date.parse(asOf) - Date.parse(at.period) > 200 * 86400e3) return null
  const annual = Object.fromEntries(Object.entries(at.annual).filter(([y]) => y >= 2018 && y <= 2025))
  const yearEndPe = Object.fromEntries(YEARS.filter(y => prices.decembers[y] > 0 && annual[y] > 0 && (!fx || fx.decembers[y] > 0)).map(y => [y, prices.decembers[y] / (fx ? fx.decembers[y] : 1) / annual[y]]))
  return { period: at.period, ttm: at.quarters ? steadyTtm(at.quarters).ttm : at.ttm, annual, yearEndPe }
}

const US_REPORTS = [['RPT_USF10_FN_GMAININDICATOR', 'DILUTED_EPS', 'BASIC_EPS'], ['RPT_USF10_FN_BMAININDICATOR', 'DILUTED_EPS_CS', 'BASIC_EPS_CS'], ['RPT_USF10_FN_IMAININDICATOR', 'DILUTED_EPS_CS', 'BASIC_EPS_CS']]

/** 港股：东财把每股盈利统一折成人民币（币种一栏写港元，是错的；拿它自己的市盈率反推过），乘汇率再和港元股价比 */
async function buildHk(codes, asOf) {
  const fx = await yahooMonthly('CNYHKD=X'), out = []
  for (const code of codes) {
    const prices = await yahooMonthly(`${code.slice(1)}.HK`), rows = prices && await emEps([['RPT_HKF10_FN_MAININDICATOR', 'BASIC_EPS']], `${code}.HK`)
    const input = rows?.length ? cumulativeInput(rows, prices, asOf, fx) : null
    if (!input) continue
    const r = roughPrice(input)
    out.push([`hk:${code}`, itemOf(r.why ? r : { ...r, gate: r.gate * fx.last, bear: r.bear * fx.last, base: r.base * fx.last }, input.period, input.ttm * fx.last)])
  }
  return out
}

async function buildUs(keys, asOf) {
  const headers = { 'User-Agent': secUserAgent() }
  const { rows } = JSON.parse(readFileSync(join(ROOT, 'public/data/screener/us-fundamentals.json'), 'utf8'))
  const cikOf = new Map(rows.tickers.flatMap((list, i) => list.map(t => [t.replace('-', '.'), rows.issuer[i]])))
  const out = []
  for (const key of keys) {
    const code = key.split(':')[1], cik = cikOf.get(code)
    const prices = await yahooMonthly(code.replace('.', '-')), facts = prices && cik ? await epsFacts(cik, headers) : []
    if (!prices) continue
    let input = facts.length ? usInput(facts, prices, asOf) : null
    // SEC 接口缺最近几季（一份财报合并报好几家的电力公司等）：改用东财
    if (!input) { const rows = await emEps(US_REPORTS, code.replace('.', '_')); input = rows.length ? cumulativeInput(rows, prices, asOf) : null }
    if (input) out.push([key, itemOf(roughPrice(input), input.period, input.ttm)])
  }
  return out
}

/** 外国公司：粗算便宜价不够准，不做；只记每份存托凭证最近十二个月盈利（美元），每天更新报价时拿来核对雅虎的市盈率 */
async function buildAdr(codes, asOf) {
  const { records } = JSON.parse(readFileSync(join(ROOT, 'public/data/security-master.json'), 'utf8'))
  const perUnit = new Map(records.flatMap(r => (r.legacyKeys ?? []).map(k => [k, r.depositary?.ordinaryPerUnit ?? 1])))
  const out = []
  for (const code of codes) {
    const rows = await emEps(US_REPORTS.slice(0, 1), code.replace('.', '_')), cur = rows[0]?.cur // 银行、保险那两张表没有币种，不算
    const fx = cur === 'USD' ? { last: 1 } : cur ? await yahooMonthly(`${cur}USD=X`) : null
    const at = fx?.last > 0 ? cumulativeEps(rows) : null
    if (!at || Date.parse(asOf) - Date.parse(at.period) > 200 * 86400e3 || !(at.ttm > 0)) continue
    out.push([`adr:${code}`, { e: round(at.ttm * fx.last * (perUnit.get(`adr:${code}`) ?? 1)), d: at.period }])
  }
  return out
}

async function main() {
  const refs = JSON.parse(readFileSync(join(ROOT, 'public/data/company-refs.json'), 'utf8'))
  // 房东类公司（REIT）看的是租金现金；港股地产商的账面利润里混着楼价重估：都不粗算
  const index = JSON.parse(readFileSync(join(ROOT, 'public/data/company-index.json'), 'utf8')).items
  const landlords = new Set(index.filter(i => i.m !== 'cn' && /^(房地产|地产)/.test(i.s)).map(i => `${i.m}:${i.c}`))
  const keys = Object.keys(refs.items), only = arg('--market')
  const old = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : { items: {} }
  const built = [
    ...(only && only !== 'cn' ? [] : await buildCn(keys.filter(k => k.startsWith('cn:')).map(k => k.slice(3)), refs.asOfByMarket.cn)),
    ...(only && only !== 'us' ? [] : await buildUs(keys.filter(k => /^(us|ndx):/.test(k) && !landlords.has(k)), refs.asOfByMarket.us)),
    ...(only && only !== 'hk' ? [] : await buildHk(keys.filter(k => k.startsWith('hk:') && !landlords.has(k)).map(k => k.slice(3)), refs.asOfByMarket.hk)),
    ...(only && only !== 'adr' ? [] : await buildAdr(keys.filter(k => k.startsWith('adr:')).map(k => k.slice(4)), refs.asOfByMarket.us)),
  ]
  const marketOf = k => k.startsWith('cn:') ? 'cn' : k.startsWith('hk:') ? 'hk' : k.startsWith('adr:') ? 'adr' : 'us'
  const kept = only ? Object.entries(old.items).filter(([k]) => marketOf(k) !== only) : []
  const items = Object.fromEntries([...kept, ...built].sort(([a], [b]) => a < b ? -1 : 1))
  const generatedAt = new Date().toISOString().slice(0, 10)
  // 每股数按哪天的股数算：之后再送股、拆股，页面按 companySplits.json 折算
  const now = { cn: refs.asOfByMarket.cn, us: generatedAt, hk: generatedAt, adr: generatedAt }
  const basis = { ...old.basis, ...(only ? { [only]: now[only] } : now) }
  writeFileSync(OUT, `{"generatedAt":"${generatedAt}","basis":${JSON.stringify(basis)},"source":["东方财富数据中心（A 股利润、年底市值）","SEC companyconcept（美股每股盈利）","东方财富 F10（港股每股盈利；SEC 接口缺数的美股）","Yahoo 月线（美股、港股年底价，拆股，汇率）"],"items":{\n${Object.entries(items).map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`).join(',\n')}\n}}\n`)
  const n = Object.values(items)
  console.log(`[rough-price] ${n.length} 家，算出 ${n.filter(x => x.g).length} 家；算不了：${JSON.stringify(n.reduce((s, x) => x.why ? { ...s, [x.why]: (s[x.why] ?? 0) + 1 } : s, {}))}`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
