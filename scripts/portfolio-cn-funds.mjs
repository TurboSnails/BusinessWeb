// 境内 ETF 真实季报前十大持仓（东财 FundArchivesDatas jjcc，非指数成分）。
// 运行：node scripts/portfolio-cn-funds.mjs [--out data-raw/portfolio-risk/domestic.json] [--offline]
// --offline：只读 public/data/industry-etf-analysis-*.json 的 fundHoldings；有网时主流+仓内行业优先拉东财。
// 复跑合并：同一 symbol 仅当新 asOf 严格更新时才覆盖，禁止旧数据盖新数据。
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { fetchText } from './lib/http.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const DEFAULT_OUT = join(ROOT, 'data-raw/portfolio-risk/domestic.json')
export const DEFAULT_LOCAL = join(ROOT, 'public/data/industry-etf-analysis-2026-10-13.json')
export const JJCC_URL = (code) =>
  `https://fundf10.eastmoney.com/FundArchivesDatas.aspx?type=jjcc&code=${code}&topline=10&year=&month=`

/** 主流宽基 + 任务点名代码（六位） */
export const CORE_FUNDS = [
  { symbol: '510300', name: '沪深300ETF华泰柏瑞' },
  { symbol: '510500', name: '中证500ETF南方' },
  { symbol: '159915', name: '创业板ETF易方达' },
  { symbol: '510050', name: '上证50ETF华夏' },
  { symbol: '588000', name: '科创50ETF华夏' },
  { symbol: '159919', name: '沪深300ETF嘉实' },
]

const KOREA_NAME_RE = /三星|海力士|SK\s*海力士|Jusung|Samsung|Hynix|하이닉스|삼성/i
export const FUND_KOREA_RE = /中韩|韩股|韩国|KOSPI|KRX/i

/** 东财 unify/r 市场号 → 计价货币；无映射则未知 */
export function currencyFromMarket(market) {
  const m = String(market ?? '')
  if (m === '0' || m === '1') return 'CNY'
  if (m === '116' || m === '128') return 'HKD'
  if (m === '105' || m === '106' || m === '107') return 'USD'
  return null
}

/**
 * 有市场号：只认已知映射，未知不得回退数字码推断。
 * 无市场号：字母→USD、五位→HKD、六位→CNY；韩股名标歧义。
 */
export function inferCurrency(symbol, { name = '', fundName = '', market = null } = {}) {
  if (market != null && market !== '') {
    return currencyFromMarket(market)
  }
  const sym = String(symbol || '').trim()
  if (!sym) return null
  if (KOREA_NAME_RE.test(name) || FUND_KOREA_RE.test(fundName)) return null
  if (/^[A-Za-z]/.test(sym)) return 'USD'
  if (/^\d{5}$/.test(sym)) return 'HKD'
  if (/^\d{6}$/.test(sym)) return 'CNY'
  return null
}

export function isKoreaFundName(name) {
  return FUND_KOREA_RE.test(String(name ?? ''))
}

export function parseWeightPct(text) {
  const m = String(text ?? '').replace(/,/g, '').match(/(-?\d+(?:\.\d+)?)\s*%/)
  if (!m) return null
  const w = Number(m[1]) / 100
  if (!Number.isFinite(w) || w < 0 || w > 1) return null
  return Math.round(w * 1e6) / 1e6
}

