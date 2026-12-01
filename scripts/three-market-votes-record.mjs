#!/usr/bin/env node
// L-117 三地分仓位前推：每月末冻结 A 股 / 港股四张票与仓位，写入 public/data/three-market-votes.json。
// 只追加；已冻结行被改写 → 退出码 2。待冻结月过期未齐 → 写 missing 并以非零退出。
// 无待冻结月时远端取数失败只告警（status: partial，fetchedAt 不刷新）。用法：node scripts/three-market-votes-record.mjs
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { writeDatasetFile } from './lib/dataset-specs.mjs'
import { spliceOfficialDaily, parseOfficialDaily, ENIU_HSI_PE_STOPPED_ON } from './market-cycle-hk-pe-history.mjs'
import {
  SINCE, buildRecord, frozenViolations, lastByMonth, monthlyFfillToLastObs, pendingMonths,
} from './lib/three-market-votes.mjs'
import { beijingDate, leguleguToken } from './lib/legulegu-token.mjs'

const root = p => fileURLToPath(new URL(`../${p}`, import.meta.url))
const OUT = root('public/data/three-market-votes.json')
const UA = 'Mozilla/5.0 (compatible; BusinessWeb-three-market-votes/1.0)'
const HKMA_DAILY = 'https://api.hkma.gov.hk/public/market-data-and-statistics/daily-monetary-statistics/daily-figures-interbank-liquidity'

const SOURCES = {
  A: {
    pe: 'legulegu:index-basic-pe addTtmPe（沪深300 滚动市盈率）',
    px: 'index-history.json indexes.csi300.monthly',
    rate: 'cn-market-data.json series.cnShibor3m（3M Shibor 月末结算值；研究用 FRED，见 CLARIFY-2）',
  },
  H: {
    pe: 'eniu.com/chart/peindex/hkhsi/t/all + data-raw/jixing-global/hk-daily.json 官方日报拼接',
    px: 'index-history.json indexes.hsi.daily → lastByMonth（不用 hsi.monthly，见 CLARIFY-2 / TODO parseMonthly）',
    rate: 'HKMA daily-figures-interbank-liquidity hibor_fixing_1m → 月末最后营业日（不用月度公报，避免发布滞后）',
  },
  tier: 'macro-posture.json backtest.live.rows 月末正式定档',
}

async function fetchJson(url, { headers = {}, tries = 3 } = {}) {
  let last
  for (let i = 0; i < tries; i += 1) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA, ...headers }, signal: AbortSignal.timeout(30000) })
      if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`)
      return { body: await res.json(), headers: res.headers, status: res.status }
    } catch (error) {
      last = error
    }
  }
  throw last
}

/** 乐咕沪深 300 滚动 PE 全历史 → [[date, pe]] */
async function fetchLeguPe(now) {
  const pageUrl = 'https://legulegu.com/stockdata/sz50-ttm-lyr'
  const page = await fetch(pageUrl, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(30000) })
  if (!page.ok) throw new Error(`乐咕页面 HTTP ${page.status}`)
  const html = await page.text()
  const csrf = html.match(/name="_csrf"\s+content="([^"]+)"/)?.[1]
  if (!csrf) throw new Error('乐咕页面没有 _csrf')
  const cookies = (page.headers.getSetCookie?.() ?? []).map(c => c.split(';')[0]).join('; ')
  const token = leguleguToken(now)
  const url = `https://legulegu.com/api/stockdata/index-basic-pe?token=${encodeURIComponent(token)}&indexCode=000300.SH`
  const res = await fetch(url, {
    headers: { 'user-agent': UA, 'X-CSRF-Token': csrf, cookie: cookies, referer: pageUrl },
    signal: AbortSignal.timeout(30000),
  })
  const body = await res.json()
  if (!res.ok || !Array.isArray(body?.data)) throw new Error(`乐咕 PE HTTP ${res.status}：${JSON.stringify(body).slice(0, 160)}`)
  return body.data
    .map(r => {
      let date = null
      if (typeof r.date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(r.date)) date = r.date.slice(0, 10)
      else if (Number.isFinite(Number(r.date))) date = new Date(Number(r.date) + 8 * 3600_000).toISOString().slice(0, 10)
      const pe = Number(r.addTtmPe)
      return date && Number.isFinite(pe) && pe > 0 ? [date, pe] : null
    })
    .filter(Boolean)
}

