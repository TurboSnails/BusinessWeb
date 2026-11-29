// L-063 取数：84 只 ETF 的东财前复权日线（fqt=1，2010-01-01 起，到 2026-11-27）→ inputs-bars.json.gz（每只 [日期, 开盘, 收盘]）。
// 名单 = 影子运行冻结名单 universe.json（76 只）∪ Train 三份分组名单 ∪ 三只择时基准（510300、510880、159915）。
// 请求只带普通浏览器 User-Agent 与站内 Referer，间隔约 0.7 秒。2026-11-29 实际取数 84 只全部成功。
// 用法：node docs/research/etf-timing-periods-2026-11-29/fetch.mjs（会覆盖 inputs-bars.json.gz；重取后行情可能因复权而变，校验值随之变化）
import fs from 'node:fs'
import zlib from 'node:zlib'
import { EM_KLINE_HOSTS, eastmoneyUrl, parseEastmoney } from '../../../scripts/research/etf-strategy-oos/sources.mjs'
const here = new URL('.', import.meta.url).pathname, root = here + '../../../'
const END = '2026-11-27'
const codes = new Set(['510300', '510880', '159915'])
for (const f of ['etfHs300Timing', 'etfMacdGood', 'etfWatchPool']) for (const it of JSON.parse(fs.readFileSync(root + `train/src/data/${f}.json`, 'utf8')).items) codes.add(it.code)
for (const it of JSON.parse(fs.readFileSync(root + 'scripts/research/etf-strategy-oos/universe.json', 'utf8')).items) codes.add(it.code)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const out = {}, fail = []
for (const code of [...codes].sort()) {
  let done = false
  for (const host of EM_KLINE_HOSTS) {
    try {
      const res = await fetch(eastmoneyUrl(code, END, host), { headers: { 'user-agent': 'Mozilla/5.0', referer: 'https://quote.eastmoney.com/' }, signal: AbortSignal.timeout(15000) })
      const bars = parseEastmoney(await res.json(), code)
      if (bars.length < 50) throw new Error('too short')
      out[code] = bars.filter((b) => b.date <= END).map((b) => [b.date, b.open, b.close]); done = true; break
    } catch { await sleep(800) }
  }
  if (!done) fail.push(code)
  await sleep(700)
}
if (fail.length) { console.error('失败：' + fail.join(',')); process.exit(1) }
fs.writeFileSync(here + 'inputs-bars.json.gz', zlib.gzipSync(JSON.stringify(out), { level: 9 }))
console.log(`已写入 ${Object.keys(out).length} 只`)
