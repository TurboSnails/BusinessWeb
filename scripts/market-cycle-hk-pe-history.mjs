// Daily five-year HSI PE history from Enniu. Its values match Hang Seng's monthly PE
// observations over several dates; the vendor's exact weighting/earnings formula is not documented.
// The Enniu index series stopped updating on 2026-10-30. From then on the history is continued with Hang Seng's own
// daily index report PE (archived by scripts/jixing-global.mjs in data-raw/jixing-global/hk-daily.json): over the
// 20 trading days both cover (2026-10-02 ~ 10-30) they differ by at most 0.02x, i.e. the same basis at 2-decimal
// rounding. The splice is re-checked on every run; if the overlap stops agreeing the collector falls back to the
// frozen Enniu window (official monthly PE percentile stays the voting source either way).
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

export const HSI_PE_HISTORY_URL = 'https://eniu.com/chart/peindex/hkhsi/t/60'
export const ENIU_HSI_PE_STOPPED_ON = '2026-10-30'
export const HSI_OFFICIAL_DAILY_SOURCE = 'https://www.hsi.com.hk/en-hk/index-resources/index-reports/'
export const HSI_OFFICIAL_DAILY_FILE = fileURLToPath(new URL('../data-raw/jixing-global/hk-daily.json', import.meta.url))
/** Largest PE gap (x) tolerated on overlapping days before the splice is refused. */
export const SPLICE_MAX_GAP = 0.1
/** Minimum overlapping days needed to vouch for the splice. */
export const SPLICE_MIN_OVERLAP = 10

const dateOK = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s

export function parseHsiPeHistory(body, today) {
  if (!body || !Array.isArray(body.date) || !Array.isArray(body.pe) || body.date.length !== body.pe.length) throw new Error('恒指历史PE日期/value数组无效')
  const rows = []
  let previous = ''
  for (let i = 0; i < body.date.length; i++) {
    const date = body.date[i], pe = Number(body.pe[i])
    if (!dateOK(date) || date <= previous || date > today || !Number.isFinite(pe) || pe <= 0 || pe > 200) throw new Error('恒指历史PE行无效、乱序、重复或未来')
    previous = date
    rows.push({ date, pe })
  }
  if (!rows.length) throw new Error('恒指历史PE无有效行')
  return rows
}

function fiveYearStart(date) {
  const year = Number(date.slice(0, 4)) - 5, month = Number(date.slice(5, 7)), day = Number(date.slice(8, 10))
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return new Date(Date.UTC(year, month - 1, Math.min(day, lastDay))).toISOString().slice(0, 10)
}

export function hsiPe5yPercentile(rows) {
  if (!Array.isArray(rows) || rows.length < 2) throw new Error('恒指PE历史点数不足')
  const current = rows.at(-1), start = fiveYearStart(current.date)
  const window = rows.filter(r => r.date >= start && r.date <= current.date)
  if (window.length < 1000 || Date.parse(window[0]?.date ?? '') - Date.parse(start) > 21 * 864e5) throw new Error(`恒指PE历史不足5年：${window[0]?.date ?? '无'}起共${window.length}点`)
  // Mid-rank percentile matches the source page's published 5y value, including tied observations.
  const below = window.filter(r => r.pe < current.pe).length
  const equal = window.filter(r => r.pe === current.pe).length
  const percentile = (below + equal / 2) / window.length * 100
  return { value: percentile, observationDate: current.date, windowStart: window[0].date, samples: window.length, currentPe: current.pe }
}

/** True when the Enniu index series is the frozen post-stop snapshot (not a live daily feed). */
export function isEniuHsiPeStopped(observationDate, today) {
  return dateOK(observationDate) && dateOK(today) && today > ENIU_HSI_PE_STOPPED_ON && observationDate <= ENIU_HSI_PE_STOPPED_ON
}

/** Hang Seng daily report archive (`series.hsi` rows `[date, close, pe, dy]`) → `{date, pe}` rows up to today. */
export function parseOfficialDaily(body, today) {
  const rows = Array.isArray(body?.series?.hsi) ? body.series.hsi : []
  return rows
    .map(r => ({ date: r?.[0], pe: r?.[2] === null || r?.[2] === undefined ? NaN : Number(r[2]) }))
    .filter(r => dateOK(r.date) && r.date <= today && Number.isFinite(r.pe) && r.pe > 0 && r.pe <= 200)
    .sort((a, b) => a.date.localeCompare(b.date))
    .filter((r, i, arr) => i === 0 || r.date !== arr[i - 1].date)
}

/**
 * Continue the Enniu rows with official daily rows dated after Enniu's last day, but only when both sources agree on
 * enough overlapping days. Returns `{ rows, spliced, overlap, maxGap, reason }`.
 */
