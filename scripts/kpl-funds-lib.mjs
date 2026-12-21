// 资金页纯解析：金额保留元，空值保留 null；不混用不同供应商口径。
import { isTradingDay, prevTradingDay } from './market-mood-lib.mjs'

export const validDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s
export const numberOrNull = (x) => (typeof x !== 'number' && typeof x !== 'string') || String(x).trim() === '' || !Number.isFinite(Number(x)) ? null : Number(x)

/** clist 没有日期，只能在北京时间当日收盘后接纳。FORCE 仅探测，不发布。 */
export function collectionWindow(now = new Date()) {
  const bj = new Date(now.getTime() + 8 * 3600e3)
  const today = bj.toISOString().slice(0, 10)
  const ready = isTradingDay(today) && bj.getUTCHours() * 60 + bj.getUTCMinutes() >= 910
  return { today, ready, date: ready ? today : prevTradingDay(today) }
}

export const historyUrl = 'https://push2his.eastmoney.com/api/qt/stock/fflow/daykline/get?' + new URLSearchParams({ lmt: '0', klt: '101', secid: '1.000001', secid2: '0.399001', fields1: 'f1,f2,f3,f7', fields2: 'f51,f52,f53,f54,f55,f56,f57' })
/** 按请求的 fields2 顺序：日期、主力、小单、中单、大单、超大单；f57 不参与计算。 */
export function parseHistory(body, date) {
  const lines = body?.data?.klines
  if (body?.rc !== 0 || !Array.isArray(lines) || !lines.length) throw new Error('资金历史为空')
  const seen = new Set()
  const rows = lines.map((line) => {
    if (typeof line !== 'string') throw new Error('资金历史格式异常')
    const f = line.split(',')
    if (f.length < 6 || !validDate(f[0]) || !isTradingDay(f[0]) || f[0] > date || seen.has(f[0])) throw new Error('资金历史日期异常')
    seen.add(f[0])
    const [main, small, medium, large, superLarge] = f.slice(1, 6).map(numberOrNull)
    // 主力应为大单与超大单之和；不符时拒绝发布，防止字段顺序变化。
    if (main !== null && large !== null && superLarge !== null && Math.abs(main - large - superLarge) > Math.max(10, Math.abs(main) * 1e-5)) throw new Error('主力资金字段口径校验失败')
    return { date: f[0], main, small, medium, large, superLarge }
  }).sort((a, b) => a.date.localeCompare(b.date))
  if (rows.at(-1).date !== date || rows.at(-1).main === null) throw new Error('资金历史尚未更新到目标交易日')
  return rows.slice(-250)
}

export function parseRanking(body, kind, direction) {
  const rows = body?.data?.diff
  const count = kind === 'stock' ? 30 : 15
  if (body?.rc !== 0 || !Array.isArray(rows) || rows.length !== count || !Number.isInteger(body.data.total) || body.data.total < count) throw new Error('资金排行条数不足')
  const seen = new Set()
  return rows.map((r, i) => {
    const main = numberOrNull(r.f62)
    if (!(kind === 'stock' ? /^\d{6}$/ : /^BK\d{4}$/).test(r.f12) || typeof r.f14 !== 'string' || !r.f14.trim() || seen.has(r.f12) || main === null) throw new Error('资金排行字段异常')
    if ((direction === 'inflow' ? main < 0 : main > 0) || (i && (direction === 'inflow' ? main > numberOrNull(rows[i - 1].f62) : main < numberOrNull(rows[i - 1].f62)))) throw new Error('资金排行顺序或方向异常')
    seen.add(r.f12)
    return { code: r.f12, name: r.f14.trim(), pct: numberOrNull(r.f3), main, mainRatio: numberOrNull(r.f184), superLarge: numberOrNull(r.f66), large: numberOrNull(r.f72), amount: numberOrNull(r.f6), industry: typeof r.f100 === 'string' && r.f100.trim() && r.f100.trim() !== '-' ? r.f100.trim() : null } // 东财用「-」表示没有
  })
}

