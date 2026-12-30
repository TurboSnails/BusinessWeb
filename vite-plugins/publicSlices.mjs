/**
 * 从 public/ 里的大 JSON 切出页面真正要读的一小块，另存成小文件（源文件不动，数据脚本照常读写完整内容）。
 * build 写入 dist；dev 中间件按请求现切。页面先请求切片，拿不到再回退到完整文件。
 *
 * us-market-data.json：74 个序列、磁盘 2.1 MB（压缩后约 229 KB），美股图表只读 series.volume（约 7 KB）。
 *
 * 切片规则：只删页面用不到的部分，用切片算出的结果必须和完整文件一致（publicSlices.test.js 逐项对照）。
 * 源文件不合格（页面原本会判为缺失或异常）时不生成切片，让页面照旧读完整文件。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadTsModule } from './loadTsModule.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const isDay = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
const positive = list => list.every(value => typeof value === 'number' && Number.isFinite(value) && value > 0)

/** 价格文件通过页面读取器（portfolio-rebalance/data.ts）的同一组检查才返回；close 不合格时页面当它不存在 */
function priceSeries(body, symbol) {
  const { dates, adjClose, close } = body ?? {}
  if (body?.symbol !== symbol || !Array.isArray(dates) || !Array.isArray(adjClose) || !dates.length ||
      dates.length !== adjClose.length || !dates.every(isDay) || !positive(adjClose) ||
      dates.some((day, i) => i > 0 && day <= dates[i - 1])) return null
  return { dates, adjClose, close: Array.isArray(close) && close.length === dates.length && positive(close) ? close : undefined }
}

/** 作者模拟持仓只看建仓日之后的收盘价（investment-plan/ownerMarks.ts），十几份多年历史合成一小份 */
function ownerMarksSlice(allocation, read) {
  const from = allocation.start
  const listed = new Set(read('data/portfolio-prices/index.json').items.map(item => item.symbol))
  const series = {}
  for (const code of ownerCodes(allocation)) {
    if (!listed.has(code)) return null
    const full = priceSeries(read(`data/portfolio-prices/${code}.json`), code)
    if (!full) return null
    let start = full.dates.length
    while (start > 0 && full.dates[start - 1] >= from) start -= 1
    series[code] = { dates: full.dates.slice(start), ...(full.close && { close: full.close.slice(start) }) }
  }
  return { from, series }
}

/** 市场面板只用最后 540 个交易日（invest-desk/structure.ts），QQQ 回撤提醒要 250 日均线和近一年高点 */
export const PRICE_TAIL = 600
const priceTail = symbol => ({
  from: `data/portfolio-prices/${symbol}.json`,
  to: `data/portfolio-prices-recent/${symbol}.json`,
  pick: data => {
    // QQQ 回撤提醒会检查整段收盘价，有一行不对就不切
    const full = priceSeries(data, symbol)
    if (!full?.close || data.dates.length <= PRICE_TAIL) return null
    const tail = list => list.slice(-PRICE_TAIL)
    const { dates, close, adjClose, ...rest } = data
    delete rest.dividends
    return { ...rest, dates: tail(dates), close: tail(close), adjClose: tail(adjClose) }
  },
})

/** 首页与每日决策只要最新档位、最近一次月末正式档和本月标普收盘；时间线仍读完整文件 */
export const POSTURE_DAYS = 120
function postureRecent(data, read, parsePosture) {
  if (!parsePosture(data, data.end)) return null
  const cut = new Date(Date.parse(`${data.end}T00:00:00Z`) - POSTURE_DAYS * 86400000).toISOString().slice(0, 10)
  const official = data.rows.findLastIndex(row => row[4] === 1)
  const recent = data.rows.findIndex(row => row[0] >= cut)
  const rows = data.rows.slice(Math.min(recent, official < 0 ? recent : official, data.rows.length - 2))
  return { ...data, start: rows[0][0], rows, changes: [], disclosures: [] }
}

/** 市场面板读的美股序列（invest-desk 的 us.ts / qqq.ts / sentiment.ts）；数字是只取最后几期的序列 */
export const DESK_SERIES = Object.freeze({
  spxPe: null, spxFactSetFpe: null, shillerCape: null, finraDebtYoy: null, cftcSpxLev: null, cftcSpxAsset: null,
  cftcNdxLev: null, cftcNdxAsset: null, spxEarningsNow: null, spxForwardEpsChange: null, spxEarningsThisYear: null,
  fearGreed: 400, vixDaily: 400, retailBull: 400, retailBear: 400,
})
function deskMarket(data) {
  if (!data?.series) return null
  const series = {}
  for (const [key, keep] of Object.entries(DESK_SERIES)) {
    const one = data.series[key]
    if (one === undefined) continue
    series[key] = keep && Array.isArray(one?.history) ? { ...one, history: one.history.slice(-keep) } : one
  }
  return { ...data, series }
}

