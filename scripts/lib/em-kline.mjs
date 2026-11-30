// 东财日 K（push2his kline/get）+ 腾讯备用（web.ifzq.gtimg.cn fqkline）：docs/research/THIRD-PARTY-SOURCE-RISK-2026-12-01.md §三.3。
//
// 用法：const { body, source } = await fetchDailyKline({ secid: '1.000001', fields2: 'f51,f53', fqt: 0, lmt: 250 }, { get })
// - body 与东财返回同形状（{ rc: 0, data: { code, market, name, klines: ['2026-11-30,3674.49', …] } }），现有解析函数不用改；
// - 东财失败（网络、HTTP、rc≠0、klines 不是数组）时，若请求的列腾讯都给得出、且是沪深京代码，就改取腾讯并换算成东财列：
//     f51 日期 f52 开 f53 收 f54 高 f55 低 f56 成交量（与东财同为「手」，指数为股） f58 振幅% f59 涨跌幅% f60 涨跌额
//   f57 成交额、f61 换手率腾讯日 K 没有，含这些列的请求不回退（照常抛东财的错）；涨跌类列要前一根收盘，会多取一根再丢掉；
// - 实际来源记在 recordedKlineSources()，用了腾讯的文件在外壳 source 里会多一条 tencent-kline（dataset-specs-cn-tabs.mjs）。
// 复权：fqt 0 不复权 / 1 前复权 / 2 后复权，对应腾讯 '' / qfq / hfq；两家前复权基准日不同，备用数据的复权价可能与东财差几分。
import { fromVendorSymbol, toTencentSymbol } from './security-id.mjs'
import { EM_HEADERS } from './eastmoney.mjs'

export const EM_KLINE = 'https://push2his.eastmoney.com/api/qt/stock/kline/get'
export const TENCENT_KLINE = 'https://web.ifzq.gtimg.cn/appstock/app/fqkline/get'
/** 腾讯单次最多 2000 根（超过返回空）；更长的区间分段往前取 */
const TENCENT_MAX = 2000
/** 腾讯能换算出的东财列 */
export const TENCENT_FIELDS = new Set(['f51', 'f52', 'f53', 'f54', 'f55', 'f56', 'f58', 'f59', 'f60'])

