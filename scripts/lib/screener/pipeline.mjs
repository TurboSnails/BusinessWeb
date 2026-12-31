// 美股选股器管线（design 第 3.2 节）：EDGAR 增量（索引落地判定、连续水位、逐 accession 状态、重叠窗口、先匹配后取数）
// 与冷启动（批量文件 / 分批逐家请求，暂存可恢复）。纯逻辑：网络经注入的 SEC 请求器，文件经注入的读写与暂存，
// 时钟经注入的 nowMs；同一上游输入与时钟下结果逐字节相同。
import { SecStopError, companyFactsUrl, dailyFormIndexUrl, filingFolderUrl, submissionsUrl } from '../sec-facts.mjs'
import { buildSecurities, parseCoverR1 } from './cover.mjs'
import { parseFormIndex, reportFilings, sha256 } from './daily-index.mjs'
import { MAX_ATTEMPTS, OVERLAP_BUSINESS_DAYS, advanceWatermark, emptyState, pruneState } from './edgar-state.mjs'
import { accessionSet } from './facts.mjs'
import { FLAG } from './fields.mjs'
import { FINANCIAL_NAMESPACES, applyStructure, computeIssuerRow } from './metrics.mjs'
import { buildPayloads } from './output.mjs'
import { businessDaysBetween, latestLandableDay, shiftBusinessDays } from './sec-calendar.mjs'

export const BATCH_SIZE = 1000
export const COVER_FORMS = ['10-K', '10-Q', '20-F', '40-F', '10-KT', '10-QT', '10-K/A', '10-Q/A', '20-F/A', '40-F/A']
/** 判定临时闭馆：缺的那天之后至少这么多个营业日的索引已落地 */
export const CLOSED_DAY_MIN_LAG = 3

export const UNIVERSE_RULES = [
  'SEC company_tickers_exchange.json 中交易所为 NYSE、Nasdaq、Cboe（及 NYSE American）的代码；OTC、空值与其他交易所不收',
  '一行一个发行人（CIK）；tickers 只列封面上的普通股、ADS 代码（优先股、权证、单位、票据不列）；没有封面时按代码表保留第一个代码并标 CLASS_UNKNOWN',
  '剔除非经营实体：companyfacts 没有任何财务事实、且最近申报里没有 10-K、10-Q、20-F、40-F（基金、ETF 信托等）',
  '覆盖率分母剔除 SHELL（SIC 6770）',
]

const iso = ms => new Date(ms).toISOString().slice(0, 10)
const REPORT_FORM_RE = /^(10-K|10-Q|20-F|40-F|10-KT|10-QT)(\/A)?$/

/** 并发执行（全局节流由 SEC 请求器负责），保持输入顺序 */
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length)
  let next = 0
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i], i) }
  }))
  return out
}

/** 最近一份带 XBRL 的定期报告（封面 R1.htm 所在申报） */
export function latestCoverFiling(submissions) {
  const r = submissions?.filings?.recent
  if (!r?.form) return null
  for (let i = 0; i < r.form.length; i++) {
    if (COVER_FORMS.includes(r.form[i]) && (r.isXBRL?.[i] ?? 1)) return { form: r.form[i], accession: r.accessionNumber[i], filed: r.filingDate?.[i] ?? null }
  }
  return null
}
const hasReportFilings = submissions => (submissions?.filings?.recent?.form ?? []).some(f => REPORT_FORM_RE.test(f))

/**
 * 取一家发行人并算出行与证券结构。返回：
 *  - { unavailable }：submissions 404，本轮什么都确认不了（已发布的行保留，新进的下次再取）；
 *  - { excluded }：submissions 读到了，且确实没有财务事实、也没有定期报告（独立证据），才剔除；
 *  - { row, securities, accns, upstreamMissing, base }：upstreamMissing 是上游暂缺——
 *    'companyfacts'（有定期报告却没有 companyfacts）：已发布的行整行保留上一版，申报不记入账；
 *    'cover'（该读的封面 R1 404）：财务列用新值，证券结构（类别、股数、相关旗标）沿用上一版（base 是套结构前的行）。
 * curatedClasses：share-classes.json 的 issuers。
 */
