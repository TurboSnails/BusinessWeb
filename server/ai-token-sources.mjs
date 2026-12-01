// AI 降价与利润页的时间序列数据源（只用 Node 内置模块，见 scripts/no-deps-imports.test.mjs）。
// 每个解析函数在结构对不上时抛错，不返回残缺数据；调用方保留已有文件。
//
// - Ramp AI Index 页面（Next.js）把图表数据塞在 self.__next_f 的 RSC 载荷里：
//   月度采用率 / 分供应商采用率 / AI 占企业支出 / 人均 AI 支出（线上页面一直有）；
//   逐日 Token 用量与花费（tokenPrices，只在 2026-09-23 至 10-21 的页面里出现，后被撤下，只能从网页存档取）。
// - OpenRouter 排行榜的周度 Token 图表：公开接口（滚动最近一年）+ 网页存档里旧版页面内嵌的图表。
// - Epoch AI「固定能力下最低推理价格」CSV（CC BY）。

export const UA = 'Mozilla/5.0 (compatible; BusinessWeb-data/1.0)'
export const RAMP_URL = 'https://ramp.com/data/ai-index'
export const OPENROUTER_TOTAL_URL = 'https://openrouter.ai/api/frontend/v1/public/stats/rankings/model-rankings-chart'
export const OPENROUTER_AUTHORS_URL = 'https://openrouter.ai/api/frontend/v1/public/stats/rankings/author-market-share'
export const EPOCH_CSV_URL = 'https://epoch.ai/data/charts/llm-inference-price-trends/lowest_price_models_data.csv'

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

/** 带重试与退避的 GET；返回文本。只发通用 User-Agent，不带任何个人信息。 */
export async function fetchText(url, { fetchImpl = fetch, tries = 3, timeoutMs = 30000, backoffMs = 4000 } = {}) {
  let last
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetchImpl(url, { headers: { 'User-Agent': UA, Accept: '*/*' }, signal: AbortSignal.timeout(timeoutMs) })
      if (res.ok) return await res.text()
      last = new Error(`HTTP ${res.status}：${url}`)
      if (res.status < 500 && res.status !== 429) break
    } catch (error) { last = error }
    if (i < tries - 1) await sleep(backoffMs * (i + 1))
  }
  throw last
}

// ---------- Next.js RSC 载荷 ----------

/** 拼出页面里 self.__next_f.push([1,"…"]) 的全部字符串 */
export function nextFlightText(html) {
  // 逐字符扫描而不用正则：存档页面单块可达 10MB，回溯正则会爆栈
  const marker = 'self.__next_f.push([1,"'
  let out = ''
  for (let at = html.indexOf(marker); at >= 0; at = html.indexOf(marker, at + 1)) {
    const start = at + marker.length
    let i = start
    while (i < html.length && html[i] !== '"') i += html[i] === '\\' ? 2 : 1
    out += JSON.parse(`"${html.slice(start, i)}"`)
    at = i
  }
  return out
}

/** 从 from 处（指向 [ 或 {）截出一段完整 JSON 并解析 */
function parseBalanced(text, from) {
  const open = text[from]
  if (open !== '[' && open !== '{') throw new Error('不是 JSON 起点')
  let depth = 0, inStr = false
  for (let i = from; i < text.length; i++) {
    const c = text[i]
    if (inStr) {
      if (c === '\\') i++
      else if (c === '"') inStr = false
      continue
    }
    if (c === '"') inStr = true
    else if (c === '[' || c === '{') depth++
    else if (c === ']' || c === '}') { depth--; if (depth === 0) return JSON.parse(text.slice(from, i + 1)) }
  }
  throw new Error('JSON 不完整')
}

/** 找到 "key":[…] 并解析；after 给定时只在它之后找 */
export function extractJsonArray(text, key, after = 0) {
  const at = text.indexOf(`"${key}":[`, after)
  if (at < 0) return null
  return parseBalanced(text, at + key.length + 3)
}

const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const round = (v, digits) => (v === null ? null : Number(v.toFixed(digits)))

// ---------- Ramp：月度序列 ----------

export const RAMP_VENDORS = ['Anthropic', 'OpenAI', 'xAI', 'DeepSeek', 'Mistral AI']

/**
 * 月度：企业 AI 采用率（全部 / 分供应商）、AI 占企业非薪酬支出比例、人均 AI 支出。
 * 返回按月对齐的数组；某月缺值为 null（不插值）。
 */
