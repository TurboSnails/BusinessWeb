#!/usr/bin/env node
// L-139 前推记录：A 股可转债「BS 模型偏离排名与双低排名取平均」（L-137 探索格 X4）。每月最后一个交易日收盘后，用东财数据中心的当日与过去
// 120 个交易日转债数据、个股估值表的正股收盘（还原转股价、算波动率）与 Shibor 3M 算 BS 理论价，写下 20 只名单，下一个交易日收盘成交；
// 之后逐个交易日记持有转债与中证转债收盘，推出净值与判定，写入 public/data/cbond-bsdl-forward/l139.json。另报同期 L-093 双低前推。
// 口径与判定见 docs/research/cbond-bs-dl-forward-2026-12-06/SPEC.md。
// 退出码：0 正常；1 抓取或其他错误，或本次新记下漏记的月份（工作流失败，由 data-freshness 巡检告警）；
//         2 已写入的名单、漏记月份、债券信息、逐日收盘、指数收盘、退出或终值被改写。
// 用法：node scripts/cbond-bsdl-forward-record.mjs           正常记录（第一个排序日 2026-12-31 收盘前什么都不抓、不写）
//       node scripts/cbond-bsdl-forward-record.mjs --probe   只检查各接口可用（只打印行数，不排序、不写文件）
//       node scripts/cbond-bsdl-forward-record.mjs --dry-run <T> <交易日历.json> [<输出.json>]
//                                                            口径核对：对起点之前、已看过的历史月末用实时接口重排一次，不写记录
// 证据留档：写入名单时把排序用到的输入（窗口内每只候选的转股价值、正股收盘，Shibor 与各接口响应的校验值）压缩存到
// data-raw/cbond-bsdl-forward/raw/YYYY-MM-DD.json.gz；写入逐日收盘等时留当天的接口响应（同 L-093 CLARIFY-1）。只作证据，不参与计算；留档失败只发 warning。
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { readJson } from './lib/json-io.mjs'
import { specFor, writeDatasetFile } from './lib/dataset-specs.mjs'
import { writeJsonIfChanged } from './lib/json-io.mjs'
import { cbondArchivePlan, createRawLog, digestEntry, reportRawArchive, writeRawArchive } from './lib/raw-archive.mjs'
import {
  EM_KLINE_HOSTS, calendarUrl,
  STALE_DAYS, codesToWatch, complete, day10, endKind, indexRowsToAppend, lastTradeDate, listedCount, neededCodes, num, parseCsindex, parseDailyRows,
  parseKlineCloses, parseKlineDates, pendingRecoveries, priceDaysToFetch, successorOf, weekdaysBetween,
} from './lib/cbond-forward.mjs'
import {
  MIN_STOCK_COVERAGE, SINCE, bondInfo, buildRanking, convValue, derive, emptyRecord, frozenViolations, impliedCp, parseStockCloses, pendingRankDates,
  preEligible, shiborOn, sigmaOf, versusL093, windowDays,
} from './lib/cbond-bsdl-forward.mjs'

const OUT = fileURLToPath(new URL('../public/data/cbond-bsdl-forward/l139.json', import.meta.url))
const L093 = fileURLToPath(new URL('../public/data/cbond-forward/l093.json', import.meta.url))
const DATASET_KEY = 'cbond-bsdl-forward/l139.json'
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'
const DC = 'https://datacenter-web.eastmoney.com/api/data'
const DC_TOKEN = '894050c76af8597a853f5b408b759f5d' // 东财数据中心公开页面使用的固定参数（与 L-093 相同）
const probe = process.argv.includes('--probe')
const dryAt = process.argv.indexOf('--dry-run')
const RECOVERY_WAIT = 60
const RAW_DIR = fileURLToPath(new URL('../data-raw/cbond-bsdl-forward/raw/', import.meta.url))
const raw = createRawLog()

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function req(url, { referer = 'https://data.eastmoney.com/', tries = 3, tag = null } = {}) {
  let last
  for (let attempt = 0; attempt < tries; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA, referer }, signal: AbortSignal.timeout(30000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const body = await res.json()
      if (tag) raw.add(tag, url, body)
      return body
    } catch (error) {
      last = error
      await sleep(2000 * (attempt + 1))
    }
  }
  throw last
}