export async function fetchIssuer(sec, issuer, { curatedClasses = {} } = {}) {
  const [companyfacts, submissions] = [await sec.json(companyFactsUrl(issuer.cik), { allow404: true }), await sec.json(submissionsUrl(issuer.cik), { allow404: true })]
  if (submissions == null) return { unavailable: 'submissions' }
  const hasFacts = FINANCIAL_NAMESPACES.some(ns => companyfacts?.facts?.[ns] && Object.keys(companyfacts.facts[ns]).length)
  if (!hasFacts && !hasReportFilings(submissions)) return { excluded: true, reason: 'no-periodic-reports' }
  let upstreamMissing = companyfacts == null ? 'companyfacts' : null
  let row = computeIssuerRow({ cik: issuer.cik, companyfacts, submissions })
  const curated = curatedClasses[issuer.cik] ?? null
  const deiInfo = row.dei
  const needCover = !!curated || issuer.tickers.length > 1 || row.annualForm === '20-F' || row.annualForm === '40-F' || !deiInfo || deiInfo.classes > 1
  let cover = null, coverAccn = null
  if (needCover) {
    const filing = latestCoverFiling(submissions)
    if (filing) {
      const html = await sec.text(`${filingFolderUrl(issuer.cik, filing.accession)}/R1.htm`, { allow404: true, accept: 'text/html' })
      if (html == null) upstreamMissing ??= 'cover'
      const parsed = html ? parseCoverR1(html) : null
      if (parsed?.ok) { cover = parsed; coverAccn = filing.accession }
    }
  }
  const structure = buildSecurities({ issuer, cover, dei: deiInfo, annualForm: row.annualForm, curated, coverAccn })
  if (structure.noListedEquity) return { excluded: true, reason: 'no-listed-equity' }
  const { dei: _d0, sic: _s0, annualForm: _a0, hasFinancials: _h0, revenueSource: _r0, ...base } = row
  row = applyStructure(row, structure)
  const { dei: _dei, sic: _sic, annualForm: _af, hasFinancials: _hf, revenueSource: _rs, ...rest } = row
  return {
    row: { ...rest, id: structure.primaryId, tickers: structure.tickers, name: issuer.name, exchange: issuer.exchanges?.[structure.primaryId.replace(/^US\./, '')] ?? issuer.exchanges?.[structure.tickers[0]] ?? null },
    securities: structure.securities,
    accns: companyfacts ? accessionSet(companyfacts) : new Set(),
    upstreamMissing,
    ...(upstreamMissing === 'cover' ? { base: { ...base, name: issuer.name } } : {}),
  }
}

/** 封面决定的旗标（证券结构）：封面暂缺时沿用上一版 */
const STRUCTURE_FLAGS = FLAG.MULTI_CLASS | FLAG.CLASS_UNKNOWN | FLAG.ADR_RATIO_MISSING

/** 一家的取数结果并入 entries：上游暂缺时保留已发布的上一版；剔除要有独立证据。返回申报是否可记为已入账 */
function mergeResult(entries, excluded, cik, r) {
  if (r.unavailable) return false
  const prev = entries.get(cik)
  if (r.upstreamMissing === 'cover' && prev) {
    const p = prev.row
    entries.set(cik, {
      row: { ...r.base, id: p.id, tickers: p.tickers, exchange: p.exchange, sharesAsOf: p.sharesAsOf, flags: (r.base.flags & ~STRUCTURE_FLAGS) | (p.flags & STRUCTURE_FLAGS), v: { ...r.base.v, sharesOut: p.v?.sharesOut ?? null } },
      securities: prev.securities,
    })
    return true
  }
  if (r.upstreamMissing && prev) return false
  if (r.excluded) { entries.delete(cik); excluded?.add(cik); return false }
  entries.set(cik, { row: r.row, securities: r.securities })
  excluded?.delete(cik)
  return true
}

/** 同一证券 id 出现在两个发行人下（代码表偶有重复）：后一个发行人的改用 US.CIK<cik>.<代码> */
export function dedupeSecurityIds(entries) {
  const seen = new Set()
  for (const [cik, e] of [...entries].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    for (const s of e.securities) {
      if (!seen.has(s.id)) { seen.add(s.id); continue }
      const renamed = `US.CIK${cik}.${s.id.replace(/^US\./, '')}`
      for (const x of e.securities) if (x.convertsTo === s.id) x.convertsTo = renamed
      if (e.row.id === s.id) e.row.id = renamed
      s.id = renamed
      seen.add(renamed)
    }
  }
}

