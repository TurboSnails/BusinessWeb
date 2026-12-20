import '../fred-user-agent.mjs'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseMultpl } from '../../us-market-data.mjs'
import { monthEnd } from '../macro-posture/panel.mjs'
import { makeCandidateSeries } from './series.mjs'

const FRED = 'https://fred.stlouisfed.org/graph/fredgraph.csv?id='
const MULTPL = 'https://www.multpl.com/'
const TIMEOUT_MS = 30_000
const CACHE_ROOT = join(tmpdir(), 'macro-posture-research-cache')

function cacheDay(now = new Date()) {
  return now.toISOString().slice(0, 10)
}

function cacheDir(now = new Date()) {
  return join(CACHE_ROOT, cacheDay(now))
}

export function researchCacheDir(now = new Date()) {
  return cacheDir(now)
}

async function cached(key, loader, { noCache = false, now = new Date() } = {}) {
  const directory = cacheDir(now)
  await mkdir(directory, { recursive: true })
  const file = join(directory, createHash('sha1').update(key).digest('hex') + '.txt')
  if (!noCache) {
    try {
      return await readFile(file, 'utf8')
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
  }
  const body = await loader()
  await writeFile(file, body)
  return body
}

function parseFred(csv, id) {
  const [header, ...body] = csv.trim().split(/\r?\n/)
  if (!['observation_date', 'DATE'].some(name => header === `${name},${id}`)) {
    throw new Error(`FRED ${id} 表头不匹配：${header}`)
  }
  return body.flatMap(line => {
    const [day, raw] = line.split(',')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !raw?.trim() || !Number.isFinite(Number(raw))) return []
    return [[day, Number(raw)]]
  })
}

/** multpl 千分位逗号先清掉，再 parseMultpl */
export function parseMultplMonthly(html, completeThrough) {
  const ungrouped = html.replace(/(\d),(?=\d{3}\b)/g, '$1')
  return parseMultpl(ungrouped).history.filter(([date]) => !completeThrough || monthEnd(date) <= completeThrough)
}

async function fetchText(fetcher, url) {
  const response = await fetcher(url, { signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!response.ok) throw new Error(`HTTP ${response.status} ${url}`)
  return response.text()
}

export async function fetchFredSeries(id, fetcher = fetch, { noCache = false, now = new Date() } = {}) {
  const csv = await cached(`fred:${id}`, () => fetchText(fetcher, FRED + id), { noCache, now })
  return makeCandidateSeries(id, parseFred(csv, id))
}

// 市场雷达每次运行都会把同一张 Multpl 盈利月表（同样按 parseMultplMonthly 解析）缓存到这里。
const RADAR_EPS_CACHE = fileURLToPath(new URL('../../../data-raw/market-radar/eps.json', import.meta.url))

export async function fetchEps(fetcher = fetch, completeThrough, { noCache = false, now = new Date(), cacheFile = RADAR_EPS_CACHE } = {}) {
  try {
    const html = await cached('multpl:eps', () => fetchText(fetcher, MULTPL + 's-p-500-earnings/table/by-month'), {
      noCache,
      now,
    })
    return makeCandidateSeries('EPS', parseMultplMonthly(html, completeThrough))
  } catch (error) {
    let rows = []
    try { rows = JSON.parse(readFileSync(cacheFile, 'utf8')) } catch { /* 没有缓存时抛出原错误 */ }
    rows = rows.filter(([date, value]) => (!completeThrough || monthEnd(date) <= completeThrough) && value > 0)
    if (!rows.length) throw error
    console.warn(`Multpl 盈利改用市场雷达缓存（至 ${rows.at(-1)[0]}）：${error.message}`)
    return makeCandidateSeries('EPS', rows)
  }
}

export function loadCapeFromLocal(usMarketData) {
  const rows = usMarketData?.series?.shillerCape?.history
  if (!Array.isArray(rows) || !rows.length) throw new Error('本地 us-market-data 缺少 shillerCape')
  const from1900 = rows.filter(([day, value]) => day >= '1900-01-01' && Number.isFinite(value))
  return makeCandidateSeries('CAPE', from1900)
}

export async function fetchCandidateExtras(fetcher = fetch, {
  completeThrough,
  usMarketData,
  noCache = false,
  now = new Date(),
} = {}) {
  const opts = { noCache, now }
  const [DGS2, PERMIT, AWHMAN, DRTSCILM, EPS, T10YIE] = await Promise.all([
    fetchFredSeries('DGS2', fetcher, opts),
    fetchFredSeries('PERMIT', fetcher, opts),
    fetchFredSeries('AWHMAN', fetcher, opts),
    fetchFredSeries('DRTSCILM', fetcher, opts),
    fetchEps(fetcher, completeThrough, opts),
    fetchFredSeries('T10YIE', fetcher, opts),
  ])
  return {
    DGS2, PERMIT, AWHMAN, DRTSCILM, EPS, T10YIE,
    CAPE: loadCapeFromLocal(usMarketData),
  }
}

export { CACHE_ROOT as CACHE_DIR, parseFred }
