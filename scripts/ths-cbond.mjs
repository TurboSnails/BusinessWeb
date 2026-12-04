// 同花顺 · 可转债页数据：每个交易日收盘后运行（.github/workflows/ths-tabs.yml），生成 public/data/ths-tab-cbond.json。
// 来源（全部公开）：东财转债列表 RPT_BOND_CB_LIST（发行、上市、到期、配售）、东财转债条款表 RPT_BOND_CB_CLAUSE（转股价、触发比例、
// 剩余规模、最新评级、强赎 / 下修公告状态）、东财可转债逐日估值表 RPTA_WEB_KZZ_LS（带日期的收盘价、转股价值、纯债价值、溢价率）、
// 东财日 K（中证转债指数 000832、各正股、新上市转债首日；东财失败依次换腾讯、新浪日 K，指数再退中证官网行情）。
// 逐日估值表当天还没出时跳过（原先退回的东财 push2 转债列表快照境外一律 502，2026-12 起停用）。
// 不调用同花顺接口。历史：data-raw/ths-tab-cbond/history.json，首次运行按逐日估值表回补最近约一年。
// 用法：node scripts/ths-cbond.mjs        （收盘前运行时生成上一交易日；DATE=YYYY-MM-DD 指定已结束的交易日，只接受带日期的数据源）
import fs from 'node:fs'
import { isTradingDay, prevTradingDay } from './market-mood-lib.mjs'
import {
  buildRow, callList, dcRows, discountList, downList, historyDay, issueList, maturityList, mergeHistory, parseCsiPerf, parseKline, parseLs,
  clauseCheck, pickTarget, rightsList, secidOf, shouldReplace, summarize, universe, updateRestarts,
} from './ths-cbond-lib.mjs'
import { writeDatasetFile } from './lib/dataset-specs.mjs'
import { createHostBreaker, createHostPacer, fetchKlineFromUrl, recordedFallbacks, SINA_KLINE } from './lib/cn-quotes-ths.mjs'
import { recordedKlineSources } from './lib/em-kline.mjs'
import { csiPerfUrl } from './ths-market-lib.mjs'

const OUT = 'public/data/ths-tab-cbond.json'
const RAW = 'data-raw/ths-tab-cbond'
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'
const DC = 'https://datacenter-web.eastmoney.com/api/data/v1/get'
const HEAD = { referer: 'https://data.eastmoney.com/' }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function get(url, { headers = HEAD } = {}) {
  // 腾讯日 K 在运行器上会成段返回 HTTP 501（2026-12-03/04），多等一会儿再试
  const tencent = String(url).includes('gtimg.cn')
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA, ...headers }, signal: AbortSignal.timeout(20000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      // 个别字段不是 UTF-8，按替换字符解码，避免整包解析失败
      return JSON.parse(new TextDecoder('utf-8').decode(await res.arrayBuffer()))
    } catch (e) {
      if (attempt >= 2) throw e
      await sleep((tencent ? 3000 : 1500) * (attempt + 1))
    }
  }
}
// 日 K：东财 → 腾讯 → 新浪。按域名限速（腾讯 / 新浪），连续失败的域名熔断 2 分钟，免得每只正股都等满超时
const breaker = createHostBreaker({ threshold: 4, cooldownMs: 120_000, log: (m) => console.log(`日 K：${m}`) })
const pacer = createHostPacer({ 'web.ifzq.gtimg.cn': 250, 'ifzq.gtimg.cn': 250, 'proxy.finance.qq.com': 250, 'money.finance.sina.com.cn': 150 })
const klineGet = breaker(pacer((u, opts) => get(u, opts)))
/** 有限并发 */
async function pool(items, n, fn) {
  const out = new Array(items.length)
  let i = 0
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k) } }))
  return out
}
const dc = async (params) => {
  const all = []
  for (let page = 1; ; page++) {
    const body = await get(`${DC}?${new URLSearchParams({ pageSize: '500', pageNumber: String(page), source: 'WEB', client: 'WEB', ...params })}`)
    all.push(...dcRows(body))
    if (page >= (body.result?.pages ?? 1)) return all
  }
}
const kline = async (secid, extra = { lmt: '45' }) => {
  const url = `https://push2his.eastmoney.com/api/qt/stock/kline/get?${new URLSearchParams({ secid, klt: '101', fqt: '0', end: '20500101', fields1: 'f1,f2,f3', fields2: 'f51,f52,f53,f59', ...extra })}`
  return parseKline(await fetchKlineFromUrl(url, { get: klineGet }))
}
const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10)
const LS_COLS = 'DATE,ZCODE,FCLOSE,SWAPVALUE,PUREBONDVALUE,SWAPOR,PUREBONDOR'
const lsOf = async (date) => parseLs(await dc({ reportName: 'RPTA_WEB_KZZ_LS', columns: LS_COLS, filter: `(DATE='${date}')` }), date)

