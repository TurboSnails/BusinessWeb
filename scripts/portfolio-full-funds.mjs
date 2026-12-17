// 境内 ETF 真实中报/年报完整股票持仓（东财 FundArchivesDatas jjcc topline=10000，非指数成分、非季报前十）。
// 运行：node scripts/portfolio-full-funds.mjs [--out path] [--sources DIR] [--domestic path] [--offline]
// --offline：只读 --sources 下已存 HTML，不联网。
// 仅取 asOf 为 06-30/12-31 且行数>10 的表；按表头列序读占净值；允许真实 0.00% 尾股；部分未解析不冒充完整。
// 复跑合并：同一 symbol 仅当新 asOf 严格更新时才覆盖。
import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { fetchText } from './lib/http.mjs'
import {
  currencyFromMarket,
  isKoreaFundName,
  mergeFundEntry,
  parseWeightPct,
} from './portfolio-cn-funds.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const DEFAULT_OUT = join(ROOT, 'data-raw/portfolio-risk/full.json')
export const DEFAULT_DOMESTIC = join(ROOT, 'data-raw/portfolio-risk/domestic.json')
export const FULL_PERIOD = /-(06-30|12-31)$/
export const MIN_FULL_ROWS = 11
/** 权重合计超过 1+该容差即拒绝（浮点，不是 2% 宽松带） */
export const WEIGHT_SUM_EPS = 1e-9
/** 低频间隔，避免打爆东财 */
export const DEFAULT_SLEEP_MS = 900

/** 明确韩股名；不含「三星电气/三星医疗」等 A 股 */
export const KOREA_STOCK_RE = /海力士|Hynix|SK\s*海力士|Samsung\s*Elec|하이닉스|삼성전자/i

export const JJCC_FULL_URL = (code, year, month) =>
  `https://fundf10.eastmoney.com/FundArchivesDatas.aspx?type=jjcc&code=${encodeURIComponent(code)}&topline=10000&year=${year}&month=${month}`