/** 只取响应里时间最近的一期（第一个 box），前十大 */
export function parseFundArchivesHtml(text, { symbol, sourceUrl } = {}) {
  const html = String(text ?? '').split(/<div class='box'>/)[1] ?? String(text ?? '')
  const code = html.match(/fund\.eastmoney\.com\/(\d{6})\.html/)?.[1]
  if (!code || code !== symbol) throw new Error('基金代码与请求不一致')
  if (!html.includes('股票投资明细') && !html.includes('apidata')) {
    throw new Error(`${symbol ?? '?'}：东财 jjcc 无持仓明细`)
  }
  const asOfMatch = html.match(/截止至：\s*<font[^>]*>(\d{4}-\d{2}-\d{2})<\/font>/)
  if (!asOfMatch) throw new Error(`${symbol ?? '?'}：未解析到持仓截止日`)
  const asOf = asOfMatch[1]
  if (!/^\d{4}-(03-31|06-30|09-30|12-31)$/.test(asOf) || asOf>new Date().toISOString().slice(0,10))
    throw new Error('基金报告期无效')
  const nameMatch = html.match(/title='([^']+)'/)
  const name = nameMatch?.[1] ?? symbol ?? ''
  if (isKoreaFundName(name)) {
    return { skip: true, symbol: String(symbol), name, asOf, reason: 'korea-fund' }
  }

  const tbody = html.match(/<tbody>([\s\S]*?)<\/tbody>/)
  if (!tbody) throw new Error(`${symbol ?? '?'}：无持仓表体`)
  const rows = [...tbody[1].matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map((m) => m[1])
  const members = []
  const skipped = []
  for (const row of rows.slice(0,10)) {
    const cells = [...row.matchAll(/<td[^>]*>(.*?)<\/td>/gs)]
    const cell = cells.length===4 ? cells[3] : cells[6]
    const weightMatch = cell?.[1].trim().match(/^(\d+(?:\.\d+)?)%$/)
    if (!weightMatch) continue
    const weight = parseWeightPct(`${weightMatch[1]}%`)
    if (weight == null) continue

    const linked = row.match(/unify\/r\/(\d+)\.([A-Za-z0-9]+)/)
    const plainCode = row.match(/data-texch=(?:''|"")[^>]*>([A-Za-z0-9]+)</)
    let market = null
    let code = null
    let stockName = null
    if (linked) {
      market = linked[1]
      code = linked[2]
      const both = [...row.matchAll(/unify\/r\/\d+\.[A-Za-z0-9]+[^>]*>([^<]*)<\/a>/g)]
      stockName = (both[1]?.[1] || both[0]?.[1] || code).trim()
    } else if (plainCode) {
      code = plainCode[1]
      const nm = row.match(/data-texch[\s\S]*?<span>([^<]*)<\/span>/) || row.match(/line-height[^>]*>\s*<span>([^<]*)<\/span>/)
      stockName = (nm?.[1] || code).trim()
    } else {
      continue
    }
    const currency = inferCurrency(code, { name: stockName, fundName: name, market })
    if (!currency) {
      skipped.push({ symbol: code, name: stockName, reason: 'ambiguous-or-korea' })
      continue
    }
    members.push({ symbol: code, currency, name: stockName, weight })
    if (members.length >= 10) break
  }
  if (new Set(members.map(m=>m.currency+':'+m.symbol)).size!==members.length ||
    members.reduce((a,m)=>a+m.weight,0)>1 || members.some(m=>m.weight<=0)) throw new Error('基金成分或权重异常')
  if (!members.length) throw new Error(`${symbol ?? '?'}：前十大解析为空（可能均为歧义标的）`)
  return {
    symbol: String(symbol),
    name,
    asOf,
    source: sourceUrl || JJCC_URL(symbol),
    members,
    skipped,
  }
}

