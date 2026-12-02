// 宏观大师页「周 / 月变化」的读数快照：每天记下关键读数当时看到的 [观测日, 值]，只追加不改旧行。
// 页面（src/features/macro-masters/changes.ts）用它区分「新发布」（观测日变了）与「修订」（观测日没变、值变了）。
//
// 只读已提交的 public/data 文件（宏观快照与宏观攻守由 macro-snapshot 工作流生产，这里不重抓），
// 取值口径与 src/features/macro-masters/readings.ts 一致：同一读数有两个来源时取观测日更新的那份，日期相同取美股市场读数。
//
// 存储：rows 每行 [运行日, { 读数键: [观测日, 值] }]，只记相对上一状态有变化的读数；同一天重跑只改当天这一行。
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { readDatasetPayload } from './lib/dataset-envelope.mjs'
import { writeDatasetFile } from './lib/dataset-specs.mjs'

export const NAME = 'macro-masters-history.json'
const DATA_DIR = fileURLToPath(new URL('../public/data/', import.meta.url))

export const KEYS = {
  spx: '标普 500 收盘',
  hySpread: '高收益债利差（bp）',
  tenYear: '10 年期美债收益率（%）',
  realYield10: '10 年期 TIPS 实际收益率（%）',
  forwardPe: '标普 500 前瞻市盈率（倍）',
  erpProxy: '股权风险溢价代理（个百分点）',
  epsRevision: '标普 500 前瞻 EPS 预期变化（%）',
  vix: 'VIX（点）',
  fearGreed: 'CNN 恐慌贪婪指数（分）',
  dxy: '美元指数',
  copperGold: '铜金比',
  wti: 'WTI 原油（美元/桶）',
  corePce: '核心 PCE 同比（%）',
  unrate: '失业率（%）',
  sahm: '萨姆规则（个百分点）',
  claims: '初请失业金 4 周均值（万人）',
  nfci: '芝加哥联储金融条件指数',
  realGdp: '实际 GDP 环比年化（%）',
  buffett: '非金融企业股票市值 ÷ GDP（%）',
  indpro6m: '工业生产半年年化增速（%）',
  curve10y3m: '10 年 − 3 个月国债利差月均（个百分点）',
}

const ISO = /^\d{4}-\d{2}-\d{2}$/
const validDate = d => typeof d === 'string' && ISO.test(d) && new Date(`${d}T12:00:00Z`).toISOString().slice(0, 10) === d

/** 清洗 [日期, 值] 列表：合法日期、有限值、不晚于 today，按日期升序去重 */
function clean(points, today) {
  const map = new Map()
  for (const p of Array.isArray(points) ? points : []) {
    if (!Array.isArray(p) || !validDate(p[0]) || p[0] > today || !Number.isFinite(p[1])) continue
    map.set(p[0], p[1])
  }
  return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]))
}

const last = (points, today) => clean(points, today).at(-1)

function macroLast(series, today) {
  if (!series) return undefined
  const latest = series.latest && Number.isFinite(series.latest.value) ? [[series.latest.date, series.latest.value]] : []
  return last([...(series.long ?? []), ...(series.history ?? []), ...latest], today)
}

function newer(a, b) {
  if (!a) return b
  if (!b) return a
  return a[0] >= b[0] ? a : b
}

function realHistory(rates, today) {
  const rows = [...(Array.isArray(rates?.real) ? rates.real : [])]
  if (rates?.latestReal) rows.push([rates.latestReal.date, rates.latestReal.value])
  return clean(rows, today)
}

function onOrBefore(points, date) {
  let best
  for (const p of points) {
    if (p[0] > date) break
    best = p
  }
  return best
}

/** 与 readings.ts erpProxySeries 同口径：按市盈率发布日向前配对 TIPS，相差超过 7 天留空，保留两位小数 */
function erpLast(pe, real) {
  for (let i = pe.length - 1; i >= 0; i -= 1) {
    const [date, multiple] = pe[i]
    if (!(multiple > 0)) continue
    const tips = onOrBefore(real, date)
    if (!tips) continue
    const gap = (Date.parse(date) - Date.parse(tips[0])) / 86_400_000
    if (gap < 0 || gap > 7) continue
    return [date, Math.round((100 / multiple - tips[1]) * 100) / 100]
  }
  return undefined
}

function component(posture, id) {
  for (const pillar of posture?.current?.pillars ?? []) {
    for (const c of pillar?.components ?? []) {
      if (c?.id === id && validDate(c.observedOn) && Number.isFinite(c.value)) {
        return [c.observedOn, Math.round(c.value * 1000) / 1000]
      }
    }
  }
  return undefined
}

