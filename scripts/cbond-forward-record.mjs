#!/usr/bin/env node
// L-093 前推记录：A 股可转债「双低」轮动（L-093 C1 原样）。每月最后一个交易日收盘后用东财数据中心的当日转债数据排序、写下 20 只名单，
// 下一个交易日收盘成交；之后逐个交易日记持有转债的收盘与中证转债收盘，推出净值与判定，写入 public/data/cbond-forward/l093.json。
// 口径与判定见 docs/research/cbond-forward-2026-11-30/SPEC.md。
// 退出码：0 正常；1 抓取或其他错误，或本次新记下漏记的月份（工作流失败，由 data-freshness 巡检告警）；
//         2 已写入的名单、漏记月份、债券信息、逐日收盘、指数收盘、退出或终值被改写。
// 用法：node scripts/cbond-forward-record.mjs                     正常记录（第一个排序日 2026-11-30 收盘前什么都不抓、不写）
//       node scripts/cbond-forward-record.mjs --probe             只检查各接口可用（只打印行数，不排序、不写文件）
//       node scripts/cbond-forward-record.mjs --dump-list <file>  把东财转债清单（全部列）存到 <file>（口径核对用）
// 原始响应留档：本次写入了新的冻结内容时，把用到的接口响应原样压缩存到 data-raw/cbond-forward/raw/YYYY-MM-DD.json.gz
// （只作证据，不参与计算；见 docs/research/cbond-forward-2026-11-30/CLARIFY-1.md）。留档失败只发 warning，不改退出码。
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { readJson } from './lib/json-io.mjs'
import { writeDatasetFile } from './lib/dataset-specs.mjs'
import { cbondArchivePlan, createRawLog, digestEntry, reportRawArchive, writeRawArchive } from './lib/raw-archive.mjs'
import {
  EM_KLINE_HOSTS, calendarUrl,
  SINCE, STALE_DAYS, bondInfo, buildRanking, codesToWatch, complete, day10, derive, emptyRecord, endKind, frozenViolations, indexRowsToAppend,
  lastTradeDate, listedCount, neededCodes, num, parseCsindex, parseDailyRows, parseKlineCloses, parseKlineDates, pendingRankDates,
  pendingRecoveries, priceDaysToFetch, successorOf, weekdaysBetween,
} from './lib/cbond-forward.mjs'

const OUT = fileURLToPath(new URL('../public/data/cbond-forward/l093.json', import.meta.url))
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'
const DC = 'https://datacenter-web.eastmoney.com/api/data'
const DC_TOKEN = '894050c76af8597a853f5b408b759f5d' // 东财数据中心公开页面使用的固定参数（与 L-093 fetch.py 相同）
const probe = process.argv.includes('--probe')
const dumpAt = process.argv.indexOf('--dump-list')
const RECOVERY_WAIT = 60 // 退出后 60 个工作日仍没有退债成交，按最后收盘计终值
const RAW_DIR = fileURLToPath(new URL('../data-raw/cbond-forward/raw/', import.meta.url))
// 本次运行收到的接口响应（按标签记下，记录写完后挑出用到的留档）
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

/** 东财转债清单（全部列，含已摘牌与 404 退债），按页取完 */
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

/** 数据中心 RPTA_WEB_KZZ_LS：按日期取当天全部转债，或按代码取单只全部历史 */
async function dailyRows(filter, date = null, tag = null) {
  const qs = new URLSearchParams({ sty: 'ALL', token: DC_TOKEN, st: date ? 'zcode' : 'date', sr: '1', source: 'WEB', type: 'RPTA_WEB_KZZ_LS', filter, p: '1', ps: '8000' })
  const body = await req(`${DC}/get?${qs}`, { tag })
  if (body?.result?.pages > 1) throw new Error('数据中心分页超过 1 页')
  return parseDailyRows(body, date)
}
const byDate = (d) => dailyRows(`(DATE='${d}')`, d, `daily:${d}`)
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

function beijingNow(now) {
  const bj = new Date(now.getTime() + 8 * 3600_000)
  return { today: bj.toISOString().slice(0, 10), minutes: bj.getUTCHours() * 60 + bj.getUTCMinutes() }
}

