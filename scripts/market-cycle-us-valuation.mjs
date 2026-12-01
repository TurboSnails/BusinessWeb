// S&P 500 / Nasdaq-100 valuation facts for the cycle board: latest weekly forward PE and its 5-year percentile.
// Reads History of Market forwardOwn already stored as refOwn in index-history.json (npm run index:update); no network.
// Licensed terminal `forward` is no longer redistributed.
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const INDEX_FILE = fileURLToPath(new URL('../public/data/index-history.json', import.meta.url))
const SOURCES = { spx: 'https://historyofmarket.com/api/sp500/forward-pe.json', ndx: 'https://historyofmarket.com/api/ndx/forward-pe.json' }
const NAMES = { spx: '标普500', ndx: '纳指100' }
const MIN_POINTS = 200 // ~4 years of weekly points inside the 5-year window
const OWN_FROM = '2026-08-05'

/** Percentile (share of window points ≤ latest) over the 5 years ending at the latest point. */
export function forwardPeFacts(market, points) {
  const clean = (Array.isArray(points) ? points : []).filter(p => Array.isArray(p) && /^\d{4}-\d{2}-\d{2}$/.test(p[0]) && Number.isFinite(p[1]) && p[1] > 0)
    .sort((a, b) => a[0].localeCompare(b[0]))
  const last = clean.at(-1)
  if (!last) throw new Error(`${market}: 无Forward PE`)
  const from = `${Number(last[0].slice(0, 4)) - 5}${last[0].slice(4)}`
  const window = clean.filter(p => p[0] > from)
  const common = { market, observationDate: last[0], source: SOURCES[market], kind: 'observed', frequency: 'weekly' }
  const description = `History of Market（CC BY 4.0）${NAMES[market]} 自算 FY1/FY2 混合 Forward PE，日频按周取末值（自 ${OWN_FROM}）；与已停发的终端授权序列不拼接。`
  const facts = [
    { ...common, metricId: 'fwd_pe', value: last[1], unit: '倍', description },
  ]
  if (window.length < MIN_POINTS) return facts
  const pct = Number((window.filter(p => p[1] <= last[1]).length / window.length * 100).toFixed(1))
  facts.push({ ...common, metricId: 'fwd_pe_5y_percentile', value: pct, unit: '%', description: `${description}分位=近5年${window.length}个周度点中不高于最新值的占比（${window[0][0]}至${last[0]}）。` })
  return facts
}

export async function collectUsForwardPe(ctx, file = INDEX_FILE) {
  const indexes = JSON.parse(await readFile(file, 'utf8')).indexes ?? {}
  const facts = []
  for (const market of ['spx', 'ndx']) {
    try {
      const points = indexes[market]?.refOwn?.points
      if (!points?.length) throw new Error(`${market}: 缺少 refOwn（已停用授权终端 ref）`)
      facts.push(...forwardPeFacts(market, points))
    } catch (e) { ctx?.issue?.(`us-fwd-pe: ${e.message}`) }
  }
  return facts
}
