// 指数月线与 PE：给「宏观温度 → 估值位置」用。
// 价格从雅虎财经自动拉取（月收盘，取全部历史）。
// 指数自己的 PE 没有免费接口，所以对有成分股名单的指数（NDX、SOX），逐只拉成分股的 Forward / 滚动 PE 和市值，
// 用市值加权的调和平均汇总成指数 PE，每次更新写入当月一个点，历史从第一次运行起逐月积累。
// 没有成分股名单的指数，Forward PE 仍可手动录入（npm run index:fpe）。
import { CSI300_MEMBERS, CSI500_MEMBERS, CHINEXT_MEMBERS } from './indexMembersCn.mjs'
import { SPX_MEMBERS, SPX_ASOF, SPX_SOURCE, SPX_SECTORS } from './sp500Members.mjs'
import { MAP_SYMBOLS, buildMaps } from './usMaps.mjs'
import { CSI300_INFO } from './heatmapCnHk.mjs'
import { yahooBarDate } from '../scripts/lib/yahoo-bar-date.mjs'
import { latestReadySession } from '../scripts/lib/trading-calendar.mjs'
const TIMEOUT_MS = 12000
const UA = { 'User-Agent': 'Mozilla/5.0' }

// NDX采用2026-10-09 Invesco官方QQQ权益持仓代理，2026-10-13核验；101只证券去掉GOOG重复股类后为100家公司。不是Nasdaq官方权重导出；SOX仍取主要成分。
export const NDX_MEMBERS = ["AAPL", "ABNB", "ADBE", "ADI", "ADP", "ADSK", "AEP", "ALAB", "ALNY", "AMAT", "AMD", "AMGN", "AMZN", "APP", "ARM", "ASML", "AVGO", "AXON", "BKNG", "BKR", "CCEP", "CDNS", "CEG", "CMCSA", "COST", "CPRT", "CRWD", "CRWV", "CSCO", "CSX", "CTAS", "DASH", "DDOG", "DXCM", "EXC", "FANG", "FAST", "FER", "FTNT", "GEHC", "GILD", "GOOGL", "HON", "HONA", "IDXX", "INTC", "INTU", "ISRG", "KDP", "KLAC", "LIN", "LITE", "LRCX", "MAR", "MCHP", "MDLZ", "MELI", "META", "MNST", "MPWR", "MRNA", "MRVL", "MSFT", "MSTR", "MU", "NBIS", "NFLX", "NVDA", "NXPI", "ODFL", "ORLY", "PANW", "PAYX", "PCAR", "PDD", "PEP", "PLTR", "PYPL", "QCOM", "REGN", "RKLB", "ROP", "ROST", "SBUX", "SHOP", "SNDK", "SNPS", "SPCX", "STX", "TER", "TMUS", "TRI", "TSLA", "TTWO", "TXN", "VRTX", "WDAY", "WDC", "WMT", "XEL"]
export const SOX_MEMBERS = ['NVDA', 'AVGO', 'AMD', 'TSM', 'ASML', 'QCOM', 'TXN', 'INTC', 'MU', 'AMAT', 'LRCX', 'KLAC', 'ADI', 'MRVL', 'NXPI', 'MCHP', 'ON', 'TER', 'MPWR', 'ARM', 'SWKS', 'QRVO', 'ENTG']
export { SPX_MEMBERS, SPX_ASOF, SPX_SOURCE }
const SIBLIS = { hsi: 'HSI', sse: 'SSE' }
const SIBLIS_TABLE = 'https://siblisresearch.com/data/pe-ratios-by-country/'

export function siblisMonthEnd(html) {
  const date = html.match(/"temporalCoverage"\s*:\s*"[^"]+\/(\d{4}-\d{2}-\d{2})"/)?.[1]
  const table = [...html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)].map(m => m[1])
    .find(t => t.includes('Trailing P/E') && t.includes('Forward P/E'))
  if (!date || !table) throw new Error('Siblis 月表缺日期或表头')
  const month = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(date))
  const header = table.match(/<thead>([\s\S]*?)<\/thead>/i)?.[1] ?? ''
  const forwardMonth = header.match(/<th[^>]*class="n sep"[^>]*>([^<]*)<\/th>/)?.[1].trim()
  if (forwardMonth !== month) throw new Error('Siblis 月表日期与预测列不符')
  const rows = [...table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(m => m[1])
  const result = {}
  for (const [key, index] of [['hsi', 'Hang Seng Index'], ['sse', 'SSE Composite Index']]) {
    const row = rows.find(r => r.includes(`<em>${index}</em>`))
    const value = Number(row?.match(/<td class="n now sep">\s*<span[^>]*>([\d.]+)<\/span>/)?.[1])
    if (!(value > 0)) throw new Error(`Siblis 月表缺 ${index} 预测值`)
    result[key] = [date, value]
  }
  return result
}