/* ---------- 目标日 ---------- */
const bj = new Date(Date.now() + 8 * 3600_000)
const bjDate = bj.toISOString().slice(0, 10)
const minutes = bj.getUTCHours() * 60 + bj.getUTCMinutes()
let target = pickTarget({ bjDate, minutes, isTradingDay, prevTradingDay })
if (process.env.DATE) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(process.env.DATE) || process.env.DATE > target.date) { console.error(`DATE=${process.env.DATE} 不是已结束的交易日`); process.exit(1) }
  target = { date: process.env.DATE, sameDay: false }
}
const date = target.date
if (!isTradingDay(date)) { console.log(`${date} 非交易日，跳过`); process.exit(0) }
const prev = prevTradingDay(date)

/* ---------- 指数日 K：确认 date 已是一根完整日 K ---------- */
let index
let indexSource = 'kline'
try { index = await kline('1.000832', { lmt: '300' }) } catch (e) {
  // 新浪的中证转债停更，东财与腾讯都取不到时改用中证指数官网行情（与日 K 同为收盘点位与涨跌幅）
  console.log(`中证转债指数日 K 取不到（${e.message}），改用中证指数官网行情`)
  index = parseCsiPerf(await get(csiPerfUrl('000832', addDays(date, -460), date), { headers: { referer: 'https://www.csindex.com.cn/' } }), '000832').slice(-300)
  indexSource = 'csindex'
}
const iBar = index.find((k) => k.date === date)
if (!iBar) { console.log(`中证转债指数还没有 ${date} 的日 K（最后一根 ${index.at(-1)?.date ?? '无'}），跳过`); process.exit(0) }

/* ---------- 列表与条款 ---------- */
const list = await dc({ reportName: 'RPT_BOND_CB_LIST', columns: 'ALL', sortColumns: 'SECURITY_CODE', sortTypes: '1' })
if (list.length < 800) throw new Error(`转债列表条数异常：${list.length}`)
const clauseRows = await dc({ reportName: 'RPT_BOND_CB_CLAUSE', columns: 'ALL', filter: '(IS_DELIST="0")' })
const clauses = new Map(clauseRows.map((r) => [String(r.SECURITY_CODE), r]))
const uni = universe(list, date)
if (uni.length < 150) throw new Error(`当日存续转债只有 ${uni.length} 只，数据异常`)
// 条款表缺失会让转股价、强赎 / 下修 / 回售列表整体变少：覆盖不足时不写文件，保留上一份
const clauseCovered = uni.filter((r) => clauses.has(String(r.SECURITY_CODE))).length
if (clauseCovered < uni.length * 0.98) { console.log(`条款表只覆盖 ${clauseCovered}/${uni.length} 只，跳过`); process.exit(0) }

/* ---------- 当日估值：逐日估值表（东财 push2 快照境外不可用，不再退回） ---------- */
const quotes = await lsOf(date)
const source = 'report'
const covered = uni.filter((r) => quotes.get(String(r.SECURITY_CODE))?.close != null).length
if (covered < uni.length * 0.9) {
  // 原先当天可退回东财 push2 转债列表快照（带转股价值、溢价率），境外一律 502；新浪 / 腾讯行情没有这两列，不拿来拼凑
  console.log(`${date} 逐日估值表只覆盖 ${covered}/${uni.length} 只（通常晚间才出全），本次跳过，下一次运行再取`)
  process.exit(0)
}
const prevQuotes = source === 'report' ? await lsOf(prev) : new Map()

