// 3.2 对照：结构化 marketRefresh / scenarios[].price 复现的展示文案须与 metrics 一致。
// 离线、不联网；抽样 ≥20 家（四市场各若干）。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import test from 'node:test'
import { datasetPayload } from './lib/dataset-envelope.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = name => JSON.parse(readFileSync(join(root, name), 'utf8'))
const { priceAnchorMoney, supplierMetricRows } = await import(pathToFileURL(join(root, 'src/data/companyMarketRefresh.ts')).href)
const { scenarioPriceText, isScenarioPrice } = await import(pathToFileURL(join(root, 'src/data/scenarioPrice.ts')).href)

const MARKETS = ['cn', 'hk', 'us', 'adr']
const SAMPLE_PER = 6 // 4×6 = 24 ≥ 20

function sample(rows, n) {
  if (rows.length <= n) return rows
  const step = Math.max(1, Math.floor(rows.length / n))
  const out = []
  for (let i = 0; i < rows.length && out.length < n; i += step) out.push(rows[i])
  return out
}

test('抽样 ≥20 家：价格锚点 / 供应商 PE·52 周 / 情景价与结构化字段一致', () => {
  const snapshot = read('src/data/companyMarketSnapshot.json')
  const problems = []
  let n = 0
  for (const market of MARKETS) {
    const rows = datasetPayload(read(`public/data/${market}.json`))
    const refreshed = rows.filter(r => r.marketRefresh?.adapterVersion >= 7 && r.marketRefresh?.priceRef)
    for (const c of sample(refreshed, SAMPLE_PER)) {
      n++
      const q = c.marketRefresh
      const key = `${market}:${c.code}`
      if (q.priceRef.key !== key) problems.push(`${key} priceRef.key=${q.priceRef.key}`)
      if (q.priceRef.closeDate !== q.priceDate) problems.push(`${key} priceRef.closeDate≠priceDate`)
      const snap = snapshot[key]
      if (!snap) { problems.push(`${key} 快照缺失`); continue }
      if (snap.price !== q.price || snap.date !== q.priceDate) {
        problems.push(`${key} marketRefresh≠快照 ${q.price}@${q.priceDate} vs ${snap.price}@${snap.date}`)
      }
      const anchor = (c.metrics ?? []).find(([k]) => k === '价格锚点')?.[1] ?? ''
      const money = priceAnchorMoney(q.price, q.currency || snap.currency)
      if (!anchor.startsWith(money)) {
        problems.push(`${key} 价格锚点「${anchor.slice(0, 48)}」不以结构化「${money}」开头`)
      }
      const rebuilt = Object.fromEntries(supplierMetricRows({
        currency: q.currency,
        trailingPE: q.trailingPE,
        forwardPE: q.forwardPE,
        low52: q.low52,
        high52: q.high52,
        checkedAt: q.checkedAt,
      }))
      for (const label of ['本轮供应商 TTM PE', '本轮供应商 Forward PE', '本轮供应商52周区间']) {
        const got = (c.metrics ?? []).find(([k]) => k === label)?.[1]
        const want = rebuilt[label]
        if (want != null && got !== want) problems.push(`${key} ${label}：metrics「${got}」≠「${want}」`)
        if (want == null && got != null) problems.push(`${key} ${label} 有文案但结构化为空`)
      }
      for (const s of c.scenarios ?? []) {
        if (!isScenarioPrice(s.price)) problems.push(`${key} 情景 ${s.name} price 非结构化`)
        else if (!scenarioPriceText(s.price) && s.price.status === 'ok') problems.push(`${key} 情景 ${s.name} 无法复现展示`)
      }
    }
  }
  assert.ok(n >= 20, `抽样不足 20（实际 ${n}）；请先 node scripts/collect-market-refresh.mjs apply-companies`)
  assert.deepEqual(problems, [], problems.join('\n'))
})

test('估值层 priceRef 与 price.date / key 对齐（保留 price 副本）', () => {
  const problems = []
  let n = 0
  for (const market of [...MARKETS, 'ndx']) {
    const doc = read(`public/data/company-valuations/${market}.json`)
    for (const r of doc.records ?? []) {
      n++
      if (r.price?.value != null && r.price?.date) {
        if (!r.priceRef || r.priceRef.key !== r.key || r.priceRef.closeDate !== r.price.date) {
          problems.push(`${r.key} priceRef 应对齐 price.date`)
        }
      } else if (r.priceRef != null) {
        problems.push(`${r.key} 无行情但 priceRef 非 null`)
      }
    }
  }
  assert.ok(n > 20)
  assert.deepEqual(problems.slice(0, 30), [], problems.slice(0, 30).join('\n'))
})