/** 亿牛恒指 PE 全历史（停更后仍返回冻结窗口） */
async function fetchEniuHsiPe() {
  const { body } = await fetchJson('https://eniu.com/chart/peindex/hkhsi/t/all')
  if (!body || !Array.isArray(body.date) || !Array.isArray(body.pe)) throw new Error('亿牛恒指 PE 结构异常')
  const rows = []
  for (let i = 0; i < body.date.length; i += 1) {
    const date = body.date[i]
    const pe = Number(body.pe[i])
    if (typeof date === 'string' && Number.isFinite(pe) && pe > 0) rows.push({ date, pe })
  }
  return rows
}

/** 港金管局日度 1M HIBOR fixing → [[date, value], ...]（升序） */
async function fetchHiborDaily() {
  const rows = []
  for (let offset = 0; offset < 8000; offset += 1000) {
    const { body } = await fetchJson(
      `${HKMA_DAILY}?pagesize=1000&offset=${offset}&sortby=end_of_date&sortorder=desc`,
      { headers: { 'user-agent': 'research-script/0.1' } },
    )
    const recs = body?.result?.records
    if (!Array.isArray(recs) || !recs.length) break
    for (const r of recs) {
      if (r?.end_of_date == null || r.hibor_fixing_1m == null) continue
      rows.push([String(r.end_of_date).slice(0, 10), Number(r.hibor_fixing_1m)])
    }
    const oldest = recs.at(-1)?.end_of_date
    if (typeof oldest === 'string' && oldest < '2015-01-01') break
  }
  if (!rows.length) throw new Error('HKMA 日度 HIBOR 无数据')
  return rows.sort((a, b) => a[0].localeCompare(b[0]))
}

function readLocal(rel, fallback = null) {
  const p = root(rel)
  return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : fallback
}

function shiborMonthEnd(history) {
  const by = new Map()
  for (const [d, v] of history ?? []) {
    if (typeof d !== 'string' || !Number.isFinite(Number(v))) continue
    by.set(d.slice(0, 7), { date: d.slice(0, 10), value: Number(v) })
  }
  return by
}

function settledMessage(r) {
  if (r.status === 'fulfilled') return { ok: true, value: r.value }
  return { ok: false, error: r.reason?.message || String(r.reason) }
}

