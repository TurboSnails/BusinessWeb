// 同花顺页签 / 今天几星 / 国家队 ETF 自用的非东财取数：东财 push2 实时接口境外一律 502，push2his 日 K 与腾讯日 K
// 在 GitHub 运行器上也会成段失败（2026-12-03/04：push2his 连接超时、腾讯 fqkline 连续 HTTP 501），这里补第三家新浪。
//
// - fetchKlineFromUrl(url, { get })：东财日 K URL → 东财形状 body。先走 em-kline（东财 → 腾讯），都失败再按条件取新浪日 K
//   （money.finance.sina.com.cn CN_MarketData.getKLineData）。新浪只有不复权日线、按「最近 N 根」取，所以只在
//   fqt=0、日线、沪深京代码、请求列都能换算时才补；成交量单位与东财不同（新浪为股），含 f56/f57/f61 的请求不补。
//   新浪个别代码已停更（例如中证转债 sh000832 停在 2018 年），最后一根离请求区间末尾超过 10 天就当作取不到。
// - fetchTencentHkKline：港股指数 / 个股日 K（腾讯 hkHSI、hk00700），换成东财形状，em-kline 补不了港股时用。
// - fetchSinaHkQuote：新浪港股实时行情（hq.sinajs.cn rt_hkHSAHP），只给最新一根（日期、收盘）。
// - loadSinaNode：新浪行情中心节点列表（hs_a 全部 A 股、etf_hq_fund ETF、lof_hq_fund LOF），每页 100 行。
import { fetchDailyKlineFromUrl, tencentSymbolOf, tencentToEmKlines, TENCENT_KLINE } from './em-kline.mjs'
import { fromVendorSymbol, toTencentSymbol } from './security-id.mjs'

export const SINA_KLINE = 'https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData'
export const SINA_MARKET = 'https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/Market_Center.'
export const SINA_HQ = 'https://hq.sinajs.cn/list='
export const SINA_HEADERS = { referer: 'https://finance.sina.com.cn/' }
/** 新浪日 K 能换算出的东财列（不含成交量 f56：新浪单位是股，东财个股是手） */
export const SINA_FIELDS = new Set(['f51', 'f52', 'f53', 'f54', 'f55', 'f58', 'f59', 'f60'])
const STALE_DAYS = 10

