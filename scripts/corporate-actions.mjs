// 分红与拆股 public/data/corporate-actions.json（TODO 3.7）：证券主数据里全部在用的股票（约 1660 只，三地）。
// 主源 Yahoo chart events；A 股 Yahoo 无数据 / 报错时改东财 F10 BonusFinancing；两源都有时 Yahoo 优先、不一致记 warning。
// 为什么另建、范围、格式与来源风险见 scripts/lib/corporate-actions.mjs 文件头。
// 运行：node scripts/corporate-actions.mjs [--all] [--budget N] [--out public/data/corporate-actions.json]
//   默认每次刷新 450 只「最久没核对」的（超过 5 天才算到期），company-refresh.yml 每个工作日跑一次，约 4 个工作日轮完一遍；
//   --all 无视到期与额度全量刷新（本地首跑、换源后用）。单只失败保留上次成功的事件并记 err；失败占比超过一成标 partial。
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { readDataset } from './lib/dataset-envelope.mjs'
import { writeDatasetFile } from './lib/dataset-specs.mjs'
import {
  DIVIDEND_YEARS,
  SOURCE_EASTMONEY,
  SOURCE_YAHOO,
  buildEntry,
  coverage,
  diffCorporateActions,
  recentSplits,
  parseEastmoneyBonus,
  parseYahooEvents,
  pickDue,
} from './lib/corporate-actions.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const DEFAULT_OUT = join(ROOT, 'public/data/corporate-actions.json')
/** 近期拆股小表，公司库构建时用来折算旧情景价（src/data/splitAdjust.ts） */
export const SPLITS_OUT = join(ROOT, 'src/data/companySplits.json')
const MASTER = join(ROOT, 'public/data/security-master.json')
const CHART = 'https://query1.finance.yahoo.com/v8/finance/chart/'
export const EASTMONEY_BONUS = 'https://emweb.securities.eastmoney.com/PC_HSF10/BonusFinancing/PageAjax'

/** 证券主数据主键 → 东财 F10 代码（SH600519 / SZ000001）；非 A 股返回 null */
export function eastmoneyBonusCode(id) {
  const m = String(id ?? '').match(/^CN\.(SH|SZ)\.(\d{6})$/)
  if (!m) return null
  return `${m[1] === 'SH' ? 'SH' : 'SZ'}${m[2]}`
}

/** 证券主数据里在用的股票：{ id → yahoo 代码 } */
export function loadUniverse(file = MASTER) {
  const doc = JSON.parse(readFileSync(file, 'utf8'))
  const out = new Map()
  for (const r of doc.records ?? []) {
    if (r.assetType !== 'stock' || r.status === 'inactive' || !r.vendorIds?.yahoo) continue
    out.set(r.id, r.vendorIds.yahoo)
  }
  return out
}

async function fetchJson(fetchImpl, url, headers, sleep, { retries = 3, retryOn = () => true } = {}) {
  let last
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetchImpl(url, { headers, signal: AbortSignal.timeout(20_000) })
      const text = await res.text()
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return { status: res.status, body: JSON.parse(text) }
    } catch (e) {
      last = e
      if (!retryOn(e) || i >= retries - 1) throw e
      await sleep(/HTTP 429/.test(e.message) ? 5000 * (i + 1) : 1000 * (i + 1))
    }
  }
  throw last
}

async function fetchYahooEvents(fetchImpl, yahoo, sleep) {
  const url = `${CHART}${encodeURIComponent(yahoo)}?range=max&interval=3mo&events=div%2Csplit`
  let last
  for (let i = 0; i < 3; i++) {
    try {
      // Yahoo 对冒充完整浏览器 UA 却不带 cookie 的请求回 429，只给 Mozilla/5.0 反而放行
      const res = await fetchImpl(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(20_000) })
      const text = await res.text()
      // 404 = 代码在 Yahoo 不存在（退市、改名），不重试
      if (res.status === 404) return parseYahooEvents(JSON.parse(text))
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return parseYahooEvents(JSON.parse(text))
    } catch (e) {
      last = e
      if (/^Yahoo：/.test(e.message)) throw e
      if (i < 2) await sleep(e.message === 'HTTP 429' ? 5000 * (i + 1) : 1000 * (i + 1))
    }
  }
  throw last
}

