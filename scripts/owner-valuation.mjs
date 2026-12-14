// 作者持仓（src/features/investment-plan/ownerPortfolio.ts）每只的市盈率、远期市盈率、下次财报日，加标普 500 的对照，
// 写到 public/data/owner-valuation.json，给 /invest/my-plan 的「估值与财报」表用。
// 个股：Yahoo Finance（yfinance 1.8.0）的 trailingEps / forwardEps / earningsTimestampStart；某只取不到就保留上一次的值并标 stale。
// 标普 500：History of Market（CC BY 4.0）——过去 12 个月市盈率按成分股市值加权逐日自算，远期市盈率是它自算的 FY1/FY2 混合口径。
// 由 .github/workflows/portfolio-prices.yml 每个交易日收盘后跑一次。
import { readFile, writeFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const OWNER_FILE = resolve(ROOT, 'src/features/investment-plan/ownerPortfolio.ts')
const OUT_FILE = resolve(ROOT, 'public/data/owner-valuation.json')
const SPX_URL = 'https://historyofmarket.com/api/sp500/forward-pe.json'
const FX_SYMBOL = 'HKD=X'

/**
 * 港股 ADR：Yahoo 的 ADR 行没有远期盈利、财报日也常过期，改用港股本身的每股盈利和财报日，
 * 换算成每份 ADR 的美元：EPS(ADR) = EPS(港股，港元) × 每份 ADR 对应股数 ÷ 美元兑港元。价格仍用 ADR 自己的。
 */
export const ADR_PROXY = {
  TCEHY: { hk: '0700.HK', ratio: 1 },
  SOTGY: { hk: '2382.HK', ratio: 10 },
}

/** 从 ownerPortfolio.ts 的 OWNER_LINES 里读代码（只认 `code: 'XXX'`，加密资产不取估值） */
export function ownerCodes(source) {
  const block = source.slice(source.indexOf('export const OWNER_LINES'))
  const end = block.indexOf('\n]')
  const lines = (end >= 0 ? block.slice(0, end) : block).split('\n')
  return lines.filter(l => !l.includes("kind: 'crypto'")).map(l => /code: '([A-Z0-9.-]+)'/.exec(l)?.[1]).filter(Boolean)
}

const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const round = (v, d) => (v === null ? null : Math.round(v * 10 ** d) / 10 ** d)

/** 一只股票：Yahoo 原始字段 → 页面用的条目；下次财报日早于今天就当作还没公布（null） */
export function buildItem(raw, previous, today) {
  if (!raw || raw.error || num(raw.price) === null) {
    return previous ? { ...previous, status: 'stale', statusNote: raw?.error ?? 'Yahoo 未返回此代码' } : { status: 'missing', statusNote: raw?.error ?? 'Yahoo 未返回此代码' }
  }
  const next = typeof raw.earningsStart === 'string' && raw.earningsStart >= today ? raw.earningsStart : null
  return {
    status: 'ok',
    price: round(num(raw.price), 4),
    trailingEps: round(num(raw.trailingEps), 4),
    forwardEps: round(num(raw.forwardEps), 4),
    nextEarnings: next,
    nextEarningsEstimate: next ? Boolean(raw.earningsEstimate) : null,
  }
}

/** ADR 行：价格用 ADR 的，盈利与财报日换成港股本身的（港元 → 美元）；港股或汇率缺了就保持 ADR 原样 */
export function applyAdrProxy(raw, proxy = ADR_PROXY, fxSymbol = FX_SYMBOL) {
  const fx = num(raw?.[fxSymbol]?.price)
  const out = { ...raw }
  for (const [code, { hk, ratio }] of Object.entries(proxy)) {
    const adr = raw?.[code], base = raw?.[hk]
    if (!adr || adr.error || !base || base.error || fx === null || fx <= 0) continue
    const conv = v => (num(v) === null ? null : (v * ratio) / fx)
    out[code] = { ...adr, trailingEps: conv(base.trailingEps), forwardEps: conv(base.forwardEps), earningsStart: base.earningsStart ?? null, earningsEstimate: Boolean(base.earningsEstimate) }
  }
  return out
}

/** History of Market 的标普 500 文件 → { trailing, forward, asOf }；读不到返回 null */
export function spxFromHom(body) {
  const trailing = num(body?.current?.trailing)
  const forward = num(body?.current?.forwardOwn)
  const lastOf = arr => (Array.isArray(arr) && arr.length ? arr.at(-1)?.date ?? null : null)
  if (trailing === null || forward === null) return null
  return { trailing, forward, trailingAsOf: lastOf(body.trailing), forwardAsOf: lastOf(body.forwardOwn), updated: typeof body.updated === 'string' ? body.updated : null }
}

function runCommand(command, input) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, { cwd: ROOT, shell: true, stdio: ['pipe', 'pipe', 'pipe'] })
    let stdout = '', stderr = ''
    child.stdout.setEncoding('utf8').on('data', x => { stdout += x })
    child.stderr.setEncoding('utf8').on('data', x => { stderr += x })
    child.on('error', reject)
    child.on('close', code => (code === 0 ? resolvePromise(stdout) : reject(new Error(`采集命令退出 ${code}: ${stderr.slice(-300)}`))))
    child.stdin.end(JSON.stringify(input))
  })
}

async function readJson(path, fallback) {
  try { return JSON.parse(await readFile(path, 'utf8')) } catch (e) { if (e.code === 'ENOENT') return fallback; throw e }
}

export async function main({ fetchImpl = fetch, now = () => new Date() } = {}) {
  const codes = ownerCodes(await readFile(OWNER_FILE, 'utf8'))
  const previous = await readJson(OUT_FILE, { items: {} })
  const today = now().toISOString().slice(0, 10)
  const yfCommand = process.env.OWNER_VALUATION_YF_CMD || 'uv run --python 3.12 --with yfinance==1.8.0 python scripts/owner-valuation-yf.py'
  let raw = {}
  let failures = 0
  const extra = [...new Set(codes.filter(c => ADR_PROXY[c]).map(c => ADR_PROXY[c].hk))]
  const symbols = extra.length ? [...codes, ...extra, FX_SYMBOL] : codes
  try { raw = applyAdrProxy(JSON.parse(await runCommand(yfCommand, { symbols }))) } catch (e) { console.error(String(e?.message ?? e)); failures++ }
  const items = {}
  for (const code of codes) {
    items[code] = buildItem(raw[code], previous.items?.[code], today)
    if (items[code].status !== 'ok') failures++
  }
  let spx = null
  try {
    const res = await fetchImpl(SPX_URL, { headers: { accept: 'application/json' } })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    spx = spxFromHom(await res.json())
  } catch (e) { console.error(`标普 500 市盈率读取失败：${String(e?.message ?? e)}`) }
  if (!spx) { spx = previous.spx ? { ...previous.spx, stale: true } : null; failures++ }
  const body = {
    schemaVersion: 1,
    generatedAt: now().toISOString(),
    asOf: today,
    sources: {
      stocks: 'Yahoo Finance（yfinance 1.8.0）：trailingEps、forwardEps、earningsTimestampStart；港股 ADR（TCEHY、SOTGY）的盈利与财报日取港股本身，按 HKD=X 换成每份 ADR 的美元',
      spx: `History of Market（historyofmarket.com，CC BY 4.0）：${SPX_URL}`,
    },
    items,
    spx,
  }
  await writeFile(OUT_FILE, `${JSON.stringify(body, null, 1)}\n`)
  if (failures) process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main()
