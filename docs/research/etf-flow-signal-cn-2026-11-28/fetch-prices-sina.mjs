// L-059 调研：东财日 K 为空（多为已退市 ETF）的代码，改用新浪日 K（不复权收盘价）补。串行限速、可续跑。
// 只用于金额换算与折算检测，不用于收益计算。
import { readFileSync, writeFileSync, existsSync, mkdirSync, appendFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const RAW = join(ROOT, 'data-raw/etf-flow-signal-cn/raw')
mkdirSync(join(RAW, 'sina-kline'), { recursive: true })
const sleep = ms => new Promise(r => setTimeout(r, ms))
const universe = JSON.parse(readFileSync(join(ROOT, 'data-raw/etf-flow-signal-cn/derived/universe.json'), 'utf8'))
const ex = Object.fromEntries(universe.map(u => [u.code, u.ex]))
const empty = readFileSync(join(RAW, 'manifest-em-kline.csv'), 'utf8').trim().split('\n').slice(1)
  .map(l => l.split(',')).filter(f => f[4] === '0' || f[4] === 'FAIL').map(f => f[0].slice(9, 15))
const man = join(RAW, 'manifest-sina-kline.csv')
if (!existsSync(man)) writeFileSync(man, 'file,url,fetched_utc,http,rows,first,last,sha256_gz\n')
for (const code of [...new Set(empty)]) {
  const f = join(RAW, 'sina-kline', `${code}.json.gz`)
  if (existsSync(f) || !ex[code]) continue
  const url = `https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol=${ex[code] === 'SH' ? 'sh' : 'sz'}${code}&scale=240&ma=no&datalen=6000`
  let buf = null, status = 0
  for (let i = 1; i <= 3 && !buf; i += 1) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(30000) })
      status = res.status; if (!res.ok) throw new Error('HTTP ' + res.status)
      buf = Buffer.from(await res.arrayBuffer()); const j = JSON.parse(buf.toString('utf8') || 'null'); if (j !== null && !Array.isArray(j)) throw new Error('shape')
    } catch (e) { buf = null; console.error('retry', i, code, e.message); await sleep(4000 * i) }
  }
  if (!buf) { appendFileSync(man, `sina-kline/${code}.json.gz,${url},${new Date().toISOString()},${status},FAIL,,,\n`); continue }
  const kl = JSON.parse(buf.toString('utf8') || 'null') ?? []
  const gz = gzipSync(buf); writeFileSync(f, gz)
  appendFileSync(man, `sina-kline/${code}.json.gz,${url},${new Date().toISOString()},${status},${kl.length},${kl[0]?.day ?? ''},${kl.at(-1)?.day ?? ''},${createHash('sha256').update(gz).digest('hex')}\n`)
  await sleep(1500)
}
console.log('done')