export function spliceOfficialDaily(eniuRows, officialRows) {
  const last = eniuRows.at(-1)?.date ?? ''
  const eniu = new Map(eniuRows.map(r => [r.date, r.pe]))
  const both = officialRows.filter(r => eniu.has(r.date))
  const maxGap = both.reduce((m, r) => Math.max(m, Math.abs(eniu.get(r.date) - r.pe)), 0)
  const tail = officialRows.filter(r => r.date > last)
  if (!tail.length) return { rows: eniuRows, spliced: false, overlap: both.length, maxGap, reason: '官方日报没有更新的日期' }
  if (both.length < SPLICE_MIN_OVERLAP) return { rows: eniuRows, spliced: false, overlap: both.length, maxGap, reason: `与官方日报重叠仅 ${both.length} 天（需 ≥ ${SPLICE_MIN_OVERLAP}）` }
  if (maxGap > SPLICE_MAX_GAP) return { rows: eniuRows, spliced: false, overlap: both.length, maxGap, reason: `重叠期最大差 ${maxGap.toFixed(2)} 倍超过 ${SPLICE_MAX_GAP}` }
  return { rows: [...eniuRows, ...tail], spliced: true, overlap: both.length, maxGap, reason: '' }
}

async function readOfficialDailyFile() {
  return JSON.parse(await readFile(HSI_OFFICIAL_DAILY_FILE, 'utf8'))
}

export async function collectHsiPeHistory(ctx) {
  try {
    const today = ctx.now.slice(0, 10)
    const eniuRows = parseHsiPeHistory(await ctx.get(HSI_PE_HISTORY_URL), today)
    const eniuLast = eniuRows.at(-1).date
    let splice = { rows: eniuRows, spliced: false }
    // ctx.readOfficialDaily: undefined → read the committed archive; null → no continuation (tests / offline)
    const readOfficial = ctx.readOfficialDaily === undefined ? readOfficialDailyFile : ctx.readOfficialDaily
    if (readOfficial && isEniuHsiPeStopped(eniuLast, today)) {
      try {
        splice = spliceOfficialDaily(eniuRows, parseOfficialDaily(await readOfficial(), today))
        if (!splice.spliced) ctx.issue(`hsi-pe-history: 未接恒生官方日报（${splice.reason}），沿用亿牛冻结窗口`)
      } catch (e) {
        ctx.issue(`hsi-pe-history: 读恒生官方日报存档失败（${e instanceof Error ? e.message : String(e)}），沿用亿牛冻结窗口`)
      }
    }
    const result = hsiPe5yPercentile(splice.rows)
    const age = (Date.parse(today) - Date.parse(result.observationDate)) / 864e5
    const stopped = !splice.spliced && isEniuHsiPeStopped(result.observationDate, today)
    if (!stopped && age > 14) throw new Error(`恒指历史PE最新观测${result.observationDate}超过14天`)
    const head = splice.spliced
      ? `亿牛序列止于 ${eniuLast}，其后接恒生官方每日指数报表PE（${HSI_OFFICIAL_DAILY_SOURCE}，存档 data-raw/jixing-global/hk-daily.json；两源重叠 ${splice.overlap} 个交易日最大差 ${splice.maxGap.toFixed(2)} 倍，每次运行复核，超过 ${SPLICE_MAX_GAP} 倍即停止拼接）。`
      : stopped ? `来源已停更（截至 ${ENIU_HSI_PE_STOPPED_ON}）；本序列仅作第三方日频参考，估值计票使用恒生官方月末PE分位。` : ''
    const basis = splice.spliced
      ? '亿牛未公开PE加权与盈利口径，但与恒生官方月末PE多期吻合（2025-10-31 13.17、2026-09-30 13.79）、与官方日值逐日一致；仍只作参考，不单独计估值票（计票用官方月末PE分位）。'
      : '与恒生官方月末PE多期吻合（2025-10-31 13.17、2026-09-30 13.79），2026-10-16与官方日值13.53接近；网站未公开PE加权与盈利口径，不单独计估值票。'
    return [{ metricId: 'pe_history_5y_percentile', market: 'hsi', value: Number(result.value.toFixed(1)), observationDate: result.observationDate,
      source: HSI_PE_HISTORY_URL, unit: '%', kind: 'observed', frequency: 'daily',
      description: `${head}恒指日频PE近5年中位秩分位；${result.windowStart}~${result.observationDate}共${result.samples}个日点，当前PE ${result.currentPe.toFixed(2)}倍，分位${result.value.toFixed(1)}%。${basis}`.trim() }]
  } catch (e) {
    ctx.issue(`hsi-pe-history: ${e instanceof Error ? e.message : String(e)}`)
    return []
  }
}
