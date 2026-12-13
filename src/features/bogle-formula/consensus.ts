/**
 * 伯格公式默认值：从站内「市场共识 / 现价」读数拼出来，而不是写死常数。
 *
 * - DY：当前股息率
 * - peStart：当前估值（CAPE / 前瞻 PE / 滚动 PE）
 * - peEnd：该口径历史中位（共识「公允」回归目标）
 * - g：分析师明年增速前 nearYears 年，其后回到长期名义；再折成 N 年年化
 *     （直接把明年 16% 填进 10 年会系统性高估）
 */

import type { BogleInput, BoglePreset, BoglePresetId } from './model'

export const LONG_RUN_GROWTH = 5.5
export const DEFAULT_YEARS = 10
export const NEAR_CONSENSUS_YEARS = 2

type Point = [string, number]

export type SeriesPoint = { date: string; value: number }

export type ConsensusSnapshot = {
  asOf: string
  sources: string[]
  spx: {
    dy: SeriesPoint | null
    cape: SeriesPoint | null
    capeMedian: number | null
    trailingPe: SeriesPoint | null
    trailingPeMedian: number | null
    fwdPe: SeriesPoint | null
    fwdPeMedian: number | null
    earningsThisYear: SeriesPoint | null
    earningsNextYear: SeriesPoint | null
  }
  csi300: {
    pe: SeriesPoint | null
    peEnd: number | null
    dy: number | null
    roe: number | null
  }
  hsi: {
    pe: SeriesPoint | null
    peEnd: number | null
    dy: number | null
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

function lastPoint(history: unknown): SeriesPoint | null {
  if (!Array.isArray(history) || history.length === 0) return null
  const raw = history[history.length - 1]
  if (!Array.isArray(raw) || raw.length < 2) return null
  const date = typeof raw[0] === 'string' ? raw[0] : null
  const value = typeof raw[1] === 'number' ? raw[1] : Number(raw[1])
  if (!date || !Number.isFinite(value)) return null
  return { date, value }
}

function medianOf(history: unknown): number | null {
  if (!Array.isArray(history) || history.length === 0) return null
  const vals = history
    .map(p => (Array.isArray(p) ? Number(p[1]) : NaN))
    .filter(Number.isFinite)
    .sort((a, b) => a - b)
  if (!vals.length) return null
  const mid = Math.floor(vals.length / 2)
  return vals.length % 2 ? vals[mid]! : (vals[mid - 1]! + vals[mid]!) / 2
}

function seriesOf(us: unknown, key: string): unknown {
  if (!isRecord(us) || !isRecord(us.series)) return null
  return us.series[key]
}

function historyOf(series: unknown): unknown {
  return isRecord(series) ? series.history : null
}

/** 近端共识增速 + 远端长期名义 → N 年年化 */
export function blendConsensusGrowth(
  nearPct: number,
  longRunPct: number,
  years: number,
  nearYears = NEAR_CONSENSUS_YEARS,
): number {
  if (!(years > 0) || !Number.isFinite(nearPct) || !Number.isFinite(longRunPct)) return longRunPct
  const n = Math.max(0, Math.min(nearYears, years))
  const rest = years - n
  const factor = Math.pow(1 + nearPct / 100, n) * Math.pow(1 + longRunPct / 100, rest)
  return (Math.pow(factor, 1 / years) - 1) * 100
}

export function round(n: number, digits = 2): number {
  const p = 10 ** digits
  return Math.round(n * p) / p
}

export function parseConsensus(input: {
  usMarket?: unknown
  indexHistory?: unknown
  jixingTable?: unknown
  jixingGlobal?: unknown
}): ConsensusSnapshot {
  const { usMarket, indexHistory, jixingTable, jixingGlobal } = input
  const dyS = seriesOf(usMarket, 'spxDividendYield')
  const capeS = seriesOf(usMarket, 'shillerCape')
  const peS = seriesOf(usMarket, 'spxPe')
  const thisY = seriesOf(usMarket, 'spxEarningsThisYear')
  const nextY = seriesOf(usMarket, 'spxEarningsNextYear')

  const indexes = isRecord(indexHistory) && isRecord(indexHistory.indexes) ? indexHistory.indexes : null
  const spx = indexes && isRecord(indexes.spx) ? indexes.spx : null
  const fpe = spx && Array.isArray(spx.fpe) ? spx.fpe : null

  const csiRow = Array.isArray(isRecord(jixingTable) ? jixingTable.rows : null)
    ? (jixingTable as { rows: Record<string, unknown>[] }).rows.find(r => String(r.code) === '000300' || /沪深.?300/.test(String(r.name)))
    : null
  const hsiRow = isRecord(jixingGlobal) && isRecord(jixingGlobal.hk) && Array.isArray(jixingGlobal.hk.rows)
    ? (jixingGlobal.hk.rows as Record<string, unknown>[]).find(r => String(r.name) === '恒生指数' || String(r.key) === 'hsi')
    : null

  const hsiHist = hsiRow && Array.isArray(hsiRow.history) ? hsiRow.history as Point[] : null
  const hsiRefs = hsiRow && isRecord(hsiRow.refs) ? hsiRow.refs : null
  const hsiPeEnd = hsiRefs && typeof hsiRefs.low === 'number' && typeof hsiRefs.high === 'number'
    ? (hsiRefs.low + hsiRefs.high) / 2
    : medianOf(hsiHist)

  const csiPeRefs = csiRow && Array.isArray(csiRow.peRefs)
    ? (csiRow.peRefs as unknown[]).map(Number).filter(Number.isFinite)
    : []
  const csiPeEnd = csiPeRefs.length >= 2
    ? (csiPeRefs[0]! + csiPeRefs[1]!) / 2
    : typeof csiRow?.pe === 'number' ? csiRow.pe : null

  const dates = [
    lastPoint(historyOf(dyS))?.date,
    lastPoint(historyOf(capeS))?.date,
    lastPoint(fpe)?.date,
    typeof csiRow?.date === 'string' ? csiRow.date : null,
    typeof hsiRow?.date === 'string' ? hsiRow.date : null,
  ].filter(Boolean) as string[]
  const asOf = dates.sort().at(-1) ?? '—'

  const sources: string[] = []
  if (dyS) sources.push('us-market-data（multpl 股息 / CAPE / FactSet 盈利共识）')
  if (fpe) sources.push('index-history（标普前瞻 PE）')
  if (csiRow) sources.push('jixing-table（沪深300 PE / 股息率）')
  if (hsiRow) sources.push('jixing-global（恒指 PE / 股息率）')

  return {
    asOf,
    sources,
    spx: {
      dy: lastPoint(historyOf(dyS)),
      cape: lastPoint(historyOf(capeS)),
      capeMedian: medianOf(historyOf(capeS)),
      trailingPe: lastPoint(historyOf(peS)),
      trailingPeMedian: medianOf(historyOf(peS)),
      fwdPe: lastPoint(fpe),
      fwdPeMedian: medianOf(fpe),
      earningsThisYear: lastPoint(historyOf(thisY)),
      earningsNextYear: lastPoint(historyOf(nextY)),
    },
    csi300: {
      pe: typeof csiRow?.pe === 'number' && typeof csiRow?.date === 'string'
        ? { date: csiRow.date, value: csiRow.pe }
        : null,
      peEnd: csiPeEnd,
      dy: typeof csiRow?.dp === 'number' ? csiRow.dp * 100 : null,
      roe: typeof csiRow?.roe === 'number' ? csiRow.roe * 100 : null,
    },
    hsi: {
      pe: typeof hsiRow?.pe === 'number' && typeof hsiRow?.date === 'string'
        ? { date: hsiRow.date, value: hsiRow.pe }
        : null,
      peEnd: hsiPeEnd,
      dy: typeof hsiRow?.dy === 'number' ? hsiRow.dy : null,
    },
  }
}

function inputOr(
  partial: Partial<BogleInput>,
  fallback: BogleInput,
): BogleInput {
  return {
    dividendYield: partial.dividendYield ?? fallback.dividendYield,
    earningsGrowth: partial.earningsGrowth ?? fallback.earningsGrowth,
    peStart: partial.peStart ?? fallback.peStart,
    peEnd: partial.peEnd ?? fallback.peEnd,
    years: partial.years ?? fallback.years,
  }
}

/** 静态兜底（读数失败时）；正式默认一律走 buildConsensusPresets */
export const FALLBACK_PRESETS: BoglePreset[] = [
  {
    id: 'spx-cape',
    label: '标普 500 · CAPE',
    peLabel: 'CAPE',
    asOf: '—',
    note: '读数暂不可用，先用兜底：长期名义增速 + CAPE 向历史中位回归。',
    input: { dividendYield: 1.2, earningsGrowth: 5.5, peStart: 30, peEnd: 17, years: DEFAULT_YEARS },
  },
  {
    id: 'spx-fwd',
    label: '标普 500 · 前瞻 PE',
    peLabel: '前瞻 PE',
    asOf: '—',
    note: '读数暂不可用，先用兜底。',
    input: { dividendYield: 1.2, earningsGrowth: 5.5, peStart: 18, peEnd: 17, years: DEFAULT_YEARS },
  },
  {
    id: 'csi300',
    label: '沪深 300',
    peLabel: '滚动 PE',
    asOf: '—',
    note: '读数暂不可用，先用兜底。',
    input: { dividendYield: 2.5, earningsGrowth: 6, peStart: 13, peEnd: 13, years: DEFAULT_YEARS },
  },
  {
    id: 'hsi',
    label: '恒生指数',
    peLabel: 'PE',
    asOf: '—',
    note: '读数暂不可用，先用兜底。',
    input: { dividendYield: 3.2, earningsGrowth: 5, peStart: 12, peEnd: 12, years: DEFAULT_YEARS },
  },
]

export function buildConsensusPresets(snap: ConsensusSnapshot): BoglePreset[] {
  const years = DEFAULT_YEARS
  const next = snap.spx.earningsNextYear?.value
  const thisY = snap.spx.earningsThisYear?.value
  // 近端共识：优先明年，缺则用今年；再没有就纯长期
  const near = next ?? thisY ?? LONG_RUN_GROWTH
  const gSpx = round(blendConsensusGrowth(near, LONG_RUN_GROWTH, years), 2)
  const gNote = next != null
    ? `盈利增速 g 用 FactSet 明年共识 ${next.toFixed(1)}% 扛前 ${NEAR_CONSENSUS_YEARS} 年，其后回到长期名义 ${LONG_RUN_GROWTH}%，折成 ${years} 年年化 ${gSpx}%（不是把明年增速直接填满十年）。`
    : `盈利增速暂无分析师共识，先用长期名义 ${LONG_RUN_GROWTH}%。`

  const dy = snap.spx.dy?.value
  const cape = snap.spx.cape?.value
  const capeMed = snap.spx.capeMedian
  const fwd = snap.spx.fwdPe?.value
  const fwdMed = snap.spx.fwdPeMedian ?? snap.spx.trailingPeMedian

  const spxCape: BoglePreset = {
    id: 'spx-cape',
    label: '标普 500 · CAPE',
    peLabel: 'CAPE',
    asOf: snap.asOf,
    note: [
      dy != null ? `股息率 DY ${dy.toFixed(2)}%（multpl 现价）` : '股息率暂缺',
      cape != null ? `起点 CAPE ${cape.toFixed(1)}` : '起点 CAPE 暂缺',
      capeMed != null ? `终点取 CAPE 历史中位 ${capeMed.toFixed(1)}` : `终点兜底 ${LONG_RUN_GROWTH}`,
      gNote,
    ].join('；'),
    input: inputOr({
      dividendYield: dy != null ? round(dy, 2) : undefined,
      earningsGrowth: gSpx,
      peStart: cape != null ? round(cape, 2) : undefined,
      peEnd: capeMed != null ? round(capeMed, 2) : 17,
      years,
    }, FALLBACK_PRESETS[0]!.input),
  }

  const spxFwd: BoglePreset = {
    id: 'spx-fwd',
    label: '标普 500 · 前瞻 PE',
    peLabel: '前瞻 PE',
    asOf: snap.asOf,
    note: [
      dy != null ? `股息率同 CAPE 预设 ${dy.toFixed(2)}%` : '股息率暂缺',
      fwd != null ? `起点前瞻 PE ${fwd.toFixed(1)}（站内成分汇总）` : '起点前瞻 PE 暂缺',
      fwdMed != null ? `终点取前瞻 PE 历史中位 ${fwdMed.toFixed(1)}` : '终点用兜底',
      gNote,
    ].join('；'),
    input: inputOr({
      dividendYield: dy != null ? round(dy, 2) : undefined,
      earningsGrowth: gSpx,
      peStart: fwd != null ? round(fwd, 2) : undefined,
      peEnd: fwdMed != null ? round(fwdMed, 2) : 17,
      years,
    }, FALLBACK_PRESETS[1]!.input),
  }

  // A 股：股息用中证 dp；增速用 ROE×留存近似（无一致预期时），否则长期名义略高一点
  const csiG = snap.csi300.roe != null
    ? round(Math.min(12, Math.max(3, snap.csi300.roe * 0.55)), 2) // 粗：ROE×留存约一半当增长共识
    : 6
  const csi300: BoglePreset = {
    id: 'csi300',
    label: '沪深 300',
    peLabel: '滚动 PE',
    asOf: snap.csi300.pe?.date ?? snap.asOf,
    note: [
      snap.csi300.dy != null ? `股息率 ${snap.csi300.dy.toFixed(2)}%（中证 D/P）` : '股息率暂缺',
      snap.csi300.pe ? `起点滚动 PE ${snap.csi300.pe.value.toFixed(2)}` : '起点 PE 暂缺',
      snap.csi300.peEnd != null ? `终点取估值表参考中枢 ${snap.csi300.peEnd.toFixed(2)}` : '终点用现价',
      snap.csi300.roe != null
        ? `增速用 ROE ${snap.csi300.roe.toFixed(1)}%×约一半留存 ≈ ${csiG}%（A 股宽基无统一分析师长期共识时的市况近似）`
        : `增速用长期名义约 ${csiG}%`,
    ].join('；'),
    input: inputOr({
      dividendYield: snap.csi300.dy != null ? round(snap.csi300.dy, 2) : undefined,
      earningsGrowth: csiG,
      peStart: snap.csi300.pe ? round(snap.csi300.pe.value, 2) : undefined,
      peEnd: snap.csi300.peEnd != null ? round(snap.csi300.peEnd, 2) : snap.csi300.pe?.value,
      years,
    }, FALLBACK_PRESETS[2]!.input),
  }

  const hsiG = 5 // 港股宽基无稳定卖方长期共识，用名义长期
  const hsi: BoglePreset = {
    id: 'hsi',
    label: '恒生指数',
    peLabel: 'PE',
    asOf: snap.hsi.pe?.date ?? snap.asOf,
    note: [
      snap.hsi.dy != null ? `股息率 ${snap.hsi.dy.toFixed(2)}%（恒生公布）` : '股息率暂缺',
      snap.hsi.pe ? `起点 PE ${snap.hsi.pe.value.toFixed(2)}` : '起点 PE 暂缺',
      snap.hsi.peEnd != null ? `终点取近窗低高中位 ${snap.hsi.peEnd.toFixed(2)}` : '终点用现价',
      `增速暂无统一卖方长期共识，用名义长期 ${hsiG}%`,
    ].join('；'),
    input: inputOr({
      dividendYield: snap.hsi.dy != null ? round(snap.hsi.dy, 2) : undefined,
      earningsGrowth: hsiG,
      peStart: snap.hsi.pe ? round(snap.hsi.pe.value, 2) : undefined,
      peEnd: snap.hsi.peEnd != null ? round(snap.hsi.peEnd, 2) : snap.hsi.pe?.value,
      years,
    }, FALLBACK_PRESETS[3]!.input),
  }

  return [spxCape, spxFwd, csi300, hsi]
}

export function presetById(presets: BoglePreset[], id: BoglePresetId): BoglePreset {
  return presets.find(p => p.id === id) ?? presets[0]!
}
