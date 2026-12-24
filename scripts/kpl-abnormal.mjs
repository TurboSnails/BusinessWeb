// 开盘啦「异动监管」页签数据：每个交易日收盘后运行（.github/workflows/kpl-tabs.yml），生成 public/data/kpl-abnormal.json。
// 内容：异常波动偏离值（3 日 / 10 日 / 30 日）、已触发与下一交易日可能触发的个股（按规则机械估算）、停牌与复牌 10 日内、
// 按龙虎榜规则判断今日应上榜名单并与实际龙虎榜对照、东财盘口异动当日回放。计算口径见 scripts/kpl-abnormal-lib.mjs。
// 来源：东财日 K（个股 + 基准指数，带日期）、新浪全市场行情（当日收盘快照，无日期，只在交易日 15:10 后当天使用）、
//       东财数据中心停复牌报表（带日期）、东财盘口异动（无日期，只在交易日收盘后当天采集）、本站龙虎榜数据（只读）。
// 存档：data-raw/kpl-abnormal/days/<日期>.json 每日全市场逐只涨跌幅（偏离值窗口用），保留最近约 45 个交易日；
//       缺存档（首次运行或漏跑）时先用本站当天的资金、日线快照拼出来，拼不出才用东财日 K 逐只补齐（约 5000 次请求、3～4 分钟）。
// 漏跑：排程拖过半夜、当天还没收盘时，自动补上一个交易日（2026-12-24 就是这样空了一天）。
// 用法：node scripts/kpl-abnormal.mjs
//       DATE=YYYY-MM-DD node scripts/kpl-abnormal.mjs  只用带日期的来源（日 K、停复牌报表）补出指定交易日，不采集无日期快照
import fs from 'node:fs'
import path from 'node:path'
import { toEastmoneySecid } from './lib/security-id.mjs'
import { calendarCovers, isTradingDay, prevTradingDay } from './market-mood-lib.mjs'
import {
  BOARDS, HISTORY_DAYS, actualFromLhbDay, actualFromLhbLatest, boardOfCode, buildAbnormal, buildSuspend, canReplaceOut, compareLhb, dayRecord, delistName,
  indexReturns, mergeHistory, parseChanges, parseKline, predictLhb, replaceRecord, sinaBar, summarizeRadar, tradingDaysBack,
  barsFromSnapshots, targetDay, REG_DAYS, REG_KEEP_DAYS, addDays, attachToday, mergeReg, parseCninfoReplies, parseSseReg, parseSzseDiscipline, parseSzseInquiry, parseSzseMeasures, regCounts,
} from './kpl-abnormal-lib.mjs'
import { EM_PUSH2EX_UT } from './lib/eastmoney.mjs'
import { writeDatasetFile } from './lib/dataset-specs.mjs'
import { fetchDailyKlineFromUrl } from './lib/em-kline.mjs'

const OUT = 'public/data/kpl-abnormal.json'
const RAW = 'data-raw/kpl-abnormal/days'
const REG_RAW = 'data-raw/kpl-abnormal/regulatory.json' // 监管问询存档（近 45 个自然日的条目）
const LHB_RAW = 'data-raw/kpl-lhb/days'
const LHB_OUT = 'public/data/kpl-lhb.json'
const KEEP_RAW = HISTORY_DAYS + 5
const SINA = 'https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/'
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'

const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch { return null } }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function getRaw(url, { kind = 'json', headers = {} } = {}) {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA, ...headers }, signal: AbortSignal.timeout(15000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      if (kind === 'text') return await res.text()
      return await res.json()
    } catch (e) {
      if (attempt >= 2) throw e
      await sleep(1500 * (attempt + 1))
    }
  }
}
/** 东财日 K 经统一入口（失败时腾讯备用；含成交额 / 换手率的请求腾讯补不了） */
async function get(url, opts = {}) {
  if (String(url).includes('/api/qt/stock/kline/get')) {
    return fetchDailyKlineFromUrl(url, { get: (u, o) => getRaw(u, { ...opts, headers: { ...opts.headers, ...(o?.headers ?? {}) } }) })
  }
  return getRaw(url, opts)
}

