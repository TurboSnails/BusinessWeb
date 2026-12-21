// 开盘啦「人气排行」页签数据：每个交易日盘后运行（.github/workflows/kpl-tabs.yml），生成 public/data/kpl-rank.json。
// 四个部分各自带日期、各自更新，某部分这次取不到就保留上次的结果：
//   1. 人气榜（东财股吧人气，快照）          只在交易日 15:10 之后、同一北京日期内取
//   2. 个股区间排行（新浪成交额和每日收盘存档）  同上，要求区间连续
//   3. 板块区间行情来自新浪同口径板块存档，主力净额来自同一存档（新浪个股主力净流入按成员合计）
//   4. 机构多日榜（读 data-raw/kpl-lhb/days，scripts/kpl-lhb.mjs 落盘的龙虎榜明细，不重复抓取）
// 原始数据：data-raw/kpl-rank/popularity/<日期>.json（当日人气前 100 与飙升榜快照，自存历史）。
// 用法：node scripts/kpl-rank.mjs
import fs from 'node:fs'
import path from 'node:path'
import { loadSinaMarket, loadTencentQuotes } from './lib/cn-spot-quotes.mjs'
import { parseCloses, snapshotComplete } from './kpl-review-lib.mjs'
import {
  INST_WINDOWS, NET_WINDOWS, STOCK_WINDOWS, buildPopularity, instWindow, parseCurrentList,
  parseHisList, parseSurgeList, sinaBoardRange, snapshotAllowed, snapshotStillValid, stockRangeFromCloses, stockrankData, tradingDaysBack,
} from './kpl-rank-lib.mjs'
import { writeDatasetFile } from './lib/dataset-specs.mjs'
import { readFlow, stockNetWindow } from './lib/stock-flow.mjs'

const OUT = 'public/data/kpl-rank.json'
const RAW = 'data-raw/kpl-rank/popularity'
const LHB_RAW = 'data-raw/kpl-lhb/days'
const KEEP_RAW = 120
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'
const RANK_API = 'https://emappdata.eastmoney.com/stockrank'
const RANK_BODY = { appId: 'appId01', globalId: '786e4c21-70dc-435a-93bb-38', marketType: '' } // 东财人气榜网页使用的固定参数

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function req(url, init = {}, tries = 3) {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, { ...init, headers: { 'user-agent': UA, referer: 'https://quote.eastmoney.com/', ...(init.headers ?? {}) }, signal: AbortSignal.timeout(20000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      if (init.kind === 'text') return await res.text()
      if (init.kind === 'gbk') return new TextDecoder('gb18030').decode(await res.arrayBuffer())
      return await res.json()
    } catch (e) {
      if (attempt >= tries - 1) throw e
      await sleep(1500 * (attempt + 1))
    }
  }
}
const rank = (ep, extra) => req(`${RANK_API}/${ep}`, { method: 'POST', headers: { 'content-type': 'application/json', referer: 'https://guba.eastmoney.com/rank/' }, body: JSON.stringify({ ...RANK_BODY, ...extra }) })
/** 简单并发池 */
async function pool(items, n, fn) {
  const out = new Array(items.length)
  let i = 0
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k], k) }
  }))
  return out
}
const nowBj = () => { const d = new Date(Date.now() + 8 * 3600_000); return { today: d.toISOString().slice(0, 10), minutes: d.getUTCHours() * 60 + d.getUTCMinutes() } }
const { today, minutes } = nowBj()
/** 不带日期的快照取完后立刻复核：仍是同一北京日期、仍在盘后时段，否则（跨过午夜等）整段作废，不能贴上 today 的日期 */
const assertSnapshotWindow = (label) => {
  const t = nowBj()
  if (!snapshotStillValid(today, t)) throw new Error(`${label} 取完时已是 ${t.today} ${t.minutes} 分，不在 ${today} 盘后快照时段`)
}
const snapOk = snapshotAllowed(today, minutes)
const takenAt = `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`

const prev = (() => { try { const j = JSON.parse(fs.readFileSync(OUT, 'utf8')); return j?.version === 1 ? j : null } catch { return null } })()
const next = { popularity: prev?.popularity ?? null, stockRange: prev?.stockRange ?? null, boards: prev?.boards ?? null, inst: prev?.inst ?? null }
const changed = []
let rawPopularity = null

