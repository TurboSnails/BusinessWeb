// 开盘啦 · 板块题材页数据：每个交易日收盘后运行（.github/workflows/kpl-tabs.yml），生成 public/data/kpl-plates.json。
// 新浪申万二级、概念、地域成分与行情由同一份 A 股快照聚合，东财股池提供涨停名单。
// 历史按数据来源区分板块代码；没有同口径数据的字段留空。
import fs from 'node:fs'
import { isTradingDay, parsePool, prevTradingDay } from './market-mood-lib.mjs'
import { createPoolLoader } from './lib/em-pools.mjs'
import {
  CONCEPT_MIN_ZT, annotateBoards, boardSeries, catalogIndexMap, compactDay, dabanSets, diffSnapshots, distTable,
  keepSameDay, linkBoardEtfs, mergeChanges, parseFundIndex, parseSnapshot, pickBase, pickIndexFetch,
  serializeSnapshot, sortByStrength, strongHistory, ztGroups,
} from './kpl-plates-lib.mjs'
import { loadSinaBoards, loadSinaMarket, loadTencentQuotes } from './lib/cn-spot-quotes.mjs'
import { writeDatasetFile } from './lib/dataset-specs.mjs'
import { boardMainNet, fetchStockFlow, writeFlow } from './lib/stock-flow.mjs'

const OUT = 'public/data/kpl-plates.json'
const RAW = 'data-raw/kpl-plates'
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'
const FORCE = process.env.FORCE === '1'
const ETF_INDEX_CACHE = `${RAW}/etf-index.json`
const ETF_INDEX_BATCH = Number(process.env.ETF_INDEX_BATCH ?? 25) // 每次最多补查多少只 ETF 的跟踪指数（控制请求数）
const ETF_TOP_BOARDS = 20 // 行业、概念各取强度前 20 的板块（排行表默认显示的数量）配 ETF
let prevOut = null
try { prevOut = JSON.parse(fs.readFileSync(OUT, 'utf8')) } catch { prevOut = null }
const sectionErrors = {}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function get(url, { kind, headers = {} } = {}) {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA, referer: 'https://quote.eastmoney.com/', ...headers }, signal: AbortSignal.timeout(15000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      if (kind === 'text') return await res.text()
      if (kind === 'gbk') return new TextDecoder('gb18030').decode(await res.arrayBuffer())
      return await res.json()
    } catch (e) {
      if (attempt >= 2) throw e
      await sleep(1500 * (attempt + 1))
    }
  }
}
const bj = new Date(Date.now() + 8 * 3600_000)
const today = bj.toISOString().slice(0, 10)
const minutes = bj.getUTCHours() * 60 + bj.getUTCMinutes()
if (!isTradingDay(today) && !FORCE) { console.log(`${today} 非交易日，跳过`); process.exit(0) }
if (minutes < 15 * 60 + 10 && !FORCE) { console.log(`${today} 未收盘（北京 ${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}），跳过`); process.exit(0) }
// FORCE 时用最近一个有涨停池的交易日（午夜后排查用）
const date = FORCE && process.env.DATE ? process.env.DATE : today

// 1. 涨停池（带日期，校验 qdate 与条数）：先读每日分析工作流提交的当天存档（data-raw/em-pools），没有才现取
const loadPool = createPoolLoader({ date, get, log: console.log })
let zt
try {
  zt = parsePool(await loadPool('zt'), date)
} catch (e) { console.log(`${date} 没有当日涨停池（休市或尚未更新）：${e.message}`); process.exit(0) }

// 用五只高成交证券的带日期报价核对新浪无日期快照。
let market, boards
try {
  const rows = await loadSinaMarket(get)
  market = new Map(rows.map(r => [r.code, r]))
  const anchors = rows.filter(r => /^s[hz]/.test(r.symbol)).sort((a, b) => Number(b.amount) - Number(a.amount)).slice(0, 5)
  const dated = await loadTencentQuotes(anchors.map(r => r.code), date, get)
  if (anchors.filter(r => dated.get(r.code)?.price === Number(r.trade)).length < 4) throw new Error('新浪行情与腾讯当日收盘价未能核对')
  boards = await loadSinaBoards(get, market, { industry: '申万二级', concept: '概念板块', region: '地域板块' })
  if (boards.industry.length < 100 || boards.concept.length < 150 || boards.region.length < 25) throw new Error('新浪板块目录不完整')
  if (new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10) !== date) throw new Error('新浪快照取完时已跨交易日')
} catch (e) { console.log(`板块行情不可用，放弃本次：${e.message}`); process.exit(0) }

