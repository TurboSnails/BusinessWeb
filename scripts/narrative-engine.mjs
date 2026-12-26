#!/usr/bin/env node
/**
 * 市场叙事引擎：按周回放 → 当前快照、未来预测、预期差、历史时间轴、回测统计 → public/data/narrative-engine.json。
 * 每个完整周把当周的预测与读数冻结到 data-raw/narrative/ledger/<周收盘日>.json（只写一次，之后不改），到期后在页面上结算。
 *
 *   node scripts/narrative-fetch.mjs && node scripts/narrative-engine.mjs
 *
 * 输入：data-raw/narrative/{concepts.json, weekly-*.json}、data-raw/market-radar/*.json（跨资产日频）、public/data/polymarket-sentiment.json（只作实时对照）
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { writeDatasetFile } from './lib/dataset-specs.mjs'
import { addDays, hasHolidayCalendar, isTradingDay } from './lib/trading-calendar.mjs'
import {
  ENGINE_VERSION, FAILURE_LABEL, GAP_RULES, HORIZONS, HORIZON_LABEL, LIFECYCLE_RULES, OPPORTUNITY_VARIANTS, SPLIT_DATE, STATES, STATE_LABEL,
  WORRIES, WORRY_STATUS_LABEL, buildPanel, calibrationTable, dailySeries, forwardMaxDrawdown, leadTimes, mean, median, portfolioStats,
  predictionStats, replay, resolveTheme, resolveWorry, round, toWeekly, weekKey, worryStatus,
} from './lib/narrative-engine.mjs'

const DIR = 'data-raw/narrative'
const LEDGER = `${DIR}/ledger`
const RADAR = 'data-raw/market-radar'
const OUT = 'public/data/narrative-engine.json'
const MACRO_SERIES = ['VIX', 'ofr-fsi', 'DFII10', 'DTWEXBGS', 'copper', 'gold', 'sox', 'ssec', 'hsi', 'ixic', 'rut']

const readJson = (f, fb) => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : fb)
const lr = (a, b) => (a > 0 && b > 0 ? Math.log(a / b) : null)

export function loadInputs() {
  const catalog = readJson(`${DIR}/concepts.json`, { concepts: [] })
  const parts = readdirSync(DIR).filter(f => /^weekly-\d{4}\.json$/.test(f)).sort().map(f => readJson(`${DIR}/${f}`))
  if (!parts.length) throw new Error('没有 data-raw/narrative/weekly-*.json，先跑 narrative-fetch')
  const panel = trimPartialWeek(buildPanel(parts, catalog.concepts))
  const macro = {}
  const macroAsOf = {}
  for (const name of MACRO_SERIES) {
    const s = dailySeries(readJson(`${RADAR}/${name}.json`, []))
    macro[name] = toWeekly(s, panel.dates)
    macroAsOf[name] = s.dates[s.dates.length - 1] ?? null
  }
  macro.__n = panel.dates.length
  const poly = readJson('public/data/polymarket-sentiment.json', null)
  return { catalog, panel, macro, macroAsOf, poly }
}

/**
 * 最新一周的周线不是每个概念都已出（同花顺周线缓存更新有先后）：覆盖不到 90% 时丢掉这一周，用上一个完整周分析，
 * 免得一半概念因缺最新一根被排除、横截面失真。
 */
export function trimPartialWeek(panel, minShare = 0.9) {
  const n = panel.dates.length
  const had = panel.concepts.filter(c => c.close[n - 2] !== null && c.close[n - 2] !== undefined)
  const have = had.filter(c => c.close[n - 1] !== null).length
  if (!had.length || have / had.length >= minShare) return panel
  panel.dates = panel.dates.slice(0, -1)
  panel.bench = panel.bench.slice(0, -1)
  for (const c of panel.concepts) { c.close = c.close.slice(0, -1); c.vol = c.vol.slice(0, -1) }
  panel.trimmed = { coverage: Math.round((have / had.length) * 100) / 100 }
  return panel
}