async function main() {
  const now = new Date()
  const today = beijingDate(now)
  const indexHistory = readLocal('public/data/index-history.json')
  const cnMarket = readLocal('public/data/cn-market-data.json')
  const macro = readLocal('public/data/macro-posture.json', {})
  const previous = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : null

  if (!indexHistory?.indexes?.csi300?.monthly?.length) throw new Error('index-history.json 缺少 csi300.monthly')
  if (!indexHistory?.indexes?.hsi?.daily?.length) throw new Error('index-history.json 缺少 hsi.daily（港股月末价改由日线 lastByMonth）')
  if (!cnMarket?.series?.cnShibor3m?.history?.length) throw new Error('cn-market-data.json 缺少 cnShibor3m')

  const needFetch = pendingMonths(previous, today).length > 0
  const settled = await Promise.allSettled([
    fetchLeguPe(now),
    fetchEniuHsiPe(),
    fetchHiborDaily(),
  ])
  const legu = settledMessage(settled[0])
  const eniu = settledMessage(settled[1])
  const hibor = settledMessage(settled[2])
  const remoteOk = legu.ok && eniu.ok && hibor.ok

  if (!remoteOk) {
    const fails = [
      !legu.ok && `乐咕：${legu.error}`,
      !eniu.ok && `亿牛：${eniu.error}`,
      !hibor.ok && `HKMA：${hibor.error}`,
    ].filter(Boolean)
    if (needFetch) {
      throw new Error(`有待冻结月份，远端取数失败：${fails.join('；')}`)
    }
    console.warn(`L-117：无待冻结月，远端取数失败仅告警：${fails.join('；')}`)
  }

  const lgRows = legu.ok ? legu.value : []
  const eniuRows = eniu.ok ? eniu.value : []
  const hiborDaily = hibor.ok ? hibor.value : []

  // 港股 PE：亿牛 + 官方日报拼接（与 market-cycle-hk-pe-history 同逻辑）
  let hkPeDaily = eniuRows
  const officialArchive = readLocal('data-raw/jixing-global/hk-daily.json')
  if (eniu.ok && officialArchive && eniuRows.at(-1)?.date <= ENIU_HSI_PE_STOPPED_ON) {
    const splice = spliceOfficialDaily(eniuRows, parseOfficialDaily(officialArchive, today))
    if (splice.spliced) hkPeDaily = splice.rows
    else console.log(`港股 PE：未拼接官方日报（${splice.reason}），沿用亿牛至 ${eniuRows.at(-1)?.date}`)
  }

  const peA = lastByMonth(lgRows)
  const peH = lastByMonth(hkPeDaily.map(r => [r.date, r.pe]))
  const pxA = lastByMonth(indexHistory.indexes.csi300.monthly)
  const pxH = lastByMonth(indexHistory.indexes.hsi.daily)
  const rateARaw = shiborMonthEnd(cnMarket.series.cnShibor3m.history)
  const rateA = monthlyFfillToLastObs(rateARaw, '2006-10', today.slice(0, 7))
  const rateHRaw = lastByMonth(hiborDaily)
  const rateH = monthlyFfillToLastObs(rateHRaw, '1996-07', today.slice(0, 7))

  const liveRows = macro.backtest?.live?.rows ?? []
  const tiers = new Map()
  for (const r of liveRows) {
    if (r?.d && r.final) tiers.set(r.d, r.final)
  }

  const series = {
    A: { pe: peA, px: pxA, rate: rateA },
    H: { pe: peH, px: pxH, rate: rateH },
    tiers,
  }

  const next = buildRecord({
    previous,
    series,
    sources: SOURCES,
    today,
    generatedAt: now.toISOString(),
    liveRows,
    requireOfficialTier: true,
    rateARaw,
    rateHRaw,
  })
  const broken = frozenViolations(previous, next)
  if (broken.length) {
    console.error(`L-117 已冻结读数被改写：${broken.join('、')}，停止`)
    process.exit(2)
  }

  const { blocked, newlyMissing, ...payload } = next
  // 告警路径：partial，且远端 source.fetchedAt 置 null（不假装刚取成功）
  const sourceAt = remoteOk ? now.toISOString() : null
  const overrides = {
    source: [
      { id: 'legulegu-index-basic-pe', url: 'https://legulegu.com/api/stockdata/index-basic-pe', fetchedAt: sourceAt },
      { id: 'eniu-hsi-pe', url: 'https://eniu.com/chart/peindex/hkhsi/t/all', fetchedAt: sourceAt },
      { id: 'hkma-hibor-daily', url: HKMA_DAILY, fetchedAt: sourceAt },
      { id: 'index-history', url: 'data/index-history.json', fetchedAt: null },
      { id: 'cn-market-data', url: 'data/cn-market-data.json', fetchedAt: null },
      { id: 'macro-posture', url: 'data/macro-posture.json', fetchedAt: null },
    ],
    ...(remoteOk ? {} : { status: 'partial' }),
  }
  writeDatasetFile(OUT, payload, overrides)

  if (newlyMissing?.length) {
    console.error(`L-117 月末超过宽限仍未就绪，已记 missing：${newlyMissing.map(m => `${m.month}（${m.reasons.join('；')}）`).join('、')}`)
    process.exit(1)
  }
  if (blocked) {
    console.log(`L-117 等待 ${blocked.month} 就绪：${blocked.reasons.join('；')}（未超时，正常退出）`)
  }
  const last = payload.rows.at(-1)
  console.log(`L-117 三地分仓位：冻结 ${payload.rows.length} 个月（自 ${SINCE}）；`
    + (last
      ? `最新 ${last.month} A ${last.markets.A.share} / 港 ${last.markets.H.share}`
      : `尚无冻结行（等 ${SINCE} 月末收盘与 v2.2 正式定档）`)
    + (payload.current ? `；当月 ${payload.current.month} 预估 A ${payload.current.markets.A.share} / 港 ${payload.current.markets.H.share}` : '')
    + (payload.returns?.length ? `；收益月目标权重 ${payload.returns.length} 条` : '')
    + (remoteOk ? '' : '；远端取数 partial'))
}

await main().catch(error => {
  console.error(error.stack || error.message || error)
  process.exit(1)
})
