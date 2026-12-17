// Daily five-year HSI PE history from Enniu. Its values match Hang Seng's monthly PE
// observations over several dates; the vendor's exact weighting/earnings formula is not documented.
// The Enniu index series stopped updating on 2026-10-30. From then on the history is continued with Hang Seng's own
// daily index report PE (archived by scripts/jixing-global.mjs in data-raw/jixing-global/hk-daily.json): over the
// 20 trading days both cover (2026-10-02 ~ 10-30) they differ by at most 0.02x, i.e. the same basis at 2-decimal
// rounding. The splice is re-checked on every run; if the overlap stops agreeing the collector falls back to the
// frozen Enniu window (official monthly PE percentile stays the voting source either way).
// Live fetch uses t/60. On fetch failure only, a sha256-verified research archive of the same vendor's t/all series
// (docs/research/three-market-sizing-2026-12-01/inputs.json.gz) supplies the Enniu leg; that full-history 5y window
// may include more observations than t/60. Archive degradation that cannot splice to the official daily must fail
// closed — never publish the frozen 2026-10-30 reading as a substitute for a newer observation.
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'

export const HSI_PE_HISTORY_URL = 'https://eniu.com/chart/peindex/hkhsi/t/60'
export const HSI_PE_HISTORY_ALL_URL = 'https://eniu.com/chart/peindex/hkhsi/t/all'
export const ENIU_HSI_PE_STOPPED_ON = '2026-10-30'
export const HSI_OFFICIAL_DAILY_SOURCE = 'https://www.hsi.com.hk/en-hk/index-resources/index-reports/'
export const HSI_OFFICIAL_DAILY_FILE = fileURLToPath(new URL('../data-raw/jixing-global/hk-daily.json', import.meta.url))
export const ENIU_HSI_PE_ARCHIVE_GZ = fileURLToPath(new URL('../docs/research/three-market-sizing-2026-12-01/inputs.json.gz', import.meta.url))
export const ENIU_HSI_PE_ARCHIVE_MANIFEST = fileURLToPath(new URL('../docs/research/three-market-sizing-2026-12-01/inputs-manifest.json', import.meta.url))
/** Largest PE gap (x) tolerated on overlapping days before the splice is refused. */
export const SPLICE_MAX_GAP = 0.1
/** Minimum overlapping days needed to vouch for the splice. */
export const SPLICE_MIN_OVERLAP = 10

const dateOK = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s
const errText = e => (e instanceof Error ? e.message : String(e)).slice(0, 200)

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

/** Research archive rows `[date, pe, close?]` → `{ date, pe }` body for `parseHsiPeHistory`. */
export function eniuArchiveRowsToBody(rows) {
  if (!Array.isArray(rows) || !rows.length) throw new Error('亿牛本地存档 eniu_hsi_pe 无效')
  const date = [], pe = []
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 2) throw new Error('亿牛本地存档行格式无效')
    if (row[1] === null || row[1] === undefined) continue
    date.push(row[0])
    pe.push(row[1])
  }
  return { date, pe }
}

/**
 * Load the committed Enniu t/all archive only after verifying uncompressed sha256 and
 * manifest row/first/last against the plaintext inputs-manifest.json.
 * @returns {{ body: { date: string[], pe: number[] }, meta: { url: string, fetchedAt: string, rows: number, first: string, last: string, sha256: string, path: string } }}
 */