export function parseRampMonthly(html) {
  const text = nextFlightText(html)
  const overall = extractJsonArray(text, 'adoptionOverall')
  const vendor = extractJsonArray(text, 'adoptionVendor')
  if (!overall?.length || !vendor?.length) throw new Error('Ramp 页面缺少月度采用率数据')
  const shareAt = text.indexOf('"spendShareData":{')
  const share = shareAt >= 0 ? extractJsonArray(text, 'overall', shareAt) : null
  const pepm = extractJsonArray(text, 'spendPerEmployee')

  const months = [...new Set(overall.map(r => r.date_month))].filter(Boolean).sort()
  if (months.length < 24) throw new Error(`Ramp 月度采用率只有 ${months.length} 个月，疑似结构变化`)
  const at = (rows, dateKey, valueKey, filter = () => true) => {
    const map = new Map(rows.filter(filter).map(r => [String(r[dateKey]).slice(0, 10), num(r[valueKey])]))
    return months.map(m => map.get(m) ?? null)
  }
  const vendors = Object.fromEntries(RAMP_VENDORS.map(v => [v, at(vendor, 'date_month', 'adoption_rate_pct', r => r.vendor === v).map(x => round(x, 3))]))
  if (vendors.Anthropic.every(v => v === null) || vendors.OpenAI.every(v => v === null)) throw new Error('Ramp 分供应商采用率缺少 OpenAI / Anthropic')
  return {
    months,
    adoption: at(overall, 'date_month', 'adoption_rate_pct').map(x => round(x, 3)),
    vendors,
    aiShareOfSpend: share?.length ? at(share, 'my_date', 'ai_share_of_tpv').map(x => round(x === null ? null : x * 100, 3)) : months.map(() => null),
    spendPerEmployee: pepm?.length ? {
      median: at(pepm, 'date_month', 'median_pepm').map(x => round(x, 2)),
      top10Median: at(pepm, 'date_month', 'top_10_percent_median_pepm').map(x => round(x, 2)),
      top1Median: at(pepm, 'date_month', 'top_1_percent_median_pepm').map(x => round(x, 2)),
    } : null,
  }
}

// ---------- Ramp：逐日 Token（仅存档页面） ----------

/** 逐日（7 日滚动合计）Token 数与花费，OpenAI / Anthropic，全部 Token 类型合计 */
export function parseRampTokenDaily(html) {
  const rows = extractJsonArray(nextFlightText(html), 'tokenPrices')
  if (!rows?.length) throw new Error('页面没有逐日 Token 数据（tokenPrices）')
  const all = rows.filter(r => r.token_type === 'all_tokens')
  const dates = [...new Set(all.map(r => r.usage_date))].sort()
  const series = {}
  for (const maker of ['openai', 'anthropic']) {
    const map = new Map(all.filter(r => r.model_maker === maker).map(r => [r.usage_date, r]))
    series[maker] = {
      cost: dates.map(d => round(num(map.get(d)?.token_cost_usd_7d), 2)),
      tokens: dates.map(d => num(map.get(d)?.token_count_7d)),
    }
  }
  return { dates, series }
}

// ---------- OpenRouter：周度 Token ----------

const DAY = 864e5
const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10)

/** 接口或旧页面里的 [{x, ys}] → [{week, ys}]；Others 统一成小写 others */
export function normalizeChart(rows) {
  if (!Array.isArray(rows) || !rows.length) throw new Error('OpenRouter 图表为空')
  return rows.map(r => {
    if (typeof r?.x !== 'string' || !r.ys || typeof r.ys !== 'object') throw new Error('OpenRouter 图表结构变化')
    const ys = {}
    for (const [k, v] of Object.entries(r.ys)) if (typeof v === 'number') ys[k.toLowerCase() === 'others' ? 'others' : k] = v
    return { week: r.x.slice(0, 10), ys }
  })
}

const sum = ys => Object.values(ys).reduce((a, b) => a + b, 0)

/**
 * 去掉一份图表两端可能不完整的桶：第一周（滚动窗口可能截断）和未走完的周（周起始 + 7 天晚于取数时刻）。
 * 只保留 ys 里带 others 的周——没有 others 的旧图只含前若干名，合计不是总量。
 */
export function completeWeeks(chart, fetchedAt) {
  const cut = Date.parse(fetchedAt)
  return chart.slice(1).filter(r => 'others' in r.ys && Date.parse(`${addDays(r.week, 7)}T00:00:00Z`) <= cut)
}

