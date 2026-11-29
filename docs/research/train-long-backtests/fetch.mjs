import { execFile } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { promisify } from 'node:util'
import { gzipSync } from 'node:zlib'
import { EM_KLINE_HOSTS, eastmoneyUrl, parseEastmoney } from '../../../scripts/research/etf-strategy-oos/sources.mjs'

const exec = promisify(execFile)
const end = '2026-11-27'
const trainData = (name) => readJson(new URL(`../../../train/src/data/${name}.json`, import.meta.url))
const readJson = async (url) => JSON.parse(await readFile(url, 'utf8'))
const [broad, industry, assets, hs, cyb, watch, universe] = await Promise.all([
  ...['broadEtf', 'industryEtf', 'strategyAssetEtf', 'etfHs300Timing', 'etfMacdGood', 'etfWatchPool'].map(trainData),
  readJson(new URL('../../../scripts/research/etf-strategy-oos/universe.json', import.meta.url)),
])
const catalog = [...broad, ...industry.flatMap(g => g.items),
  ...assets.filter(g => ['strategy-etf', 'commodity-etf'].includes(g.id)).flatMap(g => g.items),
  ...universe.items, ...watch.items, ...hs.items, ...cyb.items]
const etfs = new Map(catalog.filter(x => /^(5\d{5}|1[5-8]\d{4})$/.test(x.code)).map(x => [x.code, x.name]))
for (const [code, name] of [['510880', '华泰柏瑞红利ETF'], ['159915', '易方达创业板ETF'], ['510300', '华泰柏瑞沪深300ETF']]) {
  if (!etfs.has(code)) etfs.set(code, name)
}
const indices = {
  '000300': '沪深300', '000905': '中证500', '000852': '中证1000', '000016': '上证50',
  '000922': '中证红利', '000986': '能源', '000987': '材料', '000988': '工业', '000989': '可选消费',
  '000990': '主要消费', '000991': '医药', '000992': '金融地产', '000993': '信息', '000994': '通信', '000995': '公用',
  '000015': '上证红利', '399006': '创业板指',
}
const cache = new URL('./.fetch-cache/', import.meta.url)
await mkdir(cache, { recursive: true })
async function request(url) {
  const { stdout } = await exec('curl', ['-fsSL', '--max-time', '20', '-A', 'Mozilla/5.0', '-e', new URL(url).origin + '/', url], { maxBuffer: 12_000_000 })
  return JSON.parse(stdout)
}
const isValid = b => [b.open, b.high, b.low, b.close].every(x => Number.isFinite(x) && x > 0)
  && b.high >= Math.max(b.open, b.close) && b.low <= Math.min(b.open, b.close)
function verify(bars, code) {
  if (!bars.length || bars.at(-1).date > end || bars.some((b, i) => !isValid(b) || (i && bars[i - 1].date >= b.date))) {
    throw new Error(`${code} 日线异常`)
  }
  return bars
}
async function eastmoney(code, index = false) {
  for (const host of EM_KLINE_HOSTS) {
    try {
      const url = eastmoneyUrl(code, end, host).replace('beg=20100101', 'beg=20000101').replace('fqt=1', index ? 'fqt=0' : 'fqt=2')
      return verify(parseEastmoney(await request(url), code), code)
    } catch { /* 尝试同源备用域名 */ }
  }
  throw new Error(`${code} 日线无法取得`)
}
async function csi(code) {
  const url = `https://www.csindex.com.cn/csindex-home/perf/index-perf?indexCode=${code}&startDate=20040101&endDate=${end.replaceAll('-', '')}`
  const response = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0', referer: 'https://www.csindex.com.cn/' }, signal: AbortSignal.timeout(60000) })
  if (!response.ok) throw new Error(`${code} 指数请求失败：HTTP ${response.status}`)
  const raw = await response.json()
  if (raw.code !== '200' || !Array.isArray(raw.data) || raw.data.some(r => r.indexCode !== code)) throw new Error(`${code} 指数序列身份不匹配`)
  const bars = raw.data.filter(r => Number(r.tradingVol) > 0).map(r => ({
    date: r.tradeDate.replace(/^(....)(..)(..)$/, '$1-$2-$3'),
    open: Number(r.open), high: Number(r.high), low: Number(r.low), close: Number(r.close),
  })).filter(isValid)
  return verify(bars, code)
}
const specs = [
  ...Object.entries(indices).map(([code, name]) => ({ code, name, kind: 'index' })),
  ...[...etfs].map(([code, name]) => ({ code, name, kind: 'etf' })),
].sort((a, b) => a.code.localeCompare(b.code))
const missing = []
const entries = new Array(specs.length)
let cursor = 0
await Promise.all(Array.from({ length: 5 }, async () => {
  while (cursor < specs.length) {
    const i = cursor++
    const spec = specs[i]
    const file = new URL(`${spec.code}-${end}.json`, cache)
    try {
      let bars
      try { bars = verify(await readJson(file), spec.code) } catch {
        bars = spec.kind === 'etf' ? await eastmoney(spec.code)
          : spec.code === '399006' ? await eastmoney(spec.code, true) : await csi(spec.code)
        await writeFile(file, JSON.stringify(bars))
      }
      if (spec.kind === 'index') bars = bars.filter(b => b.date > '2004-01-01')
      entries[i] = { ...spec, bars: bars.map(b => [b.date, b.open, b.high, b.low, b.close]) }
      console.log(spec.code, bars.length, bars[0].date, bars.at(-1).date)
    } catch (error) {
      missing.push({ ...spec, reason: error.message })
      console.error(spec.code, error.message)
    }
  }
}))
const data = { end, requested: specs.length, missing: missing.sort((a, b) => a.code.localeCompare(b.code)), entries: entries.filter(Boolean) }
const required = ['000300', '000015', '399006', '510880', '159915']
if (required.some(code => !data.entries.some(x => x.code === code && x.bars.at(-1)[0] === end))) throw new Error('择时基准未全部覆盖截止日')
await writeFile(new URL('./inputs.json.gz', import.meta.url), gzipSync(JSON.stringify(data), { level: 9 }))
console.log(`已写入 ${data.entries.length}/${data.requested} 条序列`)
