// 价格一份为准（docs/TODO-投资工具优化.md 3.5，说明见 docs/data-maintenance.md「价格一份为准」）：
// src/data/companyMarketSnapshot.json 的 price + date 是每只证券唯一的收盘价来源，盘中价只在 live；
// 公司库（cn/hk/us/adr.json 的 marketRefresh 与「价格锚点」文字）、估值覆盖层（company-valuations/*.json 的 price）、
// DCF 预填库（dcf-prefill.json 的 px / pxDate、A+H 的 ah.px）与列表摘要（dcf-auto.json）都是它的副本。
// 前端渲染：公司库与估值格子经 companyCore.resolveMarket 的 refreshMarket 直接读快照（companyMarketRefresh.ts），文件里的副本是生成时的输入记录。
// 检查：同一证券同一天在各文件只有一个价格；副本的日期不晚于快照；盘中价（live）没有被抄成收盘价；
// 预填库只有标了 pxSrc: 'live'（快照里没有这只证券、预填库自取报价）的条目可以不同。
// 副本落后于快照（估值重建失败时 continue-on-error）不在这里拦：那是过期，由数据巡检告警，不挡部署。
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { datasetPayload } from './lib/dataset-envelope.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const read = rel => JSON.parse(readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8'))

test('行情快照只放收盘价，盘中价记在 live（python unittest）', () => {
  const r = spawnSync('python3', ['-I', fileURLToPath(new URL('./normalize-market-refresh-price_test.py', import.meta.url)), '-v'], { cwd: root, encoding: 'utf8' })
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stderr + r.stdout, /OK/)
})

const snapshot = read('src/data/companyMarketSnapshot.json')
const LIST_MARKETS = ['cn', 'hk', 'us', 'adr']
const VALUATION_MARKETS = ['cn', 'hk', 'us', 'adr', 'ndx']
/** 估值覆盖层的 ndx: 键对应快照里的 us:；预填库按交易地记 us:，快照里可能在 adr: / ndx: 分组 */
const snapOf = key => {
  if (snapshot[key]) return snapshot[key]
  const [m, code] = key.split(':')
  return m === 'ndx' || m === 'us' || m === 'adr' ? snapshot[`us:${code}`] ?? snapshot[`adr:${code}`] ?? snapshot[`ndx:${code}`] : undefined
}

/** 副本与快照比：同一天必须同价；副本日期不能晚于快照；副本价格不能等于快照里的盘中价（除非恰好也是收盘价） */
function compare(where, key, price, date, problems) {
  const s = snapOf(key)
  if (!s || price == null || !date) return
  if (date > s.date) problems.push(`${where} ${key}：价格日 ${date} 晚于快照收盘日 ${s.date}`)
  else if (date === s.date && price !== s.price) problems.push(`${where} ${key}：${date} 价格 ${price}，快照收盘 ${s.price}`)
  if (s.live && date === String(s.live.at).slice(0, 10) && price === s.live.price && price !== s.price) problems.push(`${where} ${key}：抄了盘中价 ${price}`)
}

test('公司库 marketRefresh 与「价格锚点」文字和快照收盘价一致', () => {
  const problems = []
  for (const m of LIST_MARKETS) {
    for (const row of datasetPayload(read(`public/data/${m}.json`))) {
      const key = `${m}:${row.code}`
      const q = row.marketRefresh
      if (!q) continue
      compare(`${m}.json marketRefresh`, key, q.price, q.priceDate, problems)
      // 价格锚点文字由刷新脚本按 marketRefresh 写：开头的数应等于 marketRefresh.price
      const anchor = (row.metrics ?? []).find(([k]) => k === '价格锚点')?.[1]
      const shown = typeof anchor === 'string' ? Number(anchor.match(/^[^\d-]*(-?[\d,]+(?:\.\d+)?)/)?.[1]?.replaceAll(',', '')) : NaN
      if (anchor && q.priceDate && anchor.includes(q.priceDate) && shown !== q.price) problems.push(`${m}.json 价格锚点 ${key}：文字 ${shown}，marketRefresh ${q.price}`)
    }
  }
  assert.deepEqual(problems.slice(0, 20), [], `${problems.length} 处不一致`)
})