/* ---------- 目标日期与模式 ---------- */
const bjNow = () => { const bj = new Date(Date.now() + 8 * 3600_000); return { day: bj.toISOString().slice(0, 10), minutes: bj.getUTCHours() * 60 + bj.getUTCMinutes() } }
const { day: bjToday, minutes } = bjNow()
const envDate = process.env.DATE ?? ''
const envOk = /^\d{4}-\d{2}-\d{2}$/.test(envDate)
const target = envOk || !calendarCovers(bjToday) ? { date: envOk ? envDate : bjToday, catchUp: false } : targetDay({ today: bjToday, minutes, have: readJson(OUT)?.date })
const datedOnly = envOk || target.catchUp
const date = target.date
if (target.catchUp) console.log(`${bjToday} 还没收盘，补上一个交易日 ${date}`)
if (!calendarCovers(date)) { console.log(`${date} 所在年份不在休市表内（scripts/market-mood-lib.mjs），无法确定交易日，跳过`); process.exit(0) }
if (!isTradingDay(date)) { console.log(`${date} 非交易日，跳过`); process.exit(0) }
if (datedOnly && date > bjToday) { console.log(`${date} 晚于今天，跳过`); process.exit(0) }
if (!datedOnly && minutes < 15 * 60 + 10) { console.log(`${date} 未收盘（北京 ${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}），跳过`); process.exit(0) }
// 无日期快照（新浪全市场、盘口异动）只在交易日 15:10 后的当天采集
const live = !datedOnly
// 无日期快照取回后再核一次：仍是同一个北京日期的交易日且在 15:10 之后（防止跨过午夜把次日数据记成前一天）
const stillLive = () => { const n = bjNow(); return n.day === date && n.minutes >= 15 * 60 + 10 }

// 指数只要日期和收盘：列少了，东财连不上时才能改用腾讯（成交额、换手率腾讯日 K 没有）
const INDEX_FIELDS = 'f51,f53'
const klineUrl = (secid, lmt, fields2 = 'f51,f53,f54,f55,f56,f57,f61') => `https://push2his.eastmoney.com/api/qt/stock/kline/get?${new URLSearchParams({ secid, fields1: 'f1,f2,f3', fields2, klt: '101', fqt: '1', end: date.replaceAll('-', ''), lmt: String(lmt) })}`
const emHeaders = { referer: 'https://quote.eastmoney.com/' }

/* ---------- 基准指数 ---------- */
const days = tradingDaysBack(date, HISTORY_DAYS).reverse() // 从远到近，含当日
if (!calendarCovers(days[0])) { console.log(`${days[0]} 所在年份不在休市表内，偏离值窗口无法确定，跳过`); process.exit(0) }
const idxByDay = new Map(days.map((d) => [d, {}]))
for (const [id, b] of Object.entries(BOARDS)) {
  const m = indexReturns(await get(klineUrl(b.index.secid, HISTORY_DAYS + 5, INDEX_FIELDS), { headers: emHeaders }))
  if (!m.has(date)) { console.log(`${date} ${b.index.name} 日 K 尚无当日数据，跳过`); process.exit(0) }
  for (const d of days) idxByDay.get(d)[id] = m.get(d) ?? null
}

