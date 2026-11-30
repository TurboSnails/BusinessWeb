import { execFile } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { promisify } from 'node:util'
import { gunzipSync, gzipSync } from 'node:zlib'
import { EM_KLINE_HOSTS, eastmoneyUrl, parseEastmoney, proportionalFromPair } from '../../../scripts/research/etf-strategy-oos/sources.mjs'

// 场内基金口径（2026-11-30 起，L-095 修复，见 docs/research/etf-adjust-audit-2026-11-30/FIX-NOTES.md）：
// 东财后复权（fqt=2）是加法复权、前复权（fqt=1）是减法复权，都不按分红比例；改为取不复权（fqt=0）+ 前复权（fqt=1），
// 用 proportionalFromPair 合成按分红比例复权（最后一天 = 不复权价）。指数分支不变。
// --from-l095-snapshot：两份东财日线改读 L-095 冻结快照（同一来源、同一截止日 2026-11-27，etf-adjust-audit-2026-11-30/inputs-raw.json.gz），
// 指数沿用现有 inputs.json.gz 里的序列，不发网络请求；用于本次重算可复现。
const FROM_L095 = process.argv.includes('--from-l095-snapshot')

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
async function eastmoney(code, fqt) {
  for (const host of EM_KLINE_HOSTS) {
    try {
      const url = eastmoneyUrl(code, end, host, fqt).replace('beg=20100101', 'beg=20000101')
      const bars = parseEastmoney(await request(url), code)
      // 前复权（减法）早年可能为负（510880 最低 −0.1 元左右），只作合成输入，不做价格校验
      return fqt === 1 ? bars : verify(bars, code)
    } catch { /* 尝试同源备用域名 */ }
  }
  throw new Error(`${code} 日线无法取得`)
}
const l095 = FROM_L095 ? JSON.parse(gunzipSync(await readFile(new URL('../etf-adjust-audit-2026-11-30/inputs-raw.json.gz', import.meta.url)))).kline : null
const previous = FROM_L095 ? JSON.parse(gunzipSync(await readFile(new URL('./inputs.json.gz', import.meta.url)))) : null
function fromL095(code, fqt) {
  const rows = l095[`${code}_fqt${fqt}`]
  if (!rows) throw new Error(`${code} 不在 L-095 快照里`)
  const bars = rows.map(([date, open, close, high, low]) => ({ date, open, close, high, low }))
  return fqt === 1 ? bars : verify(bars, code)
}
/** 场内基金：不复权 + 前复权 → 按分红比例复权 */
async function etfProportional(code) {
  const [raw, qfq] = FROM_L095 ? [fromL095(code, 0), fromL095(code, 1)] : [await eastmoney(code, 0), await eastmoney(code, 1)]
  const bars = proportionalFromPair(raw, qfq)
  if (bars.length !== raw.length || bars.at(-1).date !== raw.at(-1).date) throw new Error(`${code} 不复权与前复权日期对不上`)
  return verify(bars, code)
}
function previousIndex(code) {
  const e = previous.entries.find(x => x.code === code)
  if (!e) throw new Error(`${code} 不在现有 inputs.json.gz 里`)
  return e.bars.map(([date, open, high, low, close]) => ({ date, open, high, low, close }))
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
    // 缓存文件名带口径（-tr），旧的后复权缓存不会被误用
    const file = new URL(`${spec.code}-${end}${spec.kind === 'etf' ? '-tr' : ''}.json`, cache)
    try {
      let bars
      try {
        if (FROM_L095) throw new Error('不读缓存')
        bars = verify(await readJson(file), spec.code)
      } catch {
        bars = spec.kind === 'etf' ? await etfProportional(spec.code)
          : FROM_L095 ? previousIndex(spec.code)
            : spec.code === '399006' ? await eastmoney(spec.code, 0) : await csi(spec.code)
        if (!FROM_L095) await writeFile(file, JSON.stringify(bars))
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
