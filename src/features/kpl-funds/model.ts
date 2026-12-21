// 金额统一为元；缺值为 null，展示时才换算亿元。
// 完整榜（kpl-funds.json）与历史曲线（kpl-funds-history.json）分源校验，互不放松。
export type FlowDay = { date: string; main: number | null; small: number | null; medium: number | null; large: number | null; superLarge: number | null }
export type FlowRow = { code: string; name: string; pct: number | null; main: number; mainRatio: number | null; superLarge: number | null; large: number | null; amount: number | null; industry: string | null }
export type Ranking = { inflow: FlowRow[]; outflow: FlowRow[] }
export type FundsSource = { label: string; url: string; id?: string }
/** rankingSource：排行的数据口径；旧的东方财富排行没有这个字段，新浪口径为 { id: 'sina' }（不分超大单、大单） */
export type KplFundsData = { version: 1; asOf: string; generatedAt: string; history: FlowDay[]; stocks: Ranking; industries: Ranking; sources: FundsSource[]; rankingSource?: { id: string; label: string } }
/** 与 data-raw/kpl-funds/history-only/kpl-funds.json 同结构：空排行 + unavailable.rankings。 */
export type KplFundsHistory = KplFundsData & {
  stocks: { inflow: []; outflow: [] }
  industries: { inflow: []; outflow: [] }
  unavailable: { rankings: string }
  sources: Array<{ id: string; label: string; url: string }>
}
export type FundsResolved = {
  history: FlowDay[]
  historyAsOf: string
  historyGeneratedAt: string
  historyFrom: 'history' | 'full'
  rankings: KplFundsData | null
  rankingsNote: string | null
  sources: FundsSource[]
}

const obj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)
const date = (x: unknown): x is string => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x) && Number.isFinite(Date.parse(x)) && new Date(x).toISOString().slice(0, 10) === x
const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)
const nullable = (x: unknown) => x === null || num(x)
const sourceUrl = (url: unknown): url is string => typeof url === 'string' && /^https:\/\/((push2|push2his)\.eastmoney\.com|vip\.stock\.finance\.sina\.com\.cn)\//.test(url)

function ranking(x: unknown, count: number, code: RegExp): boolean {
  if (!obj(x)) return false
  return ['inflow', 'outflow'].every(key => {
    const rows = x[key]
    return Array.isArray(rows) && rows.length === count && new Set(rows.map(r => obj(r) ? r.code : null)).size === count && rows.every((r, i) => obj(r) && typeof r.code === 'string' && code.test(r.code) && typeof r.name === 'string' && !!r.name.trim() && num(r.main) && (key === 'inflow' ? r.main >= 0 : r.main <= 0) && (!i || (key === 'inflow' ? r.main <= rows[i - 1].main : r.main >= rows[i - 1].main)) && ['pct', 'mainRatio', 'superLarge', 'large', 'amount'].every(k => nullable(r[k])) && (r.industry === null || typeof r.industry === 'string'))
  })
}

function emptyRanking(x: unknown): boolean {
  return obj(x) && Array.isArray(x.inflow) && x.inflow.length === 0 && Array.isArray(x.outflow) && x.outflow.length === 0
}

function validHistory(history: unknown, asOf: string): history is FlowDay[] {
  return Array.isArray(history) && !!history.length && history.every((r, i, rows) => obj(r) && date(r.date) && r.date <= asOf && (!i || r.date > rows[i - 1].date) && ['main', 'small', 'medium', 'large', 'superLarge'].every(k => nullable(r[k]))) && history.at(-1)?.date === asOf && num(history.at(-1)?.main)
}

/** 拒绝半份数据、字符串数字、非有限数和 HTML 回退页。完整四榜不可放松。 */
export function asKplFunds(x: unknown): KplFundsData | null {
  if (!obj(x) || x.version !== 1 || !date(x.asOf) || typeof x.generatedAt !== 'string' || !Number.isFinite(Date.parse(x.generatedAt))) return null
  if (!validHistory(x.history, x.asOf)) return null
  if (!ranking(x.stocks, 30, /^\d{6}$/) || !ranking(x.industries, 15, /^(BK\d{4}|sw2_\d{6})$/)) return null
  if (!Array.isArray(x.sources) || !x.sources.length || !x.sources.every(s => obj(s) && typeof s.label === 'string' && sourceUrl(s.url))) return null
  return x as unknown as KplFundsData
}

/** 历史专用文件：空排行 + unavailable.rankings；不得冒充完整榜。 */
export function asKplFundsHistory(x: unknown): KplFundsHistory | null {
  if (!obj(x) || x.version !== 1 || !date(x.asOf) || typeof x.generatedAt !== 'string' || !Number.isFinite(Date.parse(x.generatedAt))) return null
  if (!validHistory(x.history, x.asOf)) return null
  if (!emptyRanking(x.stocks) || !emptyRanking(x.industries)) return null
  if (!obj(x.unavailable) || typeof x.unavailable.rankings !== 'string' || !x.unavailable.rankings.trim()) return null
  if (!Array.isArray(x.sources) || !x.sources.length || !x.sources.every(s => obj(s) && typeof s.id === 'string' && !!s.id.trim() && typeof s.label === 'string' && sourceUrl(s.url))) return null
  return x as unknown as KplFundsHistory
}

/**
 * 主力曲线 / 当日摘要优先取更新且有效的历史文件；若历史 asOf 倒退则回退完整文件历史。
 * 四榜只来自完整文件，调用方负责标注归档日期。
 */
export function resolveFundsView(full: KplFundsData | null, hist: KplFundsHistory | null): FundsResolved | null {
  if (!full && !hist) return null
  const preferHist = !!hist && (!full || hist.asOf >= full.asOf)
  const historySide = preferHist ? hist! : full!
  const rankingsNote = full
    ? `以下排行取自 ${full.asOf} 的盘后存档。${historySide.asOf > full.asOf ? '最新排行暂缺，请勿与上方不同日期的资金净额直接比较。' : ''}`
    : (hist?.unavailable.rankings ?? null)
  const sources: FundsSource[] = []
  const seen = new Set<string>()
  for (const s of [...(preferHist ? hist!.sources : []), ...(full?.sources ?? []), ...(!preferHist && hist ? hist.sources : [])]) {
    if (seen.has(s.url)) continue
    seen.add(s.url)
    sources.push(s)
  }
  return {
    history: historySide.history,
    historyAsOf: historySide.asOf,
    historyGeneratedAt: historySide.generatedAt,
    historyFrom: preferHist ? 'history' : 'full',
    rankings: full,
    rankingsNote,
    sources,
  }
}

export const money = (x: number | null): string => x === null ? '—' : `${x > 0 ? '+' : ''}${(x / 1e8).toFixed(2).replace('-', '−')} 亿`
export const percent = (x: number | null): string => x === null ? '—' : `${x > 0 ? '+' : ''}${x.toFixed(2).replace('-', '−')}%`
export const tone = (x: number | null): string => x === null || x === 0 ? '' : x > 0 ? 'mm-up' : 'mm-down'
