import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { writeDatasetFile } from './lib/dataset-specs.mjs'
import { DECEASED, MASTERS_13F } from './lib/masters-13f-config.mjs'
import { aggregate, diffPositions, parseInfoTable, quartersHeld, readXmlField } from './lib/masters-13f.mjs'
import { filingDeadline, nextPeriodEnd } from './lib/thirteenf-calendar.mjs'

const SUBMISSIONS = 'https://data.sec.gov/submissions/'
const ARCHIVES = 'https://www.sec.gov/Archives/edgar/data/'
const OPENFIGI = 'https://api.openfigi.com/v3/mapping'
const USER_AGENT = 'BusinessWeb-research admin@example.org'
const HISTORY_QUARTERS = 20
const UNMAPPED = { ticker: null, exchCode: null, securityType: null }

function previousPeriodEnd(period, quarters = 1) {
  const date = new Date(period)
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1 - quarters * 3, 0)).toISOString().slice(0, 10)
}

function addFilings(periods, page, today) {
  if (!Array.isArray(page?.form)) throw new Error('EDGAR 申报名单无效')
  for (const [index, form] of page.form.entries()) {
    if (form !== '13F-HR' && form !== '13F-HR/A') continue
    const period = page.reportDate[index]
    const filedAt = page.filingDate[index]
    const accession = page.accessionNumber[index]
    // Legacy EDGAR entries can be dated to the last trading day rather than calendar quarter end.
    if (!/^\d{4}-(?:03-31|06-30|09-30|12-31)$/.test(period)) continue
    if (!/^\d{4}-\d{2}-\d{2}$/.test(filedAt) || !/^\d{10}-\d{2}-\d{6}$/.test(accession)) {
      throw new Error('EDGAR 申报日期或编号无效')
    }
    if (filedAt > today) continue
    if (!periods.has(period)) periods.set(period, [])
    periods.get(period).push({ form, filedAt, accession, primaryDocument: page.primaryDocument?.[index] || 'primary_doc.xml' })
  }
}

const filingBase = (cik, accession) => `${ARCHIVES}${cik}/${accession.replaceAll('-', '')}/`

async function selectFiling(filings, cik, fetchText) {
  const latestFirst = filings.toSorted((a, b) => b.filedAt.localeCompare(a.filedAt) || b.accession.localeCompare(a.accession))
  for (const filing of latestFirst) {
    if (filing.form === '13F-HR') return filing
    const primary = await fetchText(filingBase(cik, filing.accession) + filing.primaryDocument)
    if (readXmlField(primary, 'amendmentType') === 'RESTATEMENT') return filing
  }
  return null
}