/** A 股东财分红 / 送转；非 A 股或空响应抛错 */
export async function fetchEastmoneyBonus(fetchImpl, id, sleep) {
  const code = eastmoneyBonusCode(id)
  if (!code) throw new Error('非 A 股，无东财分红备用')
  const url = `${EASTMONEY_BONUS}?code=${encodeURIComponent(code)}`
  const { body } = await fetchJson(
    fetchImpl,
    url,
    { 'User-Agent': 'Mozilla/5.0', Referer: 'https://emweb.securities.eastmoney.com/' },
    sleep,
    { retryOn: e => !/^东财分红：/.test(e.message) },
  )
  return parseEastmoneyBonus(body)
}

/** 拉一只：Yahoo 优先；A 股再取东财交叉或回退。today 用于限定交叉核对窗口（近 5 年）。 */
export async function resolveEvents(fetchImpl, id, yahoo, sleep, { today = new Date().toISOString().slice(0, 10) } = {}) {
  let yahooParsed = null
  let yahooErr = null
  try {
    yahooParsed = await fetchYahooEvents(fetchImpl, yahoo, sleep)
  } catch (e) {
    yahooErr = e
  }

  const emCode = eastmoneyBonusCode(id)
  let backup = null
  let backupErr = null
  if (emCode) {
    try {
      backup = await fetchEastmoneyBonus(fetchImpl, id, sleep)
    } catch (e) {
      backupErr = e
    }
  }

  if (yahooParsed) {
    const since = new Date(Date.parse(`${today}T00:00:00Z`) - DIVIDEND_YEARS * 365 * 864e5).toISOString().slice(0, 10)
    const warning = backup ? diffCorporateActions(yahooParsed, backup, { since }) : null
    return { parsed: yahooParsed, source: SOURCE_YAHOO, warning, yahooErr, backupErr }
  }
  if (backup) {
    return {
      parsed: backup,
      source: SOURCE_EASTMONEY,
      warning: yahooErr ? `Yahoo 失败已用东财：${yahooErr.message}` : null,
      yahooErr,
      backupErr,
    }
  }
  throw yahooErr ?? backupErr ?? new Error('无可用公司行动来源')
}

