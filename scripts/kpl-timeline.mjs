// 开盘啦「时间线」页签数据：每个交易日收盘后运行（.github/workflows/kpl-tabs.yml，排在 kpl-abnormal、kpl-review 之后），
// 生成 public/data/kpl-timeline.json。收盘后还原当日盘面时间线，不是盘中直播。口径见 scripts/kpl-timeline-lib.mjs 顶部。
// 指数分时和板块异动取自东方财富，行业和概念提示使用同日新浪板块题材，涨停与盘口异动使用同日存档。
// 存档：data-raw/kpl-timeline/days/<日期>.json 每日完整输出，保留最近 30 个交易日。
// 用法：node scripts/kpl-timeline.mjs
//       DATE=YYYY-MM-DD node scripts/kpl-timeline.mjs  补出指定交易日（只用带日期的来源；板块异动的 dt 对不上就留空）
import fs from 'node:fs'
import path from 'node:path'
import { isTradingDay, parsePool, prevTradingDay } from './market-mood-lib.mjs'
import { EM_PUSH2EX_UT } from './lib/eastmoney.mjs'
import { createPoolLoader } from './lib/em-pools.mjs'
import {
  INDICES, boardTable, buildEvents, buildSlots, classifyBoardsByName, conceptCounts, fromDaban, fromPoolRow, indexDay, mergeHistory,
  isStatBoardName, parseBkChanges, parseIndexTrends, radarOf, tencentIndexDay, ztByBoard,
} from './kpl-timeline-lib.mjs'
import { writeDatasetFile } from './lib/dataset-specs.mjs'

const OUT = 'public/data/kpl-timeline.json'
const RAW = 'data-raw/kpl-timeline/days'
const KEEP_RAW = 30
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function get(url) {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA, referer: 'https://quote.eastmoney.com/' }, signal: AbortSignal.timeout(15000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return await res.json()
    } catch (e) {
      if (attempt >= 2) throw e
      await sleep(1500 * (attempt + 1))
    }
  }
}
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch { return null } }

/* ---------- 目标日期 ---------- */
const bj = new Date(Date.now() + 8 * 3600_000)
const bjToday = bj.toISOString().slice(0, 10)
const minutes = bj.getUTCHours() * 60 + bj.getUTCMinutes()
const envDate = process.env.DATE ?? ''
const datedOnly = /^\d{4}-\d{2}-\d{2}$/.test(envDate)
const date = datedOnly ? envDate : bjToday
if (!isTradingDay(date)) { console.log(`${date} 非交易日，跳过`); process.exit(0) }
if (datedOnly && date > bjToday) { console.log(`${date} 晚于今天，跳过`); process.exit(0) }
if (!datedOnly && minutes < 15 * 60 + 10) { console.log(`${date} 未收盘（北京 ${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}），跳过`); process.exit(0) }
const prevDate = prevTradingDay(date)
const prev = readJson(OUT)
const prevSame = prev?.date === date ? prev : null

/* ---------- 1. 指数分时（带日期，至少一只完整才发布） ---------- */
const indices = {}
const tencentIndices = new Set()
const tencentMinute = 'https://web.ifzq.gtimg.cn/appstock/app/day/query'
for (const x of INDICES) {
  try {
    const body = await get(`https://push2his.eastmoney.com/api/qt/stock/trends2/get?${new URLSearchParams({ secid: x.secid, fields1: 'f1,f2,f3,f4,f5,f6,f7,f8', fields2: 'f51,f53,f54,f55', iscr: '0', iscca: '0', ndays: '5' })}`)
    indices[x.id] = indexDay(parseIndexTrends(body), date, prevDate)
  } catch (e) {
    const symbol = `${x.secid.startsWith('1.') ? 'sh' : 'sz'}${x.code}`
    try {
      indices[x.id] = tencentIndexDay(await get(`${tencentMinute}?code=${symbol}`), symbol, date, prevDate)
      tencentIndices.add(x.id)
    } catch (fallback) { console.log(`${x.name}分时暂不可用：${e.message}；腾讯备用：${fallback.message}`) }
  }
  await sleep(200)
}
const availableIndices = INDICES.filter(x => indices[x.id])
if (!availableIndices.length || prevSame?.indices?.length > availableIndices.length) {
  console.log(`${date} 指数分时没有可发布的更新，保留已有时间线`)
  process.exit(0)
}

/* ---------- 2. 涨停 / 炸板首封时间 ---------- */
let pools = fromDaban(readJson('public/data/kpl-daban.json'), date)
let poolSrc = pools ? 'daban' : null
if (!pools) {
  try {
    // 先读每日分析工作流提交的当天存档（data-raw/em-pools），没有才现取
    const loadPool = createPoolLoader({ date, get, log: console.log })
    const pool = async (kind) => parsePool(await loadPool(kind), date)
    pools = { zt: (await pool('zt')).map(fromPoolRow), zb: (await pool('zb')).map(fromPoolRow) }
    poolSrc = 'pool'
  } catch (e) { console.log(`涨停池不可用（时间线不含涨停）：${e.message}`) }
}
const zt = pools?.zt ?? [], zb = pools?.zb ?? []