async function informationFiles(base, filing, fetchJson, fetchText) {
  let names
  try {
    const { directory } = await fetchJson(base + 'index.json')
    names = directory.item.map(item => item.name)
  } catch {
    // Some EDGAR directory JSON endpoints time out while the filing index is available.
    const html = await fetchText(`${base}${filing.accession}-index.html`)
    names = Array.from(html.matchAll(/href="[^"]+\/([^/"<>]+\.xml)"/gi), ([, name]) => name)
  }
  return [...new Set(names)].filter(name => /\.xml$/i.test(name) && name !== filing.primaryDocument && !/^primary_doc\.xml$/i.test(name))
}

async function loadPositions(cik, filing, period, fetchJson, fetchText) {
  const base = filingBase(cik, filing.accession)
  const files = await informationFiles(base, filing, fetchJson, fetchText)
  for (const name of files) {
    const xml = await fetchText(base + name)
    if (/<(?:[\w.-]+:)?informationTable(?:\s|>)/i.test(xml)) return aggregate(parseInfoTable(xml), period)
  }
  throw new Error(`EDGAR 未找到 ${period} 的 13F 信息表`)
}

const blankEntry = master => ({
  ...master, status: 'no-filing', period: null, filedAt: null, accession: null, edgarUrl: null,
  nextPeriod: null, nextDeadline: null, totalValue: null, holdings: [], exits: [],
})

async function loadMaster(master, today, fetchJson, fetchText) {
  const periods = new Map()
  const { filings } = await fetchJson(`${SUBMISSIONS}CIK${master.cik.padStart(10, '0')}.json`)
  addFilings(periods, filings.recent, today)
  for (const { name, filingTo } of filings.files ?? []) {
    const newest = [...periods.keys()].sort().at(-1)
    if (newest && filingTo < previousPeriodEnd(newest, HISTORY_QUARTERS - 1)) continue
    addFilings(periods, await fetchJson(SUBMISSIONS + name), today)
  }
  const history = []
  let current
  for (const period of [...periods.keys()].sort().reverse()) {
    if (current && period < previousPeriodEnd(current.period, HISTORY_QUARTERS - 1)) break
    const filing = await selectFiling(periods.get(period), master.cik, fetchText)
    if (!filing) continue
    const positions = await loadPositions(master.cik, filing, period, fetchJson, fetchText)
    if (!current) current = { ...filing, period }
    history.push({ period, positions })
  }
  if (!current) return null

  const { period, filedAt, accession } = current
  const nextPeriod = nextPeriodEnd(period)
  const { positions } = history[0]
  const prior = history[1]
  const { actions, exits } = diffPositions(prior?.period === previousPeriodEnd(period) ? prior.positions : null, positions)
  const byPeriod = new Map(history.map(item => [item.period, item.positions]))
  const quarterPositions = Array.from({ length: HISTORY_QUARTERS }, (_, index) => byPeriod.get(previousPeriodEnd(period, index)) ?? [])
  const holdings = positions
    .toSorted((a, b) => b.value - a.value || a.key.localeCompare(b.key))
    .map(({ key, cusip, issuer, value, weight, shares, options }) => ({
      key, cusip, issuer, value, weight, shares, options,
      action: actions[key].kind, sharesChangePct: actions[key].sharesChangePct,
      quartersHeld: quartersHeld(quarterPositions, key),
    }))
  return {
    ...master, status: 'ok', period, filedAt, accession,
    edgarUrl: `${filingBase(master.cik, accession)}${accession}-index.html`,
    nextPeriod, nextDeadline: filingDeadline(nextPeriod),
    totalValue: holdings.reduce((sum, row) => sum + row.value, 0),
    holdings, exits,
  }
}

async function mapCusips(rows, cache, postJson, warn) {
  const missing = [...new Set(rows.map(row => row.cusip))].filter(cusip => !Object.hasOwn(cache, cusip))
  for (let i = 0; i < missing.length; i += 10) {
    const ids = missing.slice(i, i + 10)
    try {
      const result = await postJson(OPENFIGI, ids.map(idValue => ({ idType: 'ID_CUSIP', idValue, exchCode: 'US' })))
      if (!Array.isArray(result) || result.length !== ids.length) throw new Error('响应行数不匹配')
      for (const [index, cusip] of ids.entries()) {
        const response = result[index]
        const security = response?.data?.find(row => row.ticker && row.exchCode === 'US')
        if (security) {
          cache[cusip] = { ticker: security.ticker, exchCode: security.exchCode, securityType: security.securityType ?? null }
        } else if (Array.isArray(response?.data) || response?.warning?.startsWith('No identifier found')) {
          cache[cusip] = { ...UNMAPPED }
        } else {
          warn(`OpenFIGI 未完成 ${cusip} 的映射，将在下次重试`)
        }
      }
    } catch (error) {
      warn(`OpenFIGI 批次失败，将在下次重试：${error.message}`)
    }
  }
}

export async function buildPayload({ fetchJson, fetchText, postJson, now, cusipMap = {}, previous, warn = () => {} }) {
  const checkedAt = new Date(now).toISOString()
  const today = checkedAt.slice(0, 10)
  const cache = { ...cusipMap }
  const masters = await Promise.all(MASTERS_13F.map(async master => {
    try {
      return await loadMaster(master, today, fetchJson, fetchText) ?? blankEntry(master)
    } catch (error) {
      const old = previous?.masters.find(entry => entry.slug === master.slug)
      warn(`${master.name}：${error.message}`)
      return { ...blankEntry(master), ...old, ...master, status: 'error', error: '未能读取本次 SEC 申报' }
    }
  }))
  const needsMapping = masters.filter(entry => entry.status === 'ok').flatMap(entry => [...entry.holdings, ...entry.exits])

  await mapCusips(needsMapping, cache, postJson, warn)
  for (const master of masters.filter(entry => entry.status === 'ok')) {
    master.holdings = master.holdings.map(row => {
      const { ticker, exchCode } = cache[row.cusip] ?? UNMAPPED
      return { ...row, ticker, exchCode }
    })
    master.exits = master.exits.map(({ key, cusip, issuer, weight }) => ({
      key, issuer, ticker: cache[cusip]?.ticker ?? null, prevWeight: weight,
    }))
  }
  return { payload: { checkedAt, masters, deceased: DECEASED }, cusipMap: cache }
}

function readJson(file, fallback) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return fallback
    throw error
  }
}

