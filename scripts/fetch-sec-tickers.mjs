// 抓 SEC 官方代码表 company_tickers_exchange.json，只留证券主数据里的美股，写 data-raw/sec-tickers/company-tickers-exchange.json
// （docs/TODO-投资工具优化.md 3.1）。供 scripts/lib/security-master.mjs 取美股上市交易所与 EDGAR 登记名（英文长名）。
// 手动运行：主数据构建提示「美股交易所未知」或交易所与 SEC 不一致时跑一次，再 node scripts/build-security-master.mjs。
// SEC 要求 User-Agent 带联系方式；有 SEC_USER_AGENT 环境变量就用它，否则用仓库通用写法（与 dcf-prefill 相同，不含个人信息）。
//
// 用法：node scripts/fetch-sec-tickers.mjs
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { SEC_TICKERS_FILE, buildSecurityMaster, loadMasterInputs } from './lib/security-master.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const URL_SEC = 'https://www.sec.gov/files/company_tickers_exchange.json'
const UA = process.env.SEC_USER_AGENT || 'BusinessWeb DCF research contact@example.org'

/** SEC 表（fields: cik,name,ticker,exchange）→ 只留 codes 里的代码 */
export function pickTickers(secDoc, codes) {
  const idx = Object.fromEntries((secDoc.fields ?? []).map((f, i) => [f, i]))
  const want = new Set(codes)
  const out = {}
  for (const row of secDoc.data ?? []) {
    const ticker = String(row[idx.ticker] ?? '').toUpperCase()
    if (!want.has(ticker) || out[ticker]) continue // 同一代码多行时取第一行（SEC 表按市值排序）
    out[ticker] = { cik: row[idx.cik], name: row[idx.name], exchange: row[idx.exchange] ?? null }
  }
  return out
}

export function serializeSecTickers(doc) {
  const { tickers, ...head } = doc
  const rows = Object.keys(tickers).sort().map(k => `${JSON.stringify(k)}:${JSON.stringify(tickers[k])}`)
  return `{${JSON.stringify(head).slice(1, -1)},"tickers":{\n${rows.join(',\n')}\n}}\n`
}

async function main() {
  const master = buildSecurityMaster(loadMasterInputs(ROOT))
  const codes = master.records.filter(r => r.market === 'US' && r.assetType === 'stock').map(r => r.code)
  const res = await fetch(URL_SEC, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(30000) })
  if (!res.ok) throw new Error(`HTTP ${res.status} ${URL_SEC}`)
  const tickers = pickTickers(await res.json(), codes)
  const missing = codes.filter(c => !tickers[c]).sort()
  const doc = {
    source: URL_SEC,
    fetchedAt: new Date().toISOString(),
    note: 'SEC EDGAR 官方代码表（cik、EDGAR 登记名、上市交易所），只收证券主数据里的美股；missing 为 SEC 表里没有的代码（多为已退市、被并购或改名）。',
    count: Object.keys(tickers).length,
    missing,
    tickers,
  }
  const file = join(ROOT, SEC_TICKERS_FILE)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, serializeSecTickers(doc))
  console.log(`[sec-tickers] ${doc.count} / ${codes.length} 只美股；SEC 表里没有：${missing.join(' ') || '无'}`)
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) await main()