/** 这一天之后，同一周里还有没有交易日（休市表没覆盖到的年份按没有算，沿用旧办法） */
const moreSessionsThisWeek = (date) => {
  if (!hasHolidayCalendar('cn', date)) return false
  for (let d = addDays(date, 1); weekKey(d) === weekKey(date); d = addDays(d, 1)) if (isTradingDay('cn', d)) return true
  return false
}

/**
 * 最后一根周线那一周是否已收完：它必须停在那一周的最后一个交易日（抓取中断时会停在周三之类，不能当成走完），
 * 并且今天已是下一周、周末，或当天 16:00 之后。
 */
export function lastWeekComplete(lastDate, now = new Date()) {
  if (moreSessionsThisWeek(lastDate)) return false
  const bj = new Date(now.getTime() + 8 * 3600_000)
  const today = bj.toISOString().slice(0, 10)
  return lastDate < today || bj.getUTCHours() >= 16
}

function pearson(a, b) {
  const xs = [], ys = []
  a.forEach((x, k) => { if (Number.isFinite(x) && Number.isFinite(b[k])) { xs.push(x); ys.push(b[k]) } })
  if (xs.length < 20) return null
  const mx = mean(xs), my = mean(ys)
  let sxy = 0, sxx = 0, syy = 0
  xs.forEach((x, k) => { sxy += (x - mx) * (ys[k] - my); sxx += (x - mx) ** 2; syy += (ys[k] - my) ** 2 })
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null
}

const weeklyExcess = (c, bench, i, len) => {
  const out = []
  for (let k = i - len + 1; k <= i; k++) out.push(k - 1 >= c.first && c.close[k] && c.close[k - 1] ? lr(c.close[k], c.close[k - 1]) - lr(bench[k], bench[k - 1]) : null)
  return out
}

/** 父子主题：活跃主题按近 52 周周度超额收益相关性贪心聚类（相关 ≥ 0.7 归入同一父主题，父主题 = 组内机会分最高者） */
function clusterThemes(rows, panel, i) {
  const active = rows.filter(r => r.state !== 'dormant').sort((a, b) => b.opportunity - a.opportunity)
  const series = new Map(active.map(r => [r.code, weeklyExcess(panel.conceptByCode.get(r.code), panel.bench, i, 52)]))
  const clusters = []
  for (const r of active) {
    const home = clusters.find(cl => (pearson(series.get(cl.leader), series.get(r.code)) ?? 0) >= 0.7)
    if (home) home.members.push(r.code); else clusters.push({ leader: r.code, members: [r.code] })
  }
  return clusters
}

/** 担忧的受益 / 受损主题：过去 156 周担忧原始值周变化与概念周超额收益的相关性 */
function worryExposure(track, rows, panel, i) {
  const d = []
  for (let k = i - 155; k <= i; k++) d.push(Number.isFinite(track.raw[k]) && Number.isFinite(track.raw[k - 1]) ? track.raw[k] - track.raw[k - 1] : null)
  const corr = rows.map(r => ({ code: r.code, name: r.name, corr: pearson(d, weeklyExcess(panel.conceptByCode.get(r.code), panel.bench, i, 156)) })).filter(x => Number.isFinite(x.corr))
  corr.sort((a, b) => a.corr - b.corr)
  return { hurt: corr.slice(0, 5).map(x => ({ ...x, corr: round(x.corr, 2) })), benefit: corr.slice(-5).reverse().map(x => ({ ...x, corr: round(x.corr, 2) })) }
}