export async function run({
  fetchImpl = fetch,
  now = new Date(),
  out = DEFAULT_OUT,
  splitsOut = out === DEFAULT_OUT ? SPLITS_OUT : null,
  log = console.log,
  sleep = ms => new Promise(r => setTimeout(r, ms)),
  all = false,
  budget = 450,
  universe = loadUniverse(),
  concurrency = 3,
} = {}) {
  const today = now.toISOString().slice(0, 10)
  let previous = {}
  try { previous = readDataset(out, null).data?.securities ?? {} } catch (e) { log(`旧文件读不了，按首跑处理：${e.message}`) }
  const ids = [...universe.keys()].sort()
  const due = all ? ids : pickDue(ids, previous, today, { budget })
  const data = Object.fromEntries(ids.filter(id => previous[id]).map(id => [id, previous[id]]))
  let next = 0
  let ok = 0
  let failed = 0
  let backupUsed = 0
  let warned = 0
  let lastYahooFetch = null
  let lastEmFetch = null
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (next < due.length) {
      const id = due[next++]
      try {
        const resolved = await resolveEvents(fetchImpl, id, universe.get(id), sleep, { today })
        if (resolved.source === SOURCE_YAHOO) lastYahooFetch = new Date().toISOString()
        if (resolved.source === SOURCE_EASTMONEY || resolved.warning) lastEmFetch = new Date().toISOString()
        if (resolved.source === SOURCE_EASTMONEY) backupUsed++
        const entry = buildEntry(resolved.parsed, today, { source: resolved.source, warning: resolved.warning })
        if (entry.warning) warned++
        data[id] = entry
        ok++
      } catch (e) {
        failed++
        const prev = previous[id]
        // 失败只记 attemptedAt + err，不改 lastSuccessfulAt / checkedAt，避免 asOf / oldestCheck 被失败推进
        data[id] = prev
          ? { ...prev, attemptedAt: today, err: e.message }
          : {
              ccy: null,
              s: [],
              d: [],
              ttm: null,
              source: null,
              lastSuccessfulAt: null,
              attemptedAt: today,
              checkedAt: null,
              err: e.message,
            }
      }
      if ((ok + failed) % 200 === 0) log(`已处理 ${ok + failed}/${due.length}（失败 ${failed}，备用 ${backupUsed}）`)
      await sleep(250)
    }
  }))
  // 证券主数据里已经没有的（退市、并入）不再保留
  const securities = Object.fromEntries(ids.filter(id => data[id]).map(id => [id, data[id]]))
  const stats = coverage(securities, ids)
  const payload = {
    notes: {
      scope: '证券主数据（security-master.json）里全部在用的股票：研究池与 A/H 对应的 H 股',
      s: '[除权日, 分子, 分母]：1 股变为 分子 ÷ 分母 股（A 股送转股也记在这里）；全部历史',
      d: `[除息日, 每股金额]：最近 ${DIVIDEND_YEARS} 年；金额按之后拆股调整后的每股金额，币种见 ccy`,
      ttm: '近 365 天除息的每股分红合计（不含预告）',
      source: `单条 source：${SOURCE_YAHOO}=Yahoo chart events；${SOURCE_EASTMONEY}=东财 F10 分红融资（Yahoo 无数据时的 A 股备用）。两源都有时以 Yahoo 为准，不一致写 warning`,
      asOf: '外壳 asOf 取全部条目里最旧的核对日：整份数据至少新到这一天（每天轮换刷新一部分）',
    },
    coverage: stats,
    securities,
  }
  const errShare = stats.universe ? stats.errors / stats.universe : 0
  // 个别退市 / 两源都查不到的不算整份不完整；失败超过一成或覆盖不足 98% 才标 partial
  const status = errShare > 0.1 || stats.covered < stats.universe * 0.98 ? 'partial' : 'complete'
  const source = [
    { id: 'yahoo-chart-events', url: `${CHART}{symbol}?range=max&interval=3mo&events=div,split`, fetchedAt: lastYahooFetch },
    { id: 'eastmoney-bonus-financing', url: `${EASTMONEY_BONUS}?code={SH|SZ}{code}`, fetchedAt: lastEmFetch },
  ]
  const written = writeDatasetFile(out, payload, { asOf: stats.oldestCheck, source, status })
  if (splitsOut) writeFileSync(splitsOut, `${JSON.stringify(recentSplits(securities), null, 1)}\n`)
  log(`${written ? '已写入' : '内容未变'} ${out}：本次 ${due.length} 只（成功 ${ok}、失败 ${failed}、东财备用 ${backupUsed}、交叉告警 ${warned}）；覆盖 ${stats.covered}/${stats.universe}，有拆股 ${stats.withSplits}、有分红 ${stats.withDividends}，最旧核对日 ${stats.oldestCheck}，status=${status}`)
  return { ok: ok > 0 || due.length === 0, written, status, stats, failed, backupUsed, warned }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2)
  const arg = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined }
  const result = await run({ out: arg('--out') ? resolve(arg('--out')) : DEFAULT_OUT, all: args.includes('--all'), budget: arg('--budget') ? Number(arg('--budget')) : 450 })
  if (!result.ok) process.exitCode = 1
}