/**
 * 读某一天的 form 索引。缺文件时 SEC 对象存储回 403（AccessDenied），不是 404。
 * 只有季度目录读得到、且目录里没有这份 form 索引时，才把 403 当成未落地；目录读不到或目录里有这份文件，仍按拒绝访问停止。
 */
async function readDailyFormIndex(sec, day) {
  const url = dailyFormIndexUrl(day)
  try {
    return await sec.text(url, { allow404: true, missing403: true, accept: 'text/plain' })
  } catch (error) {
    if (error?.status !== 403) throw error
    const [y, m] = day.split('-')
    const listing = await sec.json(`https://www.sec.gov/Archives/edgar/daily-index/${y}/QTR${Math.floor((Number(m) - 1) / 3) + 1}/index.json`, { allow404: true })
    const names = (listing?.directory?.item ?? []).map(it => String(it?.name ?? ''))
    if (listing && !names.includes(`form.${day.replace(/-/g, '')}.idx`)) return null
    throw new SecStopError(url)
  }
}

/**
 * 增量一轮：扫描重叠窗口的每日索引 → 登记 accession → 取有待核对申报与新进股票池的发行人 → 推进水位。
 * 就地修改 state 与 entries（Map(cik → { row, securities })）。overlapDays：冷启动补缺口时为 0（从水位当天读起）。
 */