/** 从各数据文件取关键读数的最新 [观测日, 值] */
export function extractReadings({ pub, macro, slices, rates, posture }, today) {
  const s = pub?.series ?? {}
  const m = macro?.series ?? {}
  const pe = clean(s.spxFactSetFpe?.history, today)
  const real = realHistory(rates, today)
  const spx = (slices?.slices ?? []).find(x => x?.id === 'spx')
  const out = {
    spx: last(spx?.history, today),
    hySpread: newer(last(s.hyDaily?.history, today), macroLast(m.hy, today)),
    tenYear: newer(last(s.tenYearDaily?.history, today), macroLast(m.tenYear, today)),
    realYield10: real.at(-1),
    forwardPe: pe.at(-1),
    erpProxy: erpLast(pe, real),
    epsRevision: last(s.spxForwardEpsChange?.history, today),
    vix: newer(last(s.vixDaily?.history, today), macroLast(m.vix, today)),
    fearGreed: last(s.fearGreed?.history, today),
    dxy: macroLast(m.dxy, today),
    copperGold: last(s.copperGold?.history, today),
    wti: macroLast(m.wti, today),
    corePce: macroLast(m.corePce, today),
    unrate: macroLast(m.unrate, today),
    sahm: macroLast(m.sahm, today),
    claims: macroLast(m.claims, today),
    nfci: macroLast(m.nfci, today),
    realGdp: macroLast(m.gdp, today),
    buffett: macroLast(m.buffett, today),
    indpro6m: component(posture, 'indpro'),
    curve10y3m: component(posture, 'curve'),
  }
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v))
}

const same = (a, b) => Array.isArray(a) && Array.isArray(b) && a[0] === b[0] && a[1] === b[1]

/** 折叠行得到状态 */
export function foldRows(rows) {
  const state = {}
  for (const [, values] of rows) Object.assign(state, values)
  return state
}

/** 追加今天的快照：只记变化项；同一天重跑替换当天这一行；没有变化就不加行 */
export function appendSnapshot(previous, current, today) {
  const rows = Array.isArray(previous?.rows) ? previous.rows.filter(r => Array.isArray(r) && validDate(r[0]) && r[1] && typeof r[1] === 'object') : []
  const base = rows.length && rows.at(-1)[0] === today ? rows.slice(0, -1) : rows
  if (base.length && base.at(-1)[0] > today) throw new Error(`快照最后一行 ${base.at(-1)[0]} 晚于今天 ${today}`)
  const state = foldRows(base)
  const delta = Object.fromEntries(Object.entries(current).filter(([key, obs]) => !same(state[key], obs)))
  const next = Object.keys(delta).length ? [...base, [today, delta]] : base
  return {
    sourceNote: '本站读数快照：每天记下宏观大师页关键读数当时看到的观测日与数值，只追加；rows 只记相对上一状态有变化的读数',
    startedOn: previous?.startedOn ?? next[0]?.[0] ?? today,
    keys: KEYS,
    rows: next,
  }
}

export function updateSnapshot({ dataDir = DATA_DIR, output = `${dataDir}${NAME}`, today = nyToday() } = {}) {
  const read = name => {
    const file = `${dataDir}${name}`
    if (!existsSync(file)) return undefined
    try { return readDatasetPayload(file) } catch (error) { console.warn(`${name}: ${error.message}`); return undefined }
  }
  const current = extractReadings({
    pub: read('us-market-data.json'),
    macro: read('macro-us.json'),
    slices: read('us-market-slices.json'),
    rates: read('us-equity-bond-spread.json'),
    posture: read('macro-posture.json'),
  }, today)
  if (!Object.keys(current).length) throw new Error('没有取到任何读数，未写入快照')
  const previous = existsSync(output) ? readDatasetPayload(output) : undefined
  const payload = appendSnapshot(previous, current, today)
  const written = writeDatasetFile(output, payload, {}, { key: NAME })
  return { payload, written, count: Object.keys(current).length }
}

function nyToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date())
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const { payload, written, count } = updateSnapshot()
    const lastRow = payload.rows.at(-1)
    console.log(`${NAME}: ${count} 项读数，${payload.rows.length} 行（自 ${payload.startedOn}）${written ? '，已写入' : '，内容未变'}；最后一行 ${lastRow?.[0] ?? '—'} 记 ${lastRow ? Object.keys(lastRow[1]).length : 0} 项变化`)
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
