// 作者持仓（src/features/investment-plan/ownerAllocation.json）每只的市盈率、远期市盈率、下次财报日，加标普 500 的对照，
// 写到 public/data/owner-valuation.json，给 /invest/my-plan 的「估值与财报」表用。
// 个股：Yahoo Finance（yfinance 1.8.0）的 trailingEps / forwardEps / earningsTimestampStart；某只取不到就保留上一次的值并标 stale。
// 标普 500：History of Market（CC BY 4.0）——过去 12 个月市盈率按成分股市值加权逐日自算，远期市盈率是它自算的 FY1/FY2 混合口径。
// 由 .github/workflows/portfolio-prices.yml 每个交易日收盘后跑一次。
import { readFile, writeFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { latestReadySession } from './lib/trading-calendar.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const OWNER_FILE = resolve(ROOT, 'src/features/investment-plan/ownerAllocation.json')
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

// 只抓取启用的公司，白银信托没有企业市盈率和财报。
export function ownerCodes(source) {
  return JSON.parse(source).groups.flatMap(group => group.members.filter(m => !m.kind).map(m => m.code))
}

const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const round = (v, d) => (v === null ? null : Math.round(v * 10 ** d) / 10 ** d)

export function confirmedClose(series, code, through) {
  if (series?.symbol !== code || series.seriesStatus !== 'ok' || !Array.isArray(series.dates)) return null
  // 文件过大时不存 close（shouldDropClose）；最后一个交易日之后没有分红，复权价就是收盘价
  const closes = series.close ?? series.adjClose
  if (closes?.length !== series.dates.length) return null
  // 旧采集文件可能在当天盘中生成；即使次日再读取，也不能把那一根升格为收盘。
  const fetched = new Date(series.fetchedAt)
  if (!Number.isFinite(fetched.getTime())) return null
  const observedThrough = latestReadySession('us', fetched, '16:30')
  for (let i = series.dates.length - 1; i >= 0; i--) {
    const date = series.dates[i]
    if (/^\d{4}-\d{2}-\d{2}$/.test(date) && date <= through && date <= observedThrough && date <= series.asOf && num(closes[i]) > 0) {
      return !series.close && i < series.dates.length - 1 ? null : { price: closes[i], priceAsOf: date }
    }
  }
  return null
}

/** 收盘与盈利资料各自更新，只有带交易日的旧收盘可以沿用。 */
export function buildItem(raw, previous, today, close) {
  const priorPrice = previous?.priceAsOf && num(previous.price) > 0
    ? { price: previous.price, priceAsOf: previous.priceAsOf } : null
  const mark = priorPrice && (!close || close.priceAsOf < priorPrice.priceAsOf) ? priorPrice : close
  const price = { price: round(num(mark?.price), 4), priceAsOf: mark?.priceAsOf ?? null }
  if (!raw || raw.error) {
    return { ...previous, ...price, status: previous || mark ? 'stale' : 'missing', statusNote: raw?.error ?? 'Yahoo 未返回此代码' }
  }
  const next = typeof raw.earningsStart === 'string' && raw.earningsStart >= today ? raw.earningsStart : null
  return {
    status: !mark ? 'missing' : mark === priorPrice ? 'stale' : 'ok',
    ...(!mark || mark === priorPrice ? { statusNote: '尚无新的已确认收盘价' } : {}),
    ...price, fundamentalsAsOf: today,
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
  const runAt = now()
  const today = runAt.toISOString().slice(0, 10)
  const through = latestReadySession('us', runAt, '16:30')
  const yfCommand = process.env.OWNER_VALUATION_YF_CMD || 'uv run --python 3.12 --with yfinance==1.8.0 python scripts/owner-valuation-yf.py'
  let raw = {}
  let failures = 0
  const extra = [...new Set(codes.filter(c => ADR_PROXY[c]).map(c => ADR_PROXY[c].hk))]
  const symbols = extra.length ? [...codes, ...extra, FX_SYMBOL] : codes
  try { raw = applyAdrProxy(JSON.parse(await runCommand(yfCommand, { symbols }))) } catch (e) { console.error(String(e?.message ?? e)); failures++ }
  const items = {}
  for (const code of codes) {
    let close = null
    try {
      const series = await readJson(resolve(ROOT, 'public/data/portfolio-prices', code + '.json'), null)
      close = confirmedClose(series, code, through)
    } catch (error) { console.warn(code, error.message) }
    items[code] = buildItem(raw[code], previous.items?.[code], today, close)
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
    generatedAt: runAt.toISOString(),
    asOf: today,
    sources: {
      prices: '组合行情已确认的拆股调整后收盘价，交易日见每只股票的 priceAsOf',
      stocks: 'Yahoo Finance（yfinance 1.8.0）：trailingEps、forwardEps、earningsTimestampStart',
      spx: `History of Market（historyofmarket.com，CC BY 4.0）：${SPX_URL}`,
    },
    items,
    spx,
  }
  await writeFile(OUT_FILE, `${JSON.stringify(body, null, 1)}\n`)
  if (failures) process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main()
