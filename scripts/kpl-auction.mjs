// 开盘啦 · 竞价尾盘页数据：每个交易日收盘后运行（.github/workflows/kpl-tabs.yml），生成 public/data/kpl-auction.json。
// 来源（均为公开行情）：
// - 东财分时 push2his trends2（ndays=5，分钟线带日期）：09:30 那根 = 开盘集合竞价撮合，15:00 那根 = 收盘集合竞价撮合（口径见 kpl-auction-lib.mjs 顶部）；
//   两市合计用上证综指 1.000001 + 深证综指 0.399106；
// - 腾讯五日分时（web.ifzq.gtimg.cn，带日期）：个股先用它，东财补缺；指数先用东财，它补缺。东财从 2026-12 起常拒绝连续请求，
//   个股因此整月为空；两家 09:30、15:00 两根的价格和成交额逐笔相同；
// - 东财涨停池 / 昨日涨停池（push2ex，带日期）；
// - 新浪 A 股行情快照（不带日期）只用来挑「成交额前 N」候选股；用分时当日成交额核对快照确属目标交易日，对不上就放弃本次。
// 历史：data-raw/kpl-auction/history.json；分时可回取近 5 个交易日，首次运行回补（标 backfilled）。
// 用法：node scripts/kpl-auction.mjs（交易日 15:10 后、同一北京日期内）。DATE=YYYY-MM-DD 只能是今天：
// 候选股要用不带日期的行情快照挑，历史日期或跨过午夜都拿不到那天的快照，所以不补跑（取完快照后还会复核时段）。
import fs from 'node:fs'
import { isTradingDay, prevTradingDay } from './market-mood-lib.mjs'
import { checkPoolBody, createPoolLoader } from './lib/em-pools.mjs'
import {
  checkSnapshot, dayStats, emptyMarketDay, groupSummary, historyRow, indexRow, isRegression, latestDay, marketDay, mergeHistory, mergeSameDay, parseMinutes,
  parseTencentMinutes, pickCandidates, secidOf, sinaAuctionSnapshot, snapshotCovers, stockRow, tencentSymbolOf,
} from './kpl-auction-lib.mjs'
import { loadSinaMarket } from './lib/cn-spot-quotes.mjs'
import { writeDatasetFile } from './lib/dataset-specs.mjs'

const OUT = 'public/data/kpl-auction.json'
const RAW = 'data-raw/kpl-auction'
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'
const TOP_N = 400 // 成交额前 400 的个股
const CONCURRENCY = 6
const INDEXES = [
  { secid: '1.000001', code: '000001', name: '上证指数' }, { secid: '0.399001', code: '399001', name: '深证成指' },
  { secid: '0.399006', code: '399006', name: '创业板指' }, { secid: '1.000688', code: '000688', name: '科创50' }, { secid: '1.000300', code: '000300', name: '沪深300' },
]

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function get(url, { kind, headers = {}, signal, tries = 3 } = {}) {
  for (let attempt = 0; ; attempt++) {
    try {
      const timeout = AbortSignal.timeout(15000)
      const res = await fetch(url, { headers: { 'user-agent': UA, referer: 'https://quote.eastmoney.com/', ...headers }, signal: signal ? AbortSignal.any([signal, timeout]) : timeout })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      if (kind === 'text') return await res.text()
      return await res.json()
    } catch (e) {
      if (attempt >= tries - 1 || signal?.aborted) throw e
      await sleep(1500 * (attempt + 1))
    }
  }
}
const minutesUrl = (secid) => `https://push2his.eastmoney.com/api/qt/stock/trends2/get?${new URLSearchParams({ secid, fields1: 'f1,f2,f3,f4,f5,f6,f7,f8,f9,f10,f11,f12,f13', fields2: 'f51,f53,f57', iscr: '0', ndays: '5' })}`
const minutes = async (secid, opts) => parseMinutes(await get(minutesUrl(secid), opts))
const tencentMinutes = async (secid, opts) => {
  const symbol = tencentSymbolOf(secid)
  return parseTencentMinutes(await get(`https://web.ifzq.gtimg.cn/appstock/app/day/query?code=${symbol}`, { ...opts, headers: { referer: 'https://gu.qq.com/' } }), symbol)
}

/** 并发拉取，单只失败记为 null（不编造） */
async function pool(items, fn) {
  const out = new Array(items.length).fill(null)
  let cursor = 0
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    while (cursor < items.length) {
      const i = cursor++
      try { out[i] = await fn(items[i]) } catch { out[i] = null }
      if (out[i]) await sleep(80)
    }
  }))
  return out
}

