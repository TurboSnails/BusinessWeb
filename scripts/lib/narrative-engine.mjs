// 市场叙事引擎（/invest/narrative）的纯计算：解析同花顺概念指数、按周回放主题生命周期与担忧强度、生成可验证的预测并打分。
//
// 设计要点（全文见 docs/narrative-engine.md）：
// - 主题不靠人工指定：同花顺概念指数是市场自己贴的题材标签，本引擎只用「价格 + 成交量」判断哪个题材在萌芽、扩张、过热或退潮；
//   新概念指数上线即视作「新题材被市场命名」，满 26 周历史后才参与排名。
// - 担忧分两类：宏观担忧（波动、信用、利率、美元、增长、科技估值、中国资产）用跨资产行情度量；板块担忧由放量下跌的概念自动冒出来。
// - 时点纪律：第 i 周的一切读数只用 ≤ 第 i 周收盘的数据；预测的置信度只用「在那一周之前已经到期」的旧预测校准；
//   回放全程不调用任何语言模型，规则在代码里写死并带版本号，改规则就升版本，旧台账不重算。
// - 「基本面支持度」在 v1 用趋势持续性代理（连续跑赢的周数占比、跑赢的平稳度），页面上明说；财报与一致预期接入后再换。
export const ENGINE_VERSION = 'narrative-v1'

export const WARMUP_WEEKS = 26 // 概念指数满 26 周才进入横截面排名
export const HORIZONS = [1, 4, 13, 26, 52] // 1 周、1 月、3 月、6 月、1 年
export const HORIZON_LABEL = { 1: '1 周', 4: '1 个月', 13: '3 个月', 26: '6 个月', 52: '1 年' }
export const STATES = ['emerging', 'validating', 'expanding', 'overheated', 'declining', 'ended', 'dormant']
export const STATE_LABEL = { emerging: '萌芽', validating: '验证', expanding: '扩张', overheated: '过热', declining: '衰退', ended: '结束', dormant: '沉寂' }
export const SPLIT_DATE = '2021-01-01' // 之前为「规则设计期」，之后为「样本外」分开报告
export const COST_PER_SIDE = 0.001 // 机会组合换手成本，单边 0.1%

const round = (x, n = 2) => (x === null || x === undefined || !Number.isFinite(x) ? null : Math.round(x * 10 ** n) / 10 ** n)
const mean = (xs) => { const v = xs.filter(Number.isFinite); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null }
const sd = (xs) => { const v = xs.filter(Number.isFinite); if (v.length < 2) return null; const m = mean(v); return Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / (v.length - 1)) }
const clamp01 = x => (x < 0 ? 0 : x > 1 ? 1 : x)
const median = (xs) => { const v = xs.filter(Number.isFinite).sort((a, b) => a - b); if (!v.length) return null; const k = v.length >> 1; return v.length % 2 ? v[k] : (v[k - 1] + v[k]) / 2 }

// ------------------------------------------------------------------ 解析

const strip = s => String(s ?? '').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()

/** 同花顺概念列表页（GBK 已解码）→ [{ pageCode, name }] 去重 */
export function parseConceptList(html) {
  const out = new Map()
  for (const m of String(html).matchAll(/gn\/detail\/code\/(\d{6})\/"[^>]*>([^<]+)</g)) {
    if (!out.has(m[1])) out.set(m[1], { pageCode: m[1], name: m[2].trim() })
  }
  return [...out.values()]
}

/** 同花顺概念详情页 → { code: 指数代码 88xxxx, name, definition, members: 首屏成分（按当日涨幅排，只是样本） } */
export function parseConceptDetail(html) {
  const s = String(html)
  const code = s.match(/id="clid"\s+value='(\d{6})'/)?.[1] ?? s.match(/<h3>[^<]*<span>(\d{6})<\/span>/)?.[1] ?? null
  const name = s.match(/<h3>([^<]+)<span>\d{6}<\/span>/)?.[1]?.trim() ?? null
  const definition = strip(s.match(/<h4>定义<\/h4>\s*<p[^>]*>([\s\S]*?)<\/p>/)?.[1] ?? '') || null
  const members = []
  const tbody = s.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1] ?? ''
  for (const row of tbody.split(/<tr[^>]*>/).slice(1)) {
    const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(m => strip(m[1]))
    if (cells.length < 14 || !/^\d{6}$/.test(cells[1])) continue
    const num = (x) => { const v = Number(String(x).replace(/,/g, '')); return Number.isFinite(v) ? v : null }
    const cap = (x) => { const m = String(x).match(/([\d.]+)\s*(亿|万)?/); if (!m) return null; const v = Number(m[1]); return m[2] === '万' ? v / 1e4 : v }
    members.push({ code: cells[1], name: cells[2], floatCapYi: round(cap(cells[12]), 1), pe: num(cells[13]) })
  }
  return { code, name, definition, members }
}

/**
 * 同花顺 v4 周线 all.js → { start, dates[], close[], vol[] }。
 * price 每根 4 个数：最低、开−低、高−低、收−低（单位 1/priceFactor）；dates 只有 MMDD。
 * 年份从 start（YYYYMMDD）起算、MMDD 倒退即跨年（sortYear 的逐年根数有时比 dates 多 1，不可靠，只作兜底）。
 */
export function parseThsWeekly(text) {
  const t = String(text)
  const j = JSON.parse(t.slice(t.indexOf('(') + 1, t.lastIndexOf(')')))
  const factor = Number(j.priceFactor) || 100
  const price = String(j.price).split(',').map(Number)
  const vol = String(j.volumn ?? '').split(',').map(Number)
  const mmdd = String(j.dates).split(',')
  const n = mmdd.length
  if (!n || price.length < n * 4) throw new Error(`同花顺周线结构不一致：dates ${n} price ${price.length}`)
  let year = /^\d{8}$/.test(String(j.start)) ? Number(String(j.start).slice(0, 4)) : Number(j.sortYear?.[0]?.[0])
  if (!Number.isFinite(year)) throw new Error('同花顺周线缺少起始年份')
  const dates = [], close = [], vols = []
  let prev = null
  for (let i = 0; i < n; i++) {
    if (!/^\d{4}$/.test(mmdd[i])) throw new Error(`同花顺周线日期异常：${mmdd[i]}`)
    if (prev !== null && mmdd[i] < prev) year++
    prev = mmdd[i]
    const low = price[i * 4], c = low + price[i * 4 + 3]
    if (!Number.isFinite(c) || c <= 0) continue
    dates.push(`${year}-${mmdd[i].slice(0, 2)}-${mmdd[i].slice(2)}`)
    close.push(round(c / factor, 3))
    vols.push(Number.isFinite(vol[i]) ? vol[i] : null)
  }
  return { start: j.start ?? null, name: j.name ?? null, dates, close, vol: vols }
}