/* ---------- 1. 人气榜 ---------- */
if (snapOk) {
  try {
    const top = parseCurrentList(stockrankData(await rank('getAllCurrentList', { pageNo: 1, pageSize: 100 }), '人气榜'))
    const surge = parseSurgeList(stockrankData(await rank('getAllHisRcList', { pageNo: 1, pageSize: 100 }), '飙升榜'))
    const codes = [...new Set([...top, ...surge].map((r) => r.code))]
    const scOf = new Map([...top, ...surge].map((r) => [r.code, `${r.secid.startsWith('1.') ? 'SH' : 'SZ'}${r.code}`]))
    const hist = new Map()
    await pool(codes, 6, async (code) => {
      try { hist.set(code, parseHisList(stockrankData(await rank('getHisList', { srcSecurityCode: scOf.get(code) }), '人气历史'))) } catch { /* 缺历史的个股排名变化留空 */ }
    })
    if (hist.size < codes.length * 0.8) throw new Error(`人气历史缺失过多：${hist.size}/${codes.length}`)
    let quotes = new Map()
    try { quotes = await loadTencentQuotes(codes, today, req) }
    catch (e) { console.log(`腾讯人气股行情暂不可用：${e.message}`) }
    assertSnapshotWindow('人气榜')
    next.popularity = buildPopularity({ date: today, takenAt, top, surge, hist, quotes })
    rawPopularity = { date: today, takenAt, top: top.map((r) => [r.code, r.rank]), surge: surge.map((r) => [r.code, r.rank, r.rise]) }
    changed.push('popularity')
  } catch (e) { console.log(`人气榜跳过：${e.message}`) }
} else console.log(`${today} ${takenAt} 不在盘后快照时段，人气榜与个股区间排行保留上次`)

/** 个股多日主力净额：读 data-raw/stock-flow 每日存档（kpl-plates 写入），窗口内每天都有存档才出榜，否则该窗口为空 */
function stockNets(date) {
  return NET_WINDOWS.map(({ days }) => {
    const flows = tradingDaysBack(date, days).map(d => readFlow(d))
    return flows.every(Boolean) ? { days, ...stockNetWindow(flows) } : { days, inflow: [], outflow: [] }
  })
}

/* ---------- 2. 个股区间排行 ---------- */
if (snapOk) {
  try {
    const closes = 'data-raw/kpl-review/closes'
    const read = f => JSON.parse(fs.readFileSync(f, 'utf8'))
    const complete = read('data-raw/kpl-review/backfill.json').complete
    const days = new Map()
    for (const d of tradingDaysBack(today, 1 + Math.max(...STOCK_WINDOWS.map(w => w.days)))) {
      try {
        const snapshot = parseCloses(fs.readFileSync(`${closes}/${d}.csv`, 'utf8'))
        if (snapshot.meta.date === d && snapshotComplete(snapshot.meta, complete) && snapshot.rows.size >= 3500) days.set(d, snapshot.rows)
      } catch (e) { if (e.code !== 'ENOENT') throw e }
    }
    const market = await loadSinaMarket(req)
    const benchmark = market.filter(r => Number(r.amount) > 0).sort((a, b) => Number(b.amount) - Number(a.amount)).slice(0, 100)
    if (benchmark.filter(r => days.get(today)?.get(r.code)?.c === Number(r.trade)).length < 95) throw new Error('新浪行情与当日收盘存档未能核对')
    const windows = STOCK_WINDOWS.map(w => ({
      days: w.days, ...stockRangeFromCloses(market, tradingDaysBack(today, w.days + 1).map(d => days.get(d))),
    }))
    if (!windows.some(w => w.gain.length && w.loss.length)) throw new Error('区间排行缺连续交易日数据')
    assertSnapshotWindow('个股区间排行')
    next.stockRange = { date: today, windows, nets: stockNets(today) }
    changed.push('stockRange')
  } catch (e) { console.log(`个股区间排行跳过：${e.message}`) }
}

/* ---------- 3. 板块区间排行 ---------- */
// 新浪与东财板块代码不同，旧榜保留观测日。新浪板块排行另需同口径的连续存档。

/* ---------- 3. 新浪板块行情与连续交易日区间 ---------- */
try {
  const plates = JSON.parse(fs.readFileSync('public/data/kpl-plates.json', 'utf8'))
  if (plates.asOf === today && plates.source?.some(s => s.id === 'sina-boards')) {
    const days = new Map()
    for (const d of tradingDaysBack(today, 20).slice(0, -1)) {
      try {
        const data = JSON.parse(fs.readFileSync(`data-raw/kpl-plates/days/${d}.json`, 'utf8'))
        if (data.date === d && data.source === 'sina') days.set(d, data)
      } catch (e) { if (e.code !== 'ENOENT') throw e }
    }
    next.boards = { date: today, source: 'sina' }
    for (const k of ['industry', 'concept', 'region']) next.boards[k] = sinaBoardRange(plates[k] ?? [], k, days, today)
    if (JSON.stringify(prev?.boards) !== JSON.stringify(next.boards)) changed.push('boards')
  }
} catch (e) { console.log(`新浪板块区间排行跳过：${e.message}`) }

