// 离线给 company-valuations/*.json 补 priceRef（不改 price 副本、不联网）。
// 有行情：priceRef = { key, closeDate: price.date }；无行情：priceRef = null。
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { sameDatasetContent } from './lib/dataset-envelope.mjs'
import { envelopeFor, serializeDataset } from './lib/dataset-specs.mjs'

const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '')
const MARKETS = ['cn', 'hk', 'us', 'adr', 'ndx']

let touched = 0
for (const market of MARKETS) {
  const file = join(root, `public/data/company-valuations/${market}.json`)
  const previous = JSON.parse(readFileSync(file, 'utf8'))
  const records = previous.records
  if (!Array.isArray(records)) throw new Error(`${market}: 无 records`)
  let changed = 0
  for (const r of records) {
    const next = r.price?.value != null && r.price?.date
      ? { key: r.key, closeDate: r.price.date }
      : null
    const same = (next == null && r.priceRef == null)
      || (next && r.priceRef?.key === next.key && r.priceRef?.closeDate === next.closeDate)
    if (same) continue
    r.priceRef = next
    changed++
  }
  if (!changed) {
    console.log(`${market}: 已有 priceRef，跳过`)
    continue
  }
  const envelope = envelopeFor(file, { ...previous, records })
  if (sameDatasetContent(previous, envelope) && previous.records.every((r, i) => r.priceRef !== undefined || records[i].priceRef === undefined)) {
    // 仅补字段，内容一定不同；仍走 serialize
  }
  writeFileSync(file, serializeDataset(file, envelope))
  touched += changed
  console.log(`${market}: 补 priceRef ${changed} 条`)
}
console.log(`合计 ${touched} 条`)