/* ---------- 正股日 K（条款计数、正股涨跌）与新债首日 ---------- */
const issuesRaw = list.filter((r) => { const d = String(r.PUBLIC_START_DATE ?? '').slice(0, 10); return d && Date.parse(d) >= Date.parse(date) - 45 * 864e5 })
const stockSec = new Map()
for (const r of [...uni, ...issuesRaw]) {
  const c = clauses.get(String(r.SECURITY_CODE))
  const sec = secidOf(c?.CONVERT_SECUCODE) ?? secidOf(`${r.CONVERT_STOCK_CODE}.${String(r.SECUCODE ?? '').split('.')[1] ?? ''}`)
  if (sec) stockSec.set(String(r.SECURITY_CODE), sec)
}
const uniqueSec = [...new Set(stockSec.values())]
const barsBySec = new Map()
let klineFail = 0
let klineErr = null
await pool(uniqueSec, 3, async (sec) => { try { barsBySec.set(sec, await kline(sec)) } catch (e) { klineFail++; klineErr ??= e.message } })
// 失败过多时不再整份放弃：取到的照常发布，没取到正股日 K 的转债正股涨跌、强赎 / 下修 / 回售计数留空，文件标 partial
const klinePartial = klineFail > uniqueSec.length * 0.03
if (klineFail) console.log(`正股日 K 失败 ${klineFail}/${uniqueSec.length}${klinePartial ? '，超过 3%，本次文件标 partial' : ''}：${klineErr}`)
if (klineFail >= uniqueSec.length) throw new Error(`正股日 K 全部失败（${klineErr}），放弃本次`)
const bars = new Map([...stockSec].map(([code, sec]) => [code, barsBySec.get(sec) ?? []]))
const firstBars = new Map()
await pool(issuesRaw.filter((r) => r.LISTING_DATE && r.LISTING_DATE.slice(0, 10) <= date), 4, async (r) => {
  const d = r.LISTING_DATE.slice(0, 10).replaceAll('-', '')
  try {
    const ks = await kline(`${String(r.SECUCODE).endsWith('.SH') ? 1 : 0}.${r.SECURITY_CODE}`, { beg: d, end: d })
    if (ks[0]) firstBars.set(String(r.SECURITY_CODE), ks[0])
  } catch { /* 首日表现缺失时显示「—」 */ }
})

/* ---------- 组装 ---------- */
const rows = uni.map((item) => {
  const code = String(item.SECURITY_CODE)
  return buildRow({ item, clause: clauses.get(code), quote: quotes.get(code), prev: prevQuotes.get(code), bars: bars.get(code), date })
}).filter((r) => r.price !== null)
const summary = summarize(rows)
const restartPath = `${RAW}/restarts.json`
const restarts = updateRestarts(fs.existsSync(restartPath) ? JSON.parse(fs.readFileSync(restartPath, 'utf8')) : {}, clauseRows)
const ctx = { clauses, bars, date, restarts }
const issues = issueList(list, { date, firstBars, stockBars: bars })
const call = callList(rows, ctx)
// 昨收必须是上一交易日那一根；指数日 K 缺了那天就留空，不拿更早的
const iPrev = index.find((k) => k.date === prev)

/* ---------- 历史：已有记录 + 按逐日估值表回补（约一年） ---------- */
const storePath = `${RAW}/history.json`
const store = fs.existsSync(storePath) ? JSON.parse(fs.readFileSync(storePath, 'utf8')) : { days: [] }
const have = new Map(store.days.map((d) => [d.date, d]))
const calendar = index.map((k) => k.date).filter((d) => d < date).slice(-250)
const need = calendar.filter((d) => have.get(d)?.source !== 'report')
const lsCache = new Map()
const lsCached = async (d) => { if (!lsCache.has(d)) lsCache.set(d, await lsOf(d).catch(() => null)); return lsCache.get(d) }
const backfilled = []
await pool(need, 4, async (d) => {
  // 涨跌按交易日历的上一交易日计算；那天的估值表缺失时涨跌留空
  const [cur, before] = [await lsCached(d), await lsCached(prevTradingDay(d))]
  if (!cur || !cur.size) return
  const u = universe(list, d)
  const rs = u.map((it) => {
    const q = cur.get(String(it.SECURITY_CODE)), p = before?.get(String(it.SECURITY_CODE))
    return { price: q?.close ?? null, premium: q?.premium ?? null, pct: q?.close != null && p?.close ? ((q.close / p.close) - 1) * 100 : null }
  }).filter((r) => r.price !== null)
  if (rs.length < u.length * 0.9) return
  backfilled.push(historyDay(d, summarize(rs), { source: 'report', backfilled: true }))
})
const todayRec = historyDay(date, summary, { source })
const quotesCovered = uni.filter((r) => quotes.get(String(r.SECURITY_CODE))?.close != null).length
const quality = { universe: uni.length, clauses: clauseCovered, quotes: quotesCovered, klineFail, klineTotal: uniqueSec.length, indexSource }
const published = (() => { try { return JSON.parse(fs.readFileSync(OUT, 'utf8')) } catch { return null } })()
if (!shouldReplace(published, { asOf: date, source, quality })) {
  // 已发布的更好（同日更完整、或是更晚的日期）：公开文件不动；历史日期的重跑仍可补进走势历史，同一天则连历史也不覆盖
  const add = published.asOf === date ? backfilled : [...backfilled, todayRec]
  if (add.length) { fs.mkdirSync(RAW, { recursive: true }); fs.writeFileSync(storePath, JSON.stringify({ days: mergeHistory(store.days, add) })) }
  console.log(`保留已发布的 ${published.asOf}（${published.valueSource ?? published.source}），本次 ${date}（${source}）不替换：${JSON.stringify({ old: published.quality ?? null, now: quality, historyAdded: add.length })}`)
  process.exit(0)
}
const days = mergeHistory(store.days, [...backfilled, todayRec])