async function cbList() {
  const rows = []
  for (let pg = 1; ; pg++) {
    const qs = new URLSearchParams({ sortColumns: 'PUBLIC_START_DATE', sortTypes: '-1', pageSize: '500', pageNumber: String(pg), reportName: 'RPT_BOND_CB_LIST', columns: 'ALL', source: 'WEB', client: 'WEB' })
    const body = await req(`${DC}/v1/get?${qs}`, { tag: 'list' })
    const res = body?.result
    if (!res || !Array.isArray(res.data)) throw new Error('转债清单返回异常')
    rows.push(...res.data)
    if (pg >= res.pages) break
    await sleep(500)
  }
  if (rows.length < 1000) throw new Error(`转债清单只有 ${rows.length} 行`)
  return rows
}

async function dailyRows(filter, date = null, tag = null) {
  const qs = new URLSearchParams({ sty: 'ALL', token: DC_TOKEN, st: date ? 'zcode' : 'date', sr: '1', source: 'WEB', type: 'RPTA_WEB_KZZ_LS', filter, p: '1', ps: '8000' })
  const body = await req(`${DC}/get?${qs}`, { tag })
  if (body?.result?.pages > 1) throw new Error('数据中心分页超过 1 页')
  return parseDailyRows(body, date)
}
const byDate = (d, tag = `daily:${d}`) => dailyRows(`(DATE='${d}')`, d, tag)
const byCode = (c) => dailyRows(`(zcode="${c}")`, null, `code:${c}`)

async function calendarAndEm() {
  const errors = []
  for (const host of EM_KLINE_HOSTS) {
    try {
      const body = await req(calendarUrl(host), { referer: 'https://quote.eastmoney.com/', tag: 'calendar', tries: 2 })
      return { cal: parseKlineDates(body), em: parseKlineCloses(body) }
    } catch (error) {
      errors.push(`${new URL(host).host} ${error.message}`)
    }
  }
  throw new Error(`交易日历（东财 000832 日线）各域名都失败：${errors.join(' | ')}`)
}

async function csindex(from, to) {
  const url = `https://www.csindex.com.cn/csindex-home/perf/index-perf?indexCode=000832&startDate=${from.replaceAll('-', '')}&endDate=${to.replaceAll('-', '')}`
  return parseCsindex(await req(url, { referer: 'https://www.csindex.com.cn/', tag: 'csindex' }))
}

/** Shibor 3M（东财数据中心利率表，与 L-093 / L-137 历史数据同一来源） */
async function shibor(T) {
  const qs = new URLSearchParams({
    reportName: 'RPT_IMP_INTRESTRATEN', columns: 'REPORT_DATE,REPORT_PERIOD,IR_RATE,INDICATOR_ID', filter: `(MARKET_CODE="001")(CURRENCY_CODE="CNY")(INDICATOR_ID="203")(REPORT_DATE<='${T}')`,
    pageNumber: '1', pageSize: '30', sortColumns: 'REPORT_DATE', sortTypes: '-1', source: 'WEB', client: 'WEB',
  })
  return req(`${DC}/v1/get?${qs}`, { tag: 'shibor' })
}