/** 腾讯 fqkline 周线 → { dates, close } */
export function parseTencentWeekly(body, symbol) {
  const node = body?.data?.[symbol]
  const rows = node?.qfqweek ?? node?.week
  if (body?.code !== 0 || !Array.isArray(rows)) throw new Error('腾讯周线结构异常')
  const dates = [], close = []
  for (const r of rows) {
    const c = Number(r[2])
    if (/^\d{4}-\d{2}-\d{2}$/.test(r[0]) && Number.isFinite(c) && c > 0) { dates.push(r[0]); close.push(c) }
  }
  return { dates, close }
}

// ------------------------------------------------------------------ 周历与面板

/** ISO 周一日期作为周键：同一周里同花顺与腾讯的收盘日可能差一天（节假日），按周对齐 */
export function weekKey(date) {
  const d = new Date(`${date}T00:00:00Z`)
  const dow = (d.getUTCDay() + 6) % 7
  return new Date(d.getTime() - dow * 86400_000).toISOString().slice(0, 10)
}

/**
 * 合并年分区 → 面板：
 * { dates: 基准周收盘日[], bench: number[], concepts: [{ code, name, close: (number|null)[], vol: (number|null)[], first: 首个有效下标 }] }
 */
export function buildPanel(partitions, catalog) {
  const benchMap = new Map()
  const seriesMap = new Map()
  for (const p of partitions) {
    p.benchmark.dates.forEach((d, i) => benchMap.set(weekKey(d), { date: d, close: p.benchmark.close[i] }))
    for (const [code, s] of Object.entries(p.series ?? {})) {
      const m = seriesMap.get(code) ?? new Map()
      s.dates.forEach((d, i) => m.set(weekKey(d), { close: s.close[i], vol: s.vol[i] }))
      seriesMap.set(code, m)
    }
  }
  const keys = [...benchMap.keys()].sort()
  const dates = keys.map(k => benchMap.get(k).date)
  const bench = keys.map(k => benchMap.get(k).close)
  const names = new Map((catalog ?? []).map(c => [c.code, c]))
  const concepts = []
  for (const [code, m] of seriesMap) {
    const close = keys.map(k => m.get(k)?.close ?? null)
    const vol = keys.map(k => m.get(k)?.vol ?? null)
    const first = close.findIndex(x => x !== null)
    if (first < 0) continue
    // 中间缺一两周（停牌式空洞）用前值补，避免收益率断档；首个有效值之前与最后一个有效值之后保持 null（没取到最新数据的概念当周不排名）
    let last = close.length - 1
    while (last > first && close[last] === null) last--
    for (let i = first + 1; i <= last; i++) if (close[i] === null) close[i] = close[i - 1]
    const meta = names.get(code)
    concepts.push({ code, name: meta?.name ?? code, close, vol, first })
  }
  concepts.sort((a, b) => a.code.localeCompare(b.code))
  return { dates, bench, concepts }
}

// ------------------------------------------------------------------ 横截面特征

const lr = (a, b) => (a > 0 && b > 0 ? Math.log(a / b) : null)

/** 百分位（0–1）：值在同一横截面的排名，null 保持 null；并列取平均名次 */
export function pctRanks(values) {
  const idx = values.map((v, i) => [v, i]).filter(([v]) => Number.isFinite(v)).sort((a, b) => a[0] - b[0])
  const out = new Array(values.length).fill(null)
  const n = idx.length
  if (!n) return out
  let i = 0
  while (i < n) {
    let j = i
    while (j + 1 < n && idx[j + 1][0] === idx[i][0]) j++
    const r = n === 1 ? 0.5 : ((i + j) / 2) / (n - 1)
    for (let k = i; k <= j; k++) out[idx[k][1]] = r
    i = j + 1
  }
  return out
}

/** 单个概念在第 i 周的原始特征（只看 ≤ i） */
export function rawFeatures(c, bench, i) {
  if (i - c.first < WARMUP_WEEKS || c.close[i] === null) return null
  const ex = (h) => (i - h < c.first ? null : (lr(c.close[i], c.close[i - h]) ?? NaN) - (lr(bench[i], bench[i - h]) ?? NaN))
  const wk = []
  for (let k = Math.max(c.first + 1, i - 25); k <= i; k++) wk.push(lr(c.close[k], c.close[k - 1]) - lr(bench[k], bench[k - 1]))
  const wk13 = wk.slice(-13)
  const rl = []
  for (let k = Math.max(c.first, i - 51); k <= i; k++) rl.push(c.close[k] / bench[k])
  const rl26 = mean(rl.slice(-26))
  const peak = Math.max(...rl)
  const v4 = mean(c.vol.slice(Math.max(c.first, i - 3), i + 1))
  const v52 = mean(c.vol.slice(Math.max(c.first, i - 51), i + 1))
  const s26 = sd(wk)
  return {
    ex1: wk[wk.length - 1] ?? null, ex4: ex(4), ex13: ex(13), ex26: ex(26), ex52: ex(52),
    persist26: wk.length ? wk.filter(x => x > 0).length / wk.length : null,
    persist13: wk13.length ? wk13.filter(x => x > 0).length / wk13.length : null,
    smooth: s26 ? mean(wk) / s26 : null, // 跑赢的平稳度（26 周信息比率），frog-in-the-pan：平稳上行比跳涨更像真需求
    dist: rl26 ? (rl[rl.length - 1] / rl26) - 1 : null, // 相对强弱线偏离 26 周均值
    dd: rl[rl.length - 1] / peak - 1, // 相对强弱线距 52 周高点
    vr: v4 && v52 ? v4 / v52 : null, // 量能：近 4 周均量 ÷ 52 周均量
    weeklySd: s26,
  }
}

/**
 * 第 i 周的横截面：每个合格概念的原始特征 + 百分位 + 生命周期 + 评分。
 * prevHot：Map(code → 过去 52 周 rk26 最高值的下标轨迹)，由调用方按周滚动维护（见 replay）。
 */