/** 担忧的实际风险：历史上同一强度档（≥85 / 70–85 / 50–70 / <50）未来 13 周坏结果发生的频率；担忧高位持续时长中位数 */
function worryBaseRates(w, track, macro, i) {
  const band = v => (v >= 85 ? 3 : v >= 70 ? 2 : v >= 50 ? 1 : 0)
  const now = track.intensity[i]
  let hit = 0, nn = 0
  for (let k = 0; k + 13 <= i; k++) {
    const v = track.intensity[k]
    if (!Number.isFinite(v) || band(v) !== band(now)) continue
    const dd = forwardMaxDrawdown(macro[w.target], k, 13)
    if (dd === null) continue
    nn++; if (dd <= w.threshold) hit++
  }
  let unconditionalHit = 0, un = 0
  for (let k = 0; k + 13 <= i; k++) { const dd = forwardMaxDrawdown(macro[w.target], k, 13); if (dd === null || !Number.isFinite(track.intensity[k])) continue; un++; if (dd <= w.threshold) unconditionalHit++ }
  const episodes = []
  let start = null
  for (let k = 0; k <= i; k++) {
    const v = track.intensity[k]
    if (Number.isFinite(v) && v >= 70) { if (start === null) start = k } else if (start !== null) { episodes.push(k - start); start = null }
  }
  const ongoing = start !== null ? i - start + 1 : 0
  const med = median(episodes)
  return {
    probability: nn ? round(hit / nn, 3) : null, sample: nn, baseRate: un ? round(unconditionalHit / un, 3) : null,
    episodeMedianWeeks: med, ongoingWeeks: ongoing, expectedWeeksLeft: ongoing && med ? Math.max(0, Math.round(med - ongoing)) : null,
  }
}

const POLY_KEYWORDS = {
  rates: /fed|rate|inflation|cpi/i, growth: /recession|gdp|unemployment/i, tech: /ai bubble|nvidia|openai|nasdaq/i,
  china: /china|taiwan|tariff/i, volatility: /s&p|spx|crash|vix/i, credit: /default|bank|credit/i, dollar: /dollar|dxy|treasur/i,
}
function polyFor(worryId, poly) {
  const re = POLY_KEYWORDS[worryId]
  if (!re || !poly?.groups) return []
  const out = []
  for (const g of poly.groups) for (const ev of g.events ?? []) {
    if (!re.test(ev.title ?? '')) continue
    const lead = ev.kind === 'binary' ? { label: 'Yes', price: ev.price } : (ev.markets ?? []).slice().sort((a, b) => (b.price ?? 0) - (a.price ?? 0))[0]
    if (!lead || !Number.isFinite(lead.price)) continue
    out.push({ title: ev.labelZh || ev.title, url: ev.url, label: lead.label ?? lead.groupItemTitle ?? 'Yes', price: round(lead.price, 3), change1w: round(lead.change1w ?? ev.change1w ?? null, 3) })
  }
  return out.slice(0, 3)
}

function themeOut(r, catalogByCode, panel, i, parentOf) {
  const c = panel.conceptByCode.get(r.code)
  const meta = catalogByCode.get(r.code)
  const spark = []
  for (let k = Math.max(c.first, i - 25); k <= i; k++) spark.push(round(c.close[k] / panel.bench[k], 4))
  const base = spark[0]
  return {
    code: r.code, name: r.name, state: r.state, horizon: r.horizon, gap: r.gap, opportunity: r.opportunity, scores: r.scores,
    ex4: round(r.f.ex4, 4), ex13: round(r.f.ex13, 4), ex26: round(r.f.ex26, 4), ex52: round(r.f.ex52, 4), vr: round(r.f.vr, 2), dd: round(r.f.dd, 4),
    persist26: round(r.f.persist26, 2), rank13: round(r.rk.r13, 3), parent: parentOf.get(r.code) ?? null,
    since: panel.dates[c.first], firstSeen: meta?.firstSeen ?? null,
    definition: meta?.definition ? meta.definition.slice(0, r.state === 'dormant' ? 90 : 200) : null,
    members: r.state === 'dormant' ? [] : (meta?.members ?? []).slice(0, 5),
    spark: r.state === 'dormant' ? null : spark.map(v => round(v / base, 3)),
  }
}

