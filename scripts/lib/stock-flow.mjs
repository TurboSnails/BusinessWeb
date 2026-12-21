// 全市场个股资金（新浪财经「个股资金流向」）：开盘啦板块主力净额、板块 / 个股多日资金排行、资金页个股与行业排行共用。
// - 当日列表 MoneyFlow.ssl_bkzj_ssggzj：每只股票的成交额 amount、净流入 netamount、主力净流入 r0_net、主力净占比 r0_ratio；不带日期，
//   盘后取完用单股历史 MoneyFlow.ssl_qsfx_zjlrqs（带日期）抽查几只成交额最大的股票，主力净流入一致才算当天收盘数据。
// - 每日存档 data-raw/stock-flow/<日期>.tsv：只收沪深京 A 股（去掉 ETF、B 股），金额以万元存（1 位小数），读回换成元；
//   保留最近 KEEP 个交易日（个股多日榜最长 10 日），供多日窗口累加。板块多日净额另存在 data-raw/kpl-plates/days，不靠这里。
// 新浪「主力」按成交单规模划分，是数据供应商的估算，与东方财富口径不同，不代表可识别的机构账户。
import fs from 'node:fs'
import path from 'node:path'

export const FLOW_DIR = 'data-raw/stock-flow'
export const KEEP = 12
export const MIN_STOCKS = 4500
const API = 'https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/'
const HEADERS = { referer: 'https://finance.sina.com.cn/' }
const ISO = /^\d{4}-\d{2}-\d{2}$/

const num = (x) => (x === null || x === undefined || typeof x === 'boolean' || ['', '-'].includes(String(x).trim()) || !Number.isFinite(Number(x)) ? null : Number(x))
const int = (x) => (x === null ? null : Math.round(x))

/** 沪深京 A 股：沪 60 / 68，深 00 / 30，北 4 / 8 / 92 开头 */
export const isAShare = (symbol) => /^(sh(60|68)\d{4}|sz(00|30)\d{4}|bj(4\d|8\d|92)\d{4})$/.test(symbol)

/** 列表一行 → { code, name, price, pct, amount, net, main, mainRatio }（金额元，pct 与 mainRatio 为 %）；不是 A 股返回 null */
export function parseFlowRow(r) {
  const symbol = typeof r?.symbol === 'string' ? r.symbol.trim() : ''
  if (!isAShare(symbol)) return null
  const name = typeof r.name === 'string' ? r.name.trim() : ''
  if (!name) throw new Error(`个股资金缺名称：${symbol}`)
  const pct = num(r.changeratio), ratio = num(r.r0_ratio)
  return {
    code: symbol.slice(2), name, price: num(r.trade), pct: pct === null ? null : Math.round(pct * 1e5) / 1e3,
    amount: int(num(r.amount)), net: int(num(r.netamount)), main: int(num(r.r0_net)),
    mainRatio: ratio === null ? null : Math.round(ratio * 1e5) / 1e3,
  }
}

/** 整张列表：A 股不少于 MIN_STOCKS、代码不重复、主力净流入基本齐全 */
export function parseFlowList(body) {
  if (!Array.isArray(body)) throw new Error('个股资金列表不是数组')
  const rows = body.map(parseFlowRow).filter(Boolean)
  if (rows.length < MIN_STOCKS) throw new Error(`个股资金列表只有 ${rows.length} 只 A 股`)
  if (new Set(rows.map(r => r.code)).size !== rows.length) throw new Error('个股资金代码重复')
  if (rows.filter(r => r.main !== null).length < rows.length * 0.95) throw new Error('个股主力净流入缺失过多')
  return rows
}

/** 单股历史 → 升序 [{ date, price, pct, amount, net, main }]；amount 由 净流入 ÷ 净流入率 反推（为 0 时用主力口径） */
export function parseStockHistory(body) {
  if (!Array.isArray(body)) throw new Error('个股资金历史不是数组')
  const out = new Map()
  for (const r of body) {
    const date = typeof r?.opendate === 'string' ? r.opendate.slice(0, 10) : ''
    if (!ISO.test(date)) continue
    const net = num(r.netamount), ratio = num(r.ratioamount), main = num(r.r0_net), mainRatio = num(r.r0_ratio)
    let amount = null
    if (net !== null && ratio) amount = net / ratio
    else if (main !== null && mainRatio) amount = main / mainRatio
    const pct = num(r.changeratio)
    out.set(date, { date, price: num(r.trade), pct: pct === null ? null : Math.round(pct * 1e5) / 1e3, amount: amount > 0 ? int(amount) : null, net: int(net), main: int(main) })
  }
  return [...out.values()].sort((a, b) => a.date.localeCompare(b.date))
}

export const flowListUrl = () => `${API}MoneyFlow.ssl_bkzj_ssggzj?page=1&num=9000&sort=r0_net&asc=0&bankuai=&shichang=`
export const stockHistoryUrl = (code, n = 40) => {
  const prefix = /^6/.test(code) ? 'sh' : /^[48]|^92/.test(code) ? 'bj' : 'sz'
  return `${API}MoneyFlow.ssl_qsfx_zjlrqs?page=1&num=${n}&sort=opendate&asc=0&daima=${prefix}${code}`
}

/**
 * 取当日列表并核对日期：成交额最大的 5 只股票逐只查带日期的历史，date 当天主力净流入与列表一致（差 ≤ 1 万元或 0.1%）的不少于 4 只才接受。
 * get(url, { headers }) 返回解析后的 JSON。
 */