/* ---------- 板块分类与涨停股所属板块 ---------- */
const plate = readJson('public/data/kpl-plates.json')
const samePlate = plate?.asOf === date && plate.source?.some(source => source.id === 'sina-boards') ? plate : null
const meta = new Map()
if (samePlate?.groups) {
  for (const kind of ['industry', 'concept']) for (const g of samePlate.groups[kind] ?? []) {
    if (kind === 'concept' && isStatBoardName(g.name)) continue
    for (const stock of g.stocks) {
      const m = meta.get(stock.code) ?? { industry: null, concepts: [] }
      if (kind === 'industry') m.industry = g.name
      else m.concepts.push(g.name)
      meta.set(stock.code, m)
    }
  }
}
const counts = conceptCounts(zt, meta)
const groups = ztByBoard(zt, meta)

let boards = prevSame?.boards ?? null
if (samePlate) {
  try {
    const bk = parseBkChanges(await get(`https://push2ex.eastmoney.com/getAllBKChanges?${new URLSearchParams({ ut: EM_PUSH2EX_UT, dpt: 'wzchanges', pageindex: '0', pagesize: '5000' })}`), date)
    const rows = classifyBoardsByName(bk.boards, { industry2: samePlate.industry, concept: samePlate.concept, region: samePlate.region })
    if (rows.length) boards = { asOf: bk.time, total: bk.boards.length, kept: rows.length, rows: boardTable(rows, groups, meta, counts) }
  } catch (e) { console.log(`板块异动获取失败（保留同日已有数据）：${e.message}`) }
}

/* ---------- 6. 盘口异动（读异动监管页已采集的） ---------- */
const radar = radarOf(readJson('public/data/kpl-abnormal.json'), date)

/* ---------- 输出 ---------- */
const events = buildEvents({ indices, zt, zb, groups, meta, counts, radar })
const slots = buildSlots({ zt, zb, meta, sh: indices.sh, radar })
const topBoard = boards?.rows?.[0] ?? null
const out = {
  version: 1, generatedAt: new Date().toISOString(), date, prevDate,
  note: '收盘后用公开数据还原的当日盘面时间线，不是盘中直播；不做涨跌原因的文字归因，也不是买卖建议。板块异动只列出与新浪分类同名且类别明确的板块，题材提示来自当日涨停分组。' + (tencentIndices.size ? '指数分时今天取自腾讯，只有每分钟收盘价；最高、最低取当天收盘行情，不知道出现在几点。' : ''),
  // 分钟时间轴三只指数相同（241 根），只存一份
  times: indices[availableIndices[0].id].times,
  indices: availableIndices.map((x) => { const { times: _t, ...d } = indices[x.id]; return { id: x.id, code: x.code, name: x.name, ...d } }),
  parts: {
    index: true,
    pools: poolSrc,
    boards: boards ? boards.asOf : null,
    concepts: meta.size > 0,
    radar: radar ? radar.total : null,
  },
  summary: {
    zt: pools ? zt.length : null, touch: pools ? zb.length : null,
    firstZt: zt.filter((s) => s.firstSeal).sort((a, b) => a.firstSeal.localeCompare(b.firstSeal))[0]?.firstSeal ?? null,
    boardTop: topBoard ? { name: topBoard.name, count: topBoard.count } : null,
    radarTotal: radar?.total ?? null,
    events: events.length,
  },
  slots, events, boards,
  unavailable: {
    ...(availableIndices.length < INDICES.length ? { index: '部分指数分时暂不可用。' } : {}),
    ...(!samePlate ? { concepts: '新浪行业和概念提示暂不可用。' } : {}),
    ...(!boards ? { boards: '板块异动分类暂不可用。' } : {}),
  },
  history: mergeHistory(prev?.history ?? [], {
    date, zt: pools ? zt.length : null, shPct: indices.sh?.pct ?? null, shAmp: indices.sh?.amp ?? null,
    boardTop: topBoard?.name ?? null, boardTopCount: topBoard?.count ?? null, radarTotal: radar?.total ?? null,
  }),
  sources: [
    ...(availableIndices.length > tencentIndices.size ? [{ id: 'trends', label: '东方财富指数分时', url: 'https://quote.eastmoney.com/zs000001.html' }] : []),
    ...(tencentIndices.size ? [{ id: 'tencent-minute', label: '腾讯指数分时（分钟收盘价）', url: tencentMinute }] : []),
    { id: 'bk', label: '东方财富 · 板块异动', url: 'https://quote.eastmoney.com/changes/' },
    { id: 'pools', label: '东方财富涨停 / 炸板股池（经本站打板页）', url: 'https://quote.eastmoney.com/ztb/' },
    ...(samePlate ? [{ id: 'sina-boards', label: '新浪板块分类及涨停股所属题材', url: 'https://finance.sina.com.cn/' }] : []),
    { id: 'changes', label: '东方财富 · 盘口异动（经本站异动监管页）', url: 'https://quote.eastmoney.com/changes/' },
  ],
}
fs.mkdirSync(RAW, { recursive: true })
fs.writeFileSync(path.join(RAW, `${date}.json`), JSON.stringify(out))
for (const f of fs.readdirSync(RAW).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().slice(0, -KEEP_RAW)) fs.rmSync(path.join(RAW, f), { force: true })
// 补历史日期时不覆盖更新的当前文件
if (!prev || !prev.date || prev.date <= date) writeDatasetFile(OUT, out) // 统一外壳（scripts/lib/dataset-specs-cn-tabs.mjs）
else console.log(`现有 ${OUT} 是 ${prev.date}，比 ${date} 新，只写存档`)
console.log(JSON.stringify({ date, ...out.parts, ...out.summary }))