export function parseLocalFundHoldings(record, { sourcePath = DEFAULT_LOCAL } = {}) {
  const symbol = String(record?.code ?? '').padStart(6, '0')
  const fundName = record?.name ?? ''
  const heading = record?.fundHoldings?.heading ?? ''
  const asOfMatch = heading.match(/截止至：\s*(\d{4}-\d{2}-\d{2})/)
  if (!asOfMatch) return null
  const asOf = asOfMatch[1]
  const rows = record?.fundHoldings?.rows
  if (!Array.isArray(rows) || !rows.length) return null
  if (FUND_KOREA_RE.test(fundName) || FUND_KOREA_RE.test(heading)) {
    return { skip: true, symbol, reason: 'korea-fund-ambiguous' }
  }
  const members = []
  const skipped = []
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 7) continue
    const code = String(row[1] ?? '').trim()
    const stockName = String(row[2] ?? '').trim()
    const weight = parseWeightPct(row[6])
    if (!code || weight == null) continue
    if (KOREA_NAME_RE.test(stockName)) {
      skipped.push({ symbol: code, name: stockName, reason: 'korea-name' })
      continue
    }
    const currency = inferCurrency(code, { name: stockName, fundName })
    if (!currency) {
      skipped.push({ symbol: code, name: stockName, reason: 'ambiguous' })
      continue
    }
    members.push({ symbol: code, currency, name: stockName, weight })
    if (members.length >= 10) break
  }
  if (!members.length) return { skip: true, symbol, reason: 'no-usable-members' }
  return {
    symbol,
    name: fundName,
    asOf,
    source: sourcePath.replace(/\\/g, '/').includes('public/')
      ? sourcePath.slice(sourcePath.indexOf('public/'))
      : sourcePath,
    members,
    skipped,
  }
}

/** 新 asOf 严格更新才覆盖；同日保留已有（稳定复跑） */
export function mergeFundEntry(prev, next) {
  if (!prev) return next
  if (!next) return prev
  if (next.asOf > prev.asOf) return next
  return prev
}

export function mergeFunds(previousFunds, incomingFunds) {
  const map = new Map()
  for (const f of previousFunds ?? []) {
    if (f?.symbol) map.set(String(f.symbol), stripMeta(f))
  }
  for (const f of incomingFunds ?? []) {
    if (!f?.symbol || !f.asOf || !f.members?.length) continue
    const sym = String(f.symbol)
    map.set(sym, mergeFundEntry(map.get(sym), stripMeta(f)))
  }
  return [...map.values()].sort((a, b) => a.symbol.localeCompare(b.symbol))
}

function stripMeta(f) {
  return {
    symbol: String(f.symbol),
    name: f.name,
    asOf: f.asOf,
    source: f.source,
    members: f.members.map((m) => ({
      symbol: String(m.symbol),
      currency: m.currency,
      name: m.name,
      weight: m.weight,
    })),
  }
}

export function loadLocalIndustryRecords(path = DEFAULT_LOCAL) {
  if (!existsSync(path)) return []
  const data = JSON.parse(readFileSync(path, 'utf8'))
  return Array.isArray(data.records) ? data.records : []
}

export function buildUniverse({ localPath = DEFAULT_LOCAL, extraSymbols = [] } = {}) {
  const bySym = new Map(CORE_FUNDS.map((f) => [f.symbol, { ...f }]))
  for (const r of loadLocalIndustryRecords(localPath)) {
    const symbol = String(r.code ?? '').padStart(6, '0')
    if (!/^\d{6}$/.test(symbol)) continue
    if (!bySym.has(symbol)) bySym.set(symbol, { symbol, name: r.name || symbol })
  }
  for (const s of extraSymbols) {
    const symbol = String(s).padStart(6, '0')
    if (/^\d{6}$/.test(symbol) && !bySym.has(symbol)) bySym.set(symbol, { symbol, name: symbol })
  }
  return [...bySym.values()]
}

async function fetchJjcc(fetchImpl, code, sleep) {
  const url = JJCC_URL(code)
  const text = await fetchText(url, {
    fetchImpl,
    headers: { Referer: 'https://fundf10.eastmoney.com/' },
    userAgent: 'Mozilla/5.0',
    timeoutMs: 20_000,
    retries: 2,
  })
  await sleep(350)
  return parseFundArchivesHtml(text, { symbol: code, sourceUrl: url })
}