/* ---------- 逐日存档 ---------- */
const saved = new Map()
for (const d of days) { const r = readJson(path.join(RAW, `${d}.json`)); if (r?.date === d && r.s) saved.set(d, r) }
const savedToday = saved.get(date) ?? null
saved.delete(date)
// 30 日窗口 + 当日：最近 31 个交易日必须齐全，否则用日 K 逐只补齐
const need = days.slice(-32, -1)
const readText = (f) => { try { return fs.readFileSync(f, 'utf8') } catch { return null } }
const closesOf = (d) => readText(`data-raw/kpl-review/closes/${d}.csv`)
const snapshotBars = (d) => { const prevDate = prevTradingDay(d); return barsFromSnapshots({ date: d, closes: closesOf(d), prevDate, prevCloses: closesOf(prevDate), flow: readText(`data-raw/stock-flow/${d}.tsv`) }) }
const filled = new Map() // 用本站快照拼出来的那几天
for (const d of need.filter((x) => !saved.has(x))) {
  const b = snapshotBars(d)
  if (b) filled.set(d, { ...dayRecord(d, idxByDay.get(d), b), source: 'snapshot', backfilled: true })
}
const dayBars = datedOnly ? snapshotBars(date) : null
const sweep = (datedOnly && !dayBars) || need.some((d) => !saved.has(d) && !filled.has(d))
if (filled.size || dayBars) console.log(`用本站快照补：${[...filled.keys(), ...(dayBars ? [date] : [])].join('、')}`)

// 新浪全市场：总数 → 分页（每页 80）→ 再核总数，任何一页不足都放弃本次
async function sinaMarket() {
  const count = async () => Number(String(await get(`${SINA}Market_Center.getHQNodeStockCount?node=hs_a`, { kind: 'text', headers: { referer: 'https://finance.sina.com.cn/' } })).replace(/\D/g, ''))
  const total = await count()
  if (!(total > 4000 && total < 9000)) throw new Error(`新浪全市场总数异常：${total}`)
  const pages = Math.ceil(total / 80)
  const out = Array(pages)
  let cursor = 0
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (cursor < pages) {
      const p = cursor++
      const body = await get(`${SINA}Market_Center.getHQNodeData?${new URLSearchParams({ node: 'hs_a', sort: 'symbol', asc: '1', num: '80', page: String(p + 1) })}`, { headers: { referer: 'https://finance.sina.com.cn/' } })
      const want = Math.min(80, total - p * 80)
      if (!Array.isArray(body) || body.length !== want) throw new Error(`新浪第 ${p + 1} 页不足`)
      out[p] = body
    }
  }))
  const rows = out.flat()
  if ((await count()) !== total || new Set(rows.map((r) => r.symbol)).size !== total) throw new Error('新浪全市场总数变化或证券重复')
  return rows
}

/** 证券代码清单（只用代码，不用行情）：新浪全市场 */
async function codeList() {
  const rows = await sinaMarket()
  return rows.map((r) => ({ code: String(r.code ?? r.symbol?.slice(2)), name: String(r.name ?? '').trim() })).filter((r) => boardOfCode(r.code))
}

