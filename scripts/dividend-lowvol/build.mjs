// 离线重算：node scripts/dividend-lowvol/build.mjs
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { writeDatasetFile } from '../lib/dataset-specs.mjs'
import { buildPayload } from './model.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const raw = join(root, 'data-raw/dividend-lowvol')
const output = join(root, 'public/data/dividend-lowvol-lookthrough.json')
const read = file => JSON.parse(readFileSync(file, 'utf8'))

export function loadInputs() {
  const stocks = {}
  for (const file of readdirSync(join(raw, 'stocks'))) {
    if (!/^\d{6}\.json$/.test(file)) continue
    const stock = read(join(raw, 'stocks', file))
    if (stock.code + '.json' !== file) throw new Error(file + ' 证券代码与文件名不符')
    stocks[stock.code] = stock
  }
  const optional = name => existsSync(join(raw, name)) ? read(join(raw, name)) : null
  return {
    daily: read(join(raw, 'index-daily.json')), cgb: read(join(raw, 'cgb10y.json')),
    holdings: read(join(raw, 'holdings.json')), official: optional('index-weights.json'), basket: optional('basket.json'),
    classes: read(new URL('./classes.json', import.meta.url)), stocks,
  }
}

// 最后一步才舍入，点位、评分与分位保留两位，金额以元取整。
function rounded(key, value) {
  if (key === 'fair' || key === 'score') return value.map(n => Number(n.toFixed(2)))
  if (key === 'pct') return Object.fromEntries(Object.entries(value).map(([k, n]) => [k, n == null ? null : Number(n.toFixed(2))]))
  if (key === 'weekly') return value.map(([day, close, score, ...rest]) => [day, close, Number(score.toFixed(2)), ...rest])
  if (typeof value !== 'number') return value
  if (!Number.isFinite(value)) throw new Error('数值异常：' + key)
  if (['mv', 'ttm', 'normProfit'].includes(key)) return Math.round(value)
  return Number(value.toFixed(7))
}

if (import.meta.main) {
  const data = loadInputs()
  const payload = JSON.parse(JSON.stringify(buildPayload(data), rounded))
  const { asOf, weekly, checks } = payload
  const latest = data.daily.rows.at(-1)[0]
  if (asOf < latest) console.warn(`::warning::指数截至 ${latest}，穿透估值仅到 ${asOf}，请检查调样权重与覆盖率`)
  const written = writeDatasetFile(output, payload)
  console.log(`${written ? '已更新' : '无变化'} ${asOf}，${weekly.length} 周，${checks.holdingsCount} 只，最低覆盖率 ${(checks.coverage.min * 100).toFixed(2)}%`)
  console.log('周度 PE 绝对偏差（%）', checks.peVsOfficial)
}
