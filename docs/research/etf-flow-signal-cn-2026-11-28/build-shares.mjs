// L-059 调研：把交易所原始份额文件整理成长表（日期, 代码, 交易所, 简称, 份额），并做覆盖与缺口检查。
// 只整理份额，不读价格以外的任何收益数据。
// 输出 data-raw/etf-flow-signal-cn/derived/shares.csv.gz 与 coverage.json
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs'
import { gunzipSync, gzipSync } from 'node:zlib'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const { readXlsxRows } = await import(join(ROOT, 'scripts/ths-etf-lib.mjs'))
const RAW = join(ROOT, 'data-raw/etf-flow-signal-cn/raw')
const OUT = join(ROOT, 'data-raw/etf-flow-signal-cn/derived')
mkdirSync(OUT, { recursive: true })

const rows = [] // [date, code, ex, name, shares]
const sseDays = []
for (const f of readdirSync(join(RAW, 'sse')).filter(f => f.endsWith('.json.gz')).sort()) {
  const d = f.slice(0, 10)
  const j = JSON.parse(gunzipSync(readFileSync(join(RAW, 'sse', f))).toString('utf8'))
  let n = 0
  for (const r of j.result ?? []) {
    if (r.STAT_DATE !== d) throw new Error(`SSE date mismatch ${f} ${r.STAT_DATE}`)
    const v = Number(String(r.TOT_VOL).replace(/,/g, ''))
    if (!/^\d{6}$/.test(r.SEC_CODE) || !Number.isFinite(v)) continue
    rows.push([d, r.SEC_CODE, 'SH', String(r.SEC_NAME).trim().replace(/,/g, ' '), Math.round(v * 1e4)]); n += 1
  }
  sseDays.push([d, n])
}
const szseDays = new Map()
for (const f of readdirSync(join(RAW, 'szse')).filter(f => f.endsWith('.xlsx')).sort()) {
  const t = readXlsxRows(readFileSync(join(RAW, 'szse', f)))
  if (t[0]?.join('|') !== '日期|基金代码|基金简称|基金规模(份)') throw new Error('SZSE header ' + f)
  for (const r of t.slice(1)) {
    const v = Number(String(r[3]).replace(/,/g, ''))
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r[0]) || !/^\d{6}$/.test(r[1]) || !Number.isFinite(v)) continue
    if (r[0].slice(0, 7) !== f.slice(0, 7)) throw new Error(`SZSE month mismatch ${f} ${r[0]}`)
    rows.push([r[0], r[1], 'SZ', String(r[2]).trim().replace(/,/g, ' '), Math.round(v)])
    szseDays.set(r[0], (szseDays.get(r[0]) ?? 0) + 1)
  }
}
rows.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]))
// 重复键检查
const seen = new Set(); let dup = 0
for (const r of rows) { const k = r[0] + r[1]; if (seen.has(k)) dup += 1; seen.add(k) }
const csv = 'date,code,ex,name,shares\n' + rows.map(r => r.join(',')).join('\n') + '\n'
writeFileSync(join(OUT, 'shares.csv.gz'), gzipSync(Buffer.from(csv)))
const cov = {
  rows: rows.length, duplicates: dup,
  sse: { days: sseDays.length, first: sseDays[0], last: sseDays.at(-1) },
  szse: { days: szseDays.size, first: [...szseDays.keys()].sort()[0], last: [...szseDays.keys()].sort().at(-1) },
  sseDays: Object.fromEntries(sseDays), szseDays: Object.fromEntries([...szseDays].sort()),
}
writeFileSync(join(OUT, 'coverage.json'), JSON.stringify(cov, null, 1))
console.log('rows', rows.length, 'dup', dup, 'sse', cov.sse.days, cov.sse.first, cov.sse.last, 'szse', cov.szse.days, cov.szse.first, cov.szse.last)