export async function refreshSiblisRefs(out, previous, warnings) {
  const keys = Object.keys(SIBLIS).filter(key => out[key] && !previous?.indexes?.[key]?.ref?.manual)
  if (!keys.length) return
  let monthly
  try {
    const res = await fetch(SIBLIS_TABLE, { signal: AbortSignal.timeout(TIMEOUT_MS) })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    monthly = siblisMonthEnd(await res.text())
  } catch (e) { warnings.push(`Siblis 月表：${e.message}`) }
  for (const key of keys) {
    const points = new Map(previous?.indexes?.[key]?.ref?.points)
    try {
      const history = await fetchSiblis(SIBLIS[key])
      for (const [day, value] of history) points.set(day, value)
    } catch (e) { warnings.push(e.message) }
    if (monthly) points.set(...monthly[key])
    if (points.size) out[key].ref = { source: 'Siblis Research', points: [...points].sort(([a], [b]) => a.localeCompare(b)) }
  }
}
async function fetchSiblis(ticker) {
  const res = await fetch(`https://siblisresearch.supabase.co/functions/v1/free-data-api/v1/${ticker}/pe-forward`, { signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!res.ok) throw new Error(`Siblis ${ticker}: HTTP ${res.status}`)
  const points = ((await res.json()).data ?? []).map(d => [d['trading_day (EOD)'], d.value]).filter(([d, v]) => d && Number.isFinite(v)).sort((a, b) => a[0].localeCompare(b[0]))
  if (!points.length) throw new Error(`Siblis ${ticker}: 无数据`)
  return points
}
// History of Market：接口里的 `forward` / sectors.*.series 是第三方终端授权序列（display only，不在 CC BY 4.0 内，禁止再分发），本站不再写入 public/data。
// 可再分发的是同接口的 `forwardOwn`（站方按 ETF 持仓自算的 FY1/FY2 混合预期，日频，自 2026-08-05；数据 CC BY 4.0），按周取末值另存为 refOwn，与旧终端序列不拼接。
const HOM_OWN_FROM = '2026-08-05'
const HOM = {
  ndx: { url: 'https://historyofmarket.com/api/ndx/forward-pe.json', pickOwn: d => d.forwardOwn, cap: 150 },
  spx: { url: 'https://historyofmarket.com/api/sp500/forward-pe.json', pickOwn: d => d.forwardOwn, cap: 60 },
  sox: { url: 'https://historyofmarket.com/api/sectors/forward-pe.json', pickOwn: d => d.sectors?.sox?.forwardOwn, cap: 50 },
}
/** 旧版曾把授权终端序列写成 ref.source；识别后勿再沿用或合并回 public/data */
export const HOM_LICENSED_REF_SOURCE = 'History of Market（historyofmarket.com，CC BY 4.0）：12 个月一致预期 Forward PE，周度（标普 500 自 1990 年，NDX、SOX 自 2011 年）'
export const HOM_OWN_SOURCE = 'History of Market（historyofmarket.com，CC BY 4.0）自算 Forward PE：FY1/FY2 混合预期按已公布 ETF 持仓加权，日频按周取末值；自 2026-08-05 起，与终端授权序列口径不同、不拼接。接口声明：Licensed terminal series（forward）display only, do not redistribute；本站只发布 forwardOwn。'
export const HOM_OWN_LICENSE = 'Data (/api/**.json): CC BY 4.0（forward / sectors.*.series 除外：Licensed terminal series, display only, do not redistribute）. Attribution: History of Market (historyofmarket.com).'
/** @deprecated 名称保留给旧测试/引用；已不再拉取授权终端序列 */
export const HOM_SOURCE = HOM_OWN_SOURCE

/** 日度 points → 每周最后一个交易日（与 weeklyPoints 同周界） */
export function weeklyLastOwn(rows) {
  return weeklyPoints(rows)
}

export function parseHomOwnBody(body, { pickOwn, cap }) {
  const license = typeof body?._license === 'string' ? body._license : HOM_OWN_LICENSE
  const exception = body?._license_exceptions?.forward
    ?? body?._license_exceptions?.['sectors.*.series']
    ?? 'Licensed terminal series (third-party data): display only. Not covered by CC BY 4.0; do not redistribute.'
  const raw = pickOwn(body) ?? []
  const daily = raw
    .filter(p => p?.date >= HOM_OWN_FROM && Number(p.value) > 0 && Number(p.value) <= cap)
    .map(p => [p.date, Number(p.value)])
    .sort((a, b) => a[0].localeCompare(b[0]))
  const weekly = weeklyLastOwn(daily)
  // 跳变剔除改到 buildIndexSnapshot：须 spx/ndx/sox 同日齐跳才丢，单指数尖刺保留
  if (weekly.length < 4) throw new Error('History of Market forwardOwn 不足')
  return {
    points: weekly,
    source: HOM_OWN_SOURCE,
    from: HOM_OWN_FROM,
    license,
    licenseException: exception,
    method: body?.source?.forwardOwnMethod ?? 'Blended forward 12M: FY1/FY2 consensus net income weighted by published ETF holdings; one point per day.',
    updated: typeof body?.updated === 'string' ? body.updated : null,
  }
}

export async function fetchHistoryOfMarketOwn(key) {
  const cfg = HOM[key]
  if (!cfg) throw new Error(`未知 History of Market 指数 ${key}`)
  const res = await fetch(cfg.url, { signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!res.ok) throw new Error(`History of Market ${key}: HTTP ${res.status}`)
  return parseHomOwnBody(await res.json(), cfg)
}

// 纳指 100 另两条 CC BY 序列（同站数据，不含授权例外的 `forward` 键）：
// - forward-pe.json 的 `trailing`：站方按成分股每日计算的滚动 PE，自 2026-05-11 起，未回填更早历史；按周取末值。
// - driver-decomp.json 的 `series[].endingPE`：2002 年起每年年末的 12 个月远期 PE（终端一致预期口径，与 forwardOwn 口径不同，站方称两者相差 3% 以内）。
export const HOM_NDX_TRAILING_SOURCE = 'History of Market（historyofmarket.com，CC BY 4.0）纳指 100 滚动 PE：100 只成分股按市值加权 Σ(w·P)/Σ(w·TTM EPS)，日频按周取末值；站方自 2026-05-11 起计算，未回填更早历史。'
export const HOM_NDX_YEAR_END_SOURCE = 'History of Market（historyofmarket.com，CC BY 4.0）纳指 100 估值驱动拆解：每年年末 12 个月远期 PE（终端一致预期口径），与 forwardOwn 不拼接。'
const HOM_NDX_TRAILING_URL = 'https://historyofmarket.com/api/ndx/forward-pe.json'
const HOM_NDX_YEAR_END_URL = 'https://historyofmarket.com/api/ndx/driver-decomp.json'

export function parseHomTrailingBody(body) {
  const daily = (Array.isArray(body?.trailing) ? body.trailing : [])
    .filter(p => /^\d{4}-\d{2}-\d{2}$/.test(p?.date) && Number(p.value) > 0 && Number(p.value) <= 150)
    .map(p => [p.date, Number(p.value)])
    .sort((a, b) => a[0].localeCompare(b[0]))
  const points = weeklyPoints(daily)
  if (points.length < 4) throw new Error('History of Market 纳指滚动 PE 不足')
  const coverage = Number(body?.current?.trailingCoverage)
  return {
    source: HOM_NDX_TRAILING_SOURCE, points,
    ...(Number.isFinite(coverage) && coverage > 0 && coverage <= 100 ? { coverage: Math.round(coverage * 10) / 1000 } : {}),
    ...(typeof body?.updated === 'string' ? { updated: body.updated } : {}),
  }
}

export function parseHomYearEndBody(body) {
  const points = (Array.isArray(body?.series) ? body.series : [])
    .filter(r => Number.isInteger(r?.year) && r.year >= 1990 && Number(r.endingPE) > 0 && Number(r.endingPE) <= 150)
    .map(r => [`${r.year}-12-31`, Number(r.endingPE)])
    .sort((a, b) => a[0].localeCompare(b[0]))
  if (points.length < 10) throw new Error('History of Market 纳指年末远期 PE 不足')
  return {
    source: HOM_NDX_YEAR_END_SOURCE, points,
    method: typeof body?.source?.pe === 'string' ? body.source.pe : '12-month forward consensus P/E, year-end',
    ...(typeof body?.updated === 'string' ? { updated: body.updated } : {}),
  }
}

async function fetchJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json()
}

/** @deprecated 勿再调用：会拉取不可再分发的授权终端序列 */
export async function fetchHistoryOfMarket(key) {
  throw new Error(`History of Market ${key}: 授权终端 forward 序列已停发，请改用 fetchHistoryOfMarketOwn / refOwn`)
}

/** 美股成分股 GICS 一级行业：标普 500 取公开成分表；纳指 100 里不在标普 500 的公司手工补齐（按其 GICS 分类） */
const EXTRA_SECTORS = {
  ALAB: 'Information Technology', ALNY: 'Health Care', ARM: 'Information Technology', ASML: 'Information Technology',
  CCEP: 'Consumer Staples', CRWV: 'Information Technology', FER: 'Industrials', MELI: 'Consumer Discretionary',
  MSTR: 'Information Technology', NBIS: 'Information Technology', PDD: 'Consumer Discretionary', RKLB: 'Industrials',
  SHOP: 'Information Technology', SPCX: 'Industrials', TRI: 'Industrials', TSM: 'Information Technology',
}
export const US_SECTORS = { ...SPX_SECTORS, ...EXTRA_SECTORS }
const US_KEYS = new Set(['ndx', 'sox', 'spx'])
/** 成分股的行业（热力图分组）；沪深 300 另换成中文名（雅虎只给英文名） */
export function memberExtra(key, code) {
  if (US_KEYS.has(key)) return US_SECTORS[code] ? { sector: US_SECTORS[code] } : {}
  const cn = key === 'csi300' ? CSI300_INFO[code.split('.')[0]] : undefined
  return cn ? { name: cn[0], sector: cn[1] } : {}
}

const MEMBERS = { ndx: NDX_MEMBERS, sox: SOX_MEMBERS, spx: SPX_MEMBERS, csi300: CSI300_MEMBERS, csi500: CSI500_MEMBERS, chinext: CHINEXT_MEMBERS }

/** 要跟踪的指数；group 决定表格分组，顺序即显示顺序 */
export const INDEXES = [
  { key: 'ndx', symbol: '^NDX', name: '纳斯达克 100', group: '美股', note: '科技与成长权重最高；本站 NDX 公司库的对应指数',
    links: [{ label: 'Finviz 估值热力图', url: 'https://finviz.com/map?t=sec_ndx&st=fpe' }] },
  { key: 'sox', symbol: '^SOX', name: '费城半导体 SOX', group: '美股', note: '半导体周期的温度计，波动是纳指的两倍以上' },
  { key: 'spx', symbol: '^GSPC', name: '标普 500', group: '美股', note: `美股大盘基准；Forward PE 由成分代理名单汇总（asOf ${SPX_ASOF}；${SPX_SOURCE}）`,
    links: [{ label: 'Finviz 估值热力图', url: 'https://finviz.com/map?st=fpe' }] },
  { key: 'rsp', symbol: '^SPXEW', name: '标普 500 等权重 SPW', group: '美股', note: '500 家各占相同权重（彭博代码 SPW），不被大科技股拉着走；没有可用的 Forward PE 历史，只看价格位置',
    links: [{ label: '彭博 SPW 行情（含 Forward PE 图）', url: 'https://www.bloomberg.com/quote/SPW:IND' }, { label: 'Yahoo ^SPXEW', url: 'https://finance.yahoo.com/quote/%5ESPXEW' }] },
  { key: 'rut', symbol: '^RUT', name: '罗素 2000', group: '美股', note: '小盘股，对利率和信用更敏感；没有可用的 Forward PE 历史，只看价格位置' },
  { key: 'hsi', symbol: '^HSI', name: '恒生指数', group: '港股', note: '' },
  { key: 'sse', symbol: '000001.SS', name: '上证指数', group: 'A 股', note: '' },
  { key: 'csi300', tencent: 'sh000300', symbol: '000300.SS', name: '沪深 300', group: 'A 股', note: '沪深两市最大的 300 家，A 股大盘基准；Forward PE 由成分股汇总，走势线是中证指数官网公布的滚动 PE（2011 年起）' },
  { key: 'csi500', tencent: 'sh000905', symbol: '000905.SS', name: '中证 500', group: 'A 股', note: '剔除沪深 300 后市值居前的 500 家，中盘代表；Forward PE 由成分股汇总，走势线是中证指数官网公布的滚动 PE（2011 年起）' },
  { key: 'chinext', tencent: 'sz399006', symbol: '399006.SZ', name: '创业板指', group: 'A 股', note: '创业板中市值最大、流动性最好的 100 家（新能源、医药、电子居多）；Forward PE 由成分股汇总，暂无长历史，随每月更新逐点积累' },
  { key: 'csiMedicine', tencent: 'sh000991', symbol: '000991.SS', name: '全指医药', group: 'A 股行业', note: '中证全指医药卫生指数（000991）；只比较真实指数价格，暂无同口径PE历史。' },
  { key: 'csiBank', tencent: 'sz399986', symbol: '399986.SZ', name: '中证银行', group: 'A 股行业', note: '中证银行指数（399986）；非银行ETF净值。暂无同口径PE历史。' },
  { key: 'csiBroker', tencent: 'sz399975', symbol: '399975.SZ', name: '证券公司', group: 'A 股行业', note: '中证全指证券公司指数（399975）；只比较真实指数价格，暂无同口径PE历史。' },
  { key: 'csiConsumption', tencent: 'sh000932', symbol: '000932.SS', name: '中证主要消费', group: 'A 股行业', note: '中证主要消费指数（000932）；与全指可选消费、全指主要消费不同，不能互相代替。暂无同口径PE历史。' },
]

// 中证指数官网按日公布的滚动 PE（沪深 300、中证 500），2011 年起；日度太密，取每周最后一个交易日
const CSINDEX_PE = { csi300: '000300', csi500: '000905' }
export const CSINDEX_SOURCE = '中证指数官网（csindex.com.cn）：指数滚动 PE（TTM），2011 年起，按周取点'
export function weeklyPoints(rows) {
  const byWeek = new Map()
  for (const [d, v] of rows) {
    const t = new Date(`${d}T00:00:00Z`)
    const monday = new Date(t.getTime() - ((t.getUTCDay() + 6) % 7) * 86400000).toISOString().slice(0, 10)
    byWeek.set(monday, [d, v])
  }
  return [...byWeek.values()]
}

/**
 * 周度 Forward PE 尖刺候选日：相对前周 |Δ|≥threshold，且次周反向跳回 ≥0.7×threshold。
 * 与 scrubWeeklyJumps 同一判定；单独导出以便跨指数求交集。
 */
export function weeklyJumpDates(points, { threshold = 0.1 } = {}) {
  const dates = new Set()
  if (!Array.isArray(points) || points.length < 3) return dates
  let prev = points[0]
  for (let i = 1; i < points.length; i++) {
    const cur = points[i]
    const next = points[i + 1]
    const chg = (cur[1] - prev[1]) / prev[1]
    if (next && Math.abs(chg) >= threshold) {
      const reb = (next[1] - cur[1]) / cur[1]
      if (Math.sign(chg) !== Math.sign(reb) && Math.abs(reb) >= threshold * 0.7) {
        dates.add(cur[0])
        continue
      }
    }
    prev = cur
  }
  return dates
}

/**
 * 至少 minSeries 条序列同时出现的尖刺日（默认 3：spx/ndx/sox 齐跳才剔除）。
 * 单指数独跳（如 sox 2026-11-06）视为真实波动，不进集合。
 */
export function sharedWeeklyJumpDates(seriesList, { threshold = 0.1, minSeries = 3 } = {}) {
  if (!Array.isArray(seriesList) || seriesList.length < minSeries) return new Set()
  const sets = seriesList.map(pts => weeklyJumpDates(pts, { threshold }))
  const [first, ...rest] = sets
  return new Set([...first].filter(d => rest.every(s => s.has(d))))
}

/**
 * 周度 Forward PE 跳变门禁：丢掉尖刺周。
 * onlyDates：若给出 Set，只剔除其中的候选日（生产路径用三指数交集）；缺省则剔除全部候选（单测 / 旧行为）。
 * 例：2026-11-20 spx/ndx/sox 同跌约 12%、次周反弹——齐跳才丢；sox 独跳 11-06 保留。
 */
export function scrubWeeklyJumps(points, { threshold = 0.1, onlyDates = null } = {}) {
  if (!Array.isArray(points) || points.length < 3) return { points: points ?? [], warnings: [] }
  const keep = [points[0]]
  const warnings = []
  for (let i = 1; i < points.length; i++) {
    const prev = keep.at(-1)
    const cur = points[i]
    const next = points[i + 1]
    const chg = (cur[1] - prev[1]) / prev[1]
    if (next && Math.abs(chg) >= threshold) {
      const reb = (next[1] - cur[1]) / cur[1]
      if (Math.sign(chg) !== Math.sign(reb) && Math.abs(reb) >= threshold * 0.7) {
        if (onlyDates == null || onlyDates.has(cur[0])) {
          warnings.push(`${cur[0]} 周度值相对前周 ${(chg * 100).toFixed(1)}%、次周又 ${(reb * 100).toFixed(1)}%，疑似源数据异常，已跳过`)
          continue
        }
      }
    }
    keep.push(cur)
  }
  return { points: keep, warnings }
}
export async function fetchCsindexPe(code) {
  const end = new Date().toISOString().slice(0, 10).replaceAll('-', '')
  const res = await fetch(`https://www.csindex.com.cn/csindex-home/perf/index-perf?indexCode=${code}&startDate=20040101&endDate=${end}`, { headers: UA, signal: AbortSignal.timeout(TIMEOUT_MS * 2) })
  if (!res.ok) throw new Error(`中证指数 ${code}: HTTP ${res.status}`)
  const rows = ((await res.json()).data ?? []).filter(r => r.peg > 0 && r.tradeDate).map(r => [`${r.tradeDate.slice(0, 4)}-${r.tradeDate.slice(4, 6)}-${r.tradeDate.slice(6, 8)}`, r.peg]).sort((a, b) => a[0].localeCompare(b[0]))
  const points = weeklyPoints(rows)
  if (points.length < 100) throw new Error(`中证指数 ${code}: 数据不足`)
  return points
}

/**
 * 市值加权调和平均 PE：= Σ市值 ÷ Σ(市值/PE)，相当于"成分股总市值 ÷ 总盈利"。
 * 亏损股（PE < 0，雅虎对预期亏损给负的 Forward PE）按负盈利计入，不剔除——剔除会同时去掉市值和亏损，系统性压低指数 PE；
 * PE 缺失（雅虎对 TTM 亏损不给 trailingPE）只能不计入，体现在 covered 里。总盈利 ≤ 0 时 PE 无意义，返回 null。
 */
export function weightedPe(rows, field) {
  const ok = rows.filter(r => r.mcap > 0 && Number.isFinite(r[field]) && r[field] !== 0)
  if (!ok.length) return null
  const cap = ok.reduce((a, r) => a + r.mcap, 0)
  const earn = ok.reduce((a, r) => a + r.mcap / r[field], 0)
  if (!(earn > 0)) return null
  return { pe: cap / earn, covered: cap / rows.reduce((a, r) => a + (r.mcap || 0), 0), count: ok.length, losers: ok.filter(r => r[field] < 0).length }
}

/**
 * 同一公司的多类股：雅虎给每一类都报整家公司的总市值（GOOGL、GOOG 各约 3.4 万亿美元），
 * 直接相加会把市值和盈利都算两遍。每组只留第一类（主类），其余记在 alsoListed。
 */
export const SHARE_CLASS_GROUPS = [['GOOGL', 'GOOG'], ['BRK.B', 'BRK.A'], ['FOXA', 'FOX'], ['NWSA', 'NWS'], ['BF.B', 'BF.A']]
export function dedupeShareClasses(rows) {
  const drop = new Map()
  for (const group of SHARE_CLASS_GROUPS) {
    const present = group.filter(c => rows.some(r => r.code === c))
    for (const c of present.slice(1)) drop.set(c, present[0])
  }
  const also = new Map()
  for (const [c, keep] of drop) also.set(keep, [...(also.get(keep) ?? []), c])
  return rows.filter(r => !drop.has(r.code)).map(r => (also.has(r.code) ? { ...r, alsoListed: also.get(r.code) } : r))
}

/** 名单代码 → 雅虎代码：雅虎多类股用连字符（BRK.B → BRK-B、BF.B → BF-B），不换会整只取不到 */
export const yahooSymbol = code => (/^[A-Z]+\.[A-Z]$/.test(code) ? code.replace('.', '-') : code)

export function medianOf(rows, field) {
  const v = rows.map(r => r[field]).filter(x => x > 0 && Number.isFinite(x)).sort((a, b) => a - b)
  if (!v.length) return null
  return v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2
}

export const round = (x, n = 2) => Math.round(x * 10 ** n) / 10 ** n

/**
 * 雅虎 chart → [[日期, 收盘]]。日期按交易所当地时间取（见 yahooBarDate）：月线标成当月 1 日（美股、港股、A 股一致），
 * 末尾可能多一行当日最新价（标当天日期）；同月取最后一条由下游 monthlySeries 负责。
 */
export function parseMonthly(json) {
  const r = json.chart.result[0]
  const close = r.indicators.quote[0].close
  const rows = r.timestamp.map((t, i) => [yahooBarDate(t, r.meta), close[i]]).filter(([, v]) => v !== null && Number.isFinite(v))
  const latestTime = r.meta.regularMarketTime ?? null
  return { rows: rows.map(([d, v]) => [d, round(v, 2)]), latestTime, latestDate: latestTime ? yahooBarDate(latestTime, r.meta) : null }
}

// 注意：range=max 时雅虎会把月线悄悄合并成季线，所以用 period1/period2 取真正的月线
async function fetchMonthly(symbol) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?period1=0&period2=${Math.floor(Date.now() / 1000)}&interval=1mo`
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!res.ok) throw new Error(`${symbol}: HTTP ${res.status}`)
  return parseMonthly(await res.json())
}

/** 雅虎没有沪深 300、中证 500、创业板指的历史（只返回当天一个点），月线改用腾讯行情；每行 [日期, 开, 收, 高, 低, 量]，最后一行是当月未收盘的最新价 */
export async function fetchTencentMonthly(code) {
  const res = await fetch(`https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${code},month,,,800,qfq`, { headers: UA, signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!res.ok) throw new Error(`${code}: HTTP ${res.status}`)
  const k = (await res.json()).data?.[code]
  const raw = k?.month ?? k?.qfqmonth ?? []
  const rows = raw.map(r => [r[0], round(Number(r[2]), 2)]).filter(([, v]) => Number.isFinite(v) && v > 0)
  return { rows, latestTime: null, latestDate: null }
}

/** 近 N 年日收盘，用来把半年一个点的参考序列估算成每天一个点 */
async function fetchDaily(symbol, years = 5) {
  const now = Math.floor(Date.now() / 1000)
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?period1=${now - years * 366 * 86400}&period2=${now}&interval=1d`
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!res.ok) throw new Error(`${symbol}: HTTP ${res.status}`)
  return parseMonthly(await res.json()).rows
}