const payload = {
  version: 1,
  generatedAt: new Date().toISOString(),
  asOf: date,
  // 当日逐日估值表（report）还是收盘行情快照（snapshot）；原名 source，与统一外壳的 source 撞名，2026-12-01 改名
  valueSource: source,
  quality,
  note: '盘后统计，不是买卖建议。双低、到期税前收益率、强赎 / 下修 / 回售计数、百元股票含权等为本站按公开数据计算，口径见页面说明。'
    + (klinePartial ? `本次有 ${klineFail} 只正股的日 K 没取到，这些转债的正股涨跌与强赎、下修、回售计数暂缺。` : ''),
  index: { close: iBar.close, pct: iBar.pct, prevClose: iPrev?.close ?? null },
  summary,
  rows,
  discount: discountList(rows),
  call,
  clauseCheck: clauseCheck(call, date),
  down: downList(rows, ctx),
  maturity: maturityList(rows, ctx),
  issues,
  rights: rightsList(issues, date),
  history: days,
  indexHistory: index.filter((k) => k.date <= date).slice(-250).map((k) => ({ date: k.date, close: k.close })),
  sources: [
    { id: 'list', label: '东方财富可转债数据一览（发行、上市、配售）', url: 'https://data.eastmoney.com/kzz/default.html' },
    { id: 'value', label: '东方财富可转债逐日估值（转股价值、纯债价值、溢价率）', url: 'https://data.eastmoney.com/kzz/default.html' },
    { id: 'clause', label: '东方财富可转债条款（转股价、触发条件、剩余规模、强赎 / 下修公告状态）', url: 'https://data.eastmoney.com/kzz/default.html' },
    { id: 'kline', label: '东方财富日 K（中证转债指数、正股、新债首日）', url: 'https://quote.eastmoney.com/zz/1.000832.html' },
    ...(recordedFallbacks().sina ? [{ id: 'sina-kline', label: '新浪日 K（东财、腾讯都取不到时的备用，不复权）', url: SINA_KLINE }] : []),
    ...(indexSource === 'csindex' ? [{ id: 'csindex-perf', label: '中证指数官网 · 中证转债行情（指数日 K 备用）', url: 'https://www.csindex.com.cn/' }] : []),
  ],
}
fs.mkdirSync(RAW, { recursive: true })
fs.writeFileSync(storePath, JSON.stringify({ days }))
fs.writeFileSync(restartPath, JSON.stringify(restarts))
writeDatasetFile(OUT, payload, klinePartial ? { status: 'partial' } : {}) // 统一外壳（scripts/lib/dataset-specs-cn-tabs.mjs）
console.log(JSON.stringify({ date, source, count: summary.count, medianPrice: summary.medianPrice, avgPremium: summary.avgPremium, discount: payload.discount.length, call: payload.call.length, down: payload.down.length, maturity: payload.maturity.length, issues: issues.length, rights: payload.rights.length, history: days.length, backfilled: backfilled.length, klineFail, indexSource, klineSources: { ...recordedKlineSources(), ...recordedFallbacks() } }))