/** 正股不复权收盘（东财数据中心个股估值表 RPT_VALUEANALYSIS_DET），每 40 只一组 */
async function stockCloses(codes, from, to) {
  const into = new Map()
  for (let k = 0; k < codes.length; k += 40) {
    const inn = codes.slice(k, k + 40).map((c) => `"${c}"`).join(',')
    for (let pg = 1; ; pg++) {
      const qs = new URLSearchParams({
        reportName: 'RPT_VALUEANALYSIS_DET', columns: 'SECURITY_CODE,TRADE_DATE,CLOSE_PRICE', filter: `(SECURITY_CODE in (${inn}))(TRADE_DATE>='${from}')(TRADE_DATE<='${to}')`,
        pageNumber: String(pg), pageSize: '5000', sortColumns: 'SECURITY_CODE,TRADE_DATE', sortTypes: '1,1', source: 'WEB', client: 'WEB',
      })
      const body = await req(`${DC}/v1/get?${qs}`, { tag: `stock:${k}:${pg}` })
      parseStockCloses(body, into)
      if (pg >= (body?.result?.pages ?? 1)) break
    }
    await sleep(300)
  }
  return into
}

function beijingNow(now) {
  const bj = new Date(now.getTime() + 8 * 3600_000)
  return { today: bj.toISOString().slice(0, 10), minutes: bj.getUTCHours() * 60 + bj.getUTCMinutes() }
}

/** 写记录：有外壳规则（scripts/lib/dataset-specs/forward.mjs 登记后）就加统一外壳，否则原样写 */
function writeRecord(out) {
  if (specFor(DATASET_KEY)) writeDatasetFile(OUT, out)
  else writeJsonIfChanged(OUT, out, { pretty: true })
}

/**
 * 排序日 T 的名单：取窗口内转债逐日数据与正股收盘，算波动率、理论价、两排名平均。
 * 数据不完整时返回 { note }（本次不排序，下次再试；仍须在成交日 15:00 前）。
 */
async function rankOn(T, cal, list) {
  const days = windowDays(cal, T)
  const byDay = new Map()
  for (const d of days) {
    const rows = await byDate(d, d === T || days.indexOf(d) >= days.length - 1 - STALE_DAYS ? `daily:${d}` : `window:${d}`)
    if (d === T && !complete(rows, list, T)) return { note: `${T} 数据中心还不完整，本次不排序` }
    if (!rows.length) return { note: `${d} 数据中心没有数据，本次不排序` }
    byDay.set(d, new Map(rows.map((r) => [r.code, r])))
    await sleep(250)
  }
  const rowsT = [...byDay.get(T).values()]
  // 停牌判断用的 T−5 … T 收盘（缺行按前一日补，与 L-093 前推相同）
  const history = new Map()
  const last6 = days.slice(-(STALE_DAYS + 1))
  for (const r of rowsT) {
    const arr = last6.map((d) => byDay.get(d).get(r.code)?.close ?? null)
    for (let q = 1; q < arr.length; q++) if (arr[q] === null) arr[q] = arr[q - 1]
    history.set(r.code, arr)
  }
  // 不需要波动率就能判断的资格先过一遍，只为剩下的候选取正股
  const cands = rowsT.filter((r) => !preEligible(T, r, list.get(r.code), history.get(r.code)).why)
  const stockOf = new Map(cands.map((r) => [r.code, String(list.get(r.code)?.CONVERT_STOCK_CODE ?? '')]))
  const stocks = [...new Set([...stockOf.values()].filter(Boolean))].sort()
  const sc = await stockCloses(stocks, days[0], T)
  const haveT = stocks.filter((s) => sc.get(s)?.has(T)).length
  if (haveT < stocks.length * MIN_STOCK_COVERAGE) return { note: `${T} 个股估值表只有 ${haveT} / ${stocks.length} 只正股有收盘，本次不排序` }
  const sh = shiborOn(await shibor(T), T)
  if (!sh) return { note: `${T} 前 7 天内没有 Shibor 3M，本次不排序` }
  const inputs = {}
  const sigmas = new Map()
  for (const r of cands) {
    const cvs = days.map((d) => { const x = byDay.get(d).get(r.code); return x ? convValue(x.close, x.premium) : null })
    const st = days.map((d) => sc.get(stockOf.get(r.code))?.get(d) ?? null)
    const s = sigmaOf(cvs, impliedCp(cvs, st))
    sigmas.set(r.code, s)
    inputs[r.code] = { stock: stockOf.get(r.code), cv: cvs.map((x) => (x === null ? null : Math.round(x * 1e6) / 1e6)), close: st, sigma: s }
  }
  const R = buildRanking(T, rowsT, list, history, (code) => sigmas.get(code) ?? null, sh.rate)
  return { R, sh, inputs, days, stocks: stocks.length, haveT }
}