/** 预测对外字段 */
function predOut(p, panel, outcome) {
  const verifyDate = panel.dates[p.verifyIdx] ?? estimateDate(panel.dates[p.idx], p.horizon)
  return {
    id: p.id, week: p.week, kind: p.kind, horizon: p.horizon, horizonLabel: HORIZON_LABEL[p.horizon] ?? `${p.horizon} 周`, code: p.code, subject: p.subject,
    state: p.state, claim: p.claim, basis: p.basis, invalidation: p.invalidation, confidence: p.confidence, calibN: p.calibN, verifyDate,
    direction: p.direction ?? null, relStop: p.relStop ?? null, idx: undefined, outcome: outcome ?? null,
  }
}
const estimateDate = (d, h) => new Date(Date.parse(`${d}T00:00:00Z`) + h * 7 * 86400_000).toISOString().slice(0, 10)

/** 实时台账：冻结的预测，到期后按冻结时的条款结算 */
function ledgerFiles() {
  if (!existsSync(LEDGER)) return []
  return readdirSync(LEDGER).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort()
}

/** lastDone：最后一个走完的周。没走完的那一周只有几天行情，不能拿来结算「未来 1 周」 */
export function resolveLedger(panel, macro, tracks, sectionAt, lastDone) {
  const idxOf = new Map(panel.dates.map((d, k) => [weekKey(d), k]))
  const rows = []
  for (const f of ledgerFiles()) {
    const snap = readJson(`${LEDGER}/${f}`)
    const i = idxOf.get(weekKey(snap.week))
    for (const p of snap.predictions ?? []) {
      const q = { ...p, idx: i, verifyIdx: i === undefined ? Infinity : i + p.horizon }
      let outcome = null
      if (i !== undefined && q.verifyIdx <= lastDone) {
        outcome = p.kind.startsWith('worry.') ? resolveWorry(q, macro, tracks) : resolveTheme(q, panel, sectionAt)
      }
      rows.push({ ...p, engine: snap.engine, frozenAt: snap.frozenAt, outcome })
    }
  }
  return rows
}