// ---------- 目标交易日 ----------
const nowBj = () => { const d = new Date(Date.now() + 8 * 3600_000); return { today: d.toISOString().slice(0, 10), minutes: d.getUTCHours() * 60 + d.getUTCMinutes() } }
const bjToday = nowBj().today
const envDate = /^\d{4}-\d{2}-\d{2}$/.test(process.env.DATE ?? '') ? process.env.DATE : null
const date = envDate ?? bjToday
const inSnapshotWindow = () => { const t = nowBj(); return t.today === date && isTradingDay(t.today) && t.minutes >= 15 * 60 + 10 }
if (!isTradingDay(date)) { console.log(`${date} 非交易日，跳过`); process.exit(0) }
if (date !== bjToday) { console.log(`${date} 不是今天（${bjToday}），拿不到该日的行情快照，不补跑`); process.exit(0) }
if (!inSnapshotWindow()) { console.log(`${date} 未收盘（15:10 后才取），跳过`); process.exit(0) }
/** 不带日期的快照取完后立刻复核：跨过午夜或已不在盘后时段就放弃，不能贴上 date */
const assertSnapshotWindow = (label) => { if (!inSnapshotWindow()) { console.log(`${label} 取完时已不在 ${date} 盘后快照时段（可能跨过午夜），放弃本次`); process.exit(0) } }
let prevPayload = null
try { prevPayload = JSON.parse(fs.readFileSync(OUT, 'utf8')) } catch { prevPayload = null }
const prevDate = prevTradingDay(date)
const started = Date.now()

// ---------- 1. 两市合计与主要指数（带日期） ----------
const [, ...otherIndices] = INDEXES
const series = new Map(await Promise.all([INDEXES[0], { secid: '0.399106', name: '深证综指' }, ...otherIndices].map(async ix => {
  for (const [source, read] of [['东财', minutes], ['腾讯', tencentMinutes]]) {
    try {
      const m = await read(ix.secid)
      if (dayStats(m, date, prevDate, m.preClose)) return [ix.secid, m]
      console.log(`${ix.name} ${source}分时没有完整的 ${date}`)
    } catch (e) { console.log(`${ix.name} ${source}分时暂不可用：${e.message}`) }
  }
  return [ix.secid, null]
})))
const sh = series.get('1.000001'), sz = series.get('0.399106')
const market = marketDay(sh, sz, date, prevDate)
const indexes = INDEXES.flatMap(ix => {
  const m = series.get(ix.secid)
  const stats = dayStats(m, date, prevDate, m?.preClose)
  return stats ? [indexRow({ code: ix.code, name: ix.name, kind: 'index' }, stats)] : []
})

// ---------- 2. 涨停池 / 昨日涨停池（带日期） ----------
// 先读每日分析工作流提交的当天存档（data-raw/em-pools），没有才现取（scripts/lib/em-pools.mjs，同样校验日期与条数）
const loadPool = createPoolLoader({ date, get, log: console.log })
async function ztPool(kind) {
  return checkPoolBody(await loadPool(kind), date, kind).data.pool
}
// 涨停池是「当日涨停 / 昨日涨停」两组的全集，取不到就整次放弃（保留上次文件），不发布缺组的结果
let zt = [], yzt = []
const poolsOk = true
try { zt = await ztPool('zt'); yzt = await ztPool('yzt') } catch (e) { console.log(`涨停池获取失败，放弃本次：${e.message}`); process.exit(0) }

// ---------- 3. 快照：成交额前 N 候选股 + 行业名 ----------
let snapshot = []
try {
  const rows = await loadSinaMarket(get)
  let industries = new Map()
  try {
    const meta = JSON.parse(fs.readFileSync('data-raw/kpl-review/meta.json', 'utf8'))
    industries = new Map(meta.list.map(r => [r.code, r.industry]))
  } catch { /* 没有历史行业标签时只用对应股池的行业 */ }
  snapshot = sinaAuctionSnapshot(rows, industries)
} catch (e) { console.log(`行情快照获取失败：${e.message}`) }
assertSnapshotWindow('行情快照')
const covered = snapshotCovers(snapshot, TOP_N)
const cands = covered ? pickCandidates({ snapshot, zt, yzt, topN: TOP_N }) : []
console.log(`竞价候选股：${cands.length} 只`)

// ---------- 4. 候选股分时 ----------
const deadline = AbortSignal.timeout(180_000)
const readMinutes = (read, c, tries) => {
  deadline.throwIfAborted()
  return read(secidOf(c.code, c.market), { signal: deadline, tries })
}
const mins = await pool(cands, (c) => readMinutes(tencentMinutes, c, 2))
if (!deadline.aborted) {
  const missing = cands.flatMap((c, i) => mins[i] ? [] : [{ c, i }])
  if (missing.length) console.log(`腾讯分时缺 ${missing.length} 只，改用东财补`)
  const retried = await pool(missing, ({ c }) => readMinutes(minutes, c, 1))
  missing.forEach(({ i }, j) => { mins[i] = retried[j] })
}
const statsByCode = new Map()
const rows = []
const backfill = new Map() // 回补日 → { top: [], yzt: [] }
let failed = 0, stale = 0
cands.forEach((c, i) => {
  const m = mins[i]
  if (!m) { failed++; return }
  if (latestDay(m) !== date) { stale++; return } // 停牌或未更新：不收
  const s = dayStats(m, date, prevDate, m.preClose)
  if (!s) { stale++; return }
  statsByCode.set(c.code, s)
  rows.push(stockRow(c, s))
  if (c.tags.includes('top')) {
    for (const d of Object.keys(m.days)) {
      if (d >= date) continue
      const bs = dayStats(m, d, prevTradingDay(d))
      if (bs) { const g = backfill.get(d) ?? []; g.push(stockRow(c, bs)); backfill.set(d, g) }
    }
  }
})
const snap = checkSnapshot(snapshot, statsByCode)
const stocksReady = covered && failed <= cands.length * 0.02 && snap.pass
const result = stocksReady ? rows : []
const unavailable = {
  boards: '板块竞价暂不可用。',
  ...(!market ? { market: '两市指数分时不齐，两市集合竞价合计暂不可用。' } : {}),
  ...(!stocksReady ? { stocks: '个股收盘行情或分时覆盖不足，个股集合竞价暂不可用。' } : {}),
}
if (!stocksReady) console.log(`个股竞价暂不可用，分时失败 ${failed}/${cands.length}，成交额核对 ${snap.ok}/${snap.n}`)