export async function fetchStockFlow(get, date) {
  const rows = parseFlowList(await get(flowListUrl(), { headers: HEADERS }))
  const anchors = [...rows].filter(r => r.amount > 0 && r.main !== null).sort((a, b) => b.amount - a.amount).slice(0, 5)
  let same = 0
  for (const a of anchors) {
    try {
      const day = parseStockHistory(await get(stockHistoryUrl(a.code, 3), { headers: HEADERS })).find(d => d.date === date)
      if (day && day.main !== null && Math.abs(day.main - a.main) <= Math.max(1e4, Math.abs(a.main) * 1e-3)) same++
    } catch { /* 单只核对失败按不一致算 */ }
  }
  if (same < 4) throw new Error(`个股资金列表不是 ${date} 收盘数据（核对 ${same}/${anchors.length}）`)
  return rows
}

const COLUMNS = ['code', 'name', 'price', 'pct', 'amount', 'main', 'industry']
const cell = (v) => (v === null || v === undefined ? '' : String(v).replace(/[\t\n]/g, ' '))
const wan = (v) => (v === null || v === undefined ? null : Math.round(v / 1e3) / 10) // 元 → 万元（1 位小数）

/** 存档 TSV：首行 #date<TAB>日期<TAB>source，次行列名；amount / main 为万元，industry 为申万二级名称（可空） */
export function serializeFlow(date, rows, { source = 'sina-list', industryOf = () => null } = {}) {
  const lines = [`#date\t${date}\t${source}`, COLUMNS.join('\t')]
  for (const r of rows) {
    const v = { ...r, amount: wan(r.amount), main: wan(r.main), industry: industryOf(r.code) ?? r.industry ?? null }
    lines.push(COLUMNS.map(k => cell(v[k])).join('\t'))
  }
  return `${lines.join('\n')}\n`
}

/** 读回：金额换成元，主力净占比按 主力 ÷ 成交额 现算（%） */
export function parseFlow(text) {
  const lines = String(text).split('\n').filter(Boolean)
  const [tag, date, source] = (lines[0] ?? '').split('\t')
  if (tag !== '#date' || !ISO.test(date ?? '') || lines[1] !== COLUMNS.join('\t')) throw new Error('个股资金存档格式不对')
  const rows = new Map()
  for (const line of lines.slice(2)) {
    const v = line.split('\t')
    const n = (i) => (v[i] === '' || v[i] === undefined ? null : Number(v[i]))
    const yuan = (i) => (n(i) === null ? null : Math.round(n(i) * 1e4))
    const amount = yuan(4), main = yuan(5)
    rows.set(v[0], {
      code: v[0], name: v[1], price: n(2), pct: n(3), amount, main,
      mainRatio: main !== null && amount > 0 ? Math.round(main / amount * 1e5) / 1e3 : null, industry: v[6] || null,
    })
  }
  return { date, source: source ?? null, rows }
}

export const flowFile = (date, dir = FLOW_DIR) => path.join(dir, `${date}.tsv`)

/** 读某日存档；没有或格式不对返回 null */
export function readFlow(date, dir = FLOW_DIR) {
  try {
    const parsed = parseFlow(fs.readFileSync(flowFile(date, dir), 'utf8'))
    return parsed.date === date ? parsed : null
  } catch { return null }
}

/** 写存档并只保留最近 KEEP 个文件 */
export function writeFlow(date, rows, opts = {}, dir = FLOW_DIR) {
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(flowFile(date, dir), serializeFlow(date, rows, opts))
  const files = fs.readdirSync(dir).filter(f => /^\d{4}-\d{2}-\d{2}\.tsv$/.test(f)).sort()
  for (const f of files.slice(0, -KEEP)) fs.rmSync(path.join(dir, f), { force: true })
}

/**
 * 板块主力净额：成员股主力净流入合计（元）与占成员成交额的百分比。
 * 有成交的成员里取到资金数据的不足 90% 时返回 null（不拿残缺合计冒充整板块）。
 */
export function boardMainNet(codes, flow) {
  let main = 0, amount = 0, active = 0, covered = 0
  for (const code of codes) {
    const r = flow.get(code)
    if (!r) { active++; continue }
    if (!(r.amount > 0)) continue
    active++
    if (r.main === null) continue
    covered++
    main += r.main
    amount += r.amount
  }
  if (!active || covered < active * 0.9 || amount <= 0) return { mainNet: null, mainNetPct: null }
  return { mainNet: main, mainNetPct: Math.round(main / amount * 1e4) / 100 }
}

/**
 * 个股多日主力净额排行：dates 为窗口内交易日（升序，必须每天都有存档）；只收每天都有资金数据的股票。
 * 返回 { inflow, outflow }，每项 { code, name, price, pct, amount, value, inflowDays }（value 为窗口主力净额合计，元；price / pct / amount 为最后一天）。
 */
export function stockNetWindow(flows, limit = 50) {
  const last = flows.at(-1)
  const rows = []
  for (const [code, r] of last.rows) {
    let value = 0, inflowDays = 0, ok = true
    for (const f of flows) {
      const d = f.rows.get(code)
      if (!d || d.main === null) { ok = false; break }
      value += d.main
      if (d.main > 0) inflowDays++
    }
    if (ok) rows.push({ code, name: r.name, price: r.price, pct: r.pct, amount: r.amount, value, inflowDays })
  }
  return {
    inflow: rows.filter(r => r.value > 0).sort((a, b) => b.value - a.value).slice(0, limit),
    outflow: rows.filter(r => r.value < 0).sort((a, b) => a.value - b.value).slice(0, limit),
  }
}
