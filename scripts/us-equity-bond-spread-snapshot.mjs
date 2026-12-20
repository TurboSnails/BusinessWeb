#!/usr/bin/env node
// 生成监控页「股债息差 · 美股」的数据快照 public/data/us-equity-bond-spread.json。
//
// 息差 = 100 / 标普500 Forward PE − 10 年期美债收益率（百分点），周度。
// - Forward PE：public/data/index-history.json 里 spx.refOwn.points
//   （History of Market 自算 FY1/FY2 混合，日频按周取末值，自 2026-08-05；CC BY 4.0）
//   旧版曾用授权终端 forward（spx.ref），已停发、不再再分发，2026-08-05 前历史标为不可用。
// - 10 年期美债：FRED DGS10（取不晚于该周的最近一个观测）
// - 10 年期 TIPS 实际利率：FRED DFII10（2003 年起），用于「盈利收益率 − 实际利率」口径
// - 标普500 收盘：Yahoo ^GSPC 周线（价格指数，不含分红）
// 只保存原始序列，分位、分组和通道回测都在前端计算。用法：npm run spread:us-update
import './lib/fred-user-agent.mjs'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { writeDatasetFile } from './lib/dataset-specs.mjs'

const INDEX_FILE = fileURLToPath(new URL('../public/data/index-history.json', import.meta.url))
const OUT = fileURLToPath(new URL('../public/data/us-equity-bond-spread.json', import.meta.url))
const UA = { 'user-agent': 'Mozilla/5.0' }
const TIMEOUT_MS = 30_000
const OWN_FROM = '2026-08-05'
const CALIBER_OWN = 'own'

/** 返回 dates（升序）里不晚于 day 的最后一个值 */
function lastOnOrBefore(dates, values, day) {
  let lo = 0, hi = dates.length - 1, hit = -1
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (dates[mid] <= day) { hit = mid; lo = mid + 1 } else hi = mid - 1 }
  return hit >= 0 ? { date: dates[hit], value: values[hit] } : null
}

/** FRED DFII10 日频 → 每周最后一个观测（ISO 周一起算，与 PE 行无关） */
function weeklyLastTips(dates, values) {
  const byWeek = new Map()
  for (let i = 0; i < dates.length; i++) {
    const d = dates[i], v = values[i]
    if (!(v > -5 && v < 20)) continue
    const t = new Date(`${d}T00:00:00Z`)
    const monday = new Date(t.getTime() - ((t.getUTCDay() + 6) % 7) * 86400000).toISOString().slice(0, 10)
    byWeek.set(monday, [d, v])
  }
  return [...byWeek.values()]
}

async function fred(id) {
  const res = await fetch(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}&cosd=1989-01-01`, { headers: UA, signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!res.ok) throw new Error(`FRED ${id} HTTP ${res.status}`)
  const lines = (await res.text()).trim().split(/\r?\n/).slice(1)
  const pts = lines.map(l => l.split(',')).filter(([, v]) => v && v !== '.').map(([d, v]) => [d, Number(v)])
  return { dates: pts.map(p => p[0]), values: pts.map(p => p[1]) }
}

async function yahooWeekly() {
  const now = Math.floor(Date.now() / 1000)
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/%5EGSPC?period1=631152000&period2=${now}&interval=1wk`
  const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!res.ok) throw new Error(`Yahoo ^GSPC HTTP ${res.status}`)
  const r = (await res.json()).chart.result[0]
  const close = r.indicators.quote[0].close
  const pts = r.timestamp.map((t, i) => [new Date(t * 1000).toISOString().slice(0, 10), close[i]]).filter(([, c]) => Number.isFinite(c))
  return { dates: pts.map(p => p[0]), values: pts.map(p => p[1]), label: 'Yahoo ^GSPC 周线收盘（价格指数，不含分红）' }
}