export function crossSection(panel, i, history) {
  const rows = []
  for (const c of panel.concepts) {
    const f = rawFeatures(c, panel.bench, i)
    if (f && [f.ex4, f.ex13, f.ex26].every(Number.isFinite)) rows.push({ code: c.code, name: c.name, f })
  }
  const rk = key => pctRanks(rows.map(r => r.f[key]))
  const r4 = rk('ex4'), r13 = rk('ex13'), r26 = rk('ex26'), r52 = rk('ex52'), rvr = rk('vr'), rsm = rk('smooth'), rdist = rk('dist')
  rows.forEach((r, k) => {
    r.rk = { r4: r4[k], r13: r13[k], r26: r26[k], r52: r52[k] ?? r26[k], vr: rvr[k] ?? 0.5, smooth: rsm[k] ?? 0.5, dist: rdist[k] ?? 0.5 }
    const h = history?.get(r.code)
    r.peak26 = Math.max(r.rk.r26, ...(h?.slice(-26) ?? []))
    r.peak52 = Math.max(r.rk.r26, ...(h?.slice(-52) ?? []))
    r.state = lifecycle(r)
    r.horizon = themeHorizon(r)
    r.scores = scores(r)
    r.gap = gapQuadrant(r)
  })
  return rows
}

/** 生命周期判定（按顺序取第一个满足的）；阈值写死在这里，页面口径表从这里抄 */
export const LIFECYCLE_RULES = [
  ['overheated', '近 13 周相对收益排前 10%，且量能 ≥ 52 周均量 1.8 倍或相对强弱线高出 26 周均值 25% 以上', r => r.rk.r13 >= 0.9 && ((r.f.vr ?? 0) >= 1.8 || (r.f.dist ?? 0) >= 0.25)],
  ['ended', '过去 52 周曾排前 15%，现在 26 周排名跌到后 40%，相对强弱线距高点回撤超过 20%', r => r.peak52 >= 0.85 && r.rk.r26 <= 0.4 && r.f.dd <= -0.2],
  ['declining', '过去 26 周曾排前 15%，近 4 周掉到后 40%，相对强弱线距高点回撤超过 8%', r => r.peak26 >= 0.85 && r.rk.r4 <= 0.4 && r.f.dd <= -0.08],
  ['expanding', '近 26 周排前 25%，近 13 周仍在前 40%', r => r.rk.r26 >= 0.75 && r.rk.r13 >= 0.6],
  ['validating', '近 13 周排前 30%，但 26 周还没进前 25%，相对强弱线在 26 周均线上方', r => r.rk.r13 >= 0.7 && r.rk.r26 < 0.75 && (r.f.dist ?? 0) > 0],
  ['emerging', '近 4 周排前 25%、13 周未进前 30%、52 周不在前 40%（之前没涨过），量能 ≥ 52 周均量 1.2 倍', r => r.rk.r4 >= 0.75 && r.rk.r13 < 0.7 && r.rk.r52 <= 0.6 && (r.f.vr ?? 0) >= 1.2],
]
export function lifecycle(r) {
  for (const [state, , test] of LIFECYCLE_RULES) if (test(r)) return state
  return 'dormant'
}

/** 长 / 中 / 短期主题：看是哪个窗口在领先 */
export function themeHorizon(r) {
  if (r.rk.r52 >= 0.75 && r.rk.r26 >= 0.6 && (r.f.persist26 ?? 0) >= 0.55) return 'long'
  if (r.rk.r13 >= 0.7 || r.rk.r26 >= 0.7) return 'mid'
  if (r.rk.r4 >= 0.8) return 'short'
  return null
}

/**
 * 八项评分（0–100，除预期差为 −100–100）。权重 v1 预先写定；「投资机会」的权重组合由 walk-forward 每季度在 OPPORTUNITY_VARIANTS 中挑选。
 * 实际风险程度在主题层面用「相对回撤 + 波动」度量；市场担忧程度用放量下跌度量。
 */
export function scores(r) {
  const { rk, f } = r
  const pricing = 100 * (0.5 * rk.r52 + 0.5 * rk.dist)
  const support = 100 * (0.5 * (f.persist26 ?? 0.5) + 0.5 * rk.smooth)
  const heat = 100 * (0.6 * rk.vr + 0.4 * rk.r4)
  const potential = 100 * (0.4 * rk.r13 + 0.3 * (f.persist26 ?? 0.5) + 0.3 * (1 - rk.r52))
  const worry = 100 * clamp01((1 - rk.r4) * 0.5 + clamp01(-(f.dd ?? 0) / 0.3) * 0.3 + rk.vr * 0.2 * (rk.r4 < 0.3 ? 1 : 0))
  const risk = 100 * clamp01(0.5 * clamp01(-(f.dd ?? 0) / 0.3) + 0.5 * clamp01(((f.weeklySd ?? 0.03) - 0.015) / 0.045))
  const gap = support - pricing
  return { potential: round(potential, 0), heat: round(heat, 0), support: round(support, 0), worry: round(worry, 0), risk: round(risk, 0), pricing: round(pricing, 0), gap: round(gap, 0) }
}

/** 投资机会：预先登记的 4 组权重（潜力、持续性、预期差、反热度），walk-forward 选用 */
export const OPPORTUNITY_VARIANTS = {
  A: { potential: 0.25, support: 0.35, gap: 0.2, coolness: 0.2, note: '均衡（默认）' },
  B: { potential: 0.1, support: 0.6, gap: 0.2, coolness: 0.1, note: '重持续性' },
  C: { potential: 0.2, support: 0.2, gap: 0.5, coolness: 0.1, note: '重预期差' },
  D: { potential: 0.5, support: 0.2, gap: 0.1, coolness: 0.2, note: '重潜力' },
}
export function opportunity(s, variant = 'A') {
  const w = OPPORTUNITY_VARIANTS[variant]
  return round(w.potential * s.potential + w.support * s.support + w.gap * (s.gap + 100) / 2 + w.coolness * (100 - s.heat), 0)
}