const ymd = d => String(d ?? '').replaceAll('-', '')
const dash = d => (/^\d{8}$/.test(d) ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}` : d)
const validDate = d => /^\d{4}-\d{2}-\d{2}$/.test(String(d ?? ''))
const dayDiff = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5)
/** 北京日历日 */
export const beijingToday = (now = new Date()) => new Date(now.getTime() + 8 * 3600e3).toISOString().slice(0, 10)

/** 东财 URL 参数 → 查询对象 */
export function klineQueryOf(url) {
  const u = new URL(String(url), 'https://push2his.eastmoney.com')
  const p = u.searchParams
  return {
    secid: p.get('secid'), fields2: p.get('fields2') ?? 'f51,f53', fqt: Number(p.get('fqt') ?? 0),
    beg: p.get('beg') ?? undefined, end: p.get('end') ?? undefined, lmt: p.has('lmt') ? Number(p.get('lmt')) : undefined, klt: p.get('klt') ?? '101',
  }
}

/** 这个请求能不能用新浪补 */
export function sinaCanServe({ secid, fields2, fqt = 0, klt = '101' }) {
  if (String(klt) !== '101' || Number(fqt) !== 0) return false
  if (!tencentSymbolOf(secid)) return false // 新浪与腾讯沪深京代码同形（sh600000 / sz399001 / bj920001）
  return String(fields2).split(',').every(f => SINA_FIELDS.has(f.trim()))
}

export const sinaKlineUrl = (symbol, datalen) => `${SINA_KLINE}?${new URLSearchParams({ symbol, scale: '240', ma: 'no', datalen: String(datalen) })}`

/** 新浪日 K → 腾讯行格式 [日期, 开, 收, 高, 低, 量]，升序；结构不对抛错 */
export function parseSinaKline(body) {
  if (!Array.isArray(body)) throw new Error('新浪日 K 返回异常')
  const rows = body.map(r => [String(r?.day ?? '').slice(0, 10), r?.open, r?.close, r?.high, r?.low, r?.volume])
    .filter(r => validDate(r[0]) && Number(r[2]) > 0)
  if (!rows.length) throw new Error('新浪日 K 没有数据')
  if (!rows.every((r, i) => !i || r[0] > rows[i - 1][0])) throw new Error('新浪日 K 日期乱序')
  return rows
}

/** 要取多少根才能覆盖请求区间（新浪只能取「到今天为止最近 N 根」）：按日历日放宽，宁多勿少 */
export function sinaDatalen({ beg, end, lmt, extra = 0 }, today) {
  const until = end && ymd(end) < ymd(today) ? dash(ymd(end)) : today
  const tail = Math.max(0, dayDiff(until, today))
  if (lmt) return Math.min(8000, Number(lmt) + extra + tail + 5)
  if (beg) return Math.min(8000, Math.max(0, dayDiff(dash(ymd(beg)), today)) + extra + 5)
  return 1000
}

/** 新浪日 K：按东财请求的区间（beg/end/lmt）切片，返回升序腾讯格式行 */
export async function fetchSinaRows({ secid, beg, end, lmt, extra = 0 }, { get, today = beijingToday() }) {
  const sym = tencentSymbolOf(secid)
  if (!sym) throw new Error(`${secid} 没有新浪代码`)
  const begin = beg ? dash(ymd(beg)) : ''
  const until = end && ymd(end) < '20500101' ? dash(ymd(end)) : ''
  const all = parseSinaKline(await get(sinaKlineUrl(sym, sinaDatalen({ beg, end, lmt, extra }, today)), { headers: SINA_HEADERS }))
  const last = all.at(-1)[0]
  const need = until && until < today ? until : today
  if (dayDiff(last, need) > STALE_DAYS) throw new Error(`新浪日 K 已停更（最后一根 ${last}）`)
  const upto = all.filter(r => !until || r[0] <= until)
  if (lmt) return upto.slice(-(Number(lmt) + extra))
  if (!begin) return upto
  const from = upto.findIndex(r => r[0] >= begin)
  if (from < 0) return []
  return upto.slice(Math.max(0, from - extra))
}

const recorded = new Map()
/** 本进程里新浪 / 腾讯港股日 K 实际用到的次数：{ sina: n, 'tencent-hk': n } */
export function recordedFallbacks() { return Object.fromEntries(recorded) }
export function resetRecordedFallbacks() { recorded.clear() }
const record = id => recorded.set(id, (recorded.get(id) ?? 0) + 1)

/**
 * 东财日 K URL → 东财形状 body（{ rc: 0, data: { code, market, klines } }）。
 * 顺序：东财 push2his → 腾讯（em-kline 内部；本文件给它的 get 会在 WAF 501 时换腾讯镜像）→ 新浪（条件见文件头）。都失败时抛 em-kline 的错并附新浪的错。
 * get(url, { headers }) 返回解析后的 JSON，由调用方负责重试。
 */
export async function fetchKlineFromUrl(url, { get, sinaGet = get, today } = {}) {
  try {
    return await fetchDailyKlineFromUrl(url, { get: tencentMirrors(get) })
  } catch (error) {
    const q = klineQueryOf(url)
    if (!sinaCanServe(q)) throw error
    try {
      const needPrev = String(q.fields2).split(',').some(f => ['f58', 'f59', 'f60'].includes(f.trim()))
      const rows = await fetchSinaRows({ ...q, extra: needPrev ? 1 : 0 }, { get: sinaGet, today: today ?? beijingToday() })
      if (!rows.length) throw new Error('新浪日 K 区间内为空')
      const [market, code] = String(q.secid).split('.')
      record('sina')
      return { rc: 0, data: { code, market: Number(market), name: null, klines: tencentToEmKlines(rows, q.fields2, { needPrev }) }, fallback: 'sina' }
    } catch (e) {
      error.message = `${error.message}；新浪备用也失败：${e.message}`
      throw error
    }
  }
}

/**
 * 按域名熔断：同一域名连续 threshold 次失败（调用方 get 自带的重试都用完才算一次）后，cooldownMs 内直接抛错，
 * 让 em-kline / fetchKlineFromUrl 立刻换下一家，而不是每只股票都等满超时（运行器上 push2his 连接超时一次约 20 秒 × 重试）。
 * 冷却后放行一次探测，探测再失败立刻重新熔断。返回 wrap(get) → 包好的 get。
 */
export function createHostBreaker({ threshold = 4, cooldownMs = 120_000, now = () => Date.now(), log = null } = {}) {
  const state = new Map()
  const tripped = new Set()
  const wrap = get => async (url, opts) => {
    const host = new URL(String(url)).host
    const s = state.get(host) ?? { fails: 0, openUntil: 0 }
    state.set(host, s)
    if (s.openUntil > now()) throw new Error(`${host} 连续失败，暂停请求`)
    try {
      const out = await get(url, opts)
      s.fails = 0
      return out
    } catch (error) {
      s.fails++
      if (s.fails >= threshold) {
        s.openUntil = now() + cooldownMs
        s.fails = threshold - 1
        if (!tripped.has(host)) log?.(`${host} 连续 ${threshold} 次失败，${Math.round(cooldownMs / 1000)} 秒内改走备用来源（${error.message}）`)
        tripped.add(host)
      }
      throw error
    }
  }
  wrap.tripped = () => [...tripped]
  return wrap
}

/**
 * 腾讯日 K 镜像：web.ifzq.gtimg.cn 的 fqkline 被腾讯 WAF 拦截时返回 HTTP 501（stgw，跳转 waf.tencent.com/501page，
 * 2026-12-04 本机与运行器都复现，突发请求后整段时间都 501），同一接口在 ifzq.gtimg.cn、proxy.finance.qq.com/ifzqgtimg 照常 200、数据相同。
 * 包住 get：腾讯 fqkline 请求失败时依次换镜像；某个镜像成功后后续请求直接先用它。其他 URL 原样透传。
 */
export const TENCENT_KLINE_MIRRORS = ['https://web.ifzq.gtimg.cn', 'https://ifzq.gtimg.cn', 'https://proxy.finance.qq.com/ifzqgtimg']
export function createTencentMirrors(mirrors = TENCENT_KLINE_MIRRORS) {
  let preferred = 0
  return get => async (url, opts) => {
    const text = String(url)
    const base = mirrors.find(m => text.startsWith(`${m}/appstock/app/`))
    if (!base) return get(url, opts)
    const path = text.slice(base.length)
    let lastError
    for (let k = 0; k < mirrors.length; k++) {
      const i = (preferred + k) % mirrors.length
      try {
        const out = await get(`${mirrors[i]}${path}`, opts)
        preferred = i
        return out
      } catch (error) { lastError = error }
    }
    throw lastError
  }
}

const tencentMirrors = createTencentMirrors()

/** 按域名限速：同一域名两次请求之间至少间隔 gaps[host] 毫秒（全进程共享，并发请求排队）。返回 wrap(get)。 */
export function createHostPacer(gaps = {}, { sleep = ms => new Promise(r => setTimeout(r, ms)), now = () => Date.now() } = {}) {
  const nextAt = new Map()
  return get => async (url, opts) => {
    const host = new URL(String(url)).host
    const gap = gaps[host]
    if (gap > 0) {
      const at = Math.max(now(), nextAt.get(host) ?? 0)
      nextAt.set(host, at + gap)
      if (at > now()) await sleep(at - now())
    }
    return get(url, opts)
  }
}

/** 东财美股 / 美股指数 / 港股 secid → 腾讯日 K 代码；腾讯没有的（费城半导体 SOX、金龙 HXC 等）返回 null */
const TENCENT_US_INDEX = { '100.DJIA': 'us.DJI', '100.NDX': 'us.IXIC', '100.SPX': 'us.INX' }
const TENCENT_US_SUFFIX = { 105: 'OQ', 106: 'N', 107: 'AM' }
export function tencentOverseasSymbolOf(secid) {
  const text = String(secid)
  if (TENCENT_US_INDEX[text]) return TENCENT_US_INDEX[text]
  const m = /^(\d{1,3})\.([A-Z0-9_]+)$/.exec(text)
  if (m && TENCENT_US_SUFFIX[m[1]]) return `us${m[2].replace(/_/g, '.')}.${TENCENT_US_SUFFIX[m[1]]}`
  const id = fromVendorSymbol(text)
  const sym = id ? toTencentSymbol(id) : null
  return sym && /^hk[A-Z0-9]+$/.test(sym) ? sym : null
}
/** 兼容旧名：港股代码 */
export const tencentHkSymbolOf = secid => { const sym = tencentOverseasSymbolOf(secid); return sym?.startsWith('hk') ? sym : null }

/**
 * 腾讯港股 / 美股日 K → 东财形状 body。fqt 0 不复权 / 1 前复权；支持 f51–f55 与 f58–f60（涨跌类多取一根前收）。
 * 东财港美股日 K（push2his）在运行器上成段超时时用；em-kline 只补沪深京。
 */
export async function fetchTencentOverseasKline({ secid, lmt = 320, fqt = 0, fields2 = 'f51,f53' }, { get }) {
  const sym = tencentOverseasSymbolOf(secid)
  if (!sym) throw new Error(`${secid} 没有腾讯港美股代码`)
  const fields = String(fields2).split(',').map(f => f.trim())
  if (!fields.every(f => ['f51', 'f52', 'f53', 'f54', 'f55', 'f58', 'f59', 'f60'].includes(f))) throw new Error(`腾讯港美股日 K 不支持列 ${fields2}`)
  const needPrev = fields.some(f => ['f58', 'f59', 'f60'].includes(f))
  const fq = Number(fqt) === 1 ? 'qfq' : ''
  const count = Math.min(2000, Number(lmt) + (needPrev ? 1 : 0))
  const json = await tencentMirrors(get)(`${TENCENT_KLINE}?param=${sym},day,,,${count},${fq}`, {})
  const node = json?.data?.[sym]
  const rows = node?.[`${fq}day`] ?? node?.day
  if (json?.code !== 0 || !Array.isArray(rows) || !rows.length) throw new Error(`腾讯日 K ${sym} 为空`)
  const [market, code] = String(secid).split('.')
  record(sym.startsWith('hk') ? 'tencent-hk' : 'tencent-us')
  return { rc: 0, data: { code, market: Number(market), name: null, klines: tencentToEmKlines(rows, fields2, { needPrev }) }, fallback: 'tencent' }
}
/** 兼容旧名 */
export const fetchTencentHkKline = (query, opts) => fetchTencentOverseasKline(query, opts)

/**
 * 新浪港股实时行情一行（GBK 解码后文本）→ { date, time, close, prevClose }。
 * 字段：0 英文名 1 中文名 2 开 3 昨收 4 高 5 低 6 现价 7 涨跌 8 涨跌幅 … 17 日期 YYYY/MM/DD 18 时间。
 */
export function parseSinaHkQuote(text, symbol) {
  const m = new RegExp(`hq_str_rt_${symbol}="([^"]*)"`).exec(String(text))
  if (!m) throw new Error(`新浪港股行情缺 ${symbol}`)
  const f = m[1].split(',')
  const date = String(f[17] ?? '').replaceAll('/', '-')
  const close = Number(f[6]), prevClose = Number(f[3])
  if (!validDate(date) || !(close > 0)) throw new Error(`新浪港股行情 ${symbol} 无效`)
  return { date, time: String(f[18] ?? ''), close, prevClose: prevClose > 0 ? prevClose : null }
}
export const sinaHkQuoteUrl = symbol => `${SINA_HQ}rt_${symbol}`