let bars = []
let todayMiss = []
const records = new Map([...saved, ...filled])
if (sweep) {
  const list = await codeList()
  console.log(`逐只补日 K：${list.length} 只${datedOnly ? '（DATE 模式）' : '（存档不全）'}`)
  const perDay = new Map(days.map((d) => [d, {}]))
  const failed = new Set()
  const one = async (it) => {
    let k
    try { k = parseKline(await get(klineUrl(toEastmoneySecid({ market: 'cn', code: it.code }), HISTORY_DAYS + 1), { headers: emHeaders }), HISTORY_DAYS + 1) } catch { k = null }
    if (!k) { failed.add(it.code); return }
    failed.delete(it.code)
    const name = k.name || it.name
    if (delistName(name)) return
    for (const bar of k.bars) if (perDay.has(bar.date)) perDay.get(bar.date)[it.code] = bar.ret
    const t = k.bars.at(-1)
    if (t?.date === date) bars.push({ code: it.code, name, board: boardOfCode(it.code), close: t.close, prev: t.prev, high: t.high, low: t.low, volume: t.volume, amount: t.amount, turnover: t.turnover, ret: t.ret })
  }
  let cursor = 0
  await Promise.all(Array.from({ length: 8 }, async () => { while (cursor < list.length) await one(list[cursor++]) }))
  // 失败的逐只再试一轮
  for (const it of list.filter((x) => failed.has(x.code))) { await sleep(300); await one(it) }
  if (failed.size > list.length * 0.005) { console.log(`日 K 失败过多（${failed.size}/${list.length}），不写存档也不发布`); process.exit(0) }
  if (bars.length < 4000) { console.log(`${date} 日 K 当日行情只有 ${bars.length} 只，数据未就绪，跳过`); process.exit(0) }
  // 获取失败的代码明确记在存档里（miss）：缺数据不是停牌，计算时偏离值为空，不桥接
  const miss = [...failed].sort()
  todayMiss = miss
  for (const d of days.slice(0, -1)) {
    const rec = { date: d, idx: idxByDay.get(d), s: perDay.get(d), backfilled: true, ...(miss.length ? { miss } : {}) }
    if (replaceRecord(records.get(d), rec)) records.set(d, rec) // 已有存档同等或更完整时保留已有的
  }
} else if (dayBars) {
  bars = dayBars
} else {
  bars = (await sinaMarket()).map(sinaBar).filter(Boolean).filter((b) => !delistName(b.name))
  if (!stillLive()) { console.log(`新浪快照取回时已不在 ${date} 收盘后的当天，放弃（无日期快照不能记到别的日期）`); process.exit(0) }
  if (bars.length < 4000) throw new Error(`新浪当日有成交的沪深 A 股只有 ${bars.length} 只`)
}
const todayRec = { ...dayRecord(date, idxByDay.get(date), bars), source: sweep ? 'kline' : dayBars ? 'snapshot' : 'sina', ...(todayMiss.length ? { miss: todayMiss } : {}) }
records.set(date, todayRec)
// 同一天已有更完整的存档或输出时不覆盖（例如重跑时日 K 失败比上次多）
const prev = readJson(OUT)
if (!replaceRecord(savedToday, todayRec, true) || !canReplaceOut(prev, date, todayMiss.length)) {
  console.log(`${date} 已有${prev?.date > date ? '更新日期' : '同等或更完整'}的输出（${prev?.date ?? '无'}），本次不覆盖`)
  process.exit(0)
}
// 没有存档的交易日记为 unknown（全部缺数据），不能被跳过而让窗口桥接
const history = days.map((d) => ({ ...(records.get(d) ?? { date: d, s: {}, unknown: true }), idx: idxByDay.get(d) }))

/* ---------- 实际龙虎榜（只读） ---------- */
const actualByDate = new Map()
if (fs.existsSync(LHB_RAW)) {
  for (const f of fs.readdirSync(LHB_RAW)) {
    const d = f.slice(0, 10)
    if (!/^\d{4}-\d{2}-\d{2}\.json$/.test(f) || !idxByDay.has(d)) continue
    const day = readJson(path.join(LHB_RAW, f))
    if (day?.date === d && Array.isArray(day.entries)) actualByDate.set(d, actualFromLhbDay(day))
  }
}
let todayActual = actualByDate.get(date) ?? null
const lhbOut = readJson(LHB_OUT)
if (!todayActual && lhbOut?.asOf === date && lhbOut.latest?.date === date) todayActual = actualFromLhbLatest(lhbOut.latest)
if (todayActual) actualByDate.set(date, todayActual)
else actualByDate.delete(date)

const res = buildAbnormal({ date, history, bars, actualByDate, todayActual })
const names = new Map(bars.map((b) => [b.code, b.name]))
const idxToday = idxByDay.get(date)
// 快照里没有换手率：换手率前五这一条算不了，实际榜里也不拿来比
const noTurnover = bars.every((b) => b.turnover === null)
const lhb = compareLhb(predictLhb(bars, idxToday, res.d3Hits), todayActual, names, noTurnover ? ['turn'] : [])

