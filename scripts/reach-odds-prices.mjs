// Run from the repository root. Daily histories stay in a new temporary directory.
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { fetchJson, sleep } from './lib/http.mjs'
import { datasetPayload, isCalendarDate } from './lib/dataset-envelope.mjs'

export const seed = 20261226
const read = file => datasetPayload(JSON.parse(readFileSync(file, 'utf8')))
export const benchmarks = { us: 'SPY', cn: '000001.SS', hk: '^HSI' }
const ticker = (market, code) => {
  if (market === 'hk') return Number(code).toString().padStart(4, '0') + '.HK'
  if (market === 'cn') return code + (code.startsWith('6') ? '.SS' : '.SZ')
  return code.replaceAll('.', '-')
}

function sample(symbols) {
  let state = seed
  const list = [...new Set(symbols)].sort()
  for (let i = list.length - 1; i > 0; i--) {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0
    const j = Math.floor((state / 2 ** 32) * (i + 1))
    ;[list[i], list[j]] = [list[j], list[i]]
  }
  return list.slice(0, 90)
}

export function universe() {
  const index = read('public/data/company-index.json').items
  const sp = new Set(read('public/data/sp500-members.json').symbols.map(c => ticker('us', c)))
  const { csi300, csi500 } = read('src/data/csi-members.json')
  const csi = new Set([...csi300.rows, ...csi500.rows].map(([code]) => code))
  return Object.fromEntries(Object.keys(benchmarks).map(market => {
    const pool = index.filter(({ m, c }) => {
      if (market === 'us') return ['us', 'ndx', 'adr'].includes(m) && sp.has(ticker('us', c))
      return m === market && (m !== 'cn' || csi.has(c))
    }).map(({ c }) => ticker(market, c))
    return [market, { eligible: new Set(pool).size, symbols: sample(pool) }]
  }))
}

async function download(cutoff) {
  const end = Date.parse(cutoff + 'T00:00:00Z') / 1000 + 86400
  if (!isCalendarDate(cutoff)) throw Error('Use YYYY-MM-DD')
  const dir = mkdtempSync(join(tmpdir(), 'reach-odds-'))
  console.log(dir)
  const markets = universe()
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ cutoff, seed, markets }))
  for (const [market, { symbols }] of Object.entries(markets)) {
    for (const symbol of [benchmarks[market], ...symbols]) {
      await sleep(1100)
      const url = 'https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(symbol) + '?interval=1d&period1=1104537600&period2=' + end
      try {
        const body = await fetchJson(url, { userAgent: 'Mozilla/5.0', retries: 2, retryDelayMs: n => 4000 * (n + 1) })
        const result = body.chart?.result?.[0]
        if (result?.meta?.symbol !== symbol || !result.timestamp?.length) throw Error('missing daily history')
        writeFileSync(join(dir, symbol + '.json'), JSON.stringify(result))
      } catch (error) {
        console.error(symbol, error.message)
        if (symbol === benchmarks[market] || error.status === 429) throw error
      }
    }
    console.log(market + ' finished')
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await download(process.argv[2] ?? new Date().toISOString().slice(0, 10))
}