/** Yahoo 不可达时，退回本站已维护的标普周收盘（market-cycle.json） */
async function spxWeeklyFallback() {
  const cyclePath = fileURLToPath(new URL('../public/data/market-cycle.json', import.meta.url))
  const weeks = JSON.parse(await readFile(cyclePath, 'utf8')).markets?.spx?.week
  if (!Array.isArray(weeks) || weeks.length < 4) throw new Error('market-cycle.json 缺少 spx.week')
  const pts = weeks.map(w => [w.date, Number(w.close)]).filter(([d, c]) => d && Number.isFinite(c) && c > 0)
  return { dates: pts.map(p => p[0]), values: pts.map(p => p[1]), label: 'market-cycle.json 标普500 周收盘（Yahoo 不可达时的退回）' }
}

async function main() {
  const spx = JSON.parse(await readFile(INDEX_FILE, 'utf8')).indexes.spx
  const own = spx?.refOwn
  const fpe = (own?.points ?? []).filter(p => Array.isArray(p) && p[0] >= OWN_FROM && Number(p[1]) > 0)
  if (fpe.length < 4) throw new Error('index-history.json 里的 spx.refOwn.points 缺失或过短（需自 2026-08-05 起的可再分发序列）')
  const [y10, tips, px] = await Promise.all([
    fred('DGS10'),
    fred('DFII10'),
    yahooWeekly().catch(async e => { console.warn(`Yahoo 周线失败，改用 market-cycle：${e.message}`); return spxWeeklyFallback() }),
  ])
  const rows = []
  for (const [day, pe] of fpe) {
    const y = lastOnOrBefore(y10.dates, y10.values, day)
    const p = lastOnOrBefore(px.dates, px.values, day)
    if (!y || !p || !(pe > 0)) continue
    rows.push([day, Number((100 / pe - y.value).toFixed(3)), Number(p.value.toFixed(2)), pe, y.value, CALIBER_OWN])
  }
  if (rows.length < 4) throw new Error(`只拼出 ${rows.length} 行，疑似上游异常，未写入`)
  // TIPS 实际利率独立按周取末值（2003 年起），不依赖 Forward PE 行——否则 macro-masters realYield10 会只剩几周
  const real = weeklyLastTips(tips.dates, tips.values)
  if (real.length < 52) throw new Error(`DFII10 周度点过少（${real.length}），疑似上游异常，未写入`)
  const sourceLabel = own?.source ?? 'History of Market 自算 Forward PE（FY1/FY2 混合）'
  const snapshot = {
    generatedAt: new Date().toISOString(),
    sourceNote: `Forward PE：${sourceLabel}；${own?.license ? `许可证摘录：${own.license}；` : ''}10 年期美债：FRED DGS10；10 年期 TIPS 实际利率：FRED DFII10（独立周度末值，自 2003，不与 PE 行对齐）；标普500：${px.label}。${OWN_FROM} 之前曾依赖的终端授权 Forward PE 不再再分发，历史标为不可用；自有序列与旧终端序列不拼接。`,
    unavailableBefore: OWN_FROM,
    caliberBreakAt: OWN_FROM,
    caliberNote: 'rows[][5]=own 表示 History of Market forwardOwn（自算 FY1/FY2）；与已停发的终端授权 forward 不拼接。',
    latestYield: { date: y10.dates.at(-1), value: y10.values.at(-1) },
    latestReal: { date: tips.dates.at(-1), value: tips.values.at(-1) },
    window: 156,
    k: 2,
    rows,
    real,
  }
  // 统一外壳：按 dataset-specs 登记规则补外壳（数据日取文件里最新的观测），除生成时间外内容没变就不动文件
  writeDatasetFile(OUT, snapshot)
  const last = rows.at(-1)
  console.log(`已写入 ${OUT}：${rows.length} 行，${rows[0][0]} 至 ${last[0]}，最新息差 ${last[1]}（PE ${last[3]}，10Y ${last[4]}，口径 ${last[5]}）；TIPS ${real.length} 周，自 ${real[0]?.[0] ?? '—'}；${OWN_FROM} 前历史不可用`)
}

main().catch(e => { console.error(e.message); process.exitCode = 1 })
