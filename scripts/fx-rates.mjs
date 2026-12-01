// 统一汇率表 public/data/fx.json（TODO 3.7）：人民币汇率中间价为主，欧洲央行参考汇率、Yahoo 外汇报价补缺与兜底。
// 口径与来源优先级见 scripts/lib/fx-core.mjs 文件头；读取用 scripts/lib/fx.mjs（脚本）或 src/utils/fx.ts（前端）。
// 运行：node scripts/fx-rates.mjs [--out public/data/fx.json]
// 每个工作日由 fx-rates.yml（GitHub 排程北京 09:40，Vercel Cron 10 点档派发）跑：当天 9:15 的中间价刚公布，前一天欧洲央行
// 16:00 CET 定盘也已发布。原先挂在 company-refresh（北京次日 06:00），当天下午的同花顺 AH、DCF 预填只能读到前一天的中间价。
// 中间价历史首跑补一年（接口每页最多 50 行），之后每次只取最近两周合并。任何来源失败都不覆盖已有好数据：
// 中间价失败时按欧洲央行交叉写出并标 partial；三处都失败则不写文件、退出码 1。
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { readDataset } from './lib/dataset-envelope.mjs'
import { writeDatasetFile } from './lib/dataset-specs.mjs'
import { FX_SOURCES, buildFxPayload, parseCfetsHistory, parseEcb, parseYahooFx } from './lib/fx-core.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const DEFAULT_OUT = join(ROOT, 'public/data/fx.json')

const CFETS_HIS = 'https://www.chinamoney.com.cn/ags/ms/cm-u-bk-ccpr/CcprHisNew'
/** 中间价全部 25 个币种（接口表头原样；100JPY、CNY/xxx 的换算见 cfetsHeadToCny） */
export const CFETS_HEADS = ['USD/CNY', 'EUR/CNY', '100JPY/CNY', 'HKD/CNY', 'GBP/CNY', 'AUD/CNY', 'NZD/CNY', 'SGD/CNY', 'CHF/CNY', 'CAD/CNY', 'CNY/MOP', 'CNY/MYR', 'CNY/RUB', 'CNY/ZAR', 'CNY/KRW', 'CNY/AED', 'CNY/SAR', 'CNY/HUF', 'CNY/PLN', 'CNY/DKK', 'CNY/SEK', 'CNY/NOK', 'CNY/TRY', 'CNY/MXN', 'CNY/THB']
const ECB_URL = 'https://api.frankfurter.dev/v1/latest?base=USD'
/** 中间价与欧洲央行都没有、但美股财报会用到的币种（台积电 TWD、阿根廷银行 ARS、Ecopetrol COP、Credicorp PEN…） */
export const YAHOO_EXTRA = ['TWD', 'ARS', 'CLP', 'COP', 'PEN', 'KZT', 'VND']
const PAGE_SIZE = 50 // 接口上限：pageSize ≥ 100 直接 403
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'

const isoDay = d => d.toISOString().slice(0, 10)
const minusDays = (day, n) => isoDay(new Date(Date.parse(`${day}T00:00:00Z`) - n * 864e5))

async function getJson(fetchImpl, url, init = {}, tries = 2) {
  let last
  for (let i = 0; i < tries; i++) {
    try {
      // Yahoo 对冒充完整浏览器 UA 却不带 cookie 的请求回 429，只给 Mozilla/5.0 反而放行；中国货币网要完整 UA + Referer
      const ua = url.includes('yahoo.com') ? 'Mozilla/5.0' : UA
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(30_000), ...init, headers: { 'User-Agent': ua, Accept: 'application/json,*/*', ...(init.headers ?? {}) } })
      const text = await res.text()
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      if (text.trimStart().startsWith('<')) throw new Error('返回 HTML（被拦截或接口变更）')
      return JSON.parse(text)
    } catch (e) {
      last = e
      if (i < tries - 1) await new Promise(r => setTimeout(r, 1500))
    }
  }
  throw last
}

