// L-059 调研：交易所 ETF 日度份额原始数据（只取数，不算收益）。
// 上交所 commonQuery ETF 规模（按日，TOT_VOL 万份）；深交所基金规模 xlsx（按月区间，份）。
// 串行、限速、可续跑；原始响应 gzip 存 data-raw/etf-flow-signal-cn/raw/{sse,szse}/，清单写 manifest-*.csv。
// 用法：node fetch-shares.mjs sse 2012-01-04 2026-11-27 | node fetch-shares.mjs szse 2016-01 2026-11
import { existsSync, writeFileSync, appendFileSync, readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const RAW = join(ROOT, 'data-raw/etf-flow-signal-cn/raw')
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const sha = b => createHash('sha256').update(b).digest('hex')

const sseUrl = d => 'https://query.sse.com.cn/commonQuery.do?isPagination=true&pageHelp.pageSize=10000&pageHelp.pageNo=1'
  + `&pageHelp.beginPage=1&pageHelp.cacheSize=1&pageHelp.endPage=1&sqlId=COMMON_SSE_ZQPZ_ETFZL_XXPL_ETFGM_SEARCH_L&STAT_DATE=${d}`
const szseUrl = (a, b) => 'https://www.szse.cn/api/report/ShowReport?' + new URLSearchParams({ SHOWTYPE: 'xlsx', CATALOGID: 'scsj_fund_jjgm', TABKEY: 'tab1', txtStart: a, txtEnd: b, jjlb: 'ETF', random: '0.5' })

async function get(url, referer, binary) {
  for (let i = 1; i <= 4; i += 1) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, Referer: referer }, signal: AbortSignal.timeout(60000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const buf = Buffer.from(await res.arrayBuffer())
      if (!binary) JSON.parse(buf.toString('utf8'))
      return { buf, status: res.status }
    } catch (e) {
      console.error(new Date().toISOString(), 'retry', i, url.slice(0, 120), e.message)
      await sleep(5000 * i)
    }
  }
  throw new Error('failed ' + url)
}

function weekdays(a, b) {
  const out = []
  for (let t = Date.parse(a + 'T00:00:00Z'); t <= Date.parse(b + 'T00:00:00Z'); t += 86400000) {
    const d = new Date(t); if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) out.push(d.toISOString().slice(0, 10))
  }
  return out
}

const [mode, a, b] = process.argv.slice(2)
if (mode === 'sse') {
  const man = join(RAW, 'manifest-sse.csv')
  if (!existsSync(man)) writeFileSync(man, 'file,url,fetched_utc,http,rows,sha256_gz\n')
  for (const d of weekdays(a, b)) {
    const f = join(RAW, 'sse', `${d}.json.gz`)
    if (existsSync(f) || existsSync(f + '.empty')) continue
    const url = sseUrl(d)
    const { buf, status } = await get(url, 'https://www.sse.com.cn/', false)
    const rows = (JSON.parse(buf.toString('utf8')).result ?? []).length
    if (!rows) { writeFileSync(f + '.empty', ''); appendFileSync(man, `sse/${d}.json.gz.empty,${url},${new Date().toISOString()},${status},0,\n`) }
    else { const gz = gzipSync(buf); writeFileSync(f, gz); appendFileSync(man, `sse/${d}.json.gz,${url},${new Date().toISOString()},${status},${rows},${sha(gz)}\n`) }
    await sleep(1200)
  }
} else if (mode === 'szse') {
  const man = join(RAW, 'manifest-szse.csv')
  if (!existsSync(man)) writeFileSync(man, 'file,url,fetched_utc,http,bytes,sha256\n')
  let [y, m] = a.split('-').map(Number); const [y2, m2] = b.split('-').map(Number)
  while (y < y2 || (y === y2 && m <= m2)) {
    const ym = `${y}-${String(m).padStart(2, '0')}`
    const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
    const f = join(RAW, 'szse', `${ym}.xlsx`)
    if (!existsSync(f)) {
      const url = szseUrl(`${ym}-01`, last)
      const { buf, status } = await get(url, 'https://www.szse.cn/market/fund/volume/etf/index.html', true)
      writeFileSync(f, buf); appendFileSync(man, `szse/${ym}.xlsx,${url},${new Date().toISOString()},${status},${buf.length},${sha(buf)}\n`)
      await sleep(2500)
    }
    m += 1; if (m > 12) { m = 1; y += 1 }
  }
}
console.log('done', mode, a, b)