/* ---------- 4. 机构多日榜（读本地龙虎榜明细） ---------- */
try {
  const files = fs.existsSync(LHB_RAW) ? fs.readdirSync(LHB_RAW).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort() : []
  const days = new Map(files.map((f) => [f.slice(0, 10), JSON.parse(fs.readFileSync(path.join(LHB_RAW, f), 'utf8'))]).filter(([d, v]) => v?.date === d && Array.isArray(v.entries)))
  const asOf = [...days.keys()].at(-1)
  if (asOf) {
    const out = { date: asOf, windows: INST_WINDOWS.map((n) => instWindow(days, asOf, n)) }
    if (JSON.stringify(out) !== JSON.stringify(next.inst)) { next.inst = out; changed.push('inst') }
  }
} catch (e) { console.log(`机构多日榜跳过：${e.message}`) }

if (!changed.length) { console.log('没有新的数据，不写文件'); process.exit(0) }

const dates = [next.popularity?.date, next.stockRange?.date, next.boards?.date, next.inst?.date].filter(Boolean).sort()
const out = {
  version: 1, generatedAt: new Date().toISOString(), asOf: dates.at(-1),
  note: '盘后统计，不是买卖建议。人气来自东方财富股吧。个股区间涨幅按每日收盘相对可比昨收的变动连乘，缺交易日或停牌的证券不参加该区间排名。新浪板块涨幅由成分股等权涨幅计算，区间需要连续同口径行情。主力净额为新浪个股主力净流入（按成交单规模估算），个股按日累加，板块按成分股合计后按日累加。',
  ...next,
  unavailable: {
    ...(next.stockRange?.nets?.some(w => w.inflow.length) ? {} : { nets: '个股多日主力资金排行暂不可用。' }),
    ...(next.boards ? {} : { boards: '板块多日排行暂不可用，已有榜单保留原观测日期。' }),
  },
  sources: [
    { id: 'popularity', label: '东方财富股吧 · 人气榜 / 飙升榜 / 个股人气排名历史', url: 'https://guba.eastmoney.com/rank/' },
    { id: 'tencent-spot', label: '腾讯行情 · 人气股票当日收盘价与涨跌幅', url: 'https://qt.gtimg.cn/' },
    { id: 'sina-range', label: '新浪收盘行情与本站每日收盘存档', url: 'https://finance.sina.com.cn/' },
    ...(next.boards?.source === 'sina'
      ? [{ id: 'sina-boards', label: '新浪板块当日行情及同口径存档', url: 'https://finance.sina.com.cn/' }]
      : next.boards ? [{ id: 'fflow-archive', label: '东方财富 · 板块资金流历史榜单', url: 'https://data.eastmoney.com/bkzj/hy.html' }] : []),
    ...(next.stockRange?.nets?.some(w => w.inflow.length) || next.boards?.source === 'sina'
      ? [{ id: 'sina-stock-flow', label: '新浪财经 · 个股资金流向（主力净流入，本站每日存档累加）', url: 'https://vip.stock.finance.sina.com.cn/moneyflow/#!ssggzj' }] : []),
    { id: 'lhb', label: '东方财富数据中心 · 龙虎榜买入 / 卖出前五席位（本站已落盘的近 20 个交易日）', url: 'https://data.eastmoney.com/stock/lhb.html' },
  ],
}
if (rawPopularity) {
  fs.mkdirSync(RAW, { recursive: true })
  fs.writeFileSync(path.join(RAW, `${rawPopularity.date}.json`), JSON.stringify(rawPopularity))
  const raws = fs.readdirSync(RAW).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort()
  for (const f of raws.slice(0, -KEEP_RAW)) fs.rmSync(path.join(RAW, f), { force: true })
}
fs.mkdirSync(path.dirname(OUT), { recursive: true })
writeDatasetFile(OUT, out) // 统一外壳（scripts/lib/dataset-specs-cn-tabs.mjs）
console.log(JSON.stringify({ changed, popularity: next.popularity?.date ?? null, stockRange: next.stockRange?.date ?? null, boards: next.boards?.date ?? null, inst: next.inst?.date ?? null }))