export function buildSnapshot(raw, date, generatedAt) {
  if (!validDate(date) || !isTradingDay(date)) throw new Error('目标日期异常')
  const history = parseHistory(raw.history, date)
  return {
    version: 1, asOf: date, generatedAt, history,
    stocks: { inflow: parseRanking(raw.stockIn, 'stock', 'inflow'), outflow: parseRanking(raw.stockOut, 'stock', 'outflow') },
    industries: { inflow: parseRanking(raw.industryIn, 'industry', 'inflow'), outflow: parseRanking(raw.industryOut, 'industry', 'outflow') },
    sources: [{ label: '东方财富 · 沪深资金历史', url: historyUrl }, { label: '东方财富 · 资金排行历史来源', url: 'https://data.eastmoney.com/zjlx/' }],
  }
}

/** 保留排行容器，空排行的原因随快照发布。日期仍由资金历史的最新观测校验。 */
export function buildHistorySnapshot(rawHistory, date, generatedAt) {
  if (!validDate(date) || !isTradingDay(date)) throw new Error('目标日期异常')
  return {
    version: 1, asOf: date, generatedAt, history: parseHistory(rawHistory, date),
    stocks: { inflow: [], outflow: [] },
    industries: { inflow: [], outflow: [] },
    unavailable: { rankings: '个股和行业主力资金排行暂不可用，历史曲线仍按交易日更新。' },
    sources: [{ id: 'eastmoney-market-funds', label: '东方财富 · 沪深资金历史', url: historyUrl }],
  }
}

export const SINA_FLOW_URL = 'https://vip.stock.finance.sina.com.cn/moneyflow/#!ssggzj'

/**
 * 新浪口径的四张排行：个股取当日个股资金存档（data-raw/stock-flow，kpl-plates 写入）主力净额前 30 / 后 30；
 * 行业取开盘啦板块页同日的申万二级行业主力净额（成分股合计）前 15 / 后 15。新浪不分超大单、大单，两列为 null。
 * flow: parseFlow 的结果；plates: kpl-plates.json。任何一侧不是 date 当天或条数不足就抛错（不发布半份排行）。
 */
export function sinaRankings(flow, plates, date) {
  if (flow?.date !== date) throw new Error(`个股资金存档不是 ${date}`)
  if (plates?.asOf !== date || !Array.isArray(plates.industry)) throw new Error(`板块数据不是 ${date}`)
  const stocks = [...flow.rows.values()].filter(r => r.main !== null && r.amount > 0)
  const stockRow = r => ({ code: r.code, name: r.name, pct: r.pct, main: r.main, mainRatio: r.mainRatio, superLarge: null, large: null, amount: r.amount, industry: r.industry ?? null })
  const stockIn = stocks.filter(r => r.main > 0).sort((a, b) => b.main - a.main).slice(0, 30).map(stockRow)
  const stockOut = stocks.filter(r => r.main < 0).sort((a, b) => a.main - b.main).slice(0, 30).map(stockRow)
  const boards = plates.industry.filter(b => typeof b.mainNet === 'number' && Number.isFinite(b.mainNet))
  const boardRow = b => ({ code: b.code, name: b.name, pct: b.pct ?? null, main: Math.round(b.mainNet * 1e8), mainRatio: b.mainNetPct ?? null, superLarge: null, large: null, amount: typeof b.amount === 'number' ? Math.round(b.amount * 1e8) : null, industry: null })
  const indIn = boards.filter(b => b.mainNet > 0).sort((a, b) => b.mainNet - a.mainNet).slice(0, 15).map(boardRow)
  const indOut = boards.filter(b => b.mainNet < 0).sort((a, b) => a.mainNet - b.mainNet).slice(0, 15).map(boardRow)
  if (stockIn.length < 30 || stockOut.length < 30 || indIn.length < 15 || indOut.length < 15) throw new Error('新浪资金排行条数不足')
  return { stocks: { inflow: stockIn, outflow: stockOut }, industries: { inflow: indIn, outflow: indOut } }
}