// 板块主力净额：新浪个股资金（带日期抽查）按成员合计；取不到只留空这一列，不影响板块其余数据
let flow = null
try {
  flow = await fetchStockFlow(get, date)
  const byCode = new Map(flow.map(r => [r.code, r]))
  for (const list of Object.values(boards)) for (const b of list) {
    const { mainNet, mainNetPct } = boardMainNet(b.codes, byCode)
    b.mainNet = mainNet === null ? null : Math.round(mainNet / 1e6) / 100
    b.mainNetPct = mainNetPct
  }
  console.log(`个股资金：${flow.length} 只，板块主力净额 ${Object.values(boards).flat().filter(b => b.mainNet !== null).length} 个`)
} catch (e) { flow = null; console.log(`个股资金不可用，板块主力净额留空：${e.message}`) }

const meta = new Map([...market.keys()].map(code => [code, { industry: null, region: null, concepts: [], conceptCodes: [] }]))
for (const [kind, list] of Object.entries(boards)) {
  for (const b of list) for (const code of b.codes) {
    const m = meta.get(code)
    if (!m) continue
    if (kind === 'concept') { m.concepts.push(b.name); m.conceptCodes.push(b.code) }
    else m[kind] = b.name
  }
}
const industryKey = m => m.industry ? [m.industry] : []
const conceptKey = m => m.concepts
const regionKey = m => m.region ? [m.region] : []
const annotate = (kind, keyOf) => sortByStrength(annotateBoards(boards[kind].map(({ codes: _codes, ...r }) => r), zt, meta, keyOf))
const industry = annotate('industry', industryKey), concept = annotate('concept', conceptKey), region = annotate('region', regionKey)
const unmatched = zt.filter(s => !meta.get(s.code)?.industry).map(s => ({ code: s.code, name: s.name, industry: null }))

const readJson = (file, fallback) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return fallback } }
const todayRec = { date, source: 'sina', industry: compactDay(industry), concept: compactDay(concept), region: compactDay(region) }
const days = (fs.existsSync(`${RAW}/days`) ? fs.readdirSync(`${RAW}/days`) : [])
  .filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort()
  .map(f => readJson(`${RAW}/days/${f}`, null)).filter(d => d?.source === 'sina' && d.date < date)
days.push(todayRec)
const trend = [['industry', industry], ['concept', concept]].flatMap(([kind, list]) => list
  .filter(b => b.strength !== null).slice(0, 12).map(({ code, name }) => ({
    code, name, kind, r5: null, r20: null, points: boardSeries({ code, kind, days }),
  })))

// 6. 板块涨停 / 炸板 / 跌停 / 自然涨停 / 曾跌停分布
let dist = null
try {
  let sets = null, distSource = 'daban'
  try { sets = dabanSets(JSON.parse(fs.readFileSync('public/data/kpl-daban.json', 'utf8')), date) } catch { sets = null }
  if (!sets) {
    // 打板页没有同一交易日的数据：直接取东财炸板 / 跌停股池（带日期），自然涨停、曾跌停拿不到，整列缺失
    distSource = 'pools'
    const pool = async (kind) => parsePool(await loadPool(kind), date).map((s) => s.code)
    sets = { zt: zt.map((s) => s.code), zb: await pool('zb'), dt: await pool('dt'), natural: null, touched: null }
  }
  dist = {
    source: distSource,
    counts: Object.fromEntries(Object.entries(sets).map(([k, v]) => [k, Array.isArray(v) ? v.length : null])),
    industry: distTable(sets, meta, industryKey, industry, { limit: 80 }),
    concept: distTable(sets, meta, conceptKey, concept, { limit: 80 }),
  }
} catch (e) { console.log(`板块分布不可用（不影响其他模块）：${e.message}`) }

// 8. 概念成分快照与变动（只在正式运行时轮换快照文件）
let members = null
const SNAP = `${RAW}/sina-members.tsv`, SNAP_BASE = `${RAW}/sina-members-base.tsv`, CHANGES = `${RAW}/sina-member-changes.json`
let snapWrites = null
try {
  const stocks = new Map([...market].map(([code, r]) => [code, { name: r.name, concepts: meta.get(code).conceptCodes }]))
  const withConcepts = [...stocks.values()].filter(s => s.concepts.length).length
  const read = (f) => { try { return parseSnapshot(fs.readFileSync(f, 'utf8')) } catch { return null } }
  const prevDay = prevTradingDay(date)
  const { base, rotate } = pickBase(read(SNAP), read(SNAP_BASE), date, prevDay)
  const cur = { date, stocks }
  const conceptNames = new Map(concept.map((b) => [b.code, b.name]))
  let changes = {}
  try { changes = JSON.parse(fs.readFileSync(CHANGES, 'utf8')) } catch { changes = {} }
  let diffToday = null
  if (base) {
    const d = diffSnapshots(base, cur, conceptNames)
    diffToday = { base: base.date, ...d }
    changes = mergeChanges(changes, date, diffToday)
  } else {
    // 没有上一交易日的快照（首次采集或上一交易日没跑成）：只存快照，不比较；同时清掉当天可能残留的旧比较结果
    delete changes[date]
  }
  members = {
    date, base: base?.date ?? null, prevDay, stocks: stocks.size, withConcepts, unmatchedNames: 0,
    today: diffToday,
    recent: Object.entries(changes).filter(([d]) => d !== date).sort(([a], [b]) => b.localeCompare(a)).slice(0, 10)
      .map(([d, r]) => ({ date: d, base: r.base, concepts: r.concepts.length, added: r.concepts.reduce((s, c) => s + c.addedCount, 0), removed: r.concepts.reduce((s, c) => s + c.removedCount, 0), newConcepts: r.newConcepts.map((c) => c.name), droppedConcepts: r.droppedConcepts.map((c) => c.name) })),
  }
  snapWrites = { snap: serializeSnapshot(date, stocks), base: rotate ? serializeSnapshot(rotate.date, rotate.stocks) : null, changes }
} catch (e) { console.log(`概念成分快照不可用（不影响其他模块）：${e.message}`) }