/** 旧版排行榜页面（网页存档）里内嵌的图表：取第一张「模型」总量图与第一张「开发商」份额图 */
export function parseOpenRouterRankingsHtml(html) {
  const text = nextFlightText(html)
  let models = null, authors = null
  for (let from = text.indexOf('"data":[{"x":"'); from >= 0; from = text.indexOf('"data":[{"x":"', from + 1)) {
    let rows
    try { rows = normalizeChart(parseBalanced(text, from + 7)) } catch { continue }
    if (rows.length < 40) continue
    const keys = new Set(rows.flatMap(r => Object.keys(r.ys)))
    if (!keys.has('others')) continue
    const slash = [...keys].filter(k => k.includes('/')).length > keys.size / 2
    if (slash && !models) models = rows
    if (!slash && !authors) authors = rows
  }
  return { models, authors }
}

/**
 * 合并周度记录：incoming 视为更新的一版，同一周覆盖；已有但 incoming 没有的周原样保留（数据源窗口滚动后不丢历史）。
 * @param key 记录里的日期字段
 */
export function mergeByDate(existing, incoming, key = 'week') {
  const map = new Map((existing ?? []).map(r => [r[key], r]))
  for (const r of incoming) map.set(r[key], r)
  return [...map.values()].sort((a, b) => a[key].localeCompare(b[key]))
}

/** 由一份「模型」图表（含 others）得到周总量记录 */
export function weeklyTotals(chart, fetchedAt, vintage, organicChart = null) {
  const organic = organicChart ? new Map(completeWeeks(organicChart, fetchedAt).map(r => [r.week, sum(r.ys)])) : null
  return completeWeeks(chart, fetchedAt).map(r => {
    const rec = { week: r.week, tokens: sum(r.ys), vintage }
    if (organic?.has(r.week)) rec.organic = organic.get(r.week)
    return rec
  })
}

/** 由「开发商」图表得到每周各开发商 Token（前若干名 + others） */
export function weeklyAuthors(chart, fetchedAt, vintage) {
  return completeWeeks(chart, fetchedAt).map(r => ({ week: r.week, vintage, tokens: r.ys }))
}

export async function fetchOpenRouterWeekly({ fetchImpl = fetch, now = new Date() } = {}) {
  const get = async url => JSON.parse(await fetchText(url, { fetchImpl })).data?.data
  const all = normalizeChart(await get(`${OPENROUTER_TOTAL_URL}?byok=all`))
  await sleep(1000)
  const organic = normalizeChart(await get(OPENROUTER_TOTAL_URL))
  await sleep(1000)
  const authors = normalizeChart(await get(OPENROUTER_AUTHORS_URL))
  const fetchedAt = now.toISOString()
  const vintage = `api:${fetchedAt.slice(0, 10)}`
  const totals = weeklyTotals(all, fetchedAt, vintage, organic)
  if (totals.length < 20) throw new Error(`OpenRouter 只返回 ${totals.length} 个完整周，疑似结构变化`)
  return { totals, authors: weeklyAuthors(authors, fetchedAt, vintage), fetchedAt }
}

// ---------- Epoch AI：固定能力下的最低价格 ----------

/** 极简 CSV 解析（支持双引号与转义的双引号） */
export function parseCsv(text) {
  const rows = []
  let row = [], cell = '', inQ = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (inQ) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++ }
      else if (c === '"') inQ = false
      else cell += c
    } else if (c === '"') inQ = true
    else if (c === ',') { row.push(cell); cell = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(cell); cell = ''
      if (row.some(x => x !== '')) rows.push(row)
      row = []
    } else cell += c
  }
  if (cell !== '' || row.length) { row.push(cell); if (row.some(x => x !== '')) rows.push(row) }
  return rows
}

export function parseEpochLowestPrice(csv) {
  const [header, ...body] = parseCsv(csv)
  const col = name => {
    const i = header?.indexOf(name) ?? -1
    if (i < 0) throw new Error(`Epoch CSV 缺少列：${name}`)
    return i
  }
  const [b, t, r, m, d, p, s] = ['Benchmark', 'Threshold model', 'Performance range', 'Model Name', 'Release Date', 'USD per 1M Tokens', 'Benchmark score'].map(col)
  const groups = new Map()
  for (const row of body) {
    const price = Number(row[p])
    if (!/^\d{4}-\d{2}-\d{2}$/.test(row[d]) || !Number.isFinite(price)) throw new Error(`Epoch CSV 行无法解析：${row.join(',')}`)
    const id = `${row[b]}|${row[t]}`
    if (!groups.has(id)) groups.set(id, { benchmark: row[b], threshold: row[t], range: row[r], points: [] })
    groups.get(id).points.push({ date: row[d], model: row[m], price, score: Number(row[s]) })
  }
  const out = [...groups.values()]
  for (const g of out) g.points.sort((x, y) => x.date.localeCompare(y.date))
  if (out.length < 5) throw new Error('Epoch CSV 分组过少，疑似结构变化')
  return out
}
