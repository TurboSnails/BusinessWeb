// 分红与拆股 public/data/corporate-actions.json（TODO 3.7）：证券主数据里全部在用的股票（约 1660 只，三地），Yahoo 事件接口。
// 为什么另建、范围、格式与来源风险见 scripts/lib/corporate-actions.mjs 文件头。
// 运行：node scripts/corporate-actions.mjs [--all] [--budget N] [--out public/data/corporate-actions.json]
//   默认每次刷新 450 只「最久没核对」的（超过 5 天才算到期），company-refresh.yml 每个工作日跑一次，约 4 个工作日轮完一遍；
//   --all 无视到期与额度全量刷新（本地首跑、换源后用）。单只失败保留上次成功的事件并记 err；失败占比超过一成标 partial。
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { readDataset } from './lib/dataset-envelope.mjs'
import { writeDatasetFile } from './lib/dataset-specs.mjs'
import { DIVIDEND_YEARS, buildEntry, coverage, parseYahooEvents, pickDue } from './lib/corporate-actions.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const DEFAULT_OUT = join(ROOT, 'public/data/corporate-actions.json')
const MASTER = join(ROOT, 'public/data/security-master.json')
const CHART = 'https://query1.finance.yahoo.com/v8/finance/chart/'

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

async function fetchEvents(fetchImpl, yahoo, sleep) {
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

export async function run({ fetchImpl = fetch, now = new Date(), out = DEFAULT_OUT, log = console.log, sleep = ms => new Promise(r => setTimeout(r, ms)), all = false, budget = 450, universe = loadUniverse(), concurrency = 3 } = {}) {
  const today = now.toISOString().slice(0, 10)
  let previous = {}
  try { previous = readDataset(out, null).data?.securities ?? {} } catch (e) { log(`旧文件读不了，按首跑处理：${e.message}`) }
  const ids = [...universe.keys()].sort()
  const due = all ? ids : pickDue(ids, previous, today, { budget })
  const data = Object.fromEntries(ids.filter(id => previous[id]).map(id => [id, previous[id]]))
  let next = 0
  let ok = 0
  let failed = 0
  let lastFetch = null
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (next < due.length) {
      const id = due[next++]
      try {
        const parsed = await fetchEvents(fetchImpl, universe.get(id), sleep)
        data[id] = buildEntry(parsed, today)
        lastFetch = new Date().toISOString()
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
              lastSuccessfulAt: null,
              attemptedAt: today,
              checkedAt: null,
              err: e.message,
            }
      }
      if ((ok + failed) % 200 === 0) log(`已处理 ${ok + failed}/${due.length}（失败 ${failed}）`)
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
      d: `[除息日, 每股金额]：最近 ${DIVIDEND_YEARS} 年；金额为 Yahoo 按之后拆股调整后的每股金额，币种见 ccy`,
      ttm: '近 365 天除息的每股分红合计（不含预告）',
      asOf: '外壳 asOf 取全部条目里最旧的核对日：整份数据至少新到这一天（每天轮换刷新一部分）',
    },
    coverage: stats,
    securities,
  }
  const errShare = stats.universe ? stats.errors / stats.universe : 0
  // 个别退市 / Yahoo 查不到的（如 601059）不算整份不完整；失败超过一成或覆盖不足 98% 才标 partial
  const status = errShare > 0.1 || stats.covered < stats.universe * 0.98 ? 'partial' : 'complete'
  const source = [{ id: 'yahoo-chart-events', url: `${CHART}{symbol}?range=max&interval=3mo&events=div,split`, fetchedAt: lastFetch }]
  const written = writeDatasetFile(out, payload, { asOf: stats.oldestCheck, source, status })
  log(`${written ? '已写入' : '内容未变'} ${out}：本次 ${due.length} 只（成功 ${ok}、失败 ${failed}）；覆盖 ${stats.covered}/${stats.universe}，有拆股 ${stats.withSplits}、有分红 ${stats.withDividends}，最旧核对日 ${stats.oldestCheck}，status=${status}`)
  return { ok: ok > 0 || due.length === 0, written, status, stats, failed }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2)
  const arg = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined }
  const result = await run({ out: arg('--out') ? resolve(arg('--out')) : DEFAULT_OUT, all: args.includes('--all'), budget: arg('--budget') ? Number(arg('--budget')) : 450 })
  if (!result.ok) process.exitCode = 1
}
