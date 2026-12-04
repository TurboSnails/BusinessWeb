#!/usr/bin/env node
// L-087 前推记录：每个 A 股交易日收盘后读东财全市场快照，按 L-047 口径算跌停占比；≥ 5% 即触发「半仓 20 个交易日」，
// 逐日记账（标的沪深 300 全收益 H00300，中证指数官网），写入 public/data/limitdown-forward/l087.json。
// 口径与判定见 docs/research/limitdown-forward-2026-11-30/SPEC.md。
// 退出码：0 正常；1 抓取或其他错误，或本次新记下漏记的交易日（工作流失败，由 data-freshness 巡检告警）；
//         2 已写入的读数、漏记日或指数收盘被改写。
// 用法：node scripts/limitdown-forward-record.mjs           正常记录（起点 2026-12-01 之前什么都不抓、不写）
//       node scripts/limitdown-forward-record.mjs --probe   只检查各接口可用（只打印行数，不算跌停占比、不写文件）
// 原始响应留档：本次写入了新读数或指数收盘时，把用到的接口响应原样压缩存到 data-raw/limitdown-forward/raw/YYYY-MM-DD.json.gz
// （只作证据，不参与计算；见 docs/research/limitdown-forward-2026-11-30/CLARIFY-1.md）。留档失败只发 warning，不改退出码。
// 东财全市场快照（两个 host、按现有重试）都取不到时，改用新浪全市场快照（CLARIFY-4）：只在 t 日 15:30 至下一交易日 09:15
// （北京时间）之间、且沪深 300 日线与大盘股日线确认快照就是 t 日收盘时才记；读数在 readingSources 里标 sina。
import { fileURLToPath } from 'node:url'
import { readJson } from './lib/json-io.mjs'
import { fetchDailyKline } from './lib/em-kline.mjs'
import { writeDatasetFile } from './lib/dataset-specs.mjs'
import { createRawLog, limitdownArchivePlan, readRawArchive, reportRawArchive, writeRawArchive } from './lib/raw-archive.mjs'
import { addDays, isTradingDay } from './lib/trading-calendar.mjs'
import {
  A_SHARES, LISTING_ARCHIVE_DATE, SINCE, buildRecord, computeDay, fetchSinaAll, frozenViolations, listingFromArchive, num, parseCsindex,
  parseDtPool, parseKlineDates, poolCheck, secondReading, sinaSnapshot, snapshotDate, takeSnapshot,
} from './lib/limitdown-forward.mjs'
import { appendFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

const OUT = fileURLToPath(new URL('../public/data/limitdown-forward/l087.json', import.meta.url))
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'
const QUOTE_HOSTS = ['https://push2delay.eastmoney.com', 'https://push2.eastmoney.com']
const POOL_TOKEN = '7eea3edcaed734bea9cbfc24409ed989' // 东财公开页面使用的固定参数（与 scripts/market-mood.mjs 相同）
const probe = process.argv.includes('--probe')
const RAW_DIR = fileURLToPath(new URL('../data-raw/limitdown-forward/raw/', import.meta.url))
// 第二读数（新浪，只核对、不记账；CLARIFY-3）逐日追加到这里
const CROSSCHECK = fileURLToPath(new URL('../data-raw/limitdown-forward/crosscheck.jsonl', import.meta.url))
// 新浪快照改用时的上市日来源（CLARIFY-4）：2026-12-02 东财原始留档，冻结证据文件，只读
const LISTING_ARCHIVE = fileURLToPath(new URL(`../data-raw/limitdown-forward/raw/${LISTING_ARCHIVE_DATE}.json.gz`, import.meta.url))
const SINA_REFERER = 'https://finance.sina.com.cn/'
// 本次运行收到的接口响应（按标签记下，记录写完后挑出当天读数用到的留档）
const raw = createRawLog()

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function req(url, { referer = 'https://quote.eastmoney.com/', tries = 3, tag = null } = {}) {
  let last
  for (let attempt = 0; attempt < tries; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA, referer }, signal: AbortSignal.timeout(20000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const body = await res.json()
      if (tag) raw.add(tag, url, body)
      return body
    } catch (error) {
      last = error
      await sleep(1500 * (attempt + 1))
    }
  }
  throw last
}
async function quote(path, tag) {
  let last
  for (const host of QUOTE_HOSTS) {
    try { return await req(`${host}${path}`, { tries: 2, tag }) } catch (error) { last = error }
  }
  throw last
}