/** 预期差四象限（只给命中的那一个，否则 null） */
export const GAP_RULES = {
  underGrowth: { label: '低估增长', outcome: '上涨机会', direction: 1, horizon: 13, desc: '持续性 ≥ 60、定价 ≤ 45，且处在萌芽 / 验证 / 扩张：跑赢得稳但还没被追高' },
  overRisk: { label: '高估风险', outcome: '估值修复机会', direction: 1, horizon: 26, desc: '相对强弱线距高点回撤超 25%、热度 ≤ 40、定价 ≤ 25，近 4 周止跌（4 周排名过半）：担忧已被充分定价' },
  overGrowth: { label: '高估增长', outcome: '估值回撤风险', direction: -1, horizon: 13, desc: '定价 ≥ 80、热度 ≥ 80、持续性 ≤ 50：涨得急而不稳，预期跑在证据前面' },
  underRisk: { label: '低估风险', outcome: '基本面恶化风险', direction: -1, horizon: 13, desc: '定价仍 ≥ 60，但近 4 周掉到后 30%、13 周跑赢周数比 26 周少 15 个百分点：裂缝出现、价格还没反映' },
}
export function gapQuadrant(r) {
  const s = r.scores
  if (s.support >= 60 && s.pricing <= 45 && ['emerging', 'validating', 'expanding'].includes(r.state)) return 'underGrowth'
  if ((r.f.dd ?? 0) <= -0.25 && s.heat <= 40 && s.pricing <= 25 && r.rk.r4 >= 0.5) return 'overRisk'
  if (s.pricing >= 80 && s.heat >= 80 && s.support <= 50) return 'overGrowth'
  if (s.pricing >= 60 && r.rk.r4 <= 0.3 && (r.f.persist13 ?? 0) < (r.f.persist26 ?? 0) - 0.15) return 'underRisk'
  return null
}

// ------------------------------------------------------------------ 宏观担忧

/**
 * 每条担忧：市场指标（担忧程度）→ 坏结果（实际风险）。
 * series：data-raw/market-radar 的日频序列名；measure 把截至某日的日频序列变成「越大越担忧」的原始值；
 * intensity = 原始值在过去 5 年（≥ 2 年）日频历史里的百分位。outcome：未来 13 周目标资产最大回撤超过阈值即「兑现」。
 */
export const WORRIES = [
  { id: 'volatility', label: '恐慌与波动', series: ['VIX'], measure: 'level', why: '期权市场为下跌保险付的价钱（VIX）', target: 'ixic', targetLabel: '纳斯达克', threshold: -0.08, scope: '全球风险资产' },
  { id: 'credit', label: '金融压力与信用', series: ['ofr-fsi'], measure: 'level', why: 'OFR 金融压力指数（信用利差、波动、融资）', target: 'rut', targetLabel: '罗素 2000', threshold: -0.1, scope: '高杠杆、小盘与金融' },
  { id: 'rates', label: '利率与通胀', series: ['DFII10'], measure: 'change13', why: '10 年期实际利率 13 周变化', target: 'ixic', targetLabel: '纳斯达克', threshold: -0.08, scope: '长久期成长股、地产' },
  { id: 'dollar', label: '美元与全球流动性', series: ['DTWEXBGS'], measure: 'pct13', why: '广义美元指数 13 周涨幅', target: 'hsi', targetLabel: '恒生指数', threshold: -0.1, scope: '新兴市场、港股、大宗' },
  { id: 'growth', label: '增长放缓', series: ['copper', 'gold'], measure: 'copperGold', why: '铜金比 26 周跌幅（铜代表需求、金代表避险）', target: 'copper', targetLabel: '铜价', threshold: -0.1, scope: '周期、资源、出口链' },
  { id: 'tech', label: '科技估值与 AI 泡沫', series: ['sox'], measure: 'drawdown', why: '费城半导体距 52 周高点回撤', target: 'sox', targetLabel: '费城半导体', threshold: -0.15, scope: '半导体、算力、AI 应用' },
  { id: 'china', label: '中国资产', series: ['ssec', 'hsi'], measure: 'chinaStress', why: '上证与恒指距 52 周高点回撤的平均', target: 'ssec', targetLabel: '上证指数', threshold: -0.1, scope: 'A 股、港股、内需' },
]

/** [[date, v, ...]] → { dates, values }，按日期升序、去非数 */
export function dailySeries(rows) {
  const dates = [], values = []
  for (const r of rows ?? []) {
    const v = Number(r?.[1])
    if (typeof r?.[0] === 'string' && Number.isFinite(v)) { dates.push(r[0]); values.push(v) }
  }
  return { dates, values }
}

/** 按日期二分：≤ date 的最后一个下标 */
export function idxAtOrBefore(dates, date) {
  let lo = 0, hi = dates.length - 1, ans = -1
  while (lo <= hi) { const m = (lo + hi) >> 1; if (dates[m] <= date) { ans = m; lo = m + 1 } else hi = m - 1 }
  return ans
}

/** 把日频序列重采样到周历（每周取 ≤ 周收盘日的最后一个值） */
export function toWeekly(series, weekDates) {
  return weekDates.map(d => { const k = idxAtOrBefore(series.dates, d); return k >= 0 && d.localeCompare(series.dates[k]) >= 0 && daysBetween(series.dates[k], d) <= 10 ? series.values[k] : null })
}
export const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400_000)

/** 周频原始担忧值（越大越担忧） */
export function worryRaw(w, weekly, i) {
  const at = (name, k) => weekly[name]?.[k] ?? null
  const look = (name, h) => (i - h >= 0 ? at(name, i - h) : null)
  const maxBack = (name, h) => { let m = -Infinity; for (let k = Math.max(0, i - h + 1); k <= i; k++) { const v = at(name, k); if (Number.isFinite(v) && v > m) m = v } return Number.isFinite(m) ? m : null }
  const s = w.series[0]
  const v = at(s, i)
  if (!Number.isFinite(v)) return null
  switch (w.measure) {
    case 'level': return v
    case 'change13': { const p = look(s, 13); return Number.isFinite(p) ? v - p : null }
    case 'pct13': { const p = look(s, 13); return Number.isFinite(p) && p > 0 ? v / p - 1 : null }
    case 'copperGold': {
      const g = at('gold', i), c0 = look('copper', 26), g0 = look('gold', 26)
      return [g, c0, g0].every(Number.isFinite) && g > 0 && g0 > 0 && c0 > 0 ? -((v / g) / (c0 / g0) - 1) : null
    }
    case 'drawdown': { const m = maxBack(s, 52); return m ? -(v / m - 1) : null }
    case 'chinaStress': {
      const m1 = maxBack('ssec', 52), h = at('hsi', i), m2 = maxBack('hsi', 52)
      return m1 && m2 && Number.isFinite(h) ? -((v / m1 - 1) + (h / m2 - 1)) / 2 : null
    }
    default: return null
  }
}

/** 未来 h 周目标资产相对第 i 周的最大回撤（≤ 0）；数据不够返回 null */
export function forwardMaxDrawdown(values, i, h) {
  if (i + h >= values.length || !Number.isFinite(values[i])) return null
  let worst = 0
  for (let k = i + 1; k <= i + h; k++) if (Number.isFinite(values[k])) worst = Math.min(worst, values[k] / values[i] - 1)
  return worst
}

