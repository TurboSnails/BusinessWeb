#!/usr/bin/env node
// L-117 三地分仓位前推：每月末冻结 A 股 / 港股四张票与仓位，写入 public/data/three-market-votes.json。
// 只追加；已冻结行被改写 → 退出码 1。数据未齐（缺正式档位 / 缺序列）时不写新行、正常退出。
// 用法：node scripts/three-market-votes-record.mjs
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { writeDatasetFile } from './lib/dataset-specs.mjs'
import { spliceOfficialDaily, parseOfficialDaily, ENIU_HSI_PE_STOPPED_ON } from './market-cycle-hk-pe-history.mjs'
import {
  SINCE, buildRecord, frozenViolations, lastByMonth, monthlyFfill,
} from './lib/three-market-votes.mjs'
import { beijingDate, leguleguToken } from './lib/legulegu-token.mjs'

const root = p => fileURLToPath(new URL(`../${p}`, import.meta.url))
const OUT = root('public/data/three-market-votes.json')
const UA = 'Mozilla/5.0 (compatible; BusinessWeb-three-market-votes/1.0)'

const SOURCES = {
  A: {
    pe: 'legulegu:index-basic-pe addTtmPe（沪深300 滚动市盈率）',
    px: 'index-history.json indexes.csi300.monthly',
    rate: 'cn-market-data.json series.cnShibor3m（3M Shibor 月末；研究用 FRED 中国 3M 银行间月均值，见 CLARIFY-2）',
  },
  H: {
    pe: 'eniu.com/chart/peindex/hkhsi/t/all + data-raw/jixing-global/hk-daily.json 官方日报拼接',
    px: 'index-history.json indexes.hsi.monthly',
    rate: 'HKMA hk-interbank-ir-endperiod ir_1m',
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

/** 港金管局月末 1M HIBOR */
async function fetchHibor() {
  const base = 'https://api.hkma.gov.hk/public/market-data-and-statistics/monthly-statistical-bulletin/er-ir/hk-interbank-ir-endperiod'
  const { body } = await fetchJson(`${base}?pagesize=1000&offset=0&sortby=end_of_month&sortorder=asc`, {
    headers: { 'user-agent': 'research-script/0.1' },
  })
  const recs = body?.result?.records
  if (!Array.isArray(recs) || !recs.length) throw new Error('HKMA HIBOR 无数据')
  return recs
    .filter(r => r?.end_of_month != null && r.ir_1m != null)
    .map(r => [String(r.end_of_month).slice(0, 7), Number(r.ir_1m)])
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

async function main() {
  const now = new Date()
  const today = beijingDate(now)
  const indexHistory = readLocal('public/data/index-history.json')
  const cnMarket = readLocal('public/data/cn-market-data.json')
  const macro = readLocal('public/data/macro-posture.json', {})
  const previous = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : null

  if (!indexHistory?.indexes?.csi300?.monthly?.length) throw new Error('index-history.json 缺少 csi300.monthly')
  if (!indexHistory?.indexes?.hsi?.monthly?.length) throw new Error('index-history.json 缺少 hsi.monthly')
  if (!cnMarket?.series?.cnShibor3m?.history?.length) throw new Error('cn-market-data.json 缺少 cnShibor3m')

  const [lgRows, eniuRows, hiborRows] = await Promise.all([
    fetchLeguPe(now),
    fetchEniuHsiPe(),
    fetchHibor(),
  ])

  // 港股 PE：亿牛 + 官方日报拼接（与 market-cycle-hk-pe-history 同逻辑）
  let hkPeDaily = eniuRows
  const officialArchive = readLocal('data-raw/jixing-global/hk-daily.json')
  if (officialArchive && eniuRows.at(-1)?.date <= ENIU_HSI_PE_STOPPED_ON) {
    const splice = spliceOfficialDaily(eniuRows, parseOfficialDaily(officialArchive, today))
    if (splice.spliced) hkPeDaily = splice.rows
    else console.log(`港股 PE：未拼接官方日报（${splice.reason}），沿用亿牛至 ${eniuRows.at(-1)?.date}`)
  }

  const peA = lastByMonth(lgRows)
  const peH = lastByMonth(hkPeDaily.map(r => [r.date, r.pe]))
  const pxA = lastByMonth(indexHistory.indexes.csi300.monthly)
  const pxH = lastByMonth(indexHistory.indexes.hsi.monthly)
  const rateA = monthlyFfill(shiborMonthEnd(cnMarket.series.cnShibor3m.history), '2006-10', today.slice(0, 7))
  const hibMap = new Map(hiborRows.map(([m, v]) => [m, { date: `${m}-01`, value: v }]))
  const rateH = monthlyFfill(hibMap, '1996-07', today.slice(0, 7))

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
  })
  const broken = frozenViolations(previous, next)
  if (broken.length) {
    console.error(`L-117 已冻结读数被改写：${broken.join('、')}，停止`)
    process.exit(1)
  }
  writeDatasetFile(OUT, next)
  const last = next.rows.at(-1)
  console.log(`L-117 三地分仓位：冻结 ${next.rows.length} 个月（自 ${SINCE}）；`
    + (last
      ? `最新 ${last.month} A ${last.markets.A.share} / 港 ${last.markets.H.share}`
      : `尚无冻结行（等 ${SINCE} 月末收盘与 v2.2 正式定档）`)
    + (next.current ? `；当月 ${next.current.month} 预估 A ${next.current.markets.A.share} / 港 ${next.current.markets.H.share}` : ''))
}

await main().catch(error => {
  console.error(error.stack || error.message || error)
  process.exit(1)
})