/**
 * 交易日历：沪深 300 日线的日期（最近约 400 个交易日，足够判断「上市满 60 个交易日」）。
 * 东财日 K（push2his）取不到时改用腾讯同一指数的日线日期（同一份交易所日历，不改任何读数；CLARIFY-2）。
 */
async function calendar() {
  const url = 'https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=1.000300&fields1=f1,f2,f3&fields2=f51&klt=101&fqt=0&end=20500101&lmt=400'
  const { body, source } = await fetchDailyKline(
    { secid: '1.000300', fields2: 'f51', lmt: 400 },
    { get: (u) => req(u, { tag: 'calendar' }) },
  )
  if (source.id !== 'eastmoney') console.log(`交易日历：东财日 K 取不到，改用腾讯沪深 300 日线日期（CLARIFY-2；东财地址 ${url}）`)
  return parseKlineDates(body)
}

/**
 * 新浪沪深京 A 股全市场行情（hs_a，含北交所），每页 100 行，完整性检查见 fetchSinaAll。
 * tag 为 null 时不留档（CLARIFY-3 第二读数）；作主读数时（CLARIFY-4）以 sina-snapshot 标签留档。
 */
const sinaRows = (tag = null) => fetchSinaAll({ get: (kind, url) => req(url, { referer: SINA_REFERER, tag }), sleep })

/** 日线最后一天 { day, close }：新浪日线，取不到时腾讯日线（不复权）；只用于确认新浪快照的日期（CLARIFY-4） */
async function dailyLast(symbol) {
  try {
    const body = await req(`https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol=${symbol}&scale=240&ma=no&datalen=3`, { referer: SINA_REFERER, tag: 'sina-check', tries: 2 })
    const last = Array.isArray(body) ? body.at(-1) : null
    if (last && /^\d{4}-\d{2}-\d{2}$/.test(last.day)) return { day: last.day, close: num(last.close), source: 'sina' }
    throw new Error('新浪日线结构异常')
  } catch {
    const body = await req(`https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${symbol},day,,,3,`, { referer: 'https://gu.qq.com/', tag: 'sina-check', tries: 2 })
    const last = body?.data?.[symbol]?.day?.at(-1)
    if (!Array.isArray(last) || !/^\d{4}-\d{2}-\d{2}$/.test(last[0])) throw new Error(`腾讯日线 ${symbol} 结构异常`)
    return { day: last[0], close: num(last[2]), source: 'tencent' }
  }
}

/** date 之后的第一个 A 股交易日（站内交易日历；没收录假期的年份只排除周末，窗口只会更早关、不会误记） */
function nextCnTradingDay(date) {
  let d = addDays(date, 1)
  while (!isTradingDay('cn', d)) d = addDays(d, 1)
  return d
}

/** 东财沪深京 A 股全市场快照（按代码升序分页，每页 100），总数前后一致、代码不重复才算完整 */
async function snapshotRows() {
  const page = async (pn) => {
    const body = await quote(`/api/qt/clist/get?${new URLSearchParams({ pn: String(pn), pz: '100', po: '0', np: '1', fltt: '2', invt: '2', fid: 'f12', fs: A_SHARES, fields: 'f12,f13,f14,f2,f18,f6,f26,f124' })}`, 'snapshot')
    const d = body?.data
    if (body?.rc !== 0 || !d || !Array.isArray(d.diff) || !(d.total > 4000)) throw new Error(`全市场快照第 ${pn} 页结构异常`)
    return d
  }
  const first = await page(1)
  const total = first.total
  const rows = [...first.diff]
  for (let pn = 2; pn <= Math.ceil(total / 100); pn++) {
    await sleep(120)
    const d = await page(pn)
    if (d.total !== total) throw new Error('全市场快照总数在分页过程中变化')
    rows.push(...d.diff)
  }
  if (rows.length !== total || new Set(rows.map((r) => r.f12)).size !== total) throw new Error(`全市场快照不完整（${rows.length}/${total}）`)
  return rows
}

async function dtPool(date) {
  const url = `https://push2ex.eastmoney.com/getTopicDTPool?${new URLSearchParams({ ut: POOL_TOKEN, dpt: 'wz.ztzt', Pageindex: '0', pagesize: '10000', sort: 'fund:asc', date: date.replaceAll('-', '') })}`
  return parseDtPool(await req(url, { tag: 'dtpool' }), date)
}

async function h00300(from, to) {
  const url = `https://www.csindex.com.cn/csindex-home/perf/index-perf?indexCode=H00300&startDate=${from.replaceAll('-', '')}&endDate=${to.replaceAll('-', '')}`
  return parseCsindex(await req(url, { referer: 'https://www.csindex.com.cn/', tag: 'csindex' }))
}