// 投资面板绘制指数和行业的 200 日线宽度，覆盖率与观测历史仍由页面校验。
function deskBreadth(data) {
  if (!data?.breadth?.spx || !data.breadth.ndx) return null
  const pick = ({ covered, total, date, above200, history }) => ({ covered, total, date, above200, history })
  return { ...data, breadth: Object.fromEntries(Object.entries(data.breadth).map(([key, row]) => [key, pick(row)])) }
}

function deskMacro(data) {
  const { sahm, unrate, corePce } = data?.series ?? {}
  if (!sahm || !unrate || !corePce) return null
  return { ...data, series: { sahm, unrate, corePce } }
}

// 保留 parseStress 检查的完整 recent 及佐证，去掉其他版本和长历史。
function deskStress(data) {
  if (!data?.latest || !Array.isArray(data.recent)) return null
  const { asOf, calendar, expectedLagDays, status, rule, latest, evidence, lastTrigger, recent } = data
  return { asOf, calendar, expectedLagDays, status, rule, latest, evidence, lastTrigger, recent }
}

/** 作者持仓代码（含两项基准） */
const ownerCodes = allocation => new Set([...Object.keys(allocation.benchmarks), ...allocation.groups.flatMap(g => g.members.map(m => m.code))])

/** 每日决策的「最近财报」只看作者持仓；整份记录页面解析不过时不切 */
function ownerEarnings(data, read, mod) {
  const payload = mod.payload(data)
  if (!mod.parse(payload).success) return null
  const codes = ownerCodes(read('../src/features/investment-plan/ownerAllocation.json'))
  return { ...payload, events: payload.events.filter(event => codes.has(event.code)) }
}

/** 个股预警（macro/riskStage.ts）只看每个指标的最新读数，不用历史 */
const latestOnly = data => data?.series && ({ ...data, series: Object.fromEntries(Object.entries(data.series).map(([key, one]) => [key, { latest: one?.latest }])) })

function latestPeriods(body, read, mod) {
  if (!body?.data) return null
  return { ...body, data: Object.fromEntries(Object.entries(body.data).map(([code, one]) => {
    const last = mod.latest(one)
    return [code, { periods: last ? [last] : [] }]
  })) }
}

// 行动清单只看最新读数和新债日历，保留时间、来源及完整性字段供页面照常校验。
const actionSlice = (from, to, key) => ({
  from: `data/${from}.json`, to: `data/${to}.json`,
  modules: { parse: ['src/utils/datasetEnvelope.ts', 'parseDatasetMeta'] },
  pick(data, read, { parse }) {
    const meta = parse(data)
    return meta.success && data[key] ? { ...meta.data, [key]: data[key] } : null
  },
})

function reviewedGates(data) {
  if (!data?.items) return null
  const items = Object.entries(data.items).filter(([, item]) => item?.w).map(([key, { n, r, w, q }]) => [
    key, { n, r, w, q: q && { price: q.price, priceDate: q.priceDate, currency: q.currency, tradability: q.tradability } },
  ])
  return { ...data, items: Object.fromEntries(items) }
}