/** 担忧强度历史：每周 { raw, intensity(0–100 百分位，过去 260 周), dd52 目标资产距高点 } */
export function worryTrack(w, weekly) {
  const n = weekly.__n
  const raw = Array.from({ length: n }, (_, i) => worryRaw(w, weekly, i))
  const intensity = raw.map((v, i) => {
    if (!Number.isFinite(v)) return null
    const win = raw.slice(Math.max(0, i - 259), i + 1).filter(Number.isFinite)
    if (win.length < 104) return null
    return round(100 * win.filter(x => x < v).length / (win.length - 1 || 1), 0)
  })
  return { raw, intensity }
}

/** 第 i 周担忧状态：增强 / 减弱 / 兑现 / 被证伪 / 平稳 */
export function worryStatus(track, target, i, w) {
  const now = track.intensity[i], prev = track.intensity[i - 4]
  if (!Number.isFinite(now)) return null
  const recentPeakIdx = (() => { let best = -1, bv = -1; for (let k = Math.max(0, i - 13); k <= i; k++) { const v = track.intensity[k]; if (Number.isFinite(v) && v > bv) { bv = v; best = k } } return bv >= 70 ? best : -1 })()
  if (recentPeakIdx >= 0 && Number.isFinite(target[i]) && Number.isFinite(target[recentPeakIdx])) {
    const back = forwardMaxDrawdown(target.slice(0, i + 1), recentPeakIdx, i - recentPeakIdx)
    if (back !== null && back <= w.threshold) return 'realized'
    if (now <= 40 && target[i] >= target[recentPeakIdx]) return 'falsified'
  }
  if (Number.isFinite(prev) && now - prev >= 10) return 'rising'
  if (Number.isFinite(prev) && now - prev <= -10) return 'easing'
  return 'steady'
}
export const WORRY_STATUS_LABEL = { rising: '增强', easing: '减弱', realized: '兑现', falsified: '被证伪', steady: '平稳' }

// ------------------------------------------------------------------ 预测

/** Beta(2,2) 收缩后的命中率：没有历史时给 50% */
export const shrunk = (hit, n) => (hit + 2) / (n + 4)

/**
 * 校准器：按「预测键」累计已到期预测的命中数。只有在 verifyIdx < 当前周的才计入，保证置信度不看未来。
 */
export class Calibrator {
  constructor() { this.stats = new Map(); this.pending = [] }
  add(pred) { this.pending.push(pred) }
  /** 把 verifyIdx ≤ i 的预测结算进统计 */
  advance(i, resolve) {
    const keep = []
    for (const p of this.pending) {
      if (p.verifyIdx <= i) {
        const o = resolve(p)
        if (o) { p.outcome = o; const s = this.stats.get(p.key) ?? { hit: 0, n: 0 }; s.n++; if (o.hit) s.hit++; this.stats.set(p.key, s) }
      } else keep.push(p)
    }
    this.pending = keep
  }
  confidence(key) { const s = this.stats.get(key) ?? { hit: 0, n: 0 }; return { p: round(shrunk(s.hit, s.n), 3), n: s.n } }
}