async function main() {
  const now = new Date()
  const { today, minutes } = beijingNow(now)

  if (dryAt > 0) {
    // 口径核对：对起点之前、已看过的历史月末 T 用实时接口重排一次（交易日历由文件给出），只打印 / 存到 <out>，不写记录
    const [T, calFile, outFile] = process.argv.slice(dryAt + 1)
    if (!T || !calFile || !(T < SINCE)) throw new Error(`--dry-run 需要起点 ${SINCE} 之前的排序日和交易日历文件`)
    const cal = JSON.parse(readFileSync(calFile, 'utf8')).filter((d) => d <= T)
    const list = new Map((await cbList()).map((r) => [String(r.SECURITY_CODE), r]))
    const res = await rankOn(T, cal, list)
    if (res.note) throw new Error(res.note)
    const body = { rankDate: T, eligible: res.R.eligible, pool: res.R.pool, excluded: res.R.reasons, shibor: res.sh, stocks: [res.haveT, res.stocks], picks: res.R.picks, sigma: Object.fromEntries(Object.entries(res.inputs).map(([c, x]) => [c, x.sigma])) }
    if (outFile) writeFileSync(outFile, JSON.stringify(body))
    console.log(`L-139 口径核对 ${T}：可入选 ${res.R.eligible} 只，BS 资格池 ${res.R.pool} 只；名单 ${res.R.picks.map((p) => p[0]).join(' ')}（未写入记录）`)
    return
  }

  const { cal, em } = await calendarAndEm()
  const lastBar = cal.at(-1)
  const closedDay = lastBar < today || minutes >= 15 * 60 + 10 ? lastBar : cal.at(-2)

  if (probe) {
    // 只确认接口可用：打印行数，不排序、不写文件
    const listRows = await cbList()
    const list = new Map(listRows.map((r) => [String(r.SECURITY_CODE), r]))
    const rows = await byDate(closedDay)
    const inList = rows.filter((r) => list.has(r.code) && !r.code.startsWith('404'))
    const withStock = inList.filter((r) => list.get(r.code)?.CONVERT_STOCK_CODE).length
    const sample = [...new Set(inList.map((r) => String(list.get(r.code)?.CONVERT_STOCK_CODE ?? '')).filter(Boolean))].slice(0, 40)
    const sc = await stockCloses(sample, cal.at(-10), closedDay)
    const sh = shiborOn(await shibor(closedDay), closedDay)
    const cs = await csindex(cal.at(-30), today)
    console.log(`探测：交易日历 ${cal.length} 天（最后 ${lastBar}，最近已收盘 ${closedDay}）；转债清单 ${listRows.length} 行（在市 ${listedCount(list, closedDay)} 只）；`
      + `数据中心 ${closedDay} 共 ${rows.length} 行，清单内 ${inList.length} 行（有正股代码 ${withStock} 行），完整 ${complete(rows, list, closedDay) ? '是' : '否'}；`
      + `个股估值表 ${sample.length} 只正股里 ${[...sc.values()].filter((m) => m.has(closedDay)).length} 只有 ${closedDay} 收盘；`
      + `Shibor 3M ${sh ? `${sh.date} ${(sh.rate * 100).toFixed(4)}%` : '近 7 天没有'}；中证 000832 近 30 个交易日 ${cs.size} 行，东财 000832 日线 ${em.size} 行。未排序、未写入。`)
    return
  }

  if (closedDay < SINCE) {
    console.log(`L-139 前推：第一个排序日 ${SINCE}，最近已收盘交易日 ${closedDay}，不抓取、不写入`)
    return
  }

  const previous = readJson(OUT, null)
  const record = previous ? structuredClone(previous) : emptyRecord()
  for (const k of ['rankings', 'missedRankings', 'prices', 'index', 'ended', 'recoveries']) record[k] ??= []
  record.bonds ??= {}
  const listRows = await cbList()
  const list = new Map(listRows.map((r) => [String(r.SECURITY_CODE), r]))
  const notes = []
  let rankingEvidence = null
  let csUsed = false

  // 1. 月末名单（须在成交日 15:00 前写入；过时限的记漏记、不补录）
  const { rankDate, missed } = pendingRankDates(record, cal, closedDay, now.getTime())
  for (const T of missed) record.missedRankings.push(T)
  if (rankDate) {
    const res = await rankOn(rankDate, cal, list)
    if (res.note) notes.push(res.note)
    else {
      const { R, sh } = res
      record.rankings.push({
        rankDate, recordedAt: now.toISOString(), listed: R.listed, rows: R.rows, eligible: R.eligible, pool: R.pool, excluded: R.reasons,
        shibor: [sh.date, sh.rate], stocks: [res.haveT, res.stocks], picks: R.picks,
      })
      for (const [code] of R.picks) if (!record.bonds[code]) record.bonds[code] = bondInfo(list.get(code))
      rankingEvidence = res
      notes.push(`${rankDate} 名单已写入（可入选 ${R.eligible} 只，BS 资格池 ${R.pool} 只，取 ${R.picks.length} 只）`)
    }
  }

  // 2. 逐日收盘（按日期顺序，遇到不完整的一天就停，下次再补）
  for (const d of priceDaysToFetch(record, cal, closedDay)) {
    const rows = await byDate(d)
    if (!complete(rows, list, d)) { notes.push(`${d} 数据中心还不完整，逐日收盘停在前一天`); break }
    const need = new Set(neededCodes(record.rankings, d))
    const px = {}
    for (const r of rows) if (need.has(r.code) && num(r.close) > 0) px[r.code] = r.close
    record.prices.push([d, px])
    await sleep(300)
  }

  // 3. 中证转债收盘
  if (record.rankings.length) {
    let cs = new Map()
    try { cs = await csindex(record.rankings[0].rankDate, today); csUsed = true } catch (error) { notes.push(`中证官网取不到：${error.message}`) }
    record.index.push(...indexRowsToAppend(record, cal, closedDay, cs, em))
  }

  // 4. 持有转债的摘牌与信用事件终值（与 L-093 前推相同）
  for (const code of codesToWatch(record)) {
    const info = list.get(code)
    const dl = day10(info?.DELIST_DATE)
    if (!dl || dl > closedDay) continue
    const hist = await byCode(code)
    const lb = lastTradeDate(hist, day10(info.LISTING_DATE))
    if (!lb) continue
    record.ended.push([code, lb, endKind(info), closedDay])
    notes.push(`${code} 已摘牌，最后交易日 ${lb}（${endKind(info) === 'redeem' ? '赎回 / 到期' : '信用事件'}）`)
    await sleep(300)
  }
  for (const [code, lb] of pendingRecoveries(record)) {
    const info = list.get(code)
    const succ = info ? successorOf(info, list) : null
    const lastClose = num(record.prices.filter((r) => r[0] <= lb && num(r[1][code]) > 0).at(-1)?.[1][code])
      ?? num((await byCode(code)).filter((r) => r.date === lb).at(-1)?.close)
    let first = null
    if (succ) {
      const h = (await byCode(String(succ.SECURITY_CODE))).filter((r) => r.close !== null && (!day10(succ.LISTING_DATE) || r.date >= day10(succ.LISTING_DATE)))
      first = h.sort((a, b) => a.date.localeCompare(b.date))[0] ?? null
    }
    if (first && lastClose > 0) record.recoveries.push([code, closedDay, Math.round(first.close / lastClose * 1e6) / 1e6, `${succ.SECURITY_CODE} ${succ.SECURITY_NAME_ABBR} ${first.date} 首笔 ${first.close}`])
    else if (weekdaysBetween(lb, closedDay) > RECOVERY_WAIT) record.recoveries.push([code, closedDay, 1, `退出后 ${RECOVERY_WAIT} 个工作日没有退债成交，按最后收盘`])
  }

  record.missedRankings.sort()
  record.prices.sort((a, b) => a[0].localeCompare(b[0]))
  record.index.sort((a, b) => a[0].localeCompare(b[0]))
  const base = emptyRecord(now.toISOString())
  for (const k of ['rankings', 'missedRankings', 'bonds', 'prices', 'index', 'ended', 'recoveries']) base[k] = record[k]
  const derived = derive(base)
  // 另报：同期 L-093 双低前推（只报告，不参与判定）
  const l093 = existsSync(L093) ? readJson(L093, null) : null
  const out = { ...base, ...derived, versusL093: versusL093(derived.daily, l093?.daily) }
  const broken = frozenViolations(previous, out)
  if (broken.length) {
    console.error(`L-139 前推已冻结内容被改写：${broken.join('、')}，停止`)
    process.exit(2)
  }
  writeRecord(out)
  // 证据留档（不参与计算）：出任何错都只发 warning
  try {
    const plan = cbondArchivePlan({ previous, record: out, closedDay })
    if (plan.archive) {
      const priceDays = new Set(plan.prices)
      const keep = (tag) => tag === 'calendar' || (tag === 'csindex' && csUsed) || (tag === 'list' && plan.fullList) || tag === 'shibor'
        || (tag.startsWith('daily:') && (priceDays.has(tag.slice(6)) || !!rankingEvidence)) || (tag.startsWith('code:') && plan.events) || (tag.startsWith('stock:') && !!rankingEvidence)
      const omitted = [
        ...(plan.fullList ? [] : raw.pick((tag) => tag === 'list').map((e) => digestEntry(e, '转债清单当天只用于完整性核对，只留校验值'))),
        ...raw.pick((tag) => tag.startsWith('window:')).map((e) => digestEntry(e, '波动率窗口内较早的逐日数据体积大，只留校验值；用到的转股价值见 window 条目')),
      ]
      const responses = raw.pick(keep)
      if (rankingEvidence) responses.push({
        tag: 'window', url: 'derived:window（排序用到的窗口输入：每只候选的转股价值、正股收盘与波动率）', fetchedAt: now.toISOString(),
        json: JSON.stringify({ rankDate, days: rankingEvidence.days, shibor: rankingEvidence.sh, candidates: rankingEvidence.inputs }),
      })
      reportRawArchive('L-139', writeRawArchive({ dir: RAW_DIR, ledger: 'L-139', date: closedDay, fetchedAt: now.toISOString(), responses, omitted, replace: plan.replace }))
    }
  } catch (error) {
    console.warn(`::warning::L-139 证据留档出错（${error.message}），前推记录照常写入`)
  }
  const s = out.summary
  console.log(`L-139 前推：名单 ${out.rankings.length} 份，漏记 ${out.missedRankings.length} 个月，逐日收盘 ${out.prices.length} 天；`
    + (s ? `${s.from} 至 ${s.through} 模型价 + 双低 ${(s.strategy.total * 100).toFixed(2)}%、中证转债 ${(s.hold.total * 100).toFixed(2)}%` : '尚未开始记账')
    + (notes.length ? `；${notes.join('；')}` : ''))
  if (missed.length) {
    console.error(`L-139 前推漏记月份：${missed.join('、')}（名单没能在成交日 15:00 前写入，这个月不调仓，不补录）`)
    process.exit(1)
  }
}

await main().catch((error) => { console.error(error.message); process.exit(1) })