/** 中间价历史：from..to，翻页直到取完 */
export async function fetchCfets(fetchImpl, from, to, { sleep = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  const rows = []
  for (let page = 1; page <= 12; page++) {
    const qs = new URLSearchParams({ startDate: from, endDate: to, currency: CFETS_HEADS.join(','), pageNum: String(page), pageSize: String(PAGE_SIZE) })
    const body = await getJson(fetchImpl, `${CFETS_HIS}?${qs}`, { method: 'POST', headers: { Referer: 'https://www.chinamoney.com.cn/' } })
    rows.push(...parseCfetsHistory(body))
    const pageTotal = Number(body?.data?.pageTotal ?? 1)
    if (page >= pageTotal) break
    await sleep(1500)
  }
  const byDate = new Map(rows.map(r => [r.date, r]))
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date))
}

export async function run({ fetchImpl = fetch, now = new Date(), out = DEFAULT_OUT, log = console.log, sleep } = {}) {
  const today = isoDay(now)
  let previous = null
  try { previous = readDataset(out, null).data } catch (e) { log(`旧汇率表读不了，按首跑处理：${e.message}`) }
  const prevDates = previous?.history?.dates ?? []
  // 历史少于 200 个交易日（首跑或旧文件损坏）就补近一年（接口区间超过一年返回空），否则只取最近两周
  const from = prevDates.length >= 200 ? minusDays(today, 14) : minusDays(today, 360)
  const sources = []
  const errors = []
  const fetchedAt = () => new Date().toISOString()

  let cfets = []
  try {
    cfets = await fetchCfets(fetchImpl, from, today, { sleep })
    if (!cfets.length) throw new Error(`${from}..${today} 没有中间价`)
    sources.push({ id: 'cfets-ccpr', url: `${CFETS_HIS}?startDate=${from}&endDate=${today}`, fetchedAt: fetchedAt() })
    log(`中间价 ${cfets.length} 天（${cfets[0].date}..${cfets.at(-1).date}），${Object.keys(cfets.at(-1).rates).length} 个币种`)
  } catch (e) { errors.push(`中间价：${e.message}`) }

  let ecb = null
  try {
    ecb = parseEcb(await getJson(fetchImpl, ECB_URL))
    sources.push({ id: 'ecb', url: ECB_URL, fetchedAt: fetchedAt() })
    log(`欧洲央行 ${ecb.date}，${Object.keys(ecb.perUsd).length} 个币种`)
  } catch (e) { errors.push(`欧洲央行：${e.message}`) }

  const yahoo = {}
  // 中间价、欧洲央行都没拿到美元兑人民币时，Yahoo 的 CNY=X 也要
  const wanted = [...YAHOO_EXTRA, ...(!cfets.length && !ecb?.perUsd?.CNY ? ['CNY', 'HKD', 'EUR', 'JPY', 'GBP'] : [])]
  for (const ccy of wanted) {
    const url = `${FX_SOURCES.yahoo.url}${ccy}=X?range=5d&interval=1d`
    try {
      yahoo[ccy] = parseYahooFx(await getJson(fetchImpl, url), ccy)
    } catch (e) { errors.push(`Yahoo ${ccy}=X：${e.message}`) }
  }
  if (Object.keys(yahoo).length) sources.push({ id: 'yahoo', url: `${FX_SOURCES.yahoo.url}{XXX}=X`, fetchedAt: fetchedAt() })

  const { payload, problems } = buildFxPayload({ cfets, ecb, yahoo, previousHistory: previous?.history ?? null })
  for (const e of errors) log(`来源失败：${e}`)
  if (!payload) {
    log(`汇率表不写入：${problems.join('；')}`)
    return { written: false, ok: false, problems: [...errors, ...problems] }
  }
  payload.issues = [...errors, ...problems]
  const status = problems.length ? 'partial' : 'complete'
  const asOf = payload.rates.USD?.date ?? payload.date
  const written = writeDatasetFile(out, payload, { asOf, source: sources, status })
  log(`${written ? '已写入' : '内容未变'} ${out}：USD/CNY ${payload.pairs['USD/CNY']?.rate}（${payload.rates.USD.source} ${asOf}），HKD/CNY ${payload.pairs['HKD/CNY']?.rate}，共 ${Object.keys(payload.rates).length} 个币种，status=${status}`)
  return { written, ok: true, status, problems: payload.issues }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2)
  const i = args.indexOf('--out')
  const result = await run({ out: i >= 0 ? resolve(args[i + 1]) : DEFAULT_OUT })
  if (!result.ok) process.exitCode = 1
}