// Serialize request start times across concurrent readers, including retries.
function throttle(interval) {
  let queue = Promise.resolve()
  return () => {
    queue = queue.then(() => delay(interval))
    return queue
  }
}

async function request(url, init, waitForTurn) {
  for (let attempt = 0; ; attempt++) {
    await waitForTurn()
    let response
    try {
      response = await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) })
    } catch (error) {
      if (attempt >= 2) throw error
      await delay(1000 * 2 ** attempt)
      continue
    }
    if (response.ok) return response
    if (attempt >= 2 || (response.status < 500 && response.status !== 429)) throw new Error(`HTTP ${response.status} ${url}`)
    const wait = Number(response.headers.get('retry-after')) * 1000
    await response.body?.cancel()
    await delay(wait > 0 ? wait : 1000 * 2 ** attempt)
  }
}

export async function main(args = process.argv.slice(2)) {
  const dataset = fileURLToPath(new URL('../public/data/master-holdings.json', import.meta.url))
  const mapFile = fileURLToPath(new URL('../data-raw/masters-13f/cusip-map.json', import.meta.url))
  const previous = readJson(dataset, null)
  const cusipMap = readJson(mapFile, {})
  const waitForSec = throttle(155)
  const waitForFigi = throttle(2450)
  const sec = url => request(url, { headers: { 'User-Agent': USER_AGENT } }, waitForSec)
  const { payload, cusipMap: updatedMap } = await buildPayload({
    now: new Date(), cusipMap, previous, warn: console.warn,
    fetchJson: async url => (await sec(url)).json(),
    fetchText: async url => (await sec(url)).text(),
    postJson: async (url, jobs) => (await request(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(jobs),
    }, waitForFigi)).json(),
  })

  // Persist the first check after a deadline even if the filer has not reported.
  // This distinguishes a checked but missing filing from a refresh that never ran.
  const crossedDeadline = payload.masters.some(({ status, nextDeadline }) =>
    status === 'ok' && nextDeadline && previous?.checkedAt?.slice(0, 10) <= nextDeadline && nextDeadline < payload.checkedAt.slice(0, 10))
  if (previous && !crossedDeadline && isDeepStrictEqual(previous.masters, payload.masters) && isDeepStrictEqual(previous.deceased, payload.deceased)) {
    payload.checkedAt = previous.checkedAt
  }

  console.table(payload.masters.map(({ slug, status, period, filedAt, holdings }) => ({ slug, status, period, filedAt, holdings: holdings.length })))
  if (args.includes('--dry-run')) return
  if (!isDeepStrictEqual(cusipMap, updatedMap) || readJson(mapFile, null) === null) {
    const temporary = `${mapFile}.${process.pid}.tmp`
    const sorted = Object.fromEntries(Object.entries(updatedMap).sort(([a], [b]) => a.localeCompare(b)))
    writeFileSync(temporary, JSON.stringify(sorted, null, 2) + '\n')
    renameSync(temporary, mapFile)
  }
  const changed = writeDatasetFile(dataset, payload)
  console.log(changed ? '已更新 13F 季度持仓' : '13F 季度持仓无变化')
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch(error => {
    console.error(error)
    process.exitCode = 1
  })
}