export async function runIncremental(ctx, state, entries, { overlapDays = OVERLAP_BUSINESS_DAYS } = {}) {
  const { sec, nowMs, universe, log = () => {}, concurrency = 6 } = ctx
  const today = iso(nowMs)
  const latest = latestLandableDay(nowMs)
  if (!state.watermark) throw new Error('增量运行需要水位（冷启动先设水位）')
  const from = overlapDays ? shiftBusinessDays(state.watermark, -overlapDays) : state.watermark
  const days = from <= latest ? businessDaysBetween(from, latest) : []
  const universeMap = new Map(universe.map(i => [i.cik, i]))
  const dayStatus = {}
  let indexRequests = 0
  for (const d of days) {
    indexRequests++
    const text = await readDailyFormIndex(sec, d)
    if (text == null) { dayStatus[d] = { status: 'not-landed', lines: 0, sha256: null }; continue }
    const lines = parseFormIndex(text)
    dayStatus[d] = { status: 'landed', lines: lines.length, sha256: sha256(text) }
    for (const f of reportFilings(lines, new Set(universeMap.keys()))) {
      if (!state.accessions[f.accession]) state.accessions[f.accession] = { cik: f.cik, form: f.form, indexDay: d, state: 'pending', attempts: 0, lastAttemptDay: null }
    }
  }
  // 临时闭馆（EXTRA_CLOSURES 以外、事先没写进日历的）：缺的那天之后已有 ≥ 3 个营业日落地，且 SEC 季度目录里
  // 这 3 天的 form 索引都在、缺的那天**任何**索引（form / master / company / crawler / sitemap）都没有。
  // 目录里有同日其他索引（只缺 form）说明那天开门、只是 form 索引没出，按未落地停住，等它补上。
  const landed = days.filter(d => dayStatus[d].status === 'landed')
  for (const d of days.filter(x => dayStatus[x].status === 'not-landed')) {
    const after = landed.filter(x => x > d)
    if (after.length < CLOSED_DAY_MIN_LAG) continue
    const [y, m] = d.split('-')
    const listing = await sec.json(`https://www.sec.gov/Archives/edgar/daily-index/${y}/QTR${Math.floor((Number(m) - 1) / 3) + 1}/index.json`, { allow404: true })
    const names = (listing?.directory?.item ?? []).map(it => String(it?.name ?? ''))
    if (!names.length) continue
    const stamp = d.replace(/-/g, '')
    const sameDay = names.filter(n => n.includes(`.${stamp}.`))
    const laterListed = after.filter(x => names.includes(`form.${x.replace(/-/g, '')}.idx`)).length
    if (!sameDay.length && laterListed >= CLOSED_DAY_MIN_LAG) { dayStatus[d] = { status: 'closed', lines: 0, sha256: null }; log(`[screener-us] ${d} 季度目录里当天没有任何索引，按闭馆处理`) }
    else if (sameDay.length) log(`[screener-us] ${d} form 索引 404、目录里有同日 ${sameDay.join('、')}：按未落地停住水位`)
  }

  // 待取的发行人：有待核对申报（今天还没重试过）的、新进股票池的
  const due = new Map()
  for (const [acc, a] of Object.entries(state.accessions)) {
    if (a.state !== 'pending' || a.lastAttemptDay === today || !universeMap.has(a.cik)) continue
    if (!due.has(a.cik)) due.set(a.cik, [])
    due.get(a.cik).push(acc)
  }
  const fresh = universe.filter(i => !entries.has(i.cik) && !due.has(i.cik) && !ctx.excluded?.has(i.cik)).map(i => i.cik)
  // 指定重取（口径修正后只重算受影响的发行人）：不改任何 accession 状态
  const refetch = [...(ctx.refetch ?? [])].filter(c => universeMap.has(c) && !due.has(c) && !fresh.includes(c))
  const targets = [...due.keys(), ...fresh, ...refetch].sort()
  log(`[screener-us] 索引 ${days.length} 天（${days[0] ?? '—'} ～ ${days.at(-1) ?? '—'}），待核对申报 ${[...due.values()].flat().length} 份 / ${due.size} 家，新进股票池 ${fresh.length} 家`)
  let done = 0
  const results = await mapLimit(targets, concurrency, async cik => {
    const r = await fetchIssuer(sec, universeMap.get(cik), ctx)
    if (++done % 250 === 0) log(`[screener-us] 已取 ${done}/${targets.length} 家`)
    return r
  })
  let kept = 0
  targets.forEach((cik, i) => {
    const r = results[i]
    const usable = mergeResult(entries, ctx.excluded, cik, r)
    if (!usable && !r.excluded) { kept++; log(`[screener-us] ${cik} 上游暂缺（${r.unavailable ?? r.upstreamMissing}）：${entries.has(cik) ? '保留上一版' : '下次再取'}`) }
    for (const acc of due.get(cik) ?? []) {
      const a = state.accessions[acc]
      a.attempts += 1
      a.lastAttemptDay = today
      if (usable && r.accns.has(acc)) a.state = 'ingested'
      else if (a.attempts >= MAX_ATTEMPTS) a.state = 'no-facts'
    }
  })
  for (const cik of [...entries.keys()]) if (!universeMap.has(cik)) entries.delete(cik)

  state.watermark = advanceWatermark(state.watermark, dayStatus, latest)
  state.days = { ...state.days, ...dayStatus }
  pruneState(state, latest)
  return { latest, indexRequests, fetched: targets.length, refetched: refetch.length, dueFilings: [...due.values()].flat().length, upstreamMissing: kept }
}

// ---------------------------------------------------------------- 冷启动

const batchKey = (stagingKey, i) => `${stagingKey}/batch-${String(i).padStart(3, '0')}.json`
const manifestKey = stagingKey => `${stagingKey}/manifest.json`

/** 暂存写入后立即读回核对：能恢复才算这一批完成 */
async function stageVerified(staging, key, text) {
  await staging.write(key, text)
  const back = await staging.read(key)
  const digest = sha256(text)
  if (back == null || sha256(back) !== digest) throw new Error(`暂存 ${key} 读回不一致，进度不提交`)
  return digest
}
async function stagedOk(staging, key, digest) {
  const text = await staging.read(key)
  return text != null && sha256(text) === digest
}

/**
 * 分批冷启动一轮：每批 1,000 个 CIK（按 CIK 升序，名单在开工时冻结进清单）；每批的派生行写入不可变暂存键
 * screener-us-coldstart/<快照标识>/batch-NNN.json，读回核对后才记进 coldStart.batches。
 * 恢复时先核对清单与每个已完成批次的暂存，任一丢失或被改 → 清空进度、换新快照重来。
 * 返回 { done: false }（只写状态）或 { done: true, entries, snapshotDay }。
 */