export function build({ now = new Date(), freeze = true } = {}) {
  const { catalog, panel, macro, macroAsOf, poly } = loadInputs()
  const n = panel.dates.length
  // 起点：至少 52 周，且已有 ≥ 60 个概念满预热期（2015 年初约 80 个，之后逐年增加到 360 个）
  let startIdx = 52
  while (startIdx < n && panel.concepts.filter(c => startIdx - c.first >= 26).length < 60) startIdx++
  const rp = replay(panel, macro, { startIdx })
  const i = n - 1
  const asOf = panel.dates[i]
  const complete = panel.trimmed ? true : lastWeekComplete(asOf, now)
  const rows = [...rp.sections.get(i).values()]
  const prevRows = rp.sections.get(i - 1)
  const catalogByCode = new Map(catalog.concepts.map(c => [c.code, c]))

  // 父子主题
  const clusters = clusterThemes(rows, panel, i)
  const parentOf = new Map()
  for (const cl of clusters) if (cl.members.length > 1) for (const m of cl.members) if (m !== cl.leader) parentOf.set(m, cl.leader)
  const themes = rows.map(r => themeOut(r, catalogByCode, panel, i, parentOf)).sort((a, b) => b.opportunity - a.opportunity)
  const nameOf = new Map(panel.concepts.map(c => [c.code, c.name]))

  // 最新变化：本周与上周状态不同的主题
  const changes = rows.filter(r => prevRows?.get(r.code) && prevRows.get(r.code).state !== r.state && r.state !== 'dormant')
    .map(r => ({ code: r.code, name: r.name, from: prevRows.get(r.code).state, to: r.state, opportunity: r.opportunity }))
    .sort((a, b) => STATES.indexOf(a.to) - STATES.indexOf(b.to) || b.opportunity - a.opportunity).slice(0, 30)

  // 事件触发重估：本周超额超过 3 倍周波动的主题、或基准单周 ±4%
  const events = rows.filter(r => Number.isFinite(r.f.ex1) && r.f.weeklySd && Math.abs(r.f.ex1) >= 3 * r.f.weeklySd)
    .map(r => ({ code: r.code, name: r.name, ex1: round(r.f.ex1, 4), sigma: round(Math.abs(r.f.ex1) / r.f.weeklySd, 1), state: r.state })).sort((a, b) => b.sigma - a.sigma).slice(0, 15)
  const benchWeek = round(panel.bench[i] / panel.bench[i - 1] - 1, 4)

  // 宏观担忧
  const worries = WORRIES.map((w) => {
    const t = rp.tracks[w.id]
    const intensity = t.intensity[i]
    const status = worryStatus(t, macro[w.target], i, w)
    const hist = []
    for (let k = Math.max(0, i - 51); k <= i; k++) hist.push(t.intensity[k])
    const rates = worryBaseRates(w, t, macro, i)
    return {
      id: w.id, label: w.label, scope: w.scope, indicator: w.why, intensity, status, statusLabel: status ? WORRY_STATUS_LABEL[status] : null,
      change4w: Number.isFinite(intensity) && Number.isFinite(t.intensity[i - 4]) ? intensity - t.intensity[i - 4] : null,
      history: hist, target: w.targetLabel, threshold: w.threshold, actualRisk: rates,
      confirm: `未来 3 个月${w.targetLabel}最大回撤超过 ${Math.round(-w.threshold * 100)}%`,
      falsify: `强度回落到 40 以下，且${w.targetLabel}回到担忧高点时的位置之上`,
      exposure: worryExposure(t, rows, panel, i), polymarket: polyFor(w.id, poly), dataAsOf: w.series.map(s => macroAsOf[s]).filter(Boolean).sort()[0] ?? null,
    }
  }).sort((a, b) => (b.intensity ?? -1) - (a.intensity ?? -1))
  // 板块担忧：放量下跌、排名垫底的概念，自动冒出来
  const sectorWorries = rows.filter(r => r.rk.r13 <= 0.1 && r.f.dd <= -0.15 && (r.f.vr ?? 0) >= 1.1)
    .sort((a, b) => b.scores.worry - a.scores.worry).slice(0, 12)
    .map(r => ({ code: r.code, name: r.name, worry: r.scores.worry, risk: r.scores.risk, ex13: round(r.f.ex13, 4), dd: round(r.f.dd, 4), vr: round(r.f.vr, 2), state: r.state, trend: prevRows?.get(r.code) ? (r.scores.worry > prevRows.get(r.code).scores.worry + 5 ? 'rising' : r.scores.worry < prevRows.get(r.code).scores.worry - 5 ? 'easing' : 'steady') : 'steady' }))

  // 预期差
  const gaps = Object.fromEntries(Object.keys(GAP_RULES).map(k => [k, themes.filter(t => t.gap === k).slice(0, 15).map(t => t.code)]))

  // 当周预测（最后一周）+ 冻结
  const latestPreds = rp.predictions.filter(p => p.idx === i)
  const forecasts = latestPreds.map(p => predOut(p, panel)).sort((a, b) => a.horizon - b.horizon || b.confidence - a.confidence)
  const sectionAt = k => rp.sections.get(k) ?? null
  let frozen = null
  // 只在同一周内冻结（周五收盘后、周六、周日）：下周一开盘后再冻结上周，就已经知道新一周的行情了，宁可缺这一周
  const todayBj = new Date(now.getTime() + 8 * 3600_000).toISOString().slice(0, 10)
  if (complete && freeze && weekKey(todayBj) === weekKey(asOf)) {
    mkdirSync(LEDGER, { recursive: true })
    const file = `${LEDGER}/${asOf}.json`
    if (!existsSync(file)) {
      writeFileSync(file, `${JSON.stringify({
        engine: ENGINE_VERSION, week: asOf, frozenAt: now.toISOString(),
        predictions: latestPreds.map(p => { const o = predOut(p, panel); delete o.idx; delete o.outcome; return o }),
        themes: themes.filter(t => t.state !== 'dormant').map(t => ({ code: t.code, name: t.name, state: t.state, opportunity: t.opportunity, scores: t.scores, gap: t.gap })),
        worries: worries.map(w => ({ id: w.id, intensity: w.intensity, status: w.status, probability: w.actualRisk.probability })),
      }, null, 1)}\n`)
      frozen = asOf
    }
  }
  const ledger = resolveLedger(panel, macro, rp.tracks, sectionAt, complete ? i : i - 1)
  const ledgerResolved = ledger.filter(p => p.outcome)

  // 回测统计
  const resolved = rp.predictions.filter(p => p.outcome)
  const design = predictionStats(resolved, { to: SPLIT_DATE })
  const oos = predictionStats(resolved, { from: SPLIT_DATE })
  const reasons = {}
  for (const p of resolved) if (p.outcome.reason) reasons[p.outcome.reason] = (reasons[p.outcome.reason] ?? 0) + 1
  const oosWeeks = rp.weeks.filter(w => w.date >= SPLIT_DATE)
  const rebase = (ws) => { if (!ws.length) return []; const e0 = ws[0].equity, b0 = ws[0].bench; let pk = 1, dd = 0; return ws.map(w => { const e = w.equity / e0; pk = Math.max(pk, e); dd = Math.min(dd, e / pk - 1); return { ...w, equity: e, bench: w.bench / b0, maxDd: dd } }) }
  const curve = rp.weeks.filter((_, k) => k % 2 === 0 || k === rp.weeks.length - 1).map(w => [w.date, w.equity, w.bench])
  const recentMisses = resolved.filter(p => !p.outcome.hit && p.kind.startsWith('theme')).slice(-12).map(p => ({ ...predOut(p, panel, p.outcome) }))
  const variantLog = []
  for (const w of rp.weeks) if (!variantLog.length || variantLog[variantLog.length - 1].variant !== w.variant) variantLog.push({ from: w.date, variant: w.variant })

  // 历史时间轴：每月最后一周
  const timeline = []
  rp.weeks.forEach((w, k) => {
    const next = rp.weeks[k + 1]
    if (next && next.date.slice(0, 7) === w.date.slice(0, 7)) return
    timeline.push({
      month: w.date.slice(0, 7),
      top: w.top.map(c => nameOf.get(c) ?? c), emerging: w.emerging.map(c => nameOf.get(c) ?? c),
      worries: w.worries.filter(x => x.intensity >= 70).sort((a, b) => b.intensity - a.intensity).map(x => ({ id: x.id, intensity: x.intensity, status: x.status })),
      counts: w.counts,
    })
  })

  const stateCounts = Object.fromEntries(STATES.map(s => [s, rows.filter(r => r.state === s).length]))
  const topWorry = worries.find(w => Number.isFinite(w.intensity))
  const headline = [
    `${STATE_LABEL.expanding} ${stateCounts.expanding} 个、${STATE_LABEL.overheated} ${stateCounts.overheated} 个、${STATE_LABEL.emerging} ${stateCounts.emerging} 个主题（共 ${rows.length} 个同花顺概念）`,
    topWorry ? `最强的宏观担忧是「${topWorry.label}」，处于过去 5 年第 ${topWorry.intensity} 百分位，${topWorry.statusLabel}` : null,
    `${asOf} 这周中证全指 ${benchWeek >= 0 ? '+' : ''}${(benchWeek * 100).toFixed(1)}%${complete ? '' : '（本周未收完，读数随盘变化；预测在周末冻结）'}${panel.trimmed ? `（本周周线只出了 ${Math.round(panel.trimmed.coverage * 100)}%，先看上一个完整周）` : ''}`,
  ].filter(Boolean)

  const payload = {
    engine: ENGINE_VERSION, week: asOf, weekComplete: complete, frozenThisRun: frozen, universe: rows.length, catalogSize: catalog.concepts.length,
    catalogUpdated: catalog.updated ?? null, benchmark: '中证全指（000985）', benchWeek,
    sources: [
      { id: 'ths-concepts', label: '同花顺概念指数（目录、定义、周 K）', url: 'http://q.10jqka.com.cn/gn/', kind: 'fact', reliability: '高：交易所行情编制', asOf },
      { id: 'tencent-kline', label: '中证全指周 K（腾讯）', url: 'https://gu.qq.com/sh000985', kind: 'fact', reliability: '高', asOf },
      { id: 'market-radar', label: '跨资产日频（VIX、OFR 金融压力、实际利率、美元、铜金、费半、上证、恒指、纳指、罗素）', url: null, kind: 'fact', reliability: '高：FRED / OFR / 交易所', asOf: Object.values(macroAsOf).filter(Boolean).sort()[0] ?? null },
      { id: 'polymarket', label: 'Polymarket 隐含概率（只作实时对照，不进回测）', url: 'https://polymarket.com', kind: 'opinion', reliability: '中：赌资共识', asOf: poly?.asOf ?? null },
      { id: 'ths-definition', label: '概念「定义」文字（同花顺编辑撰写）', url: null, kind: 'opinion', reliability: '中：供应商描述，可能有营销成分', asOf: catalog.updated ?? null },
      { id: 'engine', label: '生命周期、评分、预期差、预测：本站规则推断', url: null, kind: 'inference', reliability: '见回测中心命中率', asOf },
    ],
    rules: {
      lifecycle: LIFECYCLE_RULES.map(([state, desc]) => ({ state, label: STATE_LABEL[state], desc })),
      gap: GAP_RULES, variants: OPPORTUNITY_VARIANTS, currentVariant: rp.variant, splitDate: SPLIT_DATE, horizons: HORIZONS,
    },
    overview: { headline, stateCounts, changes, events, benchWeek },
    themes, clusters: clusters.filter(c => c.members.length > 1).slice(0, 25).map(c => ({ leader: c.leader, members: c.members.slice(0, 12) })),
    worries, sectorWorries, gaps, forecasts,
    timeline,
    backtest: {
      from: rp.weeks[0]?.date, to: asOf, weeks: rp.weeks.length, predictions: resolved.length,
      design, oos, calibration: calibrationTable(resolved.filter(p => p.week >= SPLIT_DATE)),
      reasons: Object.entries(reasons).map(([k, v]) => ({ reason: k, label: FAILURE_LABEL[k] ?? k, n: v })).sort((a, b) => b.n - a.n),
      lead: leadTimes(panel, rp.weeksStates), portfolio: { all: portfolioStats(rp.weeks), oos: portfolioStats(rebase(oosWeeks)) }, curve,
      variantLog, recentMisses,
      lead_recent_names: null,
    },
    live: {
      files: ledgerFiles().length, predictions: ledger.length, resolved: ledgerResolved.length,
      hitRate: ledgerResolved.length ? round(ledgerResolved.filter(p => p.outcome.hit).length / ledgerResolved.length, 3) : null,
      stats: predictionStats(ledgerResolved), recent: ledger.slice(-40).reverse(),
    },
  }
  payload.backtest.lead.recent = payload.backtest.lead.recent.map(e => ({ ...e, name: nameOf.get(e.code) ?? e.code }))
  delete payload.backtest.lead_recent_names
  return payload
}

export async function main(argv = process.argv.slice(2)) {
  const payload = build({ freeze: !argv.includes('--no-freeze') })
  const changed = writeDatasetFile(OUT, payload)
  const b = payload.backtest
  console.log(`${changed ? 'updated' : 'unchanged'} ${OUT} · week ${payload.week}${payload.weekComplete ? '' : '（本周未完）'} · themes ${payload.universe} · forecasts ${payload.forecasts.length}`
    + ` · backtest ${b.from}→${b.to} ${b.predictions} preds · live ledger ${payload.live.files} files${payload.frozenThisRun ? ` · froze ${payload.frozenThisRun}` : ''}`)
  return 0
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main().then(code => process.exit(code ?? 0)).catch((e) => { console.error(e); process.exit(1) })
}