const ymd = d => String(d ?? '').replaceAll('-', '')
const dash = d => (/^\d{8}$/.test(d) ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}` : d)

/** 东财日 K 地址；q: { secid, fields1?, fields2, fqt?, beg?, end?, lmt?, klt? } */
export function emKlineUrl({ secid, fields1 = 'f1,f2,f3', fields2, fqt = 0, beg, end = '20500101', lmt, klt = '101' }) {
  const params = { secid, fields1, fields2, klt: String(klt), fqt: String(fqt) }
  if (beg) params.beg = ymd(beg)
  params.end = ymd(end)
  if (lmt !== undefined && lmt !== null) params.lmt = String(lmt)
  return `${EM_KLINE}?${new URLSearchParams(params)}`
}

/** secid → 腾讯沪深京代码（sh000001 / sz159915 / bj920001）；板块、港美股、中证 CSI 指数等返回 null */
export function tencentSymbolOf(secid) {
  const id = fromVendorSymbol(String(secid))
  const sym = id ? toTencentSymbol(id) : null
  return sym && /^(sh|sz|bj)\d{6}$/.test(sym) ? sym : null
}

/** 这个请求能不能用腾讯补：沪深京代码、日线、所有列都能换算 */
export function tencentCanServe({ secid, fields2, klt = '101' }) {
  if (String(klt) !== '101') return false
  if (!tencentSymbolOf(secid)) return false
  return String(fields2).split(',').every(f => TENCENT_FIELDS.has(f.trim()))
}

const round = (v, n) => (Number.isFinite(v) ? Math.round(v * 10 ** n) / 10 ** n : null)
const text = v => (v === null || v === undefined || !Number.isFinite(v) ? '-' : String(v))

/**
 * 腾讯日 K 行（[日期, 开, 收, 高, 低, 量, …]，升序）→ 东财 klines 字符串数组。
 * 涨跌类列用前一根收盘；rows 首根没有前收时这一根丢掉（调用方多取了一根）。
 */
export function tencentToEmKlines(rows, fields2, { needPrev = false } = {}) {
  const fields = String(fields2).split(',').map(f => f.trim())
  const out = []
  for (let i = 0; i < rows.length; i++) {
    const [date, open, close, high, low, vol] = rows[i]
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue
    if (needPrev && i === 0) continue
    const o = Number(open), c = Number(close), h = Number(high), l = Number(low), v = Number(vol)
    const prev = i > 0 ? Number(rows[i - 1][2]) : NaN
    const cell = {
      f51: date, f52: text(o), f53: text(c), f54: text(h), f55: text(l), f56: text(Math.round(v)),
      f58: text(round(((h - l) / prev) * 100, 2)), f59: text(round(((c - prev) / prev) * 100, 2)), f60: text(round(c - prev, 3)),
    }
    out.push(fields.map(f => cell[f]).join(','))
  }
  return out
}

function tencentRows(json, sym, fq) {
  const node = json?.data?.[sym]
  if (json?.code !== 0 || !node || typeof node !== 'object') throw new Error('腾讯日 K 返回异常')
  const rows = node[`${fq}day`] ?? node.day
  if (!Array.isArray(rows)) throw new Error('腾讯日 K 没有数据')
  return rows
}

/** 腾讯日 K：按东财请求的区间取（beg/end/lmt），返回升序原始行 */
export async function fetchTencentRows({ secid, fqt = 0, beg, end, lmt, extra = 0 }, { get }) {
  const sym = tencentSymbolOf(secid)
  if (!sym) throw new Error(`${secid} 没有腾讯代码`)
  const fq = ({ 0: '', 1: 'qfq', 2: 'hfq' })[Number(fqt)] ?? ''
  const begin = beg ? dash(ymd(beg)) : ''
  let until = end && ymd(end) < '20500101' ? dash(ymd(end)) : ''
  const want = lmt ? Number(lmt) + extra : null
  const all = []
  for (let round = 0; round < 20; round++) {
    const count = want ? Math.min(TENCENT_MAX, want - all.length) : TENCENT_MAX
    const url = `${TENCENT_KLINE}?param=${sym},day,${begin},${until},${count},${fq}`
    const rows = tencentRows(await get(url, {}), sym, fq).filter(r => (!begin || r[0] >= begin) && (!until || r[0] <= until))
    const fresh = rows.filter(r => !all.length || r[0] < all[0][0])
    all.unshift(...fresh)
    // 取够了、或这次不满一段（已到最早一根 / 区间起点）就停
    if ((want && all.length >= want) || rows.length < count || !fresh.length) break
    const first = new Date(`${all[0][0]}T00:00:00Z`)
    first.setUTCDate(first.getUTCDate() - 1)
    until = first.toISOString().slice(0, 10)
    if (begin && until < begin) break
  }
  return want ? all.slice(-want) : all
}

const recorded = new Map()
/** 本进程里各来源实际取到的日 K 条数：{ eastmoney: n, tencent: n } */
export function recordedKlineSources() { return Object.fromEntries(recorded) }
export function resetRecordedKlineSources() { recorded.clear() }
const record = id => recorded.set(id, (recorded.get(id) ?? 0) + 1)

/**
 * 取日 K：东财优先，失败按条件改取腾讯（见文件头）。get(url, { headers }) 返回解析后的 JSON（调用方自己的带重试请求）。
 * 返回 { body, source: { id: 'eastmoney' | 'tencent', url } }；两边都失败时抛东财的错（附腾讯的错）。
 */
export async function fetchDailyKline(query, { get, fallback = true } = {}) {
  const url = emKlineUrl(query)
  let emError
  try {
    const body = await get(url, { headers: EM_HEADERS })
    if (body?.rc !== 0 || !Array.isArray(body?.data?.klines)) throw new Error(`东财日 K 返回异常（rc=${body?.rc ?? '无'}）`)
    record('eastmoney')
    return { body, source: { id: 'eastmoney', url } }
  } catch (e) { emError = e }
  if (!fallback || !tencentCanServe(query)) throw emError
  const needPrev = String(query.fields2).split(',').some(f => ['f58', 'f59', 'f60'].includes(f.trim()))
  try {
    let rows = await fetchTencentRows({ ...query, extra: needPrev ? 1 : 0 }, { get })
    if (needPrev && query.beg && !query.lmt) {
      // 区间请求要区间起点前一根的收盘：往前补一根
      const before = await fetchTencentRows({ secid: query.secid, fqt: query.fqt, end: dash(ymd(query.beg)), lmt: 2 }, { get })
      const prior = before.filter(r => r[0] < rows[0]?.[0]).at(-1)
      if (prior) rows = [prior, ...rows]
    }
    if (!rows.length) throw new Error('腾讯日 K 为空')
    const sym = tencentSymbolOf(query.secid)
    const [market, code] = String(query.secid).split('.')
    const klines = tencentToEmKlines(rows, query.fields2, { needPrev })
    record('tencent')
    return { body: { rc: 0, data: { code, market: Number(market), name: null, klines }, fallback: 'tencent' }, source: { id: 'tencent', url: `${TENCENT_KLINE}?param=${sym},day` } }
  } catch (e) {
    emError.message = `${emError.message}；腾讯备用也失败：${e.message}`
    throw emError
  }
}

/**
 * 从东财日 K URL 取数（带腾讯备用）。调用方原有 `get(klineUrl(...))` 改成这一步即可，返回值仍是东财形状的 body。
 * URL 里缺的参数用 fetchDailyKline 的默认值。
 */
export async function fetchDailyKlineFromUrl(url, { get, fallback = true } = {}) {
  const u = new URL(String(url), 'https://push2his.eastmoney.com')
  if (!u.pathname.includes('/kline/get')) throw new Error(`不是东财日 K URL：${u.pathname}`)
  const p = u.searchParams
  const num = (key) => (p.has(key) ? Number(p.get(key)) : undefined)
  const { body } = await fetchDailyKline({
    secid: p.get('secid'),
    fields1: p.get('fields1') ?? undefined,
    fields2: p.get('fields2'),
    fqt: num('fqt') ?? 0,
    beg: p.get('beg') ?? undefined,
    end: p.get('end') ?? undefined,
    lmt: num('lmt'),
    klt: p.get('klt') ?? '101',
  }, { get, fallback })
  return body
}