export async function loadVerifiedEniuArchive({
  archivePath = ENIU_HSI_PE_ARCHIVE_GZ,
  manifestPath = ENIU_HSI_PE_ARCHIVE_MANIFEST,
  read = readFile,
} = {}) {
  const [gz, manifestRaw] = await Promise.all([read(archivePath), read(manifestPath, 'utf8')])
  const manifest = JSON.parse(manifestRaw)
  const expectedSha = manifest?._file?.['inputs.json.gz_sha256_uncompressed']
  const info = manifest?.eniu_hsi_pe
  if (typeof expectedSha !== 'string' || !/^[0-9a-f]{64}$/.test(expectedSha)) throw new Error('亿牛本地存档 manifest 缺少有效 sha256')
  if (!info || typeof info !== 'object') throw new Error('亿牛本地存档 manifest 缺少 eniu_hsi_pe')
  const uncompressed = gunzipSync(gz)
  const sha256 = createHash('sha256').update(uncompressed).digest('hex')
  if (sha256 !== expectedSha) throw new Error(`亿牛本地存档 sha256 不符（got ${sha256.slice(0, 12)}… want ${expectedSha.slice(0, 12)}…）`)
  const parsed = JSON.parse(uncompressed.toString('utf8'))
  const body = eniuArchiveRowsToBody(parsed?.eniu_hsi_pe)
  if (body.date.length !== info.rows) throw new Error(`亿牛本地存档行数不符（${body.date.length} ≠ manifest ${info.rows}）`)
  if (body.date[0] !== info.first || body.date.at(-1) !== info.last) {
    throw new Error(`亿牛本地存档首末日不符（${body.date[0]}~${body.date.at(-1)} ≠ manifest ${info.first}~${info.last}）`)
  }
  if (info.url !== HSI_PE_HISTORY_ALL_URL) throw new Error(`亿牛本地存档 URL 非预期：${info.url}`)
  return {
    body,
    meta: {
      url: HSI_PE_HISTORY_ALL_URL,
      fetchedAt: String(info.fetched_at ?? ''),
      rows: info.rows,
      first: info.first,
      last: info.last,
      sha256,
      path: 'docs/research/three-market-sizing-2026-12-01/inputs.json.gz',
    },
  }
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

async function resolveEniuBody(ctx) {
  try {
    return { body: await ctx.get(HSI_PE_HISTORY_URL), fromArchive: false, archiveMeta: null }
  } catch (e) {
    const fetchError = errText(e)
    const readArchive = ctx.readEniuArchive === undefined ? loadVerifiedEniuArchive : ctx.readEniuArchive
    if (!readArchive) throw e
    try {
      const loaded = await readArchive()
      ctx.issue(`hsi-pe-history: 亿牛 t/60 取数失败（${fetchError}），改用已校验本地存档 ${loaded.meta.path}（sha256 与 manifest 一致，抓取 ${loaded.meta.fetchedAt || '未知'}，全历史 ${loaded.meta.first}~${loaded.meta.last} 共 ${loaded.meta.rows} 行；近5年窗口按实际日期截取，样本数可能与 t/60 不同）`)
      return { body: loaded.body, fromArchive: true, archiveMeta: loaded.meta }
    } catch (archiveErr) {
      throw new Error(`亿牛 t/60 取数失败（${fetchError}）；本地存档不可用（${errText(archiveErr)}）`)
    }
  }
}

export async function collectHsiPeHistory(ctx) {
  try {
    const today = ctx.now.slice(0, 10)
    const { body, fromArchive, archiveMeta } = await resolveEniuBody(ctx)
    const eniuRows = parseHsiPeHistory(body, today)
    const eniuLast = eniuRows.at(-1).date
    let splice = { rows: eniuRows, spliced: false }
    // ctx.readOfficialDaily: undefined → read the committed archive; null → no continuation (tests / offline)
    const readOfficial = ctx.readOfficialDaily === undefined ? readOfficialDailyFile : ctx.readOfficialDaily
    if (isEniuHsiPeStopped(eniuLast, today)) {
      if (!readOfficial) {
        if (fromArchive) throw new Error('本地存档降级后无官方日报可读，拒绝发布过旧冻结读数')
      } else {
        try {
          splice = spliceOfficialDaily(eniuRows, parseOfficialDaily(await readOfficial(), today))
          if (!splice.spliced) {
            if (fromArchive) throw new Error(`本地存档降级后未能拼接官方日报（${splice.reason}），拒绝发布过旧冻结读数`)
            ctx.issue(`hsi-pe-history: 未接恒生官方日报（${splice.reason}），沿用亿牛冻结窗口`)
          }
        } catch (e) {
          if (fromArchive) throw e
          ctx.issue(`hsi-pe-history: 读恒生官方日报存档失败（${errText(e)}），沿用亿牛冻结窗口`)
        }
      }
    }
    const result = hsiPe5yPercentile(splice.rows)
    const age = (Date.parse(today) - Date.parse(result.observationDate)) / 864e5
    const stopped = !splice.spliced && isEniuHsiPeStopped(result.observationDate, today)
    if (!stopped && age > 14) throw new Error(`恒指历史PE最新观测${result.observationDate}超过14天`)
    const archiveNote = fromArchive && archiveMeta
      ? `亿牛 t/60 取数失败，已降级为研究存档 ${archiveMeta.path}（同源 t/all，manifest 校验 sha256，抓取 ${archiveMeta.fetchedAt || '未知'}，全历史 ${archiveMeta.first}~${archiveMeta.last} 共 ${archiveMeta.rows} 行；近5年窗口按实际日期截取，样本数可能与 t/60 不同）。`
      : ''
    const head = splice.spliced
      ? `${archiveNote}亿牛序列止于 ${eniuLast}，其后接恒生官方每日指数报表PE（${HSI_OFFICIAL_DAILY_SOURCE}，存档 data-raw/jixing-global/hk-daily.json；两源重叠 ${splice.overlap} 个交易日最大差 ${splice.maxGap.toFixed(2)} 倍，每次运行复核，超过 ${SPLICE_MAX_GAP} 倍即停止拼接）。`
      : stopped ? `来源已停更（截至 ${ENIU_HSI_PE_STOPPED_ON}）；本序列仅作第三方日频参考，估值计票使用恒生官方月末PE分位。` : ''
    const basis = splice.spliced
      ? '亿牛未公开PE加权与盈利口径，但与恒生官方月末PE多期吻合（2025-10-31 13.17、2026-09-30 13.79）、与官方重叠日数值接近；仍只作参考，不单独计估值票（计票用官方月末PE分位）。'
      : '与恒生官方月末PE多期吻合（2025-10-31 13.17、2026-09-30 13.79），2026-10-16与官方日值13.53接近；网站未公开PE加权与盈利口径，不单独计估值票。'
    return [{ metricId: 'pe_history_5y_percentile', market: 'hsi', value: Number(result.value.toFixed(1)), observationDate: result.observationDate,
      source: fromArchive ? HSI_OFFICIAL_DAILY_SOURCE : HSI_PE_HISTORY_URL, unit: '%', kind: 'observed', frequency: 'daily',
      description: `${head}恒指日频PE近5年中位秩分位；${result.windowStart}~${result.observationDate}共${result.samples}个日点，当前PE ${result.currentPe.toFixed(2)}倍，分位${result.value.toFixed(1)}%。${basis}`.trim() }]
  } catch (e) {
    ctx.issue(`hsi-pe-history: ${errText(e)}`)
    return []
  }
}
