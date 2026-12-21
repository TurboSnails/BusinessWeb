// 补数：用新浪单股资金历史（MoneyFlow.ssl_qsfx_zjlrqs，带日期）回填 data-raw/stock-flow/<日期>.tsv，
// 并把各板块当天的主力净额（成员股主力净流入合计，亿元）写进 data-raw/kpl-plates/days/<日期>.json 的第 4 位。
// 用于首次接入或断档之后，让个股 / 板块多日主力排行立刻有完整窗口。板块成员用运行当时的新浪成分（历史成分无公开来源），
// 成分变动的股票会有少量偏差；已存在的个股资金存档不覆盖（盘后列表比历史反推更准）。
// 用法：node scripts/backfill-stock-flow.mjs [截止日期，默认最近一个交易日] [天数，默认 20]
// 约 5,500 次请求，并发 6，十分钟内完成。
import fs from 'node:fs'
import { isTradingDay, prevTradingDay } from './market-mood-lib.mjs'
import { loadSinaBoards, loadSinaMarket } from './lib/cn-spot-quotes.mjs'
import { boardMainNet, flowListUrl, parseFlowList, parseStockHistory, readFlow, stockHistoryUrl, writeFlow } from './lib/stock-flow.mjs'

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'
const DAYS_DIR = 'data-raw/kpl-plates/days'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function get(url, { kind, headers = {} } = {}) {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA, referer: 'https://finance.sina.com.cn/', ...headers }, signal: AbortSignal.timeout(20000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      if (kind === 'text') return await res.text()
      const text = new TextDecoder('gb18030').decode(await res.arrayBuffer()).trim()
      return text === 'null' || !text ? [] : JSON.parse(text)
    } catch (e) {
      if (attempt >= 3) throw e
      await sleep(2000 * (attempt + 1))
    }
  }
}

const bjToday = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)
const end = process.argv[2] ?? (isTradingDay(bjToday) ? prevTradingDay(bjToday) : prevTradingDay(bjToday))
const n = Number(process.argv[3] ?? 20)
const dates = [end]
while (dates.length < n) dates.unshift(prevTradingDay(dates[0]))
console.log(`补 ${dates[0]} — ${end}，共 ${dates.length} 个交易日`)

// 1. 股票池与名称：当日个股资金列表（A 股）
const universe = parseFlowList(await get(flowListUrl()))
console.log(`股票池 ${universe.length} 只`)

// 2. 逐只取历史
const byDate = new Map(dates.map(d => [d, []]))
let cursor = 0, failed = 0, done = 0
await Promise.all(Array.from({ length: 6 }, async () => {
  while (cursor < universe.length) {
    const s = universe[cursor++]
    try {
      const hist = parseStockHistory(await get(stockHistoryUrl(s.code, n + 5)))
      for (const h of hist) byDate.get(h.date)?.push({ code: s.code, name: s.name, price: h.price, pct: h.pct, amount: h.amount, net: h.net, main: h.main, mainRatio: h.amount ? Math.round(h.main / h.amount * 1e5) / 1e3 : null })
    } catch { failed++ }
    if (++done % 500 === 0) console.log(`  ${done}/${universe.length}（失败 ${failed}）`)
    await sleep(30)
  }
}))
if (failed > universe.length * 0.02) throw new Error(`历史失败过多：${failed}`)

// 3. 板块成员（申万二级、概念、地域），与 kpl-plates 同口径
const market = new Map((await loadSinaMarket(get)).map(r => [r.code, r]))
const boards = await loadSinaBoards(get, market, { industry: '申万二级', concept: '概念板块', region: '地域板块' })
const industryOf = new Map()
for (const b of boards.industry) for (const c of b.codes) industryOf.set(c, b.name)

// 4. 写存档、补板块主力净额
for (const d of dates) {
  const rows = byDate.get(d)
  let flow = readFlow(d)
  if (!flow) {
    if (rows.length < universe.length * 0.9) { console.log(`${d} 只取到 ${rows.length} 只，跳过`); continue }
    writeFlow(d, rows, { source: 'sina-history', industryOf: c => industryOf.get(c) ?? null })
    flow = readFlow(d)
    console.log(`${d} 个股资金存档 ${rows.length} 只（历史回填）`)
  } else console.log(`${d} 已有个股资金存档（${flow.source}），不覆盖`)
  const file = `${DAYS_DIR}/${d}.json`
  if (!fs.existsSync(file)) { console.log(`${d} 没有板块每日存档，跳过板块`); continue }
  const day = JSON.parse(fs.readFileSync(file, 'utf8'))
  if (day.source !== 'sina') { console.log(`${d} 板块存档不是新浪口径，跳过`); continue }
  let filled = 0
  for (const [kind, list] of Object.entries(boards)) {
    if (!day[kind]) continue
    for (const b of list) {
      const rec = day[kind][b.code]
      if (!rec) continue
      const { mainNet } = boardMainNet(b.codes, flow.rows)
      rec[3] = mainNet === null ? null : Math.round(mainNet / 1e6) / 100
      if (rec[3] !== null) filled++
    }
  }
  fs.writeFileSync(file, JSON.stringify(day))
  console.log(`${d} 板块主力净额 ${filled} 个`)
}