/** 腾讯指数近几日日收盘 */
async function fetchTencentDaily(code) {
  const res = await fetch(`https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${code},day,,,15,qfq`, { headers: UA, signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!res.ok) throw new Error(`${code}: HTTP ${res.status}`)
  const k = (await res.json()).data?.[code]
  return (k?.day ?? k?.qfqday ?? []).map(r => [r[0], round(Number(r[2]), 2)]).filter(([, v]) => Number.isFinite(v) && v > 0)
}

const CLOSED_AFTER = { us: '16:30', hk: '16:30', cn: '15:30' }
/** 指数所在市场最近一个已收盘的交易日。排程常晚几小时，会撞上 A 股、港股盘中 */
export function indexClosedDay(symbol, now = new Date()) {
  const market = symbol === '^HSI' ? 'hk' : /\.(SS|SZ)$/.test(symbol) ? 'cn' : 'us'
  return latestReadySession(market, now, CLOSED_AFTER[market])
}

/** 末行是盘中价时，换成最近一个已收盘日的收盘；刚进新月、还没有收盘价时只留到上月 */
export function settleMonthly(rows, latestDate, closed, daily, saved = null) {
  const date = latestDate ?? rows[rows.length - 1][0]
  if (date <= closed) return { rows, latest: { date, value: rows[rows.length - 1][1] } }
  let last = daily.filter(r => r[0] <= closed).at(-1)
  // 来源漏了某天收盘（2026-12-22 雅虎多个指数为空），上次已经存下更近的收盘就沿用，不往回退
  if (saved && saved.date <= closed && (!last || saved.date > last[0])) last = [saved.date, saved.value]
  if (!last) throw new Error('盘中取数，找不到最近一个收盘价')
  const month = last[0].slice(0, 7)
  const kept = rows.filter(r => r[0].slice(0, 7) <= month && r[0] <= closed)
  return { rows: date.slice(0, 7) === month ? [...kept.filter(r => r[0] !== last[0]), last] : kept, latest: { date: last[0], value: last[1] } }
}

/** 雅虎的 quote 接口要 cookie + crumb */
async function yahooSession() {
  const r = await fetch('https://fc.yahoo.com', { headers: UA, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) })
  const cookie = (r.headers.getSetCookie?.() ?? []).map(c => c.split(';')[0]).join('; ')
  const res = await fetch('https://query1.finance.yahoo.com/v1/test/getcrumb', { headers: { ...UA, cookie }, signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!res.ok) throw new Error(`crumb: HTTP ${res.status}`)
  return { cookie, crumb: await res.text() }
}

/** 批量取个股：名称、市值、Forward PE、滚动 PE */
export async function fetchQuotes(symbols) {
  const { cookie, crumb } = await yahooSession()
  const out = new Map()
  const batches = []
  const back = new Map(symbols.map(c => [yahooSymbol(c), c]))
  const query = [...back.keys()]
  for (let i = 0; i < query.length; i += 40) batches.push(query.slice(i, i + 40))
  await Promise.all(batches.map(async batch => {
    const res = await fetch(`https://query1.finance.yahoo.com/v7/finance/quote?symbols=${batch.join(',')}&crumb=${encodeURIComponent(crumb)}`, { headers: { ...UA, cookie }, signal: AbortSignal.timeout(TIMEOUT_MS) })
    if (!res.ok) throw new Error(`quote: HTTP ${res.status}`)
    for (const q of (await res.json()).quoteResponse.result) out.set(back.get(q.symbol) ?? q.symbol, { code: back.get(q.symbol) ?? q.symbol, name: q.shortName ?? q.symbol, mcap: q.marketCap ?? 0, fwd: q.forwardPE ?? null, ttm: q.trailingPE ?? null, ...(q.netAssets ? { netAssets: q.netAssets } : {}) })
  }))
  return out
}

/** 拉取全部指数；某项失败时沿用 previous 里的旧数据并记入 warnings */
export async function buildIndexSnapshot(previous = null, now = new Date()) {
  const warnings = []
  const out = {}
  await Promise.all(INDEXES.map(async ix => {
    const old = previous?.indexes?.[ix.key]
    try {
      const raw = ix.tencent ? await fetchTencentMonthly(ix.tencent) : await fetchMonthly(ix.symbol)
      if (raw.rows.length < 24) throw new Error('历史数据不足')
      const closed = indexClosedDay(ix.symbol, now)
      const live = (raw.latestDate ?? raw.rows[raw.rows.length - 1][0]) > closed
      const { rows, latest } = settleMonthly(raw.rows, raw.latestDate, closed, !live ? [] : ix.tencent ? await fetchTencentDaily(ix.tencent) : await fetchDaily(ix.symbol, 0.1), old?.latest)
      out[ix.key] = { symbol: ix.symbol, name: ix.name, group: ix.group, note: ix.note, links: ix.links, priceSource: ix.tencent ? '腾讯证券指数月线（不含分红）' : 'Yahoo Finance 指数月线（不含分红）', latest, monthly: rows, fpe: old?.fpe ?? [] }
    } catch (e) {
      warnings.push(`${ix.name}：${e instanceof Error ? e.message : '拉取失败'}${old ? '，沿用旧数据' : ''}`)
      if (old) out[ix.key] = old
    }
  }))
  // 有成分股名单的指数：逐只取 PE，汇总后写入当月 Forward PE 点
  try {
    const symbols = [...new Set(Object.keys(MEMBERS).filter(k => out[k]).flatMap(k => MEMBERS[k]))]
    const quotes = await fetchQuotes(symbols)
    for (const key of Object.keys(MEMBERS)) {
      if (!out[key]) continue
      const members = dedupeShareClasses(MEMBERS[key].map(c => quotes.get(c)).filter(Boolean)).sort((a, b) => b.mcap - a.mcap)
      const fwd = weightedPe(members, 'fwd'), ttm = weightedPe(members, 'ttm')
      if (!fwd) { warnings.push(`${out[key].name}：成分股没有拿到 Forward PE`); continue }
      const date = new Date().toISOString().slice(0, 10)
      out[key].members = members.map(m => ({ ...m, mcap: round(m.mcap / 1e9, 1), fwd: m.fwd && round(m.fwd, 1), ttm: m.ttm && round(m.ttm, 1), ...memberExtra(key, m.code) }))
      out[key].agg = { date, fwd: round(fwd.pe, 1), fwdCovered: round(fwd.covered, 3), fwdCount: fwd.count, fwdLosers: fwd.losers, ttm: ttm && round(ttm.pe, 1), ttmCovered: ttm && round(ttm.covered, 3), medianFwd: round(medianOf(members, 'fwd'), 1), total: MEMBERS[key].length, got: members.length }
      setFpe({ indexes: out }, key, round(fwd.pe, 1), date, 'members')
    }
  } catch (e) {
    warnings.push(`成分股 PE：${e instanceof Error ? e.message : '拉取失败'}，沿用旧数据`)
    for (const key of Object.keys(MEMBERS)) if (out[key]) { out[key].members = previous?.indexes?.[key]?.members; out[key].agg = previous?.indexes?.[key]?.agg }
  }
  // 估值热力图的「全球（在美上市外国公司）」与「ETF」两张图：精选名单，失败沿用旧数据
  let maps = previous?.maps
  try {
    const q = await fetchQuotes(MAP_SYMBOLS)
    const built = buildMaps(q, new Date().toISOString().slice(0, 10))
    if (built.adr.members.length < 20 || built.etf.members.length < 20) throw new Error('取到的数量过少')
    maps = built
  } catch (e) {
    warnings.push(`热力图（全球 / ETF）：${e instanceof Error ? e.message : '拉取失败'}${maps ? '，沿用旧数据' : ''}`)
  }
  /** @type {Record<string, Awaited<ReturnType<typeof fetchHistoryOfMarketOwn>>>} */
  const fetchedOwn = {}
  for (const key of Object.keys(HOM)) {
    if (!out[key]) continue
    // 授权终端序列一律不写进 ref；旧快照里的 HOM 授权 ref 也不再沿用
    if (out[key].ref?.source === HOM_LICENSED_REF_SOURCE || previous?.indexes?.[key]?.ref?.source === HOM_LICENSED_REF_SOURCE) delete out[key].ref
    try {
      fetchedOwn[key] = await fetchHistoryOfMarketOwn(key)
    } catch (e) {
      const prevOwn = previous?.indexes?.[key]?.refOwn
      warnings.push(`${out[key].name} 自算 Forward PE：${e instanceof Error ? e.message : '拉取失败'}${prevOwn ? '，沿用旧数据' : ''}`)
      if (prevOwn) out[key].refOwn = prevOwn
    }
  }
  const dropDates = sharedWeeklyJumpDates(Object.values(fetchedOwn).map(o => o.points))
  for (const [key, own] of Object.entries(fetchedOwn)) {
    const { points, warnings: jumpWarnings } = scrubWeeklyJumps(own.points, { onlyDates: dropDates })
    for (const w of jumpWarnings) warnings.push(`${out[key].name} 自算 Forward PE：${w}`)
    if (points.length < 4) {
      const prevOwn = previous?.indexes?.[key]?.refOwn
      warnings.push(`${out[key].name} 自算 Forward PE：齐跳过滤后点数不足${prevOwn ? '，沿用旧数据' : ''}`)
      if (prevOwn) out[key].refOwn = prevOwn
      continue
    }
    out[key].refOwn = {
      source: own.source,
      points,
      from: own.from,
      license: own.license,
      licenseException: own.licenseException,
      method: own.method,
      ...(own.updated ? { updated: own.updated } : {}),
    }
  }
  if (out.ndx) {
    for (const [field, url, parse, label] of [
      ['refTrailing', HOM_NDX_TRAILING_URL, parseHomTrailingBody, '滚动 PE'],
      ['fpeYearEnd', HOM_NDX_YEAR_END_URL, parseHomYearEndBody, '年末远期 PE'],
    ]) {
      const prev = previous?.indexes?.ndx?.[field]
      try { out.ndx[field] = parse(await fetchJson(url)) }
      catch (e) {
        warnings.push(`${out.ndx.name} ${label}：${e instanceof Error ? e.message : '拉取失败'}${prev ? '，沿用旧数据' : ''}`)
        if (prev) out.ndx[field] = prev
      }
    }
  }
  for (const [key, code] of Object.entries(CSINDEX_PE)) {
    if (!out[key]) continue
    try { out[key].ref = { source: CSINDEX_SOURCE, points: await fetchCsindexPe(code), kind: 'trailing' } }
    catch (e) { warnings.push(`${out[key].name} 参考序列：${e instanceof Error ? e.message : '拉取失败'}${previous?.indexes?.[key]?.ref ? '，沿用旧数据' : ''}`); out[key].ref = previous?.indexes?.[key]?.ref }
  }
  await refreshSiblisRefs(out, previous, warnings)
  for (const key of Object.keys(SIBLIS)) {
    if (!out[key]) continue
    if (previous?.indexes?.[key]?.ref?.manual) { out[key].ref = previous.indexes[key].ref; continue }
    try {
      const closed = indexClosedDay(out[key].symbol, now)
      out[key].daily = (await fetchDaily(out[key].symbol)).filter(r => r[0] <= closed)
    } catch (e) {
      warnings.push(`${out[key].name} 日收盘价：${e.message}`)
      out[key].daily = previous?.indexes?.[key]?.daily
    }
  }
  // 保持 INDEXES 的顺序
  const ordered = Object.fromEntries(INDEXES.filter(ix => out[ix.key]).map(ix => [ix.key, out[ix.key]]))
  // sourceNote：来源说明（public/data/index-history.json 的统一外壳 source 是结构化来源列表）；generatedAt 为 ISO 时间
  return { snapshot: { generatedAt: new Date().toISOString(), sourceNote: '雅虎财经（指数月收盘、成分股 PE 与市值）；有成分股名单的指数 Forward PE 为成分股汇总（fpeSource=members，多类股只计一次、亏损股按负盈利计入），其余为手动录入（fpeSource=manual）', indexes: ordered, ...(maps ? { maps } : {}) }, warnings }
}

/** 录入或覆盖某月的 Forward PE（同一个月只保留一个点） */
/**
 * 写入某月 Forward PE 点。source：'members' = 成分股汇总（buildIndexSnapshot 自动写），'manual' = 手动录入（npm run index:fpe）。
 * 两种口径不同（自建调和平均 vs 外部机构的预期盈利），不在同一条序列里混用：
 * 有成分股名单的指数只接受汇总值，手动录入会报错，避免把外部口径的点混进自建序列。
 */
export function setFpe(snapshot, key, value, date, source = 'manual') {
  const ix = snapshot.indexes[key]
  if (!ix) throw new Error(`未知指数 ${key}，可选：${Object.keys(snapshot.indexes).join('、')}`)
  if (!Number.isFinite(value) || value <= 0 || value > 200) throw new Error('Forward PE 应是 0–200 之间的数字')
  if (source === 'manual' && MEMBERS[key]) throw new Error(`${ix.name ?? key} 的 Forward PE 由成分股自动汇总，不接受手动录入（口径不同，不能混在一条序列里）`)
  const month = date.slice(0, 7)
  ix.fpe = [...(ix.fpe ?? []).filter(([d]) => d.slice(0, 7) !== month), [`${month}-01`, value]].sort((a, b) => a[0].localeCompare(b[0]))
  ix.fpeSource = source
  return snapshot
}

/** 本地开发（npm run dev）：/api/indexes 由本机 Node 直接拉取，与线上 Vercel 函数返回同样的结构 */
export async function indexesMiddleware(req, res, next) {
  if (!req.url?.startsWith('/api/indexes')) return next()
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  try {
    const { snapshot, warnings } = await buildIndexSnapshot()
    res.end(JSON.stringify({ ...snapshot, fetchedAt: new Date().toISOString(), warnings }))
  } catch {
    res.statusCode = 502
    res.end(JSON.stringify({ error: '数据源暂时不可用' }))
  }
}

/** 导入某指数的长历史 PE 序列（CSV 表头 date,value），来源与口径由调用方写明；kind='trailing' 表示滚动 PE */
export function setRef(snapshot, key, rows, source, kind = 'forward') {
  const ix = snapshot.indexes[key]
  if (!ix) throw new Error(`未知指数 ${key}，可选：${Object.keys(snapshot.indexes).join('、')}`)
  const points = rows.map(([d, v]) => [d.slice(0, 10), Number(v)]).filter(([d, v]) => /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(v) && v > 0).sort((a, b) => a[0].localeCompare(b[0]))
  if (points.length < 24) throw new Error('有效数据不足 24 行（日期需为 YYYY-MM-DD，数值需大于 0）')
  ix.ref = { source, points, manual: true, ...(kind === 'trailing' ? { kind } : {}) }
  delete ix.daily
  return snapshot
}