// 8c. 板块关联 ETF
let etf = null
try {
  const etfs = (await loadSinaMarket(get, { node: 'etf_hq_fund', min: 500 })).filter(r => r.ticktime >= '15:00:00' && Number(r.amount) > 0)
    .map(r => ({ code: r.code, name: r.name, pct: Number(r.changepercent), amount: Math.round(Number(r.amount) / 1e6) / 100 }))
  if (etfs.length < 500 || new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10) !== date) throw new Error('新浪 ETF 收盘快照不完整')

  let cache = { version: 1, etfs: {} }
  try { const c = JSON.parse(fs.readFileSync(ETF_INDEX_CACHE, 'utf8')); if (c && typeof c.etfs === 'object') cache = c } catch { /* 首次运行没有缓存 */ }
  // 补查跟踪指数：该接口单次约 1–5 秒，5 个并发一批；单次 8 秒超时、不重试，整体超过 40 秒就停，失败 / 没查到的下次再查
  let fetched = 0, failed = 0
  const todo = pickIndexFetch(etfs, cache.etfs, today, ETF_INDEX_BATCH)
  const deadline = Date.now() + 40_000
  const lookup = async (code) => {
    try {
      const res = await fetch(`https://fundmobapi.eastmoney.com/FundMNewApi/FundMNNBasicInformation?${new URLSearchParams({ FCODE: code, deviceid: 'Wap', plat: 'Wap', product: 'EFund', version: '6.5.5' })}`, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(8000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const idx = parseFundIndex(await res.json(), code)
      cache.etfs[code] = { name: etfs.find((e) => e.code === code)?.name ?? code, ...idx, fetchedAt: today }
      fetched++
    } catch (e) { failed++; console.log(`${code} 跟踪指数查询失败：${e.message}`) }
  }
  for (let i = 0; i < todo.length && Date.now() < deadline; i += 5) {
    await Promise.all(todo.slice(i, i + 5).map(lookup))
    await sleep(150)
  }
  let catalog = new Map()
  try { catalog = catalogIndexMap(JSON.parse(fs.readFileSync('public/data/index-etf-catalog.json', 'utf8'))) } catch { /* 目录缺失时只用东财资料 */ }
  const indexOf = (code) => {
    const c = catalog.get(code)
    if (c) return { ...c, basis: 'catalog' }
    const e = cache.etfs[code]
    return e?.indexName ? { indexCode: e.indexCode ?? null, indexName: e.indexName, basis: 'em' } : null
  }
  const picks = [['industry', industry], ['concept', concept]].flatMap(([kind, list]) => list.filter((b) => b.strength !== null).slice(0, ETF_TOP_BOARDS).map((b) => ({ code: b.code, name: b.name, kind })))
  const indexed = etfs.filter((e) => indexOf(e.code)).length
  etf = {
    date, universe: etfs.length, indexed, withoutIndex: etfs.filter((e) => cache.etfs[e.code] && !indexOf(e.code)).length,
    pending: etfs.filter((e) => !cache.etfs[e.code] && !catalog.has(e.code)).length,
    boards: linkBoardEtfs(picks, etfs, indexOf),
  }
  cache.etfs = Object.fromEntries(Object.entries(cache.etfs).sort(([a], [b]) => a.localeCompare(b)))
  if (!FORCE || process.env.WRITE === '1') { fs.mkdirSync(RAW, { recursive: true }); fs.writeFileSync(ETF_INDEX_CACHE, JSON.stringify(cache).replace(/},"/g, '},\n"')) }
  console.log(`ETF：${etfs.length} 只，已知跟踪指数 ${indexed}，本次补查 ${fetched}（失败 ${failed}），待查 ${etf.pending}`)
} catch (e) {
  sectionErrors.etf = e.message
  etf = keepSameDay(prevOut, date, 'etf')
  console.log(`板块关联 ETF 不可用（不影响其他模块）：${e.message}${etf ? '；沿用同日上一份' : ''}`)
}

// 9. 汇总与输出
const names = new Map([...industry, ...concept].map((b) => [b.code, b.name]))
const out = {
  version: 1, generatedAt: new Date().toISOString(), asOf: date,
  note: '盘后统计，不是买卖建议。行业为新浪申万二级，概念和地域按新浪分类。涨幅为有成交成分股涨跌幅的等权平均，成交额为这些成分股成交额合计。主力净额为新浪个股主力净流入按成分股合计（新浪按成交单规模估算的口径），占比为合计除以成分股成交额。强度按可取得的指标计算，换源前的强势板块列表保留原日期，不与新浪板块代码混用。',
  summary: {
    zt: zt.length, ztMatched: zt.length - unmatched.length, industries: industry.length, concepts: concept.length,
    industryWithZt: industry.filter((b) => b.zt > 0).length, conceptWithZt: concept.filter((b) => b.zt > 0).length,
    upIndustries: industry.filter((b) => b.pct !== null && b.pct > 0).length, upConcepts: concept.filter((b) => b.pct !== null && b.pct > 0).length,
  },
  industry, concept,
  groups: {
    industry: ztGroups(zt, meta, industryKey, { minCount: 1, limit: 60, boards: industry }),
    concept: ztGroups(zt, meta, conceptKey, { minCount: CONCEPT_MIN_ZT, limit: 40, boards: concept }),
  },
  unmatched,
  trend,
  strong: Object.fromEntries(['industry', 'concept'].map(kind => {
    const current = strongHistory(days, kind, names)
    const archived = (prevOut?.strong?.[kind] ?? []).filter(r => r.date < current.at(-1)?.date)
    return [kind, [...current, ...archived].slice(0, 10)]
  })),
  seededDays: [],
  dist, intraday: null, members, region, etf,
  unavailable: { ...(flow ? {} : { mainNet: '板块主力资金暂不可用。' }), intraday: '板块分时和对应指数区间涨幅暂不可用。' },
  sectionErrors,
  sources: [
    { id: 'sina-boards', label: '新浪申万二级行业、概念、地域及全市场股票行情', url: 'https://finance.sina.com.cn/' },
    ...(flow ? [{ id: 'sina-stock-flow', label: '新浪财经 · 个股资金流向（主力净流入按板块成员合计）', url: 'https://vip.stock.finance.sina.com.cn/moneyflow/#!ssggzj' }] : []),
    { id: 'pool', label: '东方财富涨停股池', url: 'https://quote.eastmoney.com/ztb/' },
    { id: 'etf', label: '新浪 ETF 行情与东方财富基金资料（跟踪指数）', url: 'https://vip.stock.finance.sina.com.cn/mkt/#etf_hq_fund' },
  ],
}
if (process.env.DUMP) fs.writeFileSync(process.env.DUMP, JSON.stringify(out, null, 1))
if (FORCE && process.env.WRITE !== "1") {
  console.log('FORCE 模式只打印摘要，不写文件（如需写入另设 WRITE=1，且不要提交）')
} else {
  fs.mkdirSync(`${RAW}/days`, { recursive: true })
  fs.writeFileSync(`${RAW}/days/${date}.json`, JSON.stringify(todayRec))
  if (flow) writeFlow(date, flow, { industryOf: code => meta.get(code)?.industry ?? null }) // 个股资金每日存档（data-raw/stock-flow），排行与资金页读它
  if (snapWrites) {
    if (snapWrites.base) fs.writeFileSync(SNAP_BASE, snapWrites.base)
    fs.writeFileSync(SNAP, snapWrites.snap)
    fs.writeFileSync(CHANGES, JSON.stringify(snapWrites.changes))
  }
  writeDatasetFile(OUT, out) // 统一外壳（scripts/lib/dataset-specs-cn-tabs.mjs）
}
console.log(JSON.stringify({ date, zt: zt.length, unmatched: unmatched.length, industry: industry.length, concept: concept.length, top: industry.slice(0, 3).map((b) => `${b.name}:${b.strength}`), topConcept: concept.slice(0, 3).map((b) => `${b.name}:${b.strength}`), groups: out.groups.concept.length, trend: trend.length, days: days.length, seeded: out.seededDays.length, dist: dist && { source: dist.source, industry: dist.industry.length, concept: dist.concept.length }, intraday: null, members: members && { base: members.base, stocks: members.stocks, changed: members.today?.concepts.length ?? null }, region: region?.length ?? null, etf: etf && { indexed: etf.indexed, pending: etf.pending, matched: etf.boards.filter((b) => b.count).length, of: etf.boards.length }, sectionErrors }))