/* ---------- 停牌 / 复牌（东财数据中心，带日期） ---------- */
let suspend = null
try {
  const since = tradingDaysBack(date, 30).at(-1)
  const rows = []
  for (let page = 1; page <= 20; page++) {
    const q = new URLSearchParams({ reportName: 'RPT_CUSTOM_SUSPEND_DATA_INTERFACE', columns: 'ALL', pageSize: '500', pageNumber: String(page), sortColumns: 'SUSPEND_START_DATE', sortTypes: '-1', source: 'WEB', client: 'WEB', filter: `(MARKET="全部")(DATETIME='${since}')` })
    const body = await get(`https://datacenter-web.eastmoney.com/api/data/v1/get?${q}`, { headers: { referer: 'https://data.eastmoney.com/tfpxx/' } })
    if (!body?.success || !Array.isArray(body?.result?.data)) throw new Error(body?.message ?? '无结果')
    rows.push(...body.result.data)
    if (page >= body.result.pages) { if (rows.length !== body.result.count) throw new Error(`停复牌行数不完整（${rows.length}/${body.result.count}）`); break }
  }
  suspend = buildSuspend(rows, date)
  // 复牌后的累计涨跌幅（复牌首日起，按存档逐日收益复利）
  for (const r of suspend.resumed) {
    let p = 1, n = 0
    let gap = false
    for (const h of history) {
      if (h.date < r.resume) continue
      if (h.unknown || h.miss?.includes(r.code)) { gap = true; break } // 中间缺数据：不桥接
      if (r.code in h.s && h.s[r.code] !== null) { p *= 1 + h.s[r.code] / 100; n++ }
    }
    r.since = n && !gap ? Math.round((p - 1) * 10000) / 100 : null
    r.dev3 = res.devOf.get(r.code) ?? null
  }
} catch (e) {
  // 失败时保留同一天已有的停复牌区块，不让重跑把完整的区块抹掉
  if (prev?.date === date && prev.suspend) { suspend = prev.suspend; console.log(`停复牌获取失败（保留已有）：${e.message}`) } else console.log(`停复牌获取失败：${e.message}`)
}

/* ---------- 盘口异动（无日期快照，只在收盘后当天采集） ---------- */
let radar = prev?.radar?.date === date ? prev.radar : null
if (live) {
  try {
    const types = [4, 8, 16, 32, 64, 128, 8193, 8194, 8201, 8202, 8203, 8204, 8207, 8208, 8209, 8210, 8211, 8212, 8213, 8214, 8215, 8216]
    // 接口的 type 参数写成逗号列表时只认第一个类型（实测 "4,8,…" 只回 4 类的 125 条），所以逐个类型取，再合并
    const events = []
    for (const type of types) {
      const body = await get(`https://push2ex.eastmoney.com/getAllStockChanges?${new URLSearchParams({ type: String(type), ut: EM_PUSH2EX_UT, pageindex: '0', pagesize: '50000', dpt: 'wzchanges' })}`, { headers: emHeaders })
      const part = parseChanges(body)
      if (part.some((e) => e.type !== type)) throw new Error(`盘口异动 ${type} 类返回了其他类型`)
      events.push(...part)
    }
    events.sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0))
    // 当日校验：收盘后应有 14:5x 之后的事件，且封涨停板事件里能找到今日收在涨停的股票
    const lastTime = events.reduce((m, e) => (e.time > m ? e.time : m), '')
    if (events.length < 1000 || lastTime < '14:50:00') throw new Error(`盘口异动不像完整的当日数据（${events.length} 条，最后 ${lastTime}）`)
    if (!stillLive()) throw new Error(`取回时已不在 ${date} 收盘后的当天`)
    radar = { date, ...summarizeRadar(events) }
  } catch (e) { console.log(`盘口异动获取失败（保留已有）：${e.message}`) }
}