export async function runColdStartBatched(ctx, state) {
  const { staging, nowMs, universe, log = () => {}, maxBatches = Infinity, deadlineMs = Infinity, concurrency = 6, clock = () => nowMs, batchSize = BATCH_SIZE } = ctx
  let cs = state.coldStart
  let manifest = null
  if (cs) {
    const ok = cs.mode === 'batched' && await stagedOk(staging, manifestKey(cs.stagingKey), cs.manifestSha256)
      && (await Promise.all(cs.batchesDone.map(i => stagedOk(staging, cs.batches?.[i]?.key, cs.batches?.[i]?.sha256)))).every(Boolean)
    if (ok) manifest = JSON.parse(await staging.read(manifestKey(cs.stagingKey)))
    else { log('[screener-us] 冷启动暂存缺失或不一致：清空进度，换新快照重来'); cs = null }
  }
  if (!cs) {
    const snapshot = new Date(nowMs).toISOString()
    const stagingKey = `screener-us-coldstart/${snapshot.replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')}`
    manifest = { snapshot, ciks: universe.map(i => i.cik) }
    const manifestSha256 = await stageVerified(staging, manifestKey(stagingKey), JSON.stringify(manifest))
    cs = { snapshot, mode: 'batched', batchCount: Math.ceil(manifest.ciks.length / batchSize), batchSize, batchesDone: [], stagingKey, manifestSha256, batches: {} }
    state.coldStart = cs
  }
  state.coldStart = cs
  const universeMap = new Map(universe.map(i => [i.cik, i]))
  let ran = 0
  for (let i = 0; i < cs.batchCount; i++) {
    if (cs.batchesDone.includes(i)) continue
    if (ran >= maxBatches || clock() >= deadlineMs) break
    const size = cs.batchSize ?? BATCH_SIZE
    const ciks = manifest.ciks.slice(i * size, (i + 1) * size).filter(c => universeMap.has(c))
    log(`[screener-us] 冷启动第 ${i + 1}/${cs.batchCount} 批：${ciks.length} 家`)
    const results = await mapLimit(ciks, concurrency, cik => fetchIssuer(ctx.sec, universeMap.get(cik), ctx))
    const rows = Object.fromEntries(ciks.map((cik, k) => [cik, results[k].excluded ? { excluded: true } : results[k].unavailable ? { unavailable: true } : { row: results[k].row, securities: results[k].securities }]))
    const key = batchKey(cs.stagingKey, i)
    const digest = await stageVerified(staging, key, JSON.stringify({ snapshot: cs.snapshot, batch: i, rows }))
    cs.batches[i] = { key, sha256: digest }
    cs.batchesDone = [...cs.batchesDone, i].sort((a, b) => a - b)
    ran++
    await ctx.onProgress?.(state)
  }
  if (cs.batchesDone.length < cs.batchCount) return { done: false, batchesDone: cs.batchesDone.length, batchCount: cs.batchCount }
  // 全部批次完成：合并；清单之后新进股票池的发行人在补缺口时按「新进」取，退出的丢弃
  const entries = new Map()
  for (let i = 0; i < cs.batchCount; i++) {
    const body = JSON.parse(await staging.read(cs.batches[i].key))
    for (const [cik, r] of Object.entries(body.rows)) {
      if (r.excluded) ctx.excluded?.add(cik)
      else if (!r.unavailable && universeMap.has(cik)) entries.set(cik, { row: r.row, securities: r.securities })
    }
  }
  return { done: true, entries, snapshotDay: cs.snapshot.slice(0, 10) }
}

/**
 * 批量冷启动：companyfacts.zip 与 submissions.zip 各下载一次（ctx.bulk 注入），只解出股票池里的 CIK。
 * 磁盘不足 6 GB、下载失败（单文件 15 分钟、重试 2 次）时抛 BulkUnavailable，由调用方退回分批模式。
 */