/**
 * 新浪行情中心节点全量（hs_a / etf_hq_fund / lof_hq_fund …）。get(url, { headers }) 返回 JSON。
 * 返回原始行（symbol, code, name, trade, settlement, open, high, low, volume, amount, changepercent, mktcap, nmc, turnoverratio, ticktime）。
 * exact（默认）：每页行数、总行数都必须等于计数接口给的总数，代码不重复，否则抛错。
 * exact=false：计数接口偶有虚高（lof_hq_fund 计数 375、实际 359 行，2026-12-04），逐页取到不满 100 行为止，
 * 行数不少于计数的 90% 即接受（只用于可缺省的补充清单）。
 */
export async function loadSinaNode(get, { node, min = 1, max = 9000, concurrency = 4, exact = true } = {}) {
  const countUrl = `${SINA_MARKET}getHQNodeStockCount?node=${node}`
  const total = Number(String(await get(countUrl, { headers: SINA_HEADERS })).replace(/"/g, ''))
  if (!Number.isInteger(total) || total < min || total > max) throw new Error(`新浪 ${node} 总数异常：${total}`)
  const pageUrl = p => `${SINA_MARKET}getHQNodeData?${new URLSearchParams({ page: String(p + 1), num: '100', sort: 'symbol', asc: '1', node })}`
  const valid = r => /^\d{6}$/.test(String(r?.code ?? '')) && /^(sh|sz|bj)\d{6}$/.test(String(r?.symbol ?? ''))
  if (!exact) {
    const rows = []
    for (let p = 0; p < Math.ceil(total / 100) + 1; p++) {
      const body = await get(pageUrl(p), { headers: SINA_HEADERS })
      if (!Array.isArray(body)) throw new Error(`新浪 ${node} 第 ${p + 1} 页返回异常`)
      rows.push(...body.filter(valid))
      if (body.length < 100) break
    }
    if (rows.length < total * 0.9 || new Set(rows.map(r => r.symbol)).size !== rows.length) throw new Error(`新浪 ${node} 只取到 ${rows.length}/${total} 行或代码重复`)
    return rows
  }
  const pages = Math.ceil(total / 100)
  const out = new Array(pages)
  let next = 0
  await Promise.all(Array.from({ length: Math.min(concurrency, pages) }, async () => {
    while (next < pages) {
      const p = next++
      const body = await get(pageUrl(p), { headers: SINA_HEADERS })
      if (!Array.isArray(body) || body.length !== Math.min(100, total - p * 100)) throw new Error(`新浪 ${node} 第 ${p + 1} 页不完整`)
      out[p] = body
    }
  }))
  const rows = out.flat().filter(valid)
  if (rows.length !== total || new Set(rows.map(r => r.symbol)).size !== total) throw new Error(`新浪 ${node} 行数 ${rows.length} ≠ 总数 ${total} 或代码重复`)
  return rows
}