/* ---------- 监管问询（问询函 / 关注函 / 监管函 / 纪律处分，近 30 个自然日；带日期的公开披露） ---------- */
// 三个来源并行、各自独立：任何一个失败只把它标为未取到，已存档的条目照常保留（data-raw/kpl-abnormal/regulatory.json，保留 45 天）。
// 全部失败且没有存档时这一块为 null（regulatoryNote 写原因）；同一天已有输出时保留已有的这一块。
const regFrom = addDays(date, -REG_DAYS)
const regOld = readJson(REG_RAW)
const regHist = Array.isArray(regOld?.items) ? regOld.items : []
async function regGet(url, init = {}, tries = 2) {
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await fetch(url, { ...init, headers: { 'user-agent': UA, ...(init.headers ?? {}) }, signal: AbortSignal.timeout(10000) })
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      return await r.json()
    } catch (e) {
      if (attempt + 1 >= tries) throw e
      await sleep(1000)
    }
  }
}
async function regSse() {
  const out = []
  for (const channelId of ['10743,10744,10012', '10007,10008,10009,10010']) {
    const rows = []
    let total = null
    for (let p = 1; p <= 5; p++) {
      const q = new URLSearchParams({ siteId: '28', sqlId: 'BS_KCB_GGLL_NEW', channelId, order: 'createTime|desc,stockcode|asc', isPagination: 'true', 'pageHelp.pageSize': '100', 'pageHelp.pageNo': String(p), createTime: `${regFrom} 00:00:00`, createTimeEnd: `${date} 23:59:59` })
      const b = await regGet(`https://query.sse.com.cn/commonSoaQuery.do?${q}`, { headers: { referer: 'https://www.sse.com.cn/' } })
      if (!Array.isArray(b?.result)) throw new Error('上交所返回结构异常')
      rows.push(...b.result)
      total = Number(b.pageHelp?.total)
      if (p >= Number(b.pageHelp?.pageCount ?? 0) || !b.result.length) break
    }
    if (Number.isFinite(total) && rows.length < total) throw new Error(`上交所行数不完整（${rows.length}/${total}）`)
    out.push(...parseSseReg(rows))
  }
  return out
}
async function regSzse() {
  // www.szse.cn 在境外常被 TLS 重置：每页只试一次，失败即整体放弃（已有存档保留）
  const pull = async (qs) => {
    const rows = []
    for (let p = 1; p <= 10; p++) {
      const b = await regGet(`https://www.szse.cn/api/report/ShowReport/data?SHOWTYPE=JSON&${qs}&PAGENO=${p}`, { headers: { referer: 'https://www.szse.cn/' } }, 1)
      if (!Array.isArray(b)) throw new Error('深交所返回结构异常')
      const tab = b.find((t) => Array.isArray(t?.data) && t.data.length) ?? b[0]
      rows.push(...(tab?.data ?? []))
      if (p >= Number(tab?.metadata?.pagecount ?? 0)) break
    }
    return rows
  }
  const out = []
  out.push(...parseSzseInquiry(await pull(`CATALOGID=main_wxhj&TABKEY=tab2&txtStart=${regFrom}&txtEnd=${date}`)))
  out.push(...parseSzseInquiry(await pull(`CATALOGID=main_wxhj&TABKEY=tab3&txtStart=${regFrom}&txtEnd=${date}`)))
  for (const y of new Set([regFrom.slice(0, 4), date.slice(0, 4)])) out.push(...parseSzseMeasures(await pull(`CATALOGID=1800_jgxxgk&TABKEY=tab1&txtDate=${y}`)))
  out.push(...parseSzseDiscipline(await pull(`CATALOGID=1759_cxda&TABKEY=tab1&txtStartDate=${regFrom}&txtEndDate=${date}`)))
  return out
}
async function regCninfo() {
  const anns = []
  for (const key of ['问询函', '关注函']) {
    let total = null, got = 0
    for (let p = 1; p <= 15; p++) {
      // pageSize 最大 30（更大时 pageNum 失效）
      const body = new URLSearchParams({ pageNum: String(p), pageSize: '30', column: 'szse', tabName: 'fulltext', plate: 'sz;sh', stock: '', searchkey: key, secid: '', category: '', trade: '', seDate: `${regFrom}~${date}`, sortName: '', sortType: '', isHLtitle: 'true' })
      const b = await regGet('https://www.cninfo.com.cn/new/hisAnnouncement/query', { method: 'POST', body, headers: { 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8', 'x-requested-with': 'XMLHttpRequest', referer: 'https://www.cninfo.com.cn/new/commonUrl/pageOfSearch?url=disclosure/list/search' } })
      const list = Array.isArray(b?.announcements) ? b.announcements : []
      total = Number(b?.totalAnnouncement)
      anns.push(...list)
      got += list.length
      if (!b?.hasMore || !list.length) break
      await sleep(300)
    }
    if (Number.isFinite(total) && got < total) throw new Error(`巨潮「${key}」只取到 ${got}/${total} 条`)
  }
  return parseCninfoReplies(anns)
}
const REG_SOURCES = [
  { id: 'sse', label: '上交所 监管问询 / 监管措施 / 纪律处分', url: 'https://www.sse.com.cn/disclosure/credibility/supervision/inquiries/', run: regSse },
  { id: 'szse', label: '深交所 问询函件 / 监管措施 / 纪律处分', url: 'https://www.szse.cn/disclosure/supervision/inquire/index.html', run: regSzse },
  { id: 'cninfo', label: '巨潮资讯 问询函 / 关注函回复公告', url: 'https://www.cninfo.com.cn/new/commonUrl/pageOfSearch?url=disclosure/list/search', run: regCninfo },
]
const regT0 = Date.now()
const regRes = await Promise.allSettled(REG_SOURCES.map((s) => s.run()))
const regFresh = []
const regStatus = REG_SOURCES.map((s, i) => {
  const r = regRes[i]
  if (r.status === 'fulfilled') { regFresh.push(...r.value); return { id: s.id, label: s.label, url: s.url, ok: true, n: r.value.filter((x) => x.date >= regFrom && x.date <= date).length } }
  console.log(`监管问询 ${s.id} 获取失败：${r.reason?.message ?? r.reason}`)
  return { id: s.id, label: s.label, url: s.url, ok: false, n: null, error: String(r.reason?.message ?? r.reason).slice(0, 120) }
})
console.log(`监管问询：${regFresh.length} 条，用时 ${Math.round((Date.now() - regT0) / 1000)} 秒`)
let regulatory = null
let regulatoryNote = null
const regAnyOk = regStatus.some((s) => s.ok)
if (!regAnyOk && prev?.date === date && prev.regulatory) {
  regulatory = prev.regulatory
  regulatoryNote = prev.regulatoryNote ?? null
  console.log('监管问询全部失败，保留同一天已有的区块')
} else if (!regAnyOk && !regHist.length) {
  regulatoryNote = `本次三个来源都没有取到（${regStatus.map((s) => s.error).join('；')}），也没有此前存档`
} else {
  const items = mergeReg(regHist, regFresh, regFrom, date)
  const pctOf = new Map(bars.filter((b) => b.close > 0 && b.prev > 0).map((b) => [b.code, (b.close / b.prev - 1) * 100]))
  regulatory = { from: regFrom, to: date, partial: !regStatus.every((s) => s.ok), sources: regStatus, counts: regCounts(items, date), items: attachToday(items, pctOf, res.devOf) }
  if (regulatory.partial) regulatoryNote = `${regStatus.filter((s) => !s.ok).map((s) => s.label).join('、')} 本次未取到，列表沿用此前存档中该来源的条目`
}

/* ---------- 输出 ---------- */
const trimNear = (rows, dir) => rows.filter((r) => (dir > 0 ? r.up3 : r.down3)).sort((a, b) => (dir > 0 ? a.up3.need - b.up3.need : b.down3.need - a.down3.need)).slice(0, 80)
const nearUp = trimNear(res.near, 1), nearDown = trimNear(res.near, -1)
const summary = {
  universe: bars.filter((b) => b.ret !== null).length,
  d3up: res.triggered.filter((r) => r.trig.includes('d3up')).length,
  d3down: res.triggered.filter((r) => r.trig.includes('d3down')).length,
  severe: res.triggered.filter((r) => r.trig.some((t) => /^d(10|30)|same3/.test(t))).length,
  nearUp: res.near.filter((r) => r.up3).length,
  nearDown: res.near.filter((r) => r.down3).length,
  suspended: suspend ? suspend.today.length : null,
  resumed: suspend ? suspend.resumed.length : null,
  lhbPredicted: lhb.rows.length,
  lhbHit: lhb.stats?.hit ?? null,
  radarTotal: radar?.total ?? null,
  regulatory: regulatory ? regulatory.items.length : null,
}
const out = {
  version: 1, generatedAt: new Date().toISOString(), date,
  note: '按沪深交易所公开规则机械计算的盘后统计，不是预测，也不是买卖建议。「下一交易日再涨 / 跌多少会触发」假设基准指数当天持平。',
  indices: Object.entries(BOARDS).map(([id, b]) => ({ board: id, code: b.index.code, name: b.index.name, pct: idxToday[id] === null ? null : Math.round(idxToday[id] * 100) / 100 })),
  summary,
  triggered: res.triggered,
  nearUp, nearDown,
  severeWatch: res.severeWatch.slice(0, 80),
  lhb: { available: lhb.available, rows: lhb.rows, missed: lhb.missed, stats: lhb.stats, backtest: res.backtest, ...(noTurnover ? { noTurnover: true } : {}) },
  suspend,
  radar,
  regulatory,
  regulatoryNote,
  history: mergeHistory(prev?.history ?? [], { date, d3up: summary.d3up, d3down: summary.d3down, severe: summary.severe, nearUp: summary.nearUp, nearDown: summary.nearDown, suspended: summary.suspended, resumed: summary.resumed, lhbPredicted: summary.lhbPredicted, lhbHit: summary.lhbHit, radarTotal: summary.radarTotal, ...(sweep ? { kline: true } : {}) }),
  archive: { from: history.find((h) => !h.unknown)?.date ?? null, to: date, days: history.filter((h) => !h.unknown).length, backfilled: history.filter((h) => h.backfilled).length, missing: todayMiss.length, gapDays: history.filter((h) => h.unknown || h.miss?.length).length },
  sources: [
    { id: 'kline', label: '东方财富日 K（个股前复权收盘价、基准指数）', url: 'https://quote.eastmoney.com/' },
    ...(sweep || dayBars ? [] : [{ id: 'sina', label: '新浪 A 股全市场行情（当日收盘）', url: 'https://finance.sina.com.cn/' }]),
    { id: 'suspend', label: '东方财富数据中心 · 停复牌信息', url: 'https://data.eastmoney.com/tfpxx/' },
    { id: 'changes', label: '东方财富 · 盘口异动', url: 'https://quote.eastmoney.com/changes/' },
    { id: 'lhb', label: '本站龙虎榜（东方财富数据中心每日上榜明细）', url: 'https://data.eastmoney.com/stock/lhb.html' },
    ...REG_SOURCES.map((s) => ({ id: `reg-${s.id}`, label: s.label, url: s.url })),
  ],
}
fs.mkdirSync(RAW, { recursive: true })
for (const [d, r] of records) if (d === date || r !== saved.get(d)) fs.writeFileSync(path.join(RAW, `${d}.json`), JSON.stringify(r))
for (const f of fs.readdirSync(RAW).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().slice(0, -KEEP_RAW)) fs.rmSync(path.join(RAW, f), { force: true })
// 监管问询存档：本次取到的条目并入，保留最近 45 个自然日（以北京今天为准，DATE 补算旧日期时不会删掉更新的条目）
if (regFresh.length) {
  const keepFrom = addDays(bjToday, -REG_KEEP_DAYS)
  const regItems = mergeReg(regHist, regFresh, keepFrom, bjToday).map(({ pct: _p, dev3: _d, ...x }) => x)
  fs.writeFileSync(REG_RAW, JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), from: keepFrom, to: bjToday, items: regItems }))
}
writeDatasetFile(OUT, out) // 统一外壳（scripts/lib/dataset-specs-cn-tabs.mjs）
console.log(JSON.stringify({ date, mode: todayRec.source, ...summary, lhb: lhb.stats, backtest: res.backtest }))