async function main() {
  const now = new Date()
  const { today, minutes } = beijingNow(now)

  if (dumpAt > 0) {
    const file = process.argv[dumpAt + 1]
    if (!file) throw new Error('--dump-list 需要输出文件路径')
    writeFileSync(file, JSON.stringify(await cbList()))
    console.log(`转债清单已存到 ${file}`)
    return
  }

  const { cal, em } = await calendarAndEm()
  // 最近一个已收盘的交易日：日历最后一天是今天且未到 15:10 时，取前一个
  const lastBar = cal.at(-1)
  const closedDay = lastBar < today || minutes >= 15 * 60 + 10 ? lastBar : cal.at(-2)

  if (probe) {
    // 只确认接口可用：打印行数，不排序、不写文件
    const listRows = await cbList()
    const list = new Map(listRows.map((r) => [String(r.SECURITY_CODE), r]))
    const rows = await byDate(closedDay)
    const inList = rows.filter((r) => list.has(r.code) && !r.code.startsWith('404'))
    const withPrem = inList.filter((r) => num(r.close) > 0 && r.premium !== null).length
    const cs = await csindex(cal.at(-30), today)
    console.log(`探测：交易日历 ${cal.length} 天（最后 ${lastBar}，最近已收盘 ${closedDay}）；转债清单 ${listRows.length} 行（在市 ${listedCount(list, closedDay)} 只）；`
      + `数据中心 ${closedDay} 共 ${rows.length} 行，清单内 ${inList.length} 行（有收盘和溢价率 ${withPrem} 行），完整 ${complete(rows, list, closedDay) ? '是' : '否'}；`
      + `中证 000832 近 30 个交易日 ${cs.size} 行，东财 000832 日线 ${em.size} 行。未排序、未写入。`)
    return
  }

  if (closedDay < SINCE) {
    console.log(`L-093 前推：第一个排序日 ${SINCE}，最近已收盘交易日 ${closedDay}，不抓取、不写入`)
    return
  }

  const previous = readJson(OUT, null)
  const record = previous ? structuredClone(previous) : emptyRecord()
  for (const k of ['rankings', 'missedRankings', 'prices', 'index', 'ended', 'recoveries']) record[k] ??= []
  record.bonds ??= {}
  const listRows = await cbList()
  const list = new Map(listRows.map((r) => [String(r.SECURITY_CODE), r]))
  const notes = []
  const rankingDays = [] // 本次排序用到的数据中心日期（排序日及之前 STALE_DAYS 天）
  let csUsed = false

  // 1. 月末名单（须在成交日 15:00 前写入；过时限的记漏记、不补录）
  const { rankDate, missed } = pendingRankDates(record, cal, closedDay, now.getTime())
  for (const T of missed) record.missedRankings.push(T)
  if (rankDate) {
    const ti = cal.indexOf(rankDate)
    const rowsT = await byDate(rankDate)
    if (!complete(rowsT, list, rankDate)) {
      notes.push(`${rankDate} 数据中心还不完整，本次不排序`)
    } else {
      const history = new Map()
      for (let k = ti - STALE_DAYS; k <= ti; k++) {
        const rows = k === ti ? rowsT : await byDate(cal[k])
        for (const r of rows) {
          if (!history.has(r.code)) history.set(r.code, new Array(STALE_DAYS + 1).fill(null))
          history.get(r.code)[k - (ti - STALE_DAYS)] = r.close
        }
        await sleep(300)
      }
      // 缺行按前一日收盘补（停牌日数据中心通常沿用旧价）
      for (const arr of history.values()) for (let q = 1; q < arr.length; q++) if (arr[q] === null) arr[q] = arr[q - 1]
      const R = buildRanking(rankDate, rowsT, list, history)
      for (let k = ti - STALE_DAYS; k <= ti; k++) rankingDays.push(cal[k])
      record.rankings.push({ rankDate, recordedAt: now.toISOString(), listed: R.listed, rows: R.rows, eligible: R.eligible, excluded: R.reasons, picks: R.picks })
      for (const [code] of R.picks) if (!record.bonds[code]) record.bonds[code] = bondInfo(list.get(code))
      notes.push(`${rankDate} 名单已写入（可入选 ${R.eligible} 只，取 ${R.picks.length} 只）`)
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

  // 4. 持有转债的摘牌与信用事件终值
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
  // 元数据按脚本重写；记录部分沿用（只追加）；推导部分每次重新算
  const base = emptyRecord(now.toISOString())
  for (const k of ['rankings', 'missedRankings', 'bonds', 'prices', 'index', 'ended', 'recoveries']) base[k] = record[k]
  const out = { ...base, ...derive(base) }
  const broken = frozenViolations(previous, out)
  if (broken.length) {
    console.error(`L-093 前推已冻结内容被改写：${broken.join('、')}，停止`)
    process.exit(2)
  }
  // 统一外壳（规则见 scripts/lib/dataset-specs/forward.mjs）：只在顶层加字段，冻结的读数 / 行原样
  writeDatasetFile(OUT, out)
  // 原始响应留档（证据，不参与计算）：只留本次写入内容用到的响应；出任何错都只发 warning
  try {
    const plan = cbondArchivePlan({ previous, record: out, closedDay })
    if (plan.archive) {
      const days = new Set([...rankingDays, ...plan.prices])
      const keep = (tag) => tag === 'calendar' || (tag === 'csindex' && csUsed) || (tag === 'list' && plan.fullList)
        || (tag.startsWith('daily:') && days.has(tag.slice(6))) || (tag.startsWith('code:') && plan.events)
      const omitted = plan.fullList ? [] : raw.pick((tag) => tag === 'list').map((e) => digestEntry(e, '转债清单当天只用于完整性核对，只留校验值'))
      reportRawArchive('L-093', writeRawArchive({
        dir: RAW_DIR, ledger: 'L-093', date: closedDay, fetchedAt: now.toISOString(), responses: raw.pick(keep), omitted, replace: plan.replace,
      }))
    }
  } catch (error) {
    console.warn(`::warning::L-093 原始响应留档出错（${error.message}），前推记录照常写入`)
  }
  const s = out.summary
  console.log(`L-093 前推：名单 ${out.rankings.length} 份，漏记 ${out.missedRankings.length} 个月，逐日收盘 ${out.prices.length} 天；`
    + (s ? `${s.from} 至 ${s.through} 双低 ${(s.strategy.total * 100).toFixed(2)}%、中证转债 ${(s.hold.total * 100).toFixed(2)}%` : '尚未开始记账')
    + (notes.length ? `；${notes.join('；')}` : ''))
  if (missed.length) {
    console.error(`L-093 前推漏记月份：${missed.join('、')}（名单没能在成交日 15:00 前写入，这个月不调仓，不补录）`)
    process.exit(1)
  }
}

await main().catch((error) => { console.error(error.message); process.exit(1) })