export async function run({
  fetchImpl = fetch,
  out = DEFAULT_OUT,
  offline = false,
  localPath = DEFAULT_LOCAL,
  universe = null,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  log = console.log,
  write = true,
} = {}) {
  const list = universe ?? buildUniverse({ localPath })
  let previous = { funds: [] }
  if (existsSync(out)) {
    try {
      previous = JSON.parse(readFileSync(out, 'utf8'))
    } catch (e) {
      throw new Error(`旧清单无法读取，保留原文件：${e.message}`)
    }
  }

  const fetched = []
  const gaps = []
  const coverage = { live: [], local: [], failed: [] }
  const excluded = new Set()

  for (const spec of list) {
    if (isKoreaFundName(spec.name)) {
      coverage.failed.push(spec.symbol)
      excluded.add(spec.symbol)
      gaps.push({ symbol: spec.symbol, kind: 'korea-fund', detail: spec.name })
      continue
    }
    if (!offline) {
      try {
        const entry = await fetchJjcc(fetchImpl, spec.symbol, sleep)
        if (entry?.skip) {
          coverage.failed.push(spec.symbol)
          excluded.add(spec.symbol)
          gaps.push({ symbol: spec.symbol, kind: 'korea-fund', detail: entry.reason || entry.name })
          continue
        }
        fetched.push(entry)
        coverage.live.push(spec.symbol)
        if (entry.skipped?.length) {
          gaps.push({ symbol: spec.symbol, kind: 'skipped-members', items: entry.skipped })
        }
        continue
      } catch (e) {
        log(`${spec.symbol} 东财失败，改本地：${e.message}`)
      }
    }
    const record = loadLocalIndustryRecords(localPath).find((r) => String(r.code) === spec.symbol)
    if (!record) {
      coverage.failed.push(spec.symbol)
      gaps.push({ symbol: spec.symbol, kind: 'missing', detail: offline ? 'offline-no-local' : 'live-and-local-miss' })
      continue
    }
    if (isKoreaFundName(record.name)) {
      coverage.failed.push(spec.symbol)
      excluded.add(spec.symbol)
      gaps.push({ symbol: spec.symbol, kind: 'korea-fund', detail: record.name })
      continue
    }
    const parsed = parseLocalFundHoldings(record, { sourcePath: localPath })
    if (!parsed || parsed.skip) {
      coverage.failed.push(spec.symbol)
      if (parsed?.reason === 'korea-fund-ambiguous') excluded.add(spec.symbol)
      gaps.push({ symbol: spec.symbol, kind: 'local-skip', detail: parsed?.reason ?? 'parse-null' })
      continue
    }
    fetched.push(parsed)
    coverage.local.push(spec.symbol)
    if (parsed.skipped?.length) gaps.push({ symbol: spec.symbol, kind: 'skipped-members', items: parsed.skipped })
  }

  const prevClean = (previous.funds ?? []).filter((f) => !excluded.has(String(f.symbol)) && !isKoreaFundName(f.name))
  const funds = mergeFunds(prevClean, fetched)
  const payload = {
    funds,
    meta: {
      generatedAt: new Date().toISOString(),
      universeSize: list.length,
      coverage: {
        live: coverage.live.length,
        local: coverage.local.length,
        failed: coverage.failed.length,
        liveSymbols: coverage.live,
        localSymbols: coverage.local,
        failedSymbols: coverage.failed,
      },
      gaps,
      note: '季报前十大，非指数成分；asOf 为持仓截止日，非公告发布日',
    },
  }

  if (write && JSON.stringify(funds)!==JSON.stringify(previous.funds)) {
    mkdirSync(dirname(out), { recursive: true })
    writeFileSync(out, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
    log(`写入 ${out}：${funds.length} 只基金`)
  }
  return payload
}

function parseArgs(argv) {
  const outIdx = argv.indexOf('--out')
  const out = outIdx >= 0 ? resolve(argv[outIdx + 1]) : DEFAULT_OUT
  const offline = argv.includes('--offline')
  return { out, offline }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { out, offline } = parseArgs(process.argv.slice(2))
  const result = await run({ out, offline })
  const { coverage } = result.meta
  console.log(
    `覆盖 live=${coverage.live} local=${coverage.local} failed=${coverage.failed} / universe=${result.meta.universeSize}`,
  )
  if (!offline && !coverage.live) throw Error('本次未取得任何在线基金报告，需核查来源')
  if (coverage.failedSymbols?.length) console.log(`缺口：${coverage.failedSymbols.join(',')}`)
}
