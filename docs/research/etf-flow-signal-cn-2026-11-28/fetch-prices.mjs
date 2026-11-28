// L-059 调研：股票类 ETF（宽基 + 行业主题）场内不复权日收盘价，用于把份额变化换算成金额（净申购 ≈ Δ份额 × 收盘价）
// 与规模（份额 × 收盘价）。来源：东方财富 push2his 日 K（fqt=0 不复权）。串行、限速、可续跑。
// 不复权价格只用于金额换算与份额折算检测，不用于任何收益计算。
// 用法：node fetch-prices.mjs   （读取 derived/shares.csv.gz 的代码清单）
import { readFileSync, writeFileSync, existsSync, mkdirSync, appendFileSync } from 'node:fs'
import { gunzipSync, gzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const { classify } = await import(join(ROOT, 'scripts/ths-etf-lib.mjs'))
const RAW = join(ROOT, 'data-raw/etf-flow-signal-cn/raw/em-kline')
mkdirSync(RAW, { recursive: true })
const sleep = ms => new Promise(r => setTimeout(r, ms))
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15'

const csv = gunzipSync(readFileSync(join(ROOT, 'data-raw/etf-flow-signal-cn/derived/shares.csv.gz'))).toString('utf8').trim().split('\n').slice(1)
const latest = new Map()
for (const line of csv) { const [d, code, ex, name] = line.split(','); latest.set(code, { ex, name, d }) }
let fuller = {}
try { fuller = JSON.parse(readFileSync(join(ROOT, 'data-raw/kpl-plates/etf-index.json'), 'utf8')).etfs } catch {}
const universe = [...latest].map(([code, v]) => ({ code, ex: v.ex, name: fuller[code]?.name ?? v.name, cat: classify(fuller[code]?.name ?? v.name) }))
  .filter(u => u.cat === '宽基' || u.cat === '行业主题')
writeFileSync(join(ROOT, 'data-raw/etf-flow-signal-cn/derived/universe.json'), JSON.stringify(universe, null, 1))
console.log('equity ETF universe', universe.length)

const man = join(RAW, '..', 'manifest-em-kline.csv')
if (!existsSync(man)) writeFileSync(man, 'file,url,fetched_utc,http,rows,first,last,sha256_gz\n')
for (const u of universe) {
  const f = join(RAW, `${u.code}.json.gz`)
  if (existsSync(f)) continue
  const url = 'https://push2his.eastmoney.com/api/qt/stock/kline/get?' + new URLSearchParams({ secid: `${u.ex === 'SH' ? 1 : 0}.${u.code}`, klt: '101', fqt: '0', beg: '20040101', end: '20261231', lmt: '10000', fields1: 'f1,f2,f3', fields2: 'f51,f53' })
  let buf = null, status = 0
  for (let i = 1; i <= 3 && !buf; i += 1) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, Referer: 'https://quote.eastmoney.com/' }, signal: AbortSignal.timeout(30000) })
      status = res.status; if (!res.ok) throw new Error('HTTP ' + res.status)
      buf = Buffer.from(await res.arrayBuffer()); JSON.parse(buf.toString('utf8'))
    } catch (e) { buf = null; console.error('retry', i, u.code, e.message); await sleep(4000 * i) }
  }
  if (!buf) { appendFileSync(man, `em-kline/${u.code}.json.gz,${url},${new Date().toISOString()},${status},FAIL,,,\n`); continue }
  const kl = JSON.parse(buf.toString('utf8'))?.data?.klines ?? []
  const gz = gzipSync(buf); writeFileSync(f, gz)
  appendFileSync(man, `em-kline/${u.code}.json.gz,${url},${new Date().toISOString()},${status},${kl.length},${kl[0]?.slice(0, 10) ?? ''},${kl.at(-1)?.slice(0, 10) ?? ''},${createHash('sha256').update(gz).digest('hex')}\n`)
  await sleep(1300)
}
console.log('done')