/** 优先探测的中报/年报请求序：先 2026-06，再回退上年年报/中报 */
export function fullFetchPlan(now = new Date()) {
  const y = now.getUTCFullYear()
  const plan = [
    { year: y, month: 6 },
    { year: y - 1, month: 12 },
    { year: y - 1, month: 6 },
    { year: y - 2, month: 12 },
  ]
  const seen = new Set()
  return plan.filter((p) => {
    const k = `${p.year}-${p.month}`
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

export function loadDomesticUniverse(path = DEFAULT_DOMESTIC) {
  if (!existsSync(path)) throw new Error(`缺少 domestic 清单：${path}`)
  const data = JSON.parse(readFileSync(path, 'utf8'))
  const funds = Array.isArray(data.funds) ? data.funds : []
  return funds
    .map((f) => ({
      symbol: String(f.symbol ?? '').padStart(6, '0'),
      name: f.name || String(f.symbol ?? ''),
    }))
    .filter((f) => /^\d{6}$/.test(f.symbol))
}

function stripTags(html) {
  return String(html ?? '')
    .replace(/<br\s*\/?>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .trim()
}

function extractBoxes(text) {
  const raw = String(text ?? '')
  const parts = raw.split(/<div class='box'>/).slice(1)
  return parts.length ? parts : raw.includes('股票投资明细') ? [raw] : []
}

/** 表头列名 → 下标；占净值必须按列序取，禁止扫第一个百分号（涨跌幅陷阱） */
export function parseTheadColumns(theadHtml) {
  const ths = [...String(theadHtml ?? '').matchAll(/<th[^>]*>(.*?)<\/th>/gs)].map((m) =>
    stripTags(m[1]).replace(/\s+/g, ''),
  )
  const find = (pred) => ths.findIndex(pred)
  const seq = find((t) => t.includes('序号'))
  const code = find((t) => t.includes('股票代码'))
  const name = find((t) => t.includes('股票名称'))
  const weight = find((t) => t.includes('占净值'))
  return { ths, seq, code, name, weight }
}

/**
 * @param {string} rowHtml
 * @param {{ fundName?: string, cols?: ReturnType<typeof parseTheadColumns> }} [opts]
 */
export function parseFullHoldingRow(rowHtml, { fundName = '', cols = null } = {}) {
  const row = String(rowHtml ?? '')
  const cells = [...row.matchAll(/<td[^>]*>(.*?)<\/td>/gs)].map((m) => m[1])
  if (cells.length < 3) return { skip: true, reason: 'short-row' }

  const linked = row.match(/unify\/r\/(\d+)\.([A-Za-z0-9]+)/)
  const codeIdx = cols?.code >= 0 ? cols.code : 1
  const nameIdx = cols?.name >= 0 ? cols.name : 2
  const plainCode =
    row.match(/data-texch=(?:''|"")[^>]*>([A-Za-z0-9]+)</)?.[1] ||
    stripTags(cells[codeIdx] ?? '').match(/^([A-Za-z0-9]+)$/)?.[1]

  let market = null
  let code = null
  let stockName = null
  if (linked) {
    market = linked[1]
    code = linked[2]
    const both = [...row.matchAll(/unify\/r\/\d+\.[A-Za-z0-9]+[^>]*>([^<]*)<\/a>/g)]
    stockName = stripTags(both[1]?.[1] || both[0]?.[1] || cells[nameIdx] || code)
  } else if (plainCode) {
    code = plainCode
    stockName = stripTags(cells[nameIdx] || code)
  } else {
    return { skip: true, reason: 'no-code' }
  }

  let weightText = null
  if (cols && cols.weight >= 0) {
    if (cols.weight >= cells.length) {
      return { skip: true, reason: 'no-weight', symbol: code, name: stockName }
    }
    weightText = stripTags(cells[cols.weight])
  } else {
    // 无表头时保守：只认纯 `N%` 且优先最后出现的净值列形态；测试应传 cols
    for (let i = cells.length - 1; i >= 0; i--) {
      const t = stripTags(cells[i])
      if (/^-?\d+(?:\.\d+)?%$/.test(t)) {
        weightText = t
        break
      }
    }
  }
  if (!weightText || !/^-?\d+(?:\.\d+)?%$/.test(weightText)) {
    return { skip: true, reason: 'no-weight', symbol: code, name: stockName }
  }

  const weight = parseWeightPct(weightText)
  if (weight == null || weight < 0 || weight > 1) {
    return { skip: true, reason: 'bad-weight', symbol: code, name: stockName }
  }

  let currency = null
  if (market != null && market !== '') {
    currency = currencyFromMarket(market)
  }
  if (!currency) {
    return {
      skip: true,
      reason: market ? 'unknown-market' : 'no-market',
      symbol: code,
      name: stockName,
      weight,
      market,
    }
  }

  if (KOREA_STOCK_RE.test(stockName) || /中韩|韩股|韩国|KOSPI|KRX/i.test(fundName)) {
    return { skip: true, reason: 'korea-name', symbol: code, name: stockName, weight }
  }

  return {
    symbol: code,
    currency,
    name: stockName,
    weight,
    market,
    zeroWeight: weight === 0,
  }
}

/** 序号允许尾注 `83*`；取前导整数校验连续 */
export function parseSeqNumber(text) {
  const m = String(text ?? '')
    .trim()
    .match(/^(\d+)/)
  return m ? Number(m[1]) : null
}

function assertContinuousSeq(rows, cols, symbol) {
  const seqIdx = cols?.seq >= 0 ? cols.seq : 0
  for (let i = 0; i < rows.length; i++) {
    const cells = [...rows[i].matchAll(/<td[^>]*>(.*?)<\/td>/gs)].map((m) => m[1])
    const raw = stripTags(cells[seqIdx] ?? '')
    const n = parseSeqNumber(raw)
    if (n == null || n !== i + 1) {
      throw new Error(`${symbol}：持仓序号不连续（期望 ${i + 1}，得 ${raw || '?'}）`)
    }
  }
}

/**
 * 解析东财完整中报/年报 HTML：只选最新 06-30/12-31 且行数>10 的表。
 * 有未解析行时 complete=false（部分），不整表丢弃。
 */
export function parseFullFundArchivesHtml(text, { symbol, sourceUrl } = {}) {
  const boxes = extractBoxes(text)
  if (!boxes.length) throw new Error(`${symbol ?? '?'}：东财 jjcc 无 box`)

  const candidates = []
  for (const html of boxes) {
    if (!html.includes('股票投资明细')) continue
    const boxCode = html.match(/fund\.eastmoney\.com\/(\d{6})\.html/)?.[1]
    if (symbol && boxCode && boxCode !== symbol) {
      throw new Error('基金代码与请求不一致')
    }
    if (symbol && !boxCode) {
      throw new Error(`${symbol}：箱内缺少基金链接代码`)
    }

    const asOfMatch = html.match(/截止至：\s*<font[^>]*>(\d{4}-\d{2}-\d{2})<\/font>/)
    if (!asOfMatch) continue
    const asOf = asOfMatch[1]
    if (!FULL_PERIOD.test(asOf)) continue
    if (asOf > new Date().toISOString().slice(0, 10)) continue

    const nameMatch = html.match(/title='([^']+)'/)
    const name = nameMatch?.[1] ?? symbol ?? ''
    const thead = html.match(/<thead>([\s\S]*?)<\/thead>/)?.[1] ?? ''
    const cols = parseTheadColumns(thead)
    if (cols.code < 0 || cols.weight < 0) continue

    const tbody = html.match(/<tbody>([\s\S]*?)<\/tbody>/)
    if (!tbody) continue
    const rows = [...tbody[1].matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map((m) => m[1])
    if (rows.length < MIN_FULL_ROWS) continue
    candidates.push({ html, asOf, name, rows, cols, boxCode })
  }

  if (!candidates.length) {
    return { skip: true, symbol: String(symbol), reason: 'no-complete-mid-or-annual' }
  }
  candidates.sort((a, b) => (a.asOf < b.asOf ? 1 : a.asOf > b.asOf ? -1 : 0))
  const best = candidates[0]
  if (symbol && best.boxCode !== symbol) throw new Error('基金代码与请求不一致')
  if (isKoreaFundName(best.name)) {
    return { skip: true, symbol: String(symbol), name: best.name, asOf: best.asOf, reason: 'korea-fund' }
  }

  assertContinuousSeq(best.rows, best.cols, symbol)

  const members = []
  const skipped = []
  let tailRoundedCount = 0

  for (const row of best.rows) {
    const parsed = parseFullHoldingRow(row, { fundName: best.name, cols: best.cols })
    if (parsed.skip) {
      skipped.push({
        symbol: parsed.symbol ?? null,
        name: parsed.name ?? null,
        reason: parsed.reason,
      })
      if (parsed.weight === 0) tailRoundedCount += 1
      continue
    }
    if (parsed.zeroWeight) tailRoundedCount += 1
    members.push({
      symbol: parsed.symbol,
      currency: parsed.currency,
      name: parsed.name,
      weight: parsed.weight,
    })
  }

  const reportedCount = best.rows.length
  const unparsedCount = skipped.length
  const complete = unparsedCount === 0

  if (!members.length) {
    return {
      skip: true,
      symbol: String(symbol),
      name: best.name,
      asOf: best.asOf,
      reason: unparsedCount === reportedCount ? 'market-unclear-table' : 'no-usable-members',
      reportedCount,
      unparsedCount,
      tailRoundedCount,
      complete: false,
    }
  }

  const keys = members.map((m) => `${m.currency}:${m.symbol}`)
  if (new Set(keys).size !== keys.length) throw new Error(`${symbol}：完整表持仓代码重复`)
  const weightSum = members.reduce((a, m) => a + m.weight, 0)
  if (weightSum > 1 + WEIGHT_SUM_EPS) {
    throw new Error(`${symbol}：完整表权重总和异常 ${weightSum}`)
  }
  if (members.some((m) => m.weight < 0 || m.weight > 1)) throw new Error(`${symbol}：权重越界`)

  return {
    symbol: String(symbol),
    name: best.name,
    asOf: best.asOf,
    source: sourceUrl || JJCC_FULL_URL(symbol, best.asOf.slice(0, 4), best.asOf.slice(5, 7) === '06' ? 6 : 12),
    reportedCount,
    unparsedCount,
    tailRoundedCount,
    complete,
    members,
    skipped,
    weightSum: Math.round(weightSum * 1e6) / 1e6,
  }
}

function stripMeta(f) {
  return {
    symbol: String(f.symbol),
    name: f.name,
    asOf: f.asOf,
    source: f.source,
    reportedCount: f.reportedCount,
    unparsedCount: f.unparsedCount ?? 0,
    tailRoundedCount: f.tailRoundedCount ?? 0,
    complete: f.complete === true,
    members: f.members.map((m) => ({
      symbol: String(m.symbol),
      currency: m.currency,
      name: m.name,
      weight: m.weight,
    })),
  }
}

export function mergeFullFunds(previousFunds, incomingFunds) {
  const map = new Map()
  for (const f of previousFunds ?? []) {
    if (f?.symbol) map.set(String(f.symbol), stripMeta(f))
  }
  for (const f of incomingFunds ?? []) {
    if (!f?.symbol || !f.asOf || !f.members?.length) continue
    const sym = String(f.symbol)
    const next = stripMeta(f)
    const prev = map.get(sym)
    map.set(sym, prev ? mergeFundEntry(prev, next) : next)
  }
  return [...map.values()].sort((a, b) => a.symbol.localeCompare(b.symbol))
}

/** 离线原件：优先 symbol-YYYY-06.html，否则同 symbol 最新文件名 */
export function findOfflineSource(sourcesDir, symbol) {
  if (!sourcesDir || !existsSync(sourcesDir)) return null
  const files = readdirSync(sourcesDir)
    .filter((f) => f.startsWith(`${symbol}-`) && f.endsWith('.html'))
    .sort()
  if (!files.length) return null
  const prefer = files.filter((f) => /-20\d{2}-06\.html$/.test(f))
  const pick = prefer.at(-1) || files.at(-1)
  return join(sourcesDir, pick)
}

async function fetchFullJjcc(fetchImpl, code, year, month, sleep, sleepMs) {
  const url = JJCC_FULL_URL(code, year, month)
  const text = await fetchText(url, {
    fetchImpl,
    headers: { Referer: 'https://fundf10.eastmoney.com/' },
    userAgent: 'Mozilla/5.0',
    timeoutMs: 45_000,
    retries: 2,
  })
  await sleep(sleepMs)
  return { url, text }
}

/**
 * @param {{ sourcesDir?: string|null, offline?: boolean }} [opts]
 */
export async function run({
  fetchImpl = fetch,
  out = DEFAULT_OUT,
  domesticPath = DEFAULT_DOMESTIC,
  universe = null,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  sleepMs = DEFAULT_SLEEP_MS,
  log = console.log,
  write = true,
  sourcesDir = null,
  fetchPlan = null,
  offline = false,
} = {}) {
  const list = universe ?? loadDomesticUniverse(domesticPath)
  let previous = { funds: [] }
  if (existsSync(out)) {
    try {
      previous = JSON.parse(readFileSync(out, 'utf8'))
    } catch (e) {
      throw new Error(`旧清单无法读取，保留原文件：${e.message}`)
    }
  }

  if (offline && !sourcesDir) throw new Error('--offline 需要 --sources 目录')

  const plan = fetchPlan ?? fullFetchPlan()
  const fetched = []
  const gaps = []
  const coverage = { live: [], failed: [] }
  const excluded = new Set()

  if (sourcesDir && !offline) mkdirSync(sourcesDir, { recursive: true })

  for (const spec of list) {
    if (isKoreaFundName(spec.name)) {
      coverage.failed.push(spec.symbol)
      excluded.add(spec.symbol)
      gaps.push({ symbol: spec.symbol, kind: 'korea-fund', detail: spec.name })
      continue
    }

    let entry = null
    let lastErr = null

    if (offline) {
      try {
        const path = findOfflineSource(sourcesDir, spec.symbol)
        if (!path) {
          lastErr = 'offline-missing-source'
        } else {
          const text = readFileSync(path, 'utf8')
          const parsed = parseFullFundArchivesHtml(text, {
            symbol: spec.symbol,
            sourceUrl: path.replace(/\\/g, '/'),
          })
          entry = parsed
        }
      } catch (e) {
        lastErr = e.message
        log(`${spec.symbol} 离线解析失败：${e.message}`)
      }
    } else {
      for (const { year, month } of plan) {
        try {
          const { url, text } = await fetchFullJjcc(fetchImpl, spec.symbol, year, month, sleep, sleepMs)
          if (sourcesDir) {
            const dest = join(sourcesDir, `${spec.symbol}-${year}-${String(month).padStart(2, '0')}.html`)
            writeFileSync(dest, text, 'utf8')
          }
          const parsed = parseFullFundArchivesHtml(text, { symbol: spec.symbol, sourceUrl: url })
          if (parsed?.skip) {
            lastErr = parsed.reason
            if (parsed.reason === 'korea-fund') {
              entry = parsed
              break
            }
            continue
          }
          entry = parsed
          break
        } catch (e) {
          lastErr = e.message
          log(`${spec.symbol} ${year}-${month} 失败：${e.message}`)
        }
      }
    }

    if (entry?.skip) {
      coverage.failed.push(spec.symbol)
      excluded.add(spec.symbol)
      gaps.push({
        symbol: spec.symbol,
        kind: entry.reason,
        detail: entry.name || entry.reason,
        reportedCount: entry.reportedCount,
        unparsedCount: entry.unparsedCount,
        complete: false,
      })
      continue
    }
    if (!entry) {
      coverage.failed.push(spec.symbol)
      gaps.push({ symbol: spec.symbol, kind: 'fetch-or-parse', detail: lastErr || 'miss' })
      continue
    }

    fetched.push(entry)
    coverage.live.push(spec.symbol)
    if (entry.unparsedCount) {
      gaps.push({
        symbol: spec.symbol,
        kind: 'partial-unparsed',
        count: entry.unparsedCount,
        complete: false,
        items: entry.skipped?.slice(0, 20),
      })
    }
  }

  const prevClean = (previous.funds ?? []).filter(
    (f) => !excluded.has(String(f.symbol)) && !isKoreaFundName(f.name),
  )
  const funds = mergeFullFunds(prevClean, fetched)
  const partialCount = funds.filter((f) => !f.complete).length
  const payload = {
    funds,
    meta: {
      generatedAt: new Date().toISOString(),
      universeSize: list.length,
      coverage: {
        live: coverage.live.length,
        failed: coverage.failed.length,
        partial: partialCount,
        liveSymbols: coverage.live,
        failedSymbols: coverage.failed,
      },
      gaps,
      note: '中报/年报股票表（06-30/12-31，行数>10）；complete=false 表示有未解析行（部分，不冒充完整）；允许真实 0.00% 尾股；asOf 为持仓截止日',
    },
  }

  if (write) {
    const prevFunds = previous.funds ?? []
    if (JSON.stringify(funds) !== JSON.stringify(prevFunds)) {
      mkdirSync(dirname(out), { recursive: true })
      writeFileSync(out, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
      log(`写入 ${out}：${funds.length} 只基金（partial=${partialCount}）`)
    } else {
      log(`无变更，跳过写入 ${out}`)
    }
  }
  return payload
}

function parseArgs(argv) {
  const outIdx = argv.indexOf('--out')
  const out = outIdx >= 0 ? resolve(argv[outIdx + 1]) : DEFAULT_OUT
  const srcIdx = argv.indexOf('--sources')
  const sourcesDir = srcIdx >= 0 ? resolve(argv[srcIdx + 1]) : null
  const domIdx = argv.indexOf('--domestic')
  const domesticPath = domIdx >= 0 ? resolve(argv[domIdx + 1]) : DEFAULT_DOMESTIC
  const offline = argv.includes('--offline')
  return { out, sourcesDir, domesticPath, offline }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { out, sourcesDir, domesticPath, offline } = parseArgs(process.argv.slice(2))
  const result = await run({ out, sourcesDir, domesticPath, offline })
  const { coverage } = result.meta
  console.log(
    `覆盖 live=${coverage.live} failed=${coverage.failed} partial=${coverage.partial} / universe=${result.meta.universeSize}`,
  )
  if (!coverage.live) throw new Error('本次未取得任何完整中报/年报，需核查来源')
  if (coverage.failedSymbols?.length) console.log(`缺口：${coverage.failedSymbols.join(',')}`)
}