export const PUBLIC_SLICES = Object.freeze([
  {
    from: 'data/us-market-data.json',
    to: 'data/us-market-volume.json',
    pick: data => ({ series: { volume: data?.series?.volume ?? null } }),
  },
  { from: 'src/features/investment-plan/ownerAllocation.json', root: true, to: 'data/owner-marks-prices.json', pick: ownerMarksSlice },
  priceTail('SPY'),
  priceTail('QQQ'),
  { from: 'data/macro-posture-daily.json', to: 'data/macro-posture-recent.json', modules: { parsePosture: ['src/features/invest-desk/posture.ts', 'parsePosture'] }, pick: (data, read, mod) => postureRecent(data, read, mod.parsePosture) },
  { from: 'data/us-market-data.json', to: 'data/us-market-desk.json', pick: deskMarket },
  { from: 'data/us-market-breadth.json', to: 'data/us-breadth-desk.json', pick: deskBreadth },
  { from: 'data/macro-us.json', to: 'data/macro-us-desk.json', pick: deskMacro },
  { from: 'data/stress-signal.json', to: 'data/stress-desk.json', pick: deskStress },
  { from: 'data/macro-us.json', to: 'data/macro-us-latest.json', pick: latestOnly },
  { from: 'data/earnings-track.json', to: 'data/earnings-track-owner.json', modules: { parse: ['src/features/research-hub/earningsTrack.ts', 'parseEarningsTrack'], payload: ['src/utils/datasetEnvelope.ts', 'datasetPayload'] }, pick: ownerEarnings },
  {
    from: 'data/earnings-track.json', to: 'data/report-dates.json',
    modules: {
      parse: ['src/features/research-hub/earningsTrack.ts', 'parseEarningsTrack'],
      payload: ['src/utils/datasetEnvelope.ts', 'datasetPayload'],
      calendar: ['src/features/earnings/model.ts', 'asEarningsCalendar'],
      dates: ['src/features/signals/reportFreshness.ts', 'reportDateRows'],
    },
    pick(data, read, mod) {
      const track = mod.parse(mod.payload(data))
      const calendar = mod.calendar(read('data/earnings-calendar.json'))
      if (!track.success || !calendar) return null
      return { version: 1, rows: mod.dates(track.data, calendar) }
    },
  },
  // 主升浪列表每只只显示、排序最近一段区间；历史区间和上涨原因展开时再读完整文件
  { from: 'data/etf-uptrend/detail.json', to: 'data/etf-uptrend/detail-latest.json', modules: { latest: ['src/features/etf-uptrend/model.ts', 'latestPeriod'] }, pick: latestPeriods },
  // 每日决策只列复核过便宜价（w）的公司
  { from: 'data/company-refs.json', to: 'data/company-gates.json', pick: reviewedGates },
  // 只删历史和其他指数，净值交叉校验（navCheck）及其余元数据原样保留。
  { from: 'data/qdii-funds.json', to: 'data/qdii-sp500-latest.json', pick: data => Array.isArray(data?.funds) && ({
    ...data, funds: data.funds.filter(f => f?.tracks === '标普 500').map(f => ({ ...f, history: undefined })),
  }) },
  actionSlice('ths-tab-cbond', 'ths-tab-cbond-issues', 'issues'),
  actionSlice('cbond-guide/market', 'cbond-guide/market-latest', 'latest'),
  actionSlice('market-mood', 'market-mood-latest', 'latest'),
])

/** 读源文件并切片；源文件缺失、不是 JSON 或不适合切时返回 null（不生成切片，页面会回退到完整文件） */
export async function buildSlice(slice, publicDir = path.join(ROOT, 'public')) {
  try {
    const read = file => JSON.parse(fs.readFileSync(path.join(publicDir, file), 'utf8'))
    const source = JSON.parse(fs.readFileSync(path.join(slice.root ? ROOT : publicDir, slice.from), 'utf8'))
    // 页面自己的解析函数：源文件过不了它就不切
    const mod = {}
    for (const [name, [file, exported]] of Object.entries(slice.modules ?? {})) mod[name] = (await loadTsModule(path.join(ROOT, file), 'public-slices-'))[exported]
    const out = slice.pick(source, read, mod)
    return out ? JSON.stringify(out) : null
  } catch {
    return null
  }
}

export function publicSlicesPlugin({ slices = PUBLIC_SLICES, publicDir = path.join(ROOT, 'public') } = {}) {
  return {
    name: 'businessweb-public-slices',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = (req.url || '').split('?')[0]
        const slice = slices.find(s => url.endsWith(`/${s.to}`))
        if (!slice) return next()
        buildSlice(slice, publicDir).then(text => {
          if (text === null) return next()
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.setHeader('Cache-Control', 'no-store')
          res.end(text)
        }, next)
      })
    },
    async writeBundle(outputOptions) {
      if (!outputOptions.dir) return
      for (const slice of slices) {
        const text = await buildSlice(slice, publicDir)
        if (text === null) { this.warn(`[public-slices] 跳过 ${slice.to}：${slice.from} 读不到或不适合切`); continue }
        const dest = path.join(outputOptions.dir, slice.to)
        fs.mkdirSync(path.dirname(dest), { recursive: true })
        fs.writeFileSync(dest, text)
        this.info(`[public-slices] ${slice.to} ${(Buffer.byteLength(text) / 1024).toFixed(0)} KB`)
      }
    },
  }
}