const pctText = x => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)}%`

/** 主题类预测的模板：state → [{ kind, horizon, direction | target, claim, invalidation }] */
export function themePredictionSpecs(r) {
  const out = []
  const relStop = r.state === 'overheated' || r.state === 'declining' ? null : -0.12
  if (r.state === 'emerging') {
    out.push({ kind: 'theme.form', horizon: 13, claim: `将在 3 个月内进入扩张或过热（新主题成形）`, invalidation: '13 周相对收益掉到后 50%，或相对强弱线跌回 26 周均线下方' })
    out.push({ kind: 'theme.excess', horizon: 4, direction: 1, claim: '未来 1 个月跑赢中证全指', invalidation: '相对中证全指回撤超过 12%' })
  }
  if (r.state === 'validating' || r.state === 'expanding') {
    for (const h of [1, 4, 13, 26, 52]) out.push({ kind: 'theme.excess', horizon: h, direction: 1, claim: `未来 ${HORIZON_LABEL[h]}跑赢中证全指`, invalidation: '相对中证全指回撤超过 12%，或进入衰退' })
  }
  if (r.state === 'overheated') {
    out.push({ kind: 'theme.excess', horizon: 13, direction: -1, claim: '未来 3 个月跑输中证全指（过热后回吐）', invalidation: '再创相对新高且量能继续放大' })
    out.push({ kind: 'theme.fade', horizon: 26, claim: '将在 6 个月内进入衰退或结束', invalidation: '26 周排名保持前 25% 且回撤不超过 8%' })
  }
  if (r.state === 'declining') {
    out.push({ kind: 'theme.excess', horizon: 4, direction: -1, claim: '未来 1 个月继续跑输中证全指', invalidation: '4 周排名回到前 40%' })
    out.push({ kind: 'theme.excess', horizon: 13, direction: -1, claim: '未来 3 个月跑输中证全指（主题退潮）', invalidation: '4 周排名回到前 40%' })
  }
  if (r.gap) {
    const g = GAP_RULES[r.gap]
    out.push({ kind: `gap.${r.gap}`, horizon: g.horizon, direction: g.direction, claim: `${g.label}：未来 ${HORIZON_LABEL[g.horizon]}${g.direction > 0 ? '跑赢' : '跑输'}中证全指（${g.outcome}）`, invalidation: g.direction > 0 ? '相对回撤再扩大 12%' : '重新创出相对新高' })
  }
  return out.map(p => ({ ...p, relStop }))
}

/** 主题预测的事实依据（全部是读数，不含推断措辞） */
export function themeBasis(r) {
  return `${STATE_LABEL[r.state]}期；相对中证全指 4/13/26 周 ${pctText(r.f.ex4)} / ${pctText(r.f.ex13)} / ${pctText(r.f.ex26)}，`
    + `排名前 ${Math.round((1 - r.rk.r13) * 100)}%（13 周）；量能为 52 周均量的 ${(r.f.vr ?? 0).toFixed(2)} 倍；26 周里 ${Math.round((r.f.persist26 ?? 0) * 26)} 周跑赢；相对强弱线距高点 ${pctText(r.f.dd)}`
}

/** 结算主题预测：比较第 i 与 i+h 周（只在 verifyIdx 到达后由调用方调用） */
export function resolveTheme(p, panel, sectionAt) {
  const c = panel.conceptByCode.get(p.code)
  const i = p.idx, j = p.verifyIdx
  if (!c || j >= panel.dates.length || c.close[j] === null || c.close[i] === null) return null
  const excess = lr(c.close[j], c.close[i]) - lr(panel.bench[j], panel.bench[i])
  let stopHit = false
  if (p.relStop !== null && p.relStop !== undefined) {
    const base = c.close[i] / panel.bench[i]
    for (let k = i + 1; k <= j; k++) if (c.close[k] / panel.bench[k] / base - 1 <= p.relStop) { stopHit = true; break }
  }
  const benchRet = panel.bench[j] / panel.bench[i] - 1
  let hit
  if (p.kind === 'theme.form') { const s = sectionAt(j)?.get(p.code); hit = !!s && ['expanding', 'overheated'].includes(s.state) || (() => { for (let k = i + 1; k <= j; k++) { const t = sectionAt(k)?.get(p.code); if (t && ['expanding', 'overheated'].includes(t.state)) return true } return false })() }
  else if (p.kind === 'theme.fade') { hit = false; for (let k = i + 1; k <= j; k++) { const t = sectionAt(k)?.get(p.code); if (t && ['declining', 'ended'].includes(t.state)) { hit = true; break } } }
  else hit = p.direction > 0 ? excess > 0 : excess < 0
  return { hit, excess: round(excess, 4), benchRet: round(benchRet, 4), stopHit, reason: hit ? null : failureReason(p, { excess, benchRet, stopHit }) }
}

/** 失败原因分类（只给未命中的） */
export function failureReason(p, { excess, benchRet, stopHit }) {
  if (Math.abs(excess) < 0.02) return 'noise'
  if (p.direction > 0 && benchRet <= -0.08) return 'marketDown'
  if (p.direction < 0 && benchRet >= 0.08) return 'marketUp'
  if (stopHit) return 'invalidated'
  if (['overheated', 'expanding'].includes(p.state) && p.direction > 0) return 'reversal'
  if (p.direction < 0) return 'momentumPersisted'
  return 'rotation'
}
export const FAILURE_LABEL = {
  noise: '偏差不到 2%（噪音）', marketDown: '大盘系统性下跌拖累', marketUp: '大盘普涨掩盖', invalidated: '先触发失效条件',
  reversal: '高位反转', momentumPersisted: '强者恒强、没有退潮', rotation: '资金轮动到别的主题', stateMiss: '状态没有按预期演变', worryMiss: '担忧没有按预期兑现 / 解除',
}

// ------------------------------------------------------------------ 回放

/**
 * 按周回放：从 startIdx 到最后一周。每周算横截面、宏观担忧、生成预测（置信度用此前到期的预测校准），并记录组合收益。
 * 返回 { weeks: [...每周摘要], predictions: [...], sections: Map(i → Map(code → row)) 只保留最近 60 周与回放需要的部分 }
 */
export function replay(panel, weeklyMacro, { startIdx = 52, topN = 10, maxPerState = 8 } = {}) {
  panel.conceptByCode = new Map(panel.concepts.map(c => [c.code, c]))
  const n = panel.dates.length
  const history = new Map() // code → rk26 序列（最近 52 周）
  const sections = new Map()
  const sectionAt = (i) => sections.get(i) ?? null
  const calibrator = new Calibrator()
  const predictions = []
  const weeks = []
  const tracks = Object.fromEntries(WORRIES.map(w => [w.id, worryTrack(w, weeklyMacro)]))
  const variantIc = Object.fromEntries(Object.keys(OPPORTUNITY_VARIANTS).map(k => [k, []]))
  let variant = 'A'
  let holdings = []
  let equity = 1, benchEq = 1, peak = 1, maxDd = 0
  const stateHist = new Map(), r26Hist = new Map()
  const track = (m, code) => { if (!m.has(code)) m.set(code, new Array(n).fill(null)); return m.get(code) }

  const resolve = (p) => {
    if (p.kind.startsWith('worry.')) return resolveWorry(p, weeklyMacro, tracks)
    return resolveTheme(p, panel, (k) => sectionAt(k))
  }

  for (let i = startIdx; i < n; i++) {
    calibrator.advance(i, resolve)
    const rows = crossSection(panel, i, history)
    const byCode = new Map(rows.map(r => [r.code, r]))
    sections.set(i, byCode)
    for (const r of rows) {
      const h = history.get(r.code) ?? []; h.push(r.rk.r26); if (h.length > 52) h.shift(); history.set(r.code, h)
      track(stateHist, r.code)[i] = r.state; track(r26Hist, r.code)[i] = r.rk.r26
    }

    // 每 13 周按已实现的 13 周前向 IC 重选机会权重（只用已到期的数据）
    if ((i - startIdx) % 13 === 0) {
      const best = Object.entries(variantIc).map(([k, v]) => [k, mean(v.slice(-52))]).filter(([, m]) => Number.isFinite(m)).sort((a, b) => b[1] - a[1])[0]
      if (best && variantIc[best[0]].length >= 26) variant = best[0]
    }
    for (const r of rows) r.opportunity = opportunity(r.scores, variant)

    // 机会组合：上周选出的 topN 这周的平均收益
    if (holdings.length && i > startIdx) {
      const rets = holdings.map(code => { const c = panel.conceptByCode.get(code); return c.close[i] && c.close[i - 1] ? c.close[i] / c.close[i - 1] - 1 : 0 })
      const br = panel.bench[i] / panel.bench[i - 1] - 1
      const next = rows.filter(r => r.state !== 'overheated' && r.state !== 'ended').sort((a, b) => b.opportunity - a.opportunity).slice(0, topN).map(r => r.code)
      const turnover = next.filter(c => !holdings.includes(c)).length / topN
      const pr = mean(rets) - turnover * 2 * COST_PER_SIDE
      equity *= 1 + pr; benchEq *= 1 + br; peak = Math.max(peak, equity); maxDd = Math.min(maxDd, equity / peak - 1)
      holdings = next
    } else holdings = rows.filter(r => r.state !== 'overheated' && r.state !== 'ended').sort((a, b) => b.opportunity - a.opportunity).slice(0, topN).map(r => r.code)

    // 各权重方案在 i−13 周的选股，到本周实现的 13 周超额 → IC 近似（前 10 名平均超额）
    if (i - 13 >= startIdx) {
      const past = sectionAt(i - 13)
      if (past) for (const k of Object.keys(OPPORTUNITY_VARIANTS)) {
        const picks = [...past.values()].map(r => ({ code: r.code, o: opportunity(r.scores, k) })).sort((a, b) => b.o - a.o).slice(0, topN)
        const ex = picks.map(({ code }) => { const c = panel.conceptByCode.get(code); return c.close[i] && c.close[i - 13] ? lr(c.close[i], c.close[i - 13]) - lr(panel.bench[i], panel.bench[i - 13]) : null })
        const m = mean(ex); if (Number.isFinite(m)) variantIc[k].push(m)
      }
    }

    // 主题预测：每个状态挑机会分最高的 maxPerState 个
    const byState = new Map()
    for (const r of rows) { if (r.state === 'dormant' && !r.gap) continue; const a = byState.get(r.state) ?? []; a.push(r); byState.set(r.state, a) }
    const chosen = new Set()
    for (const [, arr] of byState) arr.sort((a, b) => b.opportunity - a.opportunity).slice(0, maxPerState).forEach(r => chosen.add(r))
    for (const r of rows) if (r.gap && !chosen.has(r)) chosen.add(r)
    for (const r of chosen) {
      for (const spec of themePredictionSpecs(r)) {
        if (i + spec.horizon > n - 1 + 60) continue
        const key = `${spec.kind}|${r.state}|${spec.direction ?? 0}|${spec.horizon}`
        const conf = calibrator.confidence(key)
        const p = { id: `${panel.dates[i]}:${r.code}:${spec.kind}:${spec.horizon}`, key, idx: i, verifyIdx: i + spec.horizon, week: panel.dates[i], code: r.code, subject: r.name, state: r.state, ...spec, basis: themeBasis(r), confidence: conf.p, calibN: conf.n, opportunity: r.opportunity }
        predictions.push(p); calibrator.add(p)
      }
    }

    // 担忧预测
    const worryRows = []
    for (const w of WORRIES) {
      const t = tracks[w.id]
      const now = t.intensity[i]
      if (!Number.isFinite(now)) continue
      const status = worryStatus(t, weeklyMacro[w.target], i, w)
      worryRows.push({ id: w.id, intensity: now, status })
      const specs = []
      if (now >= 70) {
        specs.push({ kind: 'worry.realize', horizon: 13, claim: `未来 3 个月${w.targetLabel}最大回撤超过 ${Math.round(-w.threshold * 100)}%（担忧兑现）`, invalidation: `担忧强度回落到 40 以下且${w.targetLabel}创 13 周新高` })
        specs.push({ kind: 'worry.ease', horizon: 26, claim: '6 个月内担忧强度回落到 40 以下（担忧解除）', invalidation: '强度再创新高且目标资产回撤扩大' })
      } else if (now >= 50 && status === 'rising') {
        specs.push({ kind: 'worry.escalate', horizon: 4, claim: '1 个月内担忧强度升到 70 以上（担忧升级）', invalidation: '强度回落到 40 以下' })
      }
      for (const spec of specs) {
        const key = `${spec.kind}|${w.id}|${now >= 85 ? 'extreme' : now >= 70 ? 'high' : 'mid'}|${spec.horizon}`
        const conf = calibrator.confidence(key)
        const p = { id: `${panel.dates[i]}:${w.id}:${spec.kind}:${spec.horizon}`, key, idx: i, verifyIdx: i + spec.horizon, week: panel.dates[i], code: w.id, subject: w.label, state: status, ...spec, basis: `${w.why}处于过去 5 年第 ${now} 百分位，${WORRY_STATUS_LABEL[status]}`, confidence: conf.p, calibN: conf.n }
        predictions.push(p); calibrator.add(p)
      }
    }

    // 资金轮动：近 4 周量能放大最多的活跃主题 vs 量能萎缩最多的前热门主题
    const active = rows.filter(r => ['emerging', 'validating', 'expanding'].includes(r.state))
    const fading = rows.filter(r => ['overheated', 'declining'].includes(r.state))
    if (active.length && fading.length) {
      const into = active.sort((a, b) => (b.f.vr ?? 0) - (a.f.vr ?? 0))[0]
      const from = fading.sort((a, b) => (a.f.vr ?? 9) - (b.f.vr ?? 9))[0]
      const key = 'rotation|pair|0|4'
      const conf = calibrator.confidence(key)
      const p = { id: `${panel.dates[i]}:${from.code}>${into.code}:rotation:4`, key, kind: 'rotation', horizon: 4, idx: i, verifyIdx: i + 4, week: panel.dates[i], code: into.code, fromCode: from.code, subject: `${from.name} → ${into.name}`, state: into.state, claim: `资金从「${from.name}」转向「${into.name}」：未来 1 个月后者跑赢前者`, invalidation: `「${from.name}」重新放量创相对新高`, basis: `${into.name} 量能 ${(into.f.vr ?? 0).toFixed(2)} 倍、${STATE_LABEL[into.state]}；${from.name} 量能 ${(from.f.vr ?? 0).toFixed(2)} 倍、${STATE_LABEL[from.state]}`, confidence: conf.p, calibN: conf.n, direction: 1, relStop: null }
      predictions.push(p); calibrator.add(p)
    }

    weeks.push({
      i, date: panel.dates[i], variant, equity: round(equity, 4), bench: round(benchEq, 4), maxDd: round(maxDd, 4),
      counts: Object.fromEntries(STATES.map(s => [s, rows.filter(r => r.state === s).length])),
      top: rows.filter(r => r.state === 'expanding' || r.state === 'overheated').sort((a, b) => b.rk.r26 - a.rk.r26).slice(0, 5).map(r => r.code),
      emerging: rows.filter(r => r.state === 'emerging').sort((a, b) => b.opportunity - a.opportunity).slice(0, 5).map(r => r.code),
      worries: worryRows,
    })
    // 只保留最近 60 周横截面（结算 theme.form / fade 需要 i..i+26，滚动窗口足够）
    if (sections.size > 80) sections.delete(Math.min(...sections.keys()))
  }
  // 结算在 calibrator.advance 里完成（当时横截面还在窗口内）；verifyIdx ≥ n 的仍待验证
  return { weeks, predictions, sections, tracks, variantIc, variant, weeksStates: { dates: panel.dates, states: stateHist, r26: r26Hist } }
}

/** 结算担忧预测 */
export function resolveWorry(p, weeklyMacro, tracks) {
  const w = WORRIES.find(x => x.id === p.code)
  const t = tracks[p.code]
  const i = p.idx, j = p.verifyIdx
  if (!w || j >= weeklyMacro.__n) return null
  if (p.kind === 'worry.realize') {
    const dd = forwardMaxDrawdown(weeklyMacro[w.target], i, p.horizon)
    if (dd === null) return null
    return { hit: dd <= w.threshold, excess: round(dd, 4), reason: dd <= w.threshold ? null : 'worryMiss' }
  }
  let hit = false
  for (let k = i + 1; k <= j; k++) {
    const v = t.intensity[k]
    if (!Number.isFinite(v)) continue
    if (p.kind === 'worry.ease' && v < 40) { hit = true; break }
    if (p.kind === 'worry.escalate' && v >= 70) { hit = true; break }
  }
  return { hit, excess: null, reason: hit ? null : 'worryMiss' }
}

// ------------------------------------------------------------------ 统计

/** 命中率、Brier、平均超额，按 kind × horizon；可按日期区间过滤 */
export function predictionStats(preds, { from, to } = {}) {
  const groups = new Map()
  for (const p of preds) {
    if (!p.outcome) continue
    if (from && p.week < from) continue
    if (to && p.week >= to) continue
    const k = `${p.kind}|${p.horizon}|${p.direction ?? 0}`
    const g = groups.get(k) ?? { kind: p.kind, horizon: p.horizon, direction: p.direction ?? 0, n: 0, hit: 0, brier: 0, excess: [], reasons: {}, distinct: new Set() }
    g.n++; if (p.outcome.hit) g.hit++
    // 独立次数：同一主题在同一个预测周期窗口内的重复判断只算一次（每周都会对同一主题重复出同类预测，样本高度重叠）
    g.distinct.add(`${p.code}|${Math.floor(Date.parse(p.week) / (p.horizon * 7 * 86400_000))}`)
    g.brier += (p.confidence - (p.outcome.hit ? 1 : 0)) ** 2
    if (Number.isFinite(p.outcome.excess)) g.excess.push(p.outcome.excess * (p.direction ?? 1))
    if (p.outcome.reason) g.reasons[p.outcome.reason] = (g.reasons[p.outcome.reason] ?? 0) + 1
    groups.set(k, g)
  }
  return [...groups.values()].map(g => ({
    kind: g.kind, horizon: g.horizon, direction: g.direction, n: g.n, distinct: g.distinct.size, hitRate: round(g.hit / g.n, 3), brier: round(g.brier / g.n, 3),
    avgSignedExcess: round(mean(g.excess), 4), reasons: g.reasons,
  })).sort((a, b) => a.kind.localeCompare(b.kind) || a.horizon - b.horizon)
}

/** 校准表：按置信度分桶（0.1 一档）的实际命中率 */
export function calibrationTable(preds) {
  const buckets = new Map()
  for (const p of preds) {
    if (!p.outcome || p.calibN < 20) continue
    const b = Math.min(9, Math.floor(p.confidence * 10))
    const g = buckets.get(b) ?? { bucket: b / 10, n: 0, hit: 0, conf: 0 }
    g.n++; g.conf += p.confidence; if (p.outcome.hit) g.hit++
    buckets.set(b, g)
  }
  return [...buckets.values()].sort((a, b) => a.bucket - b.bucket).map(g => ({ bucket: g.bucket, n: g.n, avgConfidence: round(g.conf / g.n, 3), hitRate: round(g.hit / g.n, 3) }))
}

/**
 * 发现提前量（事后评估，不参与任何预测）：
 * 「大行情」= 第 k 周起未来 26 周相对中证全指的超额收益排进当周前 5%，且之前 26 周没有进过（一段新行情的起点）。
 * 在 [k−8, k+4] 周里找引擎第一次把它标成萌芽或验证：提前量 = k − 标出周（正数 = 行情开始前就标出，负数 = 开始后几周才标出）。
 * 对照：同一窗口里随便挑一个概念被标出的概率（基线），看引擎比随机好多少。
 */
export function leadTimes(panel, weeksStates, { before = 8, after = 4, top = 0.05 } = {}) {
  const { dates, states } = weeksStates
  const n = dates.length
  const flag = s => s === 'emerging' || s === 'validating'
  const codes = [...states.keys()]
  const byCode = new Map(panel.concepts.map(c => [c.code, c]))
  const lastTop = new Map()
  const episodes = []
  let baseHit = 0, baseN = 0
  const windowFlag = (st, k) => { for (let b = Math.max(0, k - before); b <= Math.min(n - 1, k + after); b++) if (flag(st[b])) return b; return -1 }
  for (let k = 0; k + 26 < n; k++) {
    const rows = []
    for (const code of codes) {
      const st = states.get(code)
      if (st[k] === null) continue
      const c = byCode.get(code)
      if (!c?.close[k] || !c.close[k + 26]) continue
      rows.push({ code, st, fwd: Math.log(c.close[k + 26] / c.close[k]) - Math.log(panel.bench[k + 26] / panel.bench[k]) })
    }
    if (rows.length < 40) continue
    const ranks = pctRanks(rows.map(r => r.fwd))
    rows.forEach((r, j) => {
      if (k % 4 === 0) { baseN++; if (windowFlag(r.st, k) >= 0) baseHit++ }
      if (ranks[j] < 1 - top) return
      const prev = lastTop.get(r.code)
      lastTop.set(r.code, k)
      if (prev !== undefined && k - prev <= 26) return
      const b = windowFlag(r.st, k)
      episodes.push({ code: r.code, date: dates[k], lead: b >= 0 ? k - b : null, fwd: round(r.fwd, 3) })
    })
  }
  const leads = episodes.map(e => e.lead).filter(Number.isFinite)
  const coverage = leads.length / (episodes.length || 1)
  const baseline = baseHit / (baseN || 1)
  return {
    episodes: episodes.length, flagged: leads.length, coverage: round(coverage, 3), baseline: round(baseline, 3), lift: round(coverage / (baseline || 1), 2),
    medianLeadWeeks: median(leads), beforeStart: round(leads.filter(x => x > 0).length / (episodes.length || 1), 3),
    window: { before, after, top }, recent: episodes.slice(-12),
  }
}

/** 组合年化、超额、最大回撤 */
export function portfolioStats(weeks) {
  if (weeks.length < 2) return null
  const yrs = weeks.length / 52
  const last = weeks[weeks.length - 1]
  const cagr = last.equity ** (1 / yrs) - 1
  const bcagr = last.bench ** (1 / yrs) - 1
  let bp = 1, bdd = 0
  for (const w of weeks) { bp = Math.max(bp, w.bench); bdd = Math.min(bdd, w.bench / bp - 1) }
  return { years: round(yrs, 1), cagr: round(cagr, 4), benchCagr: round(bcagr, 4), excessCagr: round(cagr - bcagr, 4), maxDd: last.maxDd, benchMaxDd: round(bdd, 4) }
}

export { round, mean, median }