export class BulkUnavailable extends Error {}
export const BULK_MIN_FREE_BYTES = 6 * 1024 ** 3
export async function runColdStartBulk(ctx) {
  const { bulk, universe, log = () => {}, concurrency = 6 } = ctx
  const free = await bulk.freeBytes()
  if (!(free >= BULK_MIN_FREE_BYTES)) throw new BulkUnavailable(`可用磁盘 ${Math.round(free / 1024 ** 3)} GB < 6 GB`)
  let cf, sub
  try {
    cf = await bulk.download('companyfacts.zip')
    sub = await bulk.download('submissions.zip')
  } catch (e) {
    // 403：SEC 拒绝访问，整轮停止（请求器已进入停止状态），不退回逐家请求
    if (e instanceof SecStopError || e?.status === 403) throw e
    throw new BulkUnavailable(`批量文件下载失败：${e.message}`)
  }
  const snapshot = [cf.lastModified, sub.lastModified].sort()[0]
  const names = new Set(await bulk.list(cf))
  // 批量文件里的 companyfacts / submissions 经一个只读的「SEC 请求器」适配给 fetchIssuer；封面 R1 仍走网络
  const local = {
    async json(url, opts) {
      const m = /\/(?:api\/xbrl\/companyfacts|submissions)\/(CIK\d{10})\.json$/.exec(url)
      if (!m) return ctx.sec.json(url, opts)
      const archive = url.includes('/companyfacts/') ? cf : sub
      if (archive === cf && !names.has(`${m[1]}.json`)) return null
      const text = await bulk.read(archive, `${m[1]}.json`)
      return text == null ? null : JSON.parse(text)
    },
    text: (url, opts) => ctx.sec.text(url, opts),
  }
  log(`[screener-us] 批量快照 ${snapshot}，股票池 ${universe.length} 家`)
  const entries = new Map()
  const results = await mapLimit(universe, concurrency, issuer => fetchIssuer(local, issuer, ctx))
  universe.forEach((issuer, i) => { if (results[i].excluded) ctx.excluded?.add(issuer.cik); else if (!results[i].unavailable) entries.set(issuer.cik, { row: results[i].row, securities: results[i].securities }) })
  await bulk.cleanup?.()
  return { done: true, entries, snapshotDay: snapshot.slice(0, 10), snapshot }
}

/**
 * 一次完整运行。ctx：{ sec, nowMs, universe, staging, bulk?, coldStartMode: 'auto' | 'bulk' | 'batched', previous: { state, entries } }。
 * 返回 { state, payloads | null, phase, summary }：payloads 为 null 时只写状态（分批冷启动未完成）。
 */
export async function runScreenerUs(ctx) {
  const prevState = ctx.previous?.state ?? null
  const state = prevState ? structuredClone(prevState) : emptyState()
  ctx.excluded ??= new Set(state.excluded ?? [])
  let entries, phase
  const summary = {}
  const needCold = !prevState || prevState.coldStart || !prevState.watermark
  if (needCold) {
    let cold = null
    if ((ctx.coldStartMode === 'bulk' || ctx.coldStartMode === 'auto') && ctx.bulk && !state.coldStart) {
      try { cold = await runColdStartBulk(ctx); summary.coldMode = 'bulk' } catch (e) {
        if (!(e instanceof BulkUnavailable)) throw e
        ctx.log?.(`[screener-us] 批量模式不可用（${e.message}），退回分批模式`)
      }
    }
    if (!cold) { cold = await runColdStartBatched(ctx, state); summary.coldMode = 'batched' }
    if (!cold.done) { state.excluded = [...ctx.excluded].sort(); return { state, payloads: null, phase: 'cold-start-partial', summary: { ...summary, ...cold } } }
    entries = cold.entries
    state.watermark = shiftBusinessDays(cold.snapshotDay, -OVERLAP_BUSINESS_DAYS)
    state.days = {}
    state.accessions = {}
    summary.snapshotDay = cold.snapshotDay
    summary.incremental = await runIncremental(ctx, state, entries, { overlapDays: 0 })
    state.coldStart = null
    phase = 'cold-start-complete'
  } else {
    entries = new Map(ctx.previous.entries)
    summary.incremental = await runIncremental(ctx, state, entries)
    phase = 'incremental'
  }
  const inUniverse = new Set(ctx.universe.map(i => i.cik))
  state.excluded = [...ctx.excluded].filter(c => inUniverse.has(c)).sort()
  dedupeSecurityIds(entries)
  const payloads = buildPayloads([...entries.values()], { cutoff: state.watermark, rules: UNIVERSE_RULES })
  summary.flags = Object.fromEntries(Object.entries(FLAG).map(([k, bit]) => [k, payloads.fundamentals.rows.flags.filter(f => f & bit).length]))
  return { state, payloads, phase, summary }
}