function beijingNow(now) {
  const bj = new Date(now.getTime() + 8 * 3600_000)
  return { today: bj.toISOString().slice(0, 10), minutes: bj.getUTCHours() * 60 + bj.getUTCMinutes() }
}

async function main() {
  const now = new Date()
  const { today, minutes } = beijingNow(now)
  const cal = await calendar()
  // 最近一个已收盘的交易日：日历最后一天是今天且未到 15:10 时，取前一个
  const lastBar = cal.at(-1)
  const closedDay = lastBar < today || minutes >= 15 * 60 + 10 ? lastBar : cal.at(-2)

  if (probe) {
    // 只确认接口可用：打印行数与快照日期，不计算跌停占比、不写文件（2026-12-01 之前的快照属于 L-047 留出期，不使用）
    const rows = await snapshotRows()
    const priced = rows.filter((r) => num(r.f2) > 0).length
    const withFields = rows.filter((r) => ['f12', 'f14', 'f2', 'f18', 'f6', 'f26', 'f124'].every((k) => k in r)).length
    let pool = '可用'
    try { await dtPool(closedDay) } catch (error) { pool = `取不到（${error.message}）` }
    const idx = await h00300(cal.at(-30), today)
    console.log(`探测：交易日历 ${cal.length} 天（最后 ${lastBar}，最近已收盘 ${closedDay}）；全市场快照 ${rows.length} 行，`
      + `字段齐全 ${withFields} 行，有收盘价 ${priced} 行，快照日期 ${snapshotDate(rows) ?? '无（盘中或不完整）'}；`
      + `东财跌停池${pool}；中证 H00300 近 30 个交易日 ${idx.size} 行。未计算、未写入。`)
    return
  }

  if (closedDay < SINCE) {
    console.log(`L-087：前推从 ${SINCE} 开始，最近已收盘交易日 ${closedDay}，不抓取、不写入`)
    return
  }

  const previous = readJson(OUT, null)
  const recorded = new Set([...(previous?.readings ?? []).map((r) => r[0]), ...(previous?.missing ?? [])])
  let snapshot = null
  let pool = null
  if (!recorded.has(closedDay)) {
    const taken = await takeSnapshot({
      closedDay,
      fetchEm: snapshotRows,
      // 东财两个 host 都取不到时才走到这里（CLARIFY-4）
      fallback: async (emError) => {
        console.log(`东财全市场快照取不到（${emError.message}），改用新浪全市场快照（CLARIFY-4）`)
        const r = await sinaSnapshot({
          date: closedDay, now, nextTradingDay: nextCnTradingDay(closedDay),
          listing: listingFromArchive(readRawArchive(LISTING_ARCHIVE)), fetchRows: () => sinaRows('sina-snapshot'), daily: dailyLast,
        })
        if (r.snapshot) {
          console.log(`新浪全市场快照 ${closedDay}：${r.snapshot.rows.length} 行；日期核对通过（沪深 300 日线、大盘股 ${r.anchorsMatched.join('、')}）；`
            + `不在 ${LISTING_ARCHIVE_DATE} 东财留档里、按之后上市排除的 ${r.unknownListing} 只`)
        }
        return r
      },
    })
    if (taken.note) console.log(taken.note)
    if (taken.snapshot) {
      snapshot = taken.snapshot
      try { pool = await dtPool(snapshot.date) } catch (error) { console.log(`东财跌停池（旁证）取不到：${error.message}`) }
    }
  }
  let closes = new Map()
  let closesUsed = false
  try {
    const from = new Date(Date.parse(`${SINCE}T00:00:00Z`) - 10 * 864e5).toISOString().slice(0, 10)
    closes = await h00300(from, today)
    closesUsed = true
  } catch (error) {
    console.log(`中证 H00300 取不到，本次只记跌停读数：${error.message}`)
  }

  const { record, newlyMissing } = buildRecord({ previous, calendar: cal, snapshot, dtPool: pool, closes, closedDay, generatedAt: now.toISOString() })
  const broken = frozenViolations(previous, record)
  if (broken.length) {
    console.error(`L-087 已冻结内容被改写：${broken.join('、')}，停止`)
    process.exit(2)
  }
  // 统一外壳（规则见 scripts/lib/dataset-specs/forward.mjs）：只在顶层加字段，冻结的读数 / 行原样
  writeDatasetFile(OUT, record)
  // 原始响应留档（证据，不参与计算）：只留当天读数实际用到的响应；出任何错都只发 warning
  try {
    const plan = limitdownArchivePlan({ previous, record, closedDay })
    if (plan.archive) {
      const snapshotTags = snapshot?.source === 'sina' ? ['sina-snapshot', 'sina-check'] : ['snapshot']
      const used = new Set(['calendar', ...(snapshot ? snapshotTags : []), ...(pool ? ['dtpool'] : []), ...(closesUsed ? ['csindex'] : [])])
      reportRawArchive('L-087', writeRawArchive({
        dir: RAW_DIR, ledger: 'L-087', date: closedDay, fetchedAt: now.toISOString(), responses: raw.pick((tag) => used.has(tag)), replace: plan.replace,
      }))
    }
  } catch (error) {
    console.warn(`::warning::L-087 原始响应留档出错（${error.message}），前推记录照常写入`)
  }
  // 第二读数：新浪按同一规则在同一批样本股里再数一遍跌停，只核对、不改任何读数；出错只发 warning、不改退出码（CLARIFY-3）
  // 主读数来自新浪时不拿新浪核对新浪，改用东财跌停池旁证对照；跌停池也取不到就只记 skipped（CLARIFY-4）
  const firstWrite = snapshot && record.readings.some((r) => r[0] === snapshot.date) && !(previous?.readings ?? []).some((r) => r[0] === snapshot.date)
  if (firstWrite && snapshot.source === 'sina') {
    try {
      const day = computeDay(snapshot.rows, snapshot.date, cal)
      const check = pool ? poolCheck(day, pool) : null
      mkdirSync(dirname(CROSSCHECK), { recursive: true })
      appendFileSync(CROSSCHECK, `${JSON.stringify({ date: snapshot.date, checkedAt: new Date().toISOString(), primary: 'sina', skipped: 'primary-is-sina', ...(check ? { secondary: 'eastmoney-dtpool', ...check } : {}) })}\n`)
      if (!check) console.log(`L-087 第二读数 ${snapshot.date}：主读数来自新浪，不拿新浪核对新浪；东财跌停池也没取到，只记 skipped`)
      else {
        const msg = `L-087 第二读数（主读数新浪，对照东财跌停池旁证）${snapshot.date}：自算 ${check.sina.down} / ${check.sina.eligible}，跌停池在样本内 ${check.dtpool.down}，差 ${check.diff}`
        if (check.alert) console.warn(`::warning::${msg}，超过核对阈值（只自算：${check.onlySina.join('、') || '无'}；只跌停池：${check.onlyPool.join('、') || '无'}）`)
        else console.log(msg)
      }
    } catch (error) {
      console.warn(`::warning::L-087 第二读数（跌停池对照）出错：${error.message}；记录照常`)
    }
  } else if (firstWrite) {
    try {
      const check = secondReading(computeDay(snapshot.rows, snapshot.date, cal), await sinaRows())
      mkdirSync(dirname(CROSSCHECK), { recursive: true })
      appendFileSync(CROSSCHECK, `${JSON.stringify({ date: snapshot.date, checkedAt: new Date().toISOString(), ...check })}\n`)
      const msg = `L-087 第二读数（新浪）${snapshot.date}：东财 ${check.em.down} / ${check.em.eligible}，新浪 ${check.sina.down}（覆盖样本 ${(check.coverage * 100).toFixed(1)}%），差 ${check.diff}`
      if (check.alert) console.warn(`::warning::${msg}，超过核对阈值（只东财：${check.onlyEm.join('、') || '无'}；只新浪：${check.onlySina.join('、') || '无'}）`)
      else console.log(msg)
    } catch (error) {
      console.warn(`::warning::L-087 第二读数（新浪）没取到：${error.message}；记录照常`)
    }
  }
  const l = record.latest
  const s = record.state
  console.log(`L-087：${record.readings.length} 个交易日读数，${record.missing.length} 个漏记日，${record.events.length} 个半仓窗口；`
    + (l ? `最新 ${l[0]} 跌停占比 ${(l[1] * 100).toFixed(2)}%（${l[2]}/${l[3]}）${l[4] ? '，触发' : ''}` : '尚无读数')
    + `；下一交易日仓位 ${s.exposureNext * 100}%${s.halfDaysLeft ? `，还剩 ${s.halfDaysLeft} 个交易日半仓` : ''}`)
  if (newlyMissing.length) {
    console.error(`L-087 漏记交易日：${newlyMissing.join('、')}（按未触发处理，不补录）`)
    process.exit(1)
  }
}

await main().catch((error) => { console.error(error.message); process.exit(1) })
