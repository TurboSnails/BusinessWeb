import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { writeDatasetFile } from './lib/dataset-specs.mjs'
import { DECEASED, MASTERS_13F, NOTICE_REPORTERS } from './lib/masters-13f-config.mjs'
import { aggregate, diffPositions, filingValuation, parseInfoTable, quartersHeld, readConfidentialOmitted, readXmlField } from './lib/masters-13f.mjs'
import { filingDeadline, isScheduledRefreshDate, nextPeriodEnd } from './lib/thirteenf-calendar.mjs'

import { enrichHoldingSectors } from './lib/masters-13f-sic.mjs'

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
    if (!['13F-HR', '13F-HR/A', '13F-NT'].includes(form)) continue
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
    // EDGAR submissions publish the XSL-rendered path; amendments and notices need raw XML.
    const primaryDocument = page.primaryDocument?.[index]?.replace(/^xsl[^/]+\//i, '') || 'primary_doc.xml'
    periods.get(period).push({ form, filedAt, accession, primaryDocument })
  }
}

const filingBase = (cik, accession) => `${ARCHIVES}${cik}/${accession.replaceAll('-', '')}/`

async function selectFiling(filings, cik, fetchText) {
  const latestFirst = filings.toSorted((a, b) => b.filedAt.localeCompare(a.filedAt) || b.accession.localeCompare(a.accession))
  for (const filing of latestFirst) {
    if (filing.form === '13F-NT') continue
    if (filing.form === '13F-HR') return filing
    const primary = await fetchText(filingBase(cik, filing.accession) + filing.primaryDocument)
    if (readXmlField(primary, 'amendmentType') === 'RESTATEMENT') return { ...filing, primary }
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

const isInformationTable = content => /<(?:[\w.-]+:)?informationTable(?:\s|>)/i.test(content)

async function loadFilingRows(cik, filing, fetchJson, fetchText) {
  const base = filingBase(cik, filing.accession)
  let attachmentError
  try {
    for (const name of await informationFiles(base, filing, fetchJson, fetchText)) {
      const xml = await fetchText(base + name)
      if (isInformationTable(xml)) return parseInfoTable(xml)
    }
  } catch (error) {
    attachmentError = error
  }

  // EDGAR publishes the same information table inside the complete submission.
  const submission = await fetchText(`${base}${filing.accession}.txt`)
  for (const [, document] of submission.matchAll(/<DOCUMENT>([\s\S]*?)<\/DOCUMENT>/gi)) {
    if (isInformationTable(document)) return parseInfoTable(document)
  }
  throw attachmentError ?? new Error(`EDGAR 未找到 ${filing.accession} 的 13F 信息表`)
}

function includedManagerSequence(primary, fileNumber) {
  for (const [, manager] of primary.matchAll(/<(?:[\w.-]+:)?otherManager2(?:\s[^>]*)?>([\s\S]*?)<\/(?:[\w.-]+:)?otherManager2\s*>/gi)) {
    if (readXmlField(manager, 'form13FFileNumber') === fileNumber) return readXmlField(manager, 'sequenceNumber')
  }
  return null
}

const blankEntry = master => ({
  ...master, status: 'no-filing', period: null, filedAt: null, accession: null, edgarUrl: null,
  nextPeriod: null, nextDeadline: null, totalValue: null, holdings: [], exits: [],
})

async function listFilings(cik, today, fetchJson) {
  const periods = new Map()
  const { filings } = await fetchJson(`${SUBMISSIONS}CIK${cik.padStart(10, '0')}.json`)
  addFilings(periods, filings.recent, today)
  for (const { name, filingTo } of filings.files ?? []) {
    const newest = [...periods.keys()].sort().at(-1)
    if (newest && filingTo < previousPeriodEnd(newest, HISTORY_QUARTERS - 1)) continue
    addFilings(periods, await fetchJson(SUBMISSIONS + name), today)
  }
  return periods
}

async function followNotice(notice, master, period, loadReporter, fetchJson, fetchText, warn) {
  const config = NOTICE_REPORTERS[master.slug]
  if (!config || !notice) return null
  const primary = await fetchText(filingBase(master.cik, notice.accession) + notice.primaryDocument)
  const reporterNumbers = new Set(Array.from(primary.matchAll(/<(?:[\w.-]+:)?otherManager(?:\s[^>]*)?>([\s\S]*?)<\/(?:[\w.-]+:)?otherManager\s*>/gi),
    ([, manager]) => readXmlField(manager, 'form13FFileNumber')).filter(Boolean))
  if (!reporterNumbers.size) throw new Error(`EDGAR 未在 ${period} 的 13F-NT 中识别出转报机构`)
  const reporters = config.reporters.filter(reporter => reporterNumbers.has(reporter.fileNumber))
  const filings = []
  const rows = []
  const valueNotes = new Set()
  const confidentialFlags = []
  for (const reporter of reporters) {
    const reportPeriods = await loadReporter(reporter.cik)
    const filing = await selectFiling(reportPeriods.get(period) ?? [], reporter.cik, fetchText)
    if (!filing) throw new Error(`EDGAR 未找到 ${reporter.name} 的 ${period} 持仓申报`)
    const base = filingBase(reporter.cik, filing.accession)
    const cover = filing.primary ?? await fetchText(base + filing.primaryDocument)
    const sequence = includedManagerSequence(cover, config.fileNumber)
    if (!sequence) throw new Error(`EDGAR 在 ${reporter.name} 未核实 ${master.name} 的申报范围`)
    const filingRows = await loadFilingRows(reporter.cik, filing, fetchJson, fetchText)
    const { multiplier, note } = reportedValuation(filingRows, filing, warn)
    if (note) valueNotes.add(note)
    confidentialFlags.push(readConfidentialOmitted(cover))
    for (const row of filingRows) {
      if (row.managers?.includes(sequence)) rows.push({ ...row, value: row.value * multiplier })
    }
    filings.push({ ...filing, cik: reporter.cik })
  }
  if (!filings.length) return null
  const filing = filings.toSorted((a, b) => b.filedAt.localeCompare(a.filedAt) || b.accession.localeCompare(a.accession))[0]
  const confidentialOmitted = confidentialFlags.includes(true) ? true : confidentialFlags.every(flag => flag === false) ? false : undefined
  const valueUnitNote = [...valueNotes].sort().join('。')
  return { filing, positions: aggregate(rows), confidentialOmitted, valueUnitNote, note: config.note }
}

function reportedValuation(rows, filing, warn) {
  const result = filingValuation(rows, filing)
  if (result.multiplier === 1 && result.note) warn(`${filing.accession}：${result.note}`)
  return result
}

async function loadMaster(master, today, fetchJson, fetchText, warn) {
  const periods = await listFilings(master.cik, today, fetchJson)
  const reporterFilings = new Map()
  const loadReporter = cik => {
    if (!reporterFilings.has(cik)) reporterFilings.set(cik, listFilings(cik, today, fetchJson))
    return reporterFilings.get(cik)
  }
  const history = []
  let current
  for (const period of [...periods.keys()].sort().reverse()) {
    if (current && period < previousPeriodEnd(current.period, HISTORY_QUARTERS - 1)) break
    const forms = periods.get(period)
    const filing = await selectFiling(forms, master.cik, fetchText)
    let result
    if (filing) {
      const rows = await loadFilingRows(master.cik, filing, fetchJson, fetchText)
      const { multiplier, note: valueUnitNote } = reportedValuation(rows, filing, warn)
      const cover = history.length < 2 ? filing.primary ?? await fetchText(filingBase(master.cik, filing.accession) + filing.primaryDocument) : ''
      result = { filing: { ...filing, cik: master.cik }, positions: aggregate(rows, multiplier), confidentialOmitted: readConfidentialOmitted(cover), valueUnitNote }
    } else {
      const notice = forms.filter(form => form.form === '13F-NT').toSorted((a, b) => b.filedAt.localeCompare(a.filedAt))[0]
      result = await followNotice(notice, master, period, loadReporter, fetchJson, fetchText, warn)
    }
    if (!result) continue
    if (!current) current = { ...result.filing, period }
    history.push({ period, ...result })
  }
  if (!current) return null

  const { period, filedAt, accession } = current
  const nextPeriod = nextPeriodEnd(period)
  const { positions, confidentialOmitted, valueUnitNote, note } = history[0]
  const prior = history[1]
  const compared = prior?.period === previousPeriodEnd(period) && !confidentialOmitted && !prior.confidentialOmitted
  const priorPositions = compared ? prior.positions : null
  const priorByKey = new Map(priorPositions?.map(position => [position.key, position]))
  const currentKeys = new Set(positions.map(position => position.key))
  const closedOptionRows = (priorPositions ?? []).filter(position => position.options.length && !currentKeys.has(position.key))
    .map(({ key, cusip, issuer }) => ({ key, cusip, issuer, value: 0, weight: 0, shares: 0, options: [] }))
  const visibleRows = [...positions, ...closedOptionRows]
  const { actions, exits } = diffPositions(priorPositions, visibleRows)
  const byPeriod = new Map(history.map(item => [item.period, item.positions]))
  const quarterPositions = Array.from({ length: HISTORY_QUARTERS }, (_, index) => byPeriod.get(previousPeriodEnd(period, index)) ?? [])
  const holdings = visibleRows
    .toSorted((a, b) => b.value - a.value || a.key.localeCompare(b.key))
    .map(({ key, cusip, issuer, value, weight, shares, options, other, classCusips }) => ({
      key, cusip, issuer, value, weight, shares, options, classCusips, ...(other && { other }),
      compared, ...(compared && { prevOptions: priorByKey.get(key)?.options ?? [] }),
      action: actions[key].kind, sharesChangePct: actions[key].sharesChangePct,
      quartersHeld: quartersHeld(quarterPositions, key),
    }))
  return {
    ...master, status: 'ok', period, filedAt, accession,
    edgarUrl: `${filingBase(current.cik, accession)}${accession}-index.html`,
    ...(note && { note }),
    nextPeriod, nextDeadline: filingDeadline(nextPeriod),
    ...(valueUnitNote && { valueUnitNote }),
    ...(confidentialOmitted !== undefined && { confidentialOmitted }),
    totalValue: holdings.reduce((sum, row) => sum + row.value, 0),
    holdings, exits,
  }
}

function normalizeMapping({ ticker, exchCode, securityType }) {
  if (!ticker) return { ...UNMAPPED }
  if (/\/WS(?:[ ./-]|$)/i.test(ticker)) return { ticker, exchCode, securityType: 'Warrant' }
  return { ticker: ticker.replaceAll('/', '.'), exchCode, securityType: securityType ?? null }
}

async function mapBatches(jobs, cache, postJson, warn) {
  for (let i = 0; i < jobs.length; i += 10) {
    const batch = jobs.slice(i, i + 10)
    try {
      const result = await postJson(OPENFIGI, batch)
      if (!Array.isArray(result) || result.length !== batch.length) throw new Error('响应行数不匹配')
      for (const [index, { idValue }] of batch.entries()) {
        const response = result[index]
        const candidates = response?.data?.filter(row => row.ticker && row.exchCode === 'US') ?? []
        const security = candidates.find(row => row.securityType === 'Common Stock' || row.securityType2 === 'Common Stock') ?? candidates[0]
        if (security) {
          cache[idValue] = normalizeMapping(security)
        } else if (Array.isArray(response?.data) || response?.warning?.startsWith('No identifier found')) {
          cache[idValue] = { ...UNMAPPED }
        } else {
          warn(`OpenFIGI 未完成 ${idValue} 的映射，将在下次重试`)
        }
      }
    } catch (error) {
      warn(`OpenFIGI 批次失败，将在下次重试：${error.message}`)
    }
  }
}

async function mapCusips(rows, cache, postJson, warn) {
  const ids = [...new Set(rows.map(row => row.cusip))]
  const missing = ids.filter(cusip => !Object.hasOwn(cache, cusip))
  await mapBatches(missing.map(idValue => ({ idType: 'ID_CUSIP', idValue, exchCode: 'US' })), cache, postJson, warn)
  const unresolved = [...new Set([...Object.keys(cache), ...ids])].filter(cusip => !cache[cusip]?.ticker)
  await mapBatches(unresolved.map(idValue => ({ idType: /^[A-Z]/.test(idValue) ? 'ID_CINS' : 'ID_CUSIP', idValue })), cache, postJson, warn)
  // OpenFIGI has no US result for this legacy identifier after the issuer's exchange.
  // SEC N-PORT identifies the reported class as BN (accession 0001193125-26-074847).
  if (unresolved.includes('11271J107') && !cache['11271J107']?.ticker) {
    cache['11271J107'] = { ticker: 'BN', exchCode: 'US', securityType: 'Common Stock' }
  }
}

export async function buildPayload({ fetchJson, fetchText, postJson, now, cusipMap = {}, sicMap = {}, previous, warn = () => {} }) {
  const checkedAt = new Date(now).toISOString()
  const today = checkedAt.slice(0, 10)
  const cache = Object.fromEntries(Object.entries(cusipMap).map(([cusip, mapping]) => [cusip, normalizeMapping(mapping)]))
  const masters = await Promise.all(MASTERS_13F.map(async master => {
    try {
      const entry = await loadMaster(master, today, fetchJson, fetchText, warn) ?? blankEntry(master)
      return { ...entry, checkedAt, checkStatus: 'ok' }
    } catch (error) {
      const old = previous?.masters.find(entry => entry.slug === master.slug)
      warn(`${master.name}：${error.message}`)
      return { ...blankEntry(master), ...old, ...master, status: 'error', checkStatus: 'failed', error: '未能读取本次 SEC 申报' }
    }
  }))
  const needsMapping = masters.filter(entry => entry.status === 'ok').flatMap(entry => [...entry.holdings, ...entry.exits])

  await mapCusips(needsMapping.flatMap(row => [row, ...(row.classCusips ?? []).map(cusip => ({ cusip }))]), cache, postJson, warn)
  for (const master of masters.filter(entry => entry.status === 'ok')) {
    master.holdings = master.holdings.map(({ classCusips = [], ...row }) => {
      const { ticker, exchCode } = cache[row.cusip] ?? UNMAPPED
      const orderedCusips = classCusips.length ? [row.cusip, ...classCusips.filter(cusip => cusip !== row.cusip)] : []
      const tickers = [...new Set(orderedCusips.map(cusip => cache[cusip]?.ticker).filter(Boolean))]
      return { ...row, ticker, exchCode, tickers }
    })
    master.exits = master.exits.map(({ key, cusip, issuer, weight }) => ({
      key, issuer, ticker: cache[cusip]?.ticker ?? null, prevWeight: weight,
    }))
  }
  const sectors = await enrichHoldingSectors(masters, cache, sicMap, fetchJson, warn)
  return { payload: { checkedAt, masters, deceased: DECEASED }, cusipMap: cache, sicMap: sectors }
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

function writeCache(file, previous, next) {
  if (isDeepStrictEqual(previous, next) && readJson(file, null) !== null) return
  const temporary = `${file}.${process.pid}.tmp`
  const sorted = Object.fromEntries(Object.entries(next).sort(([a], [b]) => a.localeCompare(b)))
  writeFileSync(temporary, JSON.stringify(sorted, null, 2) + '\n')
  renameSync(temporary, file)
}

export async function main(args = process.argv.slice(2)) {
  const now = new Date()
  if (args.includes('--schedule-check')) {
    console.log(isScheduledRefreshDate(now))
    return
  }
  const dataset = fileURLToPath(new URL('../public/data/master-holdings.json', import.meta.url))
  const mapFile = fileURLToPath(new URL('../data-raw/masters-13f/cusip-map.json', import.meta.url))
  const sicFile = fileURLToPath(new URL('../data-raw/masters-13f/sic-map.json', import.meta.url))
  const sicMap = readJson(sicFile, {})
  const previous = readJson(dataset, null)
  const cusipMap = readJson(mapFile, {})
  const waitForSec = throttle(155)
  const waitForFigi = throttle(2450)
  const sec = url => request(url, { headers: { 'User-Agent': USER_AGENT } }, waitForSec)
  const { payload, cusipMap: updatedMap, sicMap: updatedSicMap } = await buildPayload({
    now, cusipMap, sicMap, previous, warn: console.warn,
    fetchJson: async url => (await sec(url)).json(),
    fetchText: async url => (await sec(url)).text(),
    postJson: async (url, jobs) => (await request(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(jobs),
    }, waitForFigi)).json(),
  })

  console.table(payload.masters.map(({ slug, status, period, filedAt, holdings }) => ({ slug, status, period, filedAt, holdings: holdings.length })))
  if (args.includes('--dry-run')) return
  writeCache(mapFile, cusipMap, updatedMap)
  writeCache(sicFile, sicMap, updatedSicMap)
  const changed = writeDatasetFile(dataset, payload)
  console.log(changed ? '已更新 13F 季度持仓' : '13F 季度持仓无变化')
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch(error => {
    console.error(error)
    process.exitCode = 1
  })
}