test('估值覆盖层的价格和快照收盘价一致', () => {
  const problems = []
  for (const m of VALUATION_MARKETS) {
    for (const r of datasetPayload(read(`public/data/company-valuations/${m}.json`)).records) {
      if (!r.price || r.price.value == null) continue
      compare(`company-valuations/${m}.json`, r.key, r.price.value, r.price.date, problems)
      // 比较口径里抄的现价与 price 同一份
      if (r.comparison && r.comparison.priceValue !== undefined) {
        assert.equal(r.comparison.priceValue, r.price.value, `${m} ${r.key} comparison.priceValue`)
        assert.equal(r.comparison.priceDate, r.price.date, `${m} ${r.key} comparison.priceDate`)
      }
    }
  }
  assert.deepEqual(problems.slice(0, 20), [], `${problems.length} 处不一致`)
})

const prefill = datasetPayload(read('public/data/dcf-prefill.json'))

test('DCF 预填库现价取自快照收盘价：同日同价、不晚于快照，自取报价必须标 pxSrc: live', () => {
  const problems = []
  let live = 0
  for (const item of prefill.items) {
    const key = `${item.m}:${item.c}`
    if (item.pxSrc === 'live') { live++; continue }
    if (!snapOf(key)) { problems.push(`dcf-prefill ${key}：快照里没有这只证券，却没标 pxSrc: live`); continue }
    compare('dcf-prefill', key, item.px, item.pxDate, problems)
    if (item.pxLive) problems.push(`dcf-prefill ${key}：标了盘中价（pxLive），快照只放收盘价，应标 pxSrc: live`)
    // A+H：H 股条目记的 A 股现价也是快照那一份
    if (item.ah?.code) compare('dcf-prefill ah', `cn:${item.ah.code}`, item.ah.px, item.ah.pxDate, problems)
  }
  assert.deepEqual(problems.slice(0, 20), [], `${problems.length} 处不一致（自取报价 ${live} 家）`)
})

test('dcf-auto.json 列表摘要与预填库同价同日', () => {
  const auto = datasetPayload(read('public/data/dcf-auto.json')).items
  const problems = []
  for (const item of prefill.items) {
    const row = auto[`${item.m}:${item.c}`]
    if (!row) continue
    if (row[4] !== item.px || row[6] !== (item.pxDate || null)) problems.push(`${item.m}:${item.c}：摘要 ${row[4]}（${row[6]}），预填库 ${item.px}（${item.pxDate}）`)
  }
  assert.deepEqual(problems.slice(0, 20), [], `${problems.length} 处不一致`)
})

test('全部副本汇总：同一证券同一天只有一个价格；记录各文件落后快照的条数（过期由巡检告警，不在这里拦）', t => {
  /** 证券 → 日期 → Map(价格 → 出处) */
  const seen = new Map()
  const add = (where, key, price, date) => {
    const s = snapOf(key)
    if (!s || price == null || !date) return
    const id = Object.keys(snapshot).find(k => snapshot[k] === s)
    const byDate = seen.get(id) ?? seen.set(id, new Map()).get(id)
    const prices = byDate.get(date) ?? byDate.set(date, new Map()).get(date)
    prices.set(price, [...(prices.get(price) ?? []), where])
  }
  for (const [key, s] of Object.entries(snapshot)) add('snapshot', key, s.price, s.date)
  const lag = {}
  const note = (file, key, date) => { if (date && snapOf(key) && date < snapOf(key).date) lag[file] = (lag[file] ?? 0) + 1 }
  for (const m of LIST_MARKETS) for (const row of datasetPayload(read(`public/data/${m}.json`))) {
    const q = row.marketRefresh
    if (q) { add(`${m}.json`, `${m}:${row.code}`, q.price, q.priceDate); note(`${m}.json`, `${m}:${row.code}`, q.priceDate) }
  }
  for (const m of VALUATION_MARKETS) for (const r of datasetPayload(read(`public/data/company-valuations/${m}.json`)).records) {
    if (r.price?.value == null) continue
    add(`company-valuations/${m}.json`, r.key, r.price.value, r.price.date); note(`company-valuations/${m}.json`, r.key, r.price.date)
  }
  for (const item of prefill.items) {
    if (item.pxSrc === 'live') continue
    add('dcf-prefill.json', `${item.m}:${item.c}`, item.px, item.pxDate); note('dcf-prefill.json', `${item.m}:${item.c}`, item.pxDate)
  }
  const conflicts = []
  for (const [id, byDate] of seen) for (const [date, prices] of byDate) {
    if (prices.size > 1) conflicts.push(`${id} ${date}：${[...prices].map(([p, w]) => `${p}（${w.join('、')}）`).join(' / ')}`)
  }
  assert.deepEqual(conflicts.slice(0, 20), [], `${conflicts.length} 处同日不同价`)
  t.diagnostic(`落后快照的副本：${JSON.stringify(lag)}`)
})
