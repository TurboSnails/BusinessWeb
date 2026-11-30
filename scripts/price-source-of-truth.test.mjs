// 价格一份为准（docs/TODO-投资工具优化.md 3.5，说明见 docs/data-maintenance.md「价格一份为准」）：
// src/data/companyMarketSnapshot.json 的 price + date 是每只证券唯一的收盘价来源，盘中价只在 live；
// 公司库（cn/hk/us/adr.json 的 marketRefresh 与「价格锚点」文字）、估值覆盖层（company-valuations/*.json 的 price）都是它的副本。
// 检查：同一证券同一天在各文件只有一个价格；副本的日期不晚于快照；盘中价（live）没有被抄成收盘价。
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
/** 估值覆盖层的 ndx: 键对应快照里的 us: */
const snapOf = key => snapshot[key] ?? snapshot[key.replace(/^ndx:/, 'us:')]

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