// ---------- 5. 汇总与历史 ----------
const topRows = result.filter((r) => r.tags.includes('top'))
const yztRows = result.filter((r) => r.tags.includes('yzt'))
const summarize = sample => ({ ...groupSummary(sample), ...(!stocksReady ? { auctionAmount: null } : {}) })
const groups = { all: summarize(result), top: summarize(topRows), yzt: summarize(yztRows), zt: summarize(result.filter((r) => r.tags.includes('zt'))) }

let history = []
try { history = JSON.parse(fs.readFileSync(`${RAW}/history.json`, 'utf8')) } catch { history = [] }
const backRows = []
for (const d of Object.keys(sh?.days ?? {}).filter((x) => x < date).sort()) {
  const mk = marketDay(sh, sz, d, prevTradingDay(d))
  if (mk) backRows.push(historyRow(mk, stocksReady ? backfill.get(d) ?? [] : [], [], { backfilled: true }))
}
const marketData = market ?? emptyMarketDay(date)
if (market || stocksReady) backRows.push(historyRow(marketData, topRows, yztRows))
history = mergeHistory(history, backRows)

const fresh = {
  version: 1, generatedAt: new Date().toISOString(), asOf: date, prevDate,
  note: '盘后统计，不是买卖建议。竞价数据取自腾讯、东方财富分时首根（09:30，只含开盘集合竞价撮合）与末根（15:00，只含收盘集合竞价撮合）；拿不到竞价过程中的委托、未成交量和 L2 大单。板块竞价暂不可用，个股行业沿用已有标签或取自东方财富股池，缺失留空。' + [unavailable.market, unavailable.stocks].filter(Boolean).join(''),
  market: { ...marketData, sh: undefined, sz: undefined, shAuction: market?.sh.auctionAmount ?? null, szAuction: market?.sz.auctionAmount ?? null, shCloseAuction: market?.sh.closeAuctionAmount ?? null, szCloseAuction: market?.sz.closeAuctionAmount ?? null },
  universe: { topN: TOP_N, candidates: cands.length, used: result.length, failed, stale, pools: poolsOk, zt: zt.length, yzt: yzt.length, snapshotCheck: { n: snap.n, ok: snap.ok } },
  groups, indexes, boards: [], stocks: result, history, unavailable,
  sources: [
    { id: 'trends', label: '东方财富分时（近 5 个交易日分钟线）', url: 'https://quote.eastmoney.com/' },
    { id: 'tencent-trends', label: '腾讯分时（近 5 个交易日分钟线）', url: 'https://gu.qq.com/' },
    { id: 'pools', label: '东方财富涨停池 / 昨日涨停池', url: 'https://quote.eastmoney.com/ztb/' },
    { id: 'sina-market', label: '新浪沪深 A 股行情（按成交额选择候选股）', url: 'https://finance.sina.com.cn/' },
  ],
}
if (isRegression(prevPayload, date)) { console.log(`已发布文件日期 ${prevPayload.asOf} 比 ${date} 新，不替换`); process.exit(0) }
// 同一天重跑：指数 / 板块旧的更全就沿用；个股失败更多则整份不替换
const payload = mergeSameDay(prevPayload, fresh)
if (!payload) { console.log(`本次个股分时失败 ${failed} 只，多于已发布的 ${date} 结果，保留已发布文件`); process.exit(0) }
fs.mkdirSync(RAW, { recursive: true })
fs.writeFileSync(`${RAW}/history.json`, JSON.stringify(history))
writeDatasetFile(OUT, payload) // 统一外壳（scripts/lib/dataset-specs-cn-tabs.mjs）
console.log(JSON.stringify({ date, secs: Math.round((Date.now() - started) / 1000), candidates: cands.length, used: result.length, failed, stale, boards: payload.boards.length, snapshot: snap, auction: marketData.auctionAmount, closeAuction: marketData.closeAuctionAmount, history: history.length }))
