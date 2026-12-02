// 六维卡片展开后的「数据档案」：每个维度用了哪些来源、各自最新观测日、底层序列从哪年开始、缺失 / 过期的确切原因，
// 以及已有长历史时的原始读数走势。只描述：不改任何投票规则与门槛，不重放历史六维状态，不叠加之后的价格 / 收益 / 回撤。
// 图上的参考线只画现行规则里已经写明的线（如融资占比 6% / 10%、VIX 25 / 30、宽度 10% / 40%），不新增门槛。
import { isUs, type CycleSnapshot, type Evidence, type MacroContext, type Market } from './engine'
import { factUsable, type AutomaticFact, type AutomaticSnapshot, type BreadthSnapshot } from './automation'

export interface CnMarketSeries { name?: string; unit?: string; source?: string; scope?: string; frequency?: string; history: [string, number][] }
export interface CnMarketData { series: Record<string, CnMarketSeries> }
export interface HkPeRow { date: string; month?: string; hsi: number | null; hstech: number | null; source?: string }
export interface HkPeHistory { rows: HkPeRow[] }
export interface BreadthHistoryEntry {
  observationDate: string; priorDate: string | null; breadth: number; priorBreadth: number | null; universeId: string; universeDate: string | null
  kind: string; coverage: number | null; eligible: number | null; total: number | null; qualified: boolean; recordedAt: string; seed?: string
}
export interface BreadthHistory { startedAt?: string; markets: Partial<Record<Market, BreadthHistoryEntry[]>> }
/** 卡片展开后才读的长历史文件；读不到时各字段为 null，卡片照常显示来源与缺失原因。 */
export interface ExtraData { cnMarket: CnMarketData | null; hkPe: HkPeHistory | null; breadthHistory: BreadthHistory | null }

export type SourceStatus = 'ok' | 'stale' | 'missing' | 'reference'
export interface SourceLine {
  label: string; url?: string; latest?: string; since?: string; points?: number; frequency?: string
  status: SourceStatus; note?: string
}
export interface RefLine { value: number; label: string; tone: 'risk' | 'bottom' | 'positive' | 'neutral' }
export interface HistorySpec {
  id: string; title: string; unit: string; digits: number; points: [string, number][]
  lines?: RefLine[]; marks?: { date: string; label: string }[]; note: string
}
export interface Provenance { sources: SourceLine[]; charts: HistorySpec[]; missing?: string; pendingCharts?: string }

export interface ProvenanceInput {
  market: Market; row: Evidence; asOf: string
  automatic: AutomaticSnapshot | null; breadth: BreadthSnapshot | null; snapshot: CycleSnapshot | null
  cn: MacroContext | null; us: MacroContext | null; extra: ExtraData | null
}

const DAY = 86400000
const MAX_AGE: Record<string, number> = { daily: 14, weekly: 14, monthly: 75 }
const FREQ_LABEL: Record<string, string> = { daily: '日频', weekly: '周频', monthly: '月频' }
const ageDays = (date: string, asOf: string) => Math.round((Date.parse(asOf) - Date.parse(date)) / DAY)
const isDate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s)
const sorted = (points: [string, number][]) => points.filter(([d, v]) => isDate(d) && Number.isFinite(v)).sort((a, b) => a[0].localeCompare(b[0]))
const monthEnd = (d: string) => new Date(Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)), 0)).toISOString().slice(0, 10)

/** 某指标在自动采集档里的全部观测（按日期升序），以及最新一条。 */
function factSeries(automatic: AutomaticSnapshot | null, metricId: string, market: Market | 'all'): AutomaticFact[] {
  const map = new Map<string, AutomaticFact>()
  for (const f of automatic?.facts ?? []) if (f.metricId === metricId && f.market === market && f.kind === 'observed') map.set(f.observationDate, f)
  return [...map.values()].sort((a, b) => a.observationDate.localeCompare(b.observationDate))
}

/** 自动采集事实 → 一条来源；sinceText 写序列起点（中证 PE 等在说明里自带「自 YYYY-MM-DD 起」）。 */
function factLine(label: string, facts: AutomaticFact[], asOf: string, note?: string): SourceLine {
  const last = facts.at(-1)
  if (!last) return { label, status: 'missing', note: note ? `${note}；尚无采集记录` : '尚无采集记录' }
  const fromText = /自(\d{4}-\d{2}-\d{2})起/.exec(last.description)?.[1]
  const usable = factUsable(last, asOf)
  const age = ageDays(last.observationDate, asOf)
  const staleNote = usable ? undefined : `最新观测距今${age}天，超过${FREQ_LABEL[last.frequency] ?? ''}有效期${MAX_AGE[last.frequency] ?? 14}天，不计票`
  return {
    label, url: last.source, latest: last.observationDate, frequency: FREQ_LABEL[last.frequency], status: usable ? 'ok' : 'stale',
    since: fromText ?? facts[0].observationDate, points: fromText ? undefined : facts.length,
    note: [fromText ? undefined : `站内留档自${facts[0].observationDate}起${facts.length}条（每序列最多保留60条）`, staleNote, note].filter(Boolean).join('；') || undefined,
  }
}

/** cn-market-data.json 的长序列 → 仅展示的参考来源。 */
function cnLongLine(label: string, s: CnMarketSeries | undefined, note?: string): SourceLine | null {
  const h = s ? sorted(s.history) : []
  if (!h.length) return null
  return { label, url: s?.source, latest: h.at(-1)![0], since: h[0][0], points: h.length, frequency: s?.frequency, status: 'reference', note: [s?.scope, note].filter(Boolean).join('；') || undefined }
}

/** 宏观快照里的序列（history 近两年，long 为长史）→ 一条来源。 */
function macroLine(label: string, s: MacroContext['series'][string] | undefined, asOf: string, maxAge: number, url?: string, note?: string, voteFrom?: string): SourceLine {
  if (!s) return { label, status: 'missing', note: '宏观快照里没有这条序列' }
  const long = sorted(s.long ?? s.history)
  const latest = s.latest.date
  const age = ageDays(s.latest.date.length === 10 && s.latest.date.endsWith('-01') && maxAge >= 45 ? monthEnd(latest) : latest, asOf)
  return {
    label, url: url ?? s.source, latest, since: long[0]?.[0], points: long.length, status: age <= maxAge ? 'ok' : 'stale',
    note: [voteFrom, age > maxAge ? `最新观测距今${age}天，超过${maxAge}天有效期` : undefined, note].filter(Boolean).join('；') || undefined,
  }
}

/** 日频长序列按自然周取末值，图上点数可控。 */
export function weeklyLast(points: [string, number][]): [string, number][] {
  const out: [string, number][] = []
  let lastWeek = ''
  for (const [d, v] of sorted(points)) {
    const day = new Date(`${d}T00:00:00Z`)
    const week = new Date(day.getTime() + ((7 - day.getUTCDay()) % 7) * DAY).toISOString().slice(0, 10)
    if (week === lastWeek) out[out.length - 1] = [d, v]
    else out.push([d, v])
    lastWeek = week
  }
  return out
}

const quantile = (values: number[], q: number) => {
  const s = [...values].sort((a, b) => a - b)
  const i = (s.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i)
  return s[lo] + (s[hi] - s[lo]) * (i - lo)
}

function valuation(input: ProvenanceInput): Provenance {
  const { market, asOf, automatic, extra } = input
  if (market === 'csi300') {
    const z = factSeries(automatic, 'erp_z', 'csi300'), erp = factSeries(automatic, 'erp', 'csi300')
    const window = /窗口(\d{4}-\d{2}-\d{2})~(\d{4}-\d{2}-\d{2})，同日交集(\d+)点/.exec(z.at(-1)?.description ?? '')
    const stats = /均值([\d.-]+)、标准差([\d.]+)/.exec(z.at(-1)?.description ?? '')
    const sources = [
      factLine('沪深300 滚动PE（中证指数官网）', factSeries(automatic, 'pe', 'csi300'), asOf),
      factLine('中国10年国债收益率（东财转载）', factSeries(automatic, 'cn10y', 'csi300'), asOf),
      { ...factLine('ERP 5年标准分（投票用）', z, asOf), ...(window ? { since: window[1], points: Number(window[3]), note: `5年滚动窗口${window[1]}～${window[2]}，同日交集${window[3]}个日频点；站内另留档${z.length}个每日读数` } : {}) },
    ]
    const longTen = cnLongLine('中债10年国债（长史，仅展示）', extra?.cnMarket?.series.cnTenYear, '早段为周频，与投票用的日频东财转载值不是同一条序列')
    if (longTen) sources.push(longTen)
    const w = automatic?.erpWindow
    const mean = w?.mean ?? (stats ? Number(stats[1]) : NaN), sd = w?.sd ?? (stats ? Number(stats[2]) : NaN)
    const lines: RefLine[] = Number.isFinite(mean) && Number.isFinite(sd) && sd > 0
      ? [{ value: mean + 1.5 * sd, label: '低估线 z=+1.5', tone: 'bottom' }, { value: mean, label: '窗口均值', tone: 'neutral' }, { value: mean - sd, label: '偏贵线 z=−1', tone: 'risk' }] : []
    const charts: HistorySpec[] = []
    if (w && w.points.length >= 2) charts.push({ id: 'erp-window', title: `简化ERP（1/PE − 10年国债）· 投票所用5年窗口 ${w.windowStart}～${w.end}`, unit: '%', digits: 2, points: w.points, lines,
      note: `每周取最后一个同日点，共${w.points.length}点（计分用全部${w.n}个日频点）。参考线由同一窗口的均值与标准差换算，就是现行 z ≥ 1.5 / ≤ −1 的门槛。` })
    else if (erp.length >= 2) charts.push({ id: 'erp-archive', title: `简化ERP 站内留档（自 ${erp[0].observationDate} 起，${erp.length}个读数）`, unit: '%', digits: 2, points: erp.map(f => [f.observationDate, f.value]), lines,
      note: '5年窗口的周度序列由采集脚本下次运行后写入；此前只有站内留档的每日读数。参考线用最新一期窗口的均值与标准差换算（现行 z 门槛）。' })
    return { sources, charts }
  }
  if (isUs(market)) {
    const pe = factSeries(automatic, 'fwd_pe', market), pct = factSeries(automatic, 'fwd_pe_5y_percentile', market)
    const sources = [factLine('Forward PE（History of Market 自算 FY1/FY2，周度）', pe, asOf, '自算序列自2026-08-05起；已停发的终端授权序列不拼接'),
      pct.length ? factLine('Forward PE 近5年分位（投票用）', pct, asOf) : { label: 'Forward PE 近5年分位（投票用）', status: 'missing' as const, note: '尚未计算：近5年窗口内至少需要200个周度点（约4年），自算序列至今远不够' }]
    return { sources, charts: [], missing: pct.length ? undefined : '缺的是近5年分位所需的周度历史，当前 Forward PE 本身已有。' }
  }
  // 港股：官方月末 PE（60 个月审计种子 + 自动采集的新月份）
  const key = market === 'hsi' ? 'hsi' : 'hstech'
  const official = factSeries(automatic, 'pe_official_5y_percentile', market)
  const peFacts = factSeries(automatic, 'pe', market)
  const sources: SourceLine[] = [
    factLine('官方月末PE（恒生指数公司 XLSX）', peFacts, asOf),
    factLine('官方月末PE 五年分位（投票用，按 E/P 排序）', official, asOf),
  ]
  const rows = extra?.hkPe?.rows ?? []
  if (rows.length) sources.push({ label: '恒生官方月报月末PE审计种子（冻结）', url: 'https://www.hsi.com.hk/en-hk/index-resources/index-reports/', since: rows[0].date, latest: rows.at(-1)!.date, points: rows.length, frequency: '月频', status: 'reference', note: '60个月归档，新月份由自动采集追加' })
  if (market === 'hsi') {
    const eniu = factSeries(automatic, 'pe_history_5y_percentile', 'hsi')
    if (eniu.length) sources.push({ ...factLine('第三方日频PE分位（亿牛，已停更）', eniu, asOf), status: 'reference', note: '2026-10-30起停更，只作参考，不计票' })
  }
  const byMonth = new Map<string, [string, number]>()
  for (const r of rows) { const v = r[key]; if (isDate(r.date) && typeof v === 'number' && Number.isFinite(v)) byMonth.set(r.date.slice(0, 7), [r.date, v]) }
  for (const f of peFacts) if (f.frequency === 'monthly') byMonth.set(f.observationDate.slice(0, 7), [f.observationDate, f.value])
  const all = [...byMonth.values()].sort((a, b) => a[0].localeCompare(b[0]))
  const loss = all.filter(([, v]) => v <= 0).length
  const charts: HistorySpec[] = all.filter(([, v]) => v > 0).length >= 2 ? [{ id: 'hk-pe', title: `${market === 'hsi' ? '恒生指数' : '恒生科技'}官方月末PE（${all[0][0].slice(0, 7)} 起，${all.length}个月）`, unit: '倍', digits: 2,
    points: all.filter(([, v]) => v > 0),
    note: `投票用近5年官方月末样本的分位（按盈利收益率 E/P 排序，亏损月视为最贵）。${loss ? `${loss}个指数整体亏损月（PE为负）不画在图上。` : ''}图只画原始PE，不画分位门槛对应的PE。` }] : []
  return { sources, charts, pendingCharts: rows.length ? undefined : '官方月末PE长史读取中或未能读取' }
}

function funding(input: ProvenanceInput): Provenance {
  const { market, asOf, automatic, extra, us, snapshot } = input
  if (market === 'csi300') {
    const sources: SourceLine[] = [
      factLine('融资买入占成交额（沪深交易所官方，投票用）', factSeries(automatic, 'financing_buy_ratio_pct', 'csi300'), asOf, '分母：同日沪深A股及上市基金成交额，不含北交所'),
      factLine('完整周日均成交额 ÷ 此前52周（投票用）', factSeries(automatic, 'turnover_ratio_52w', 'csi300'), asOf),
      factLine('两市融资买入额', factSeries(automatic, 'financing_buy', 'all'), asOf),
    ]
    const share = extra?.cnMarket?.series.cnMarginBuyShare, amount = extra?.cnMarket?.series.cnAmount
    const shareLine = cnLongLine('融资买入额 ÷ 两市成交额（东财，长史仅展示）', share, '分母与投票口径不同，数值可比但不完全相同')
    const amountLine = cnLongLine('两市成交额（长史，仅展示）', amount)
    if (shareLine) sources.push(shareLine)
    if (amountLine) sources.push(amountLine)
    const points = share ? sorted(share.history).filter(([, v]) => v > 0) : []
    const charts: HistorySpec[] = points.length >= 2 ? [{ id: 'margin-share', title: `融资买入占两市成交额（${points[0][0].slice(0, 7)} 起，${points.length}个点）`, unit: '%', digits: 2, points,
      lines: [{ value: 10, label: '风险线 10%', tone: 'risk' }, { value: 6, label: '低杠杆线 6%', tone: 'bottom' }],
      note: '长史分母是上证综指＋深证综指成交额（东财），投票用的是交易所官方「沪深A股及上市基金成交额」，两者口径不同。低于6%判底部还须同时缩量到52周基准的0.5倍以下。' }] : []
    return { sources, charts, pendingCharts: extra?.cnMarket ? undefined : '融资占比长史（2010起）读取中或未能读取' }
  }
  if (isUs(market)) {
    const s = us?.series.cashDebt
    const week = snapshot?.markets[market]?.week ?? []
    const sources: SourceLine[] = [
      week.length ? { label: '指数完整周成交量（雅虎财经，投票用）', url: snapshot?.markets[market]?.source, since: week[0].date, latest: week.at(-1)!.date, points: week.length, frequency: '周频', status: ageDays(week.at(-1)!.date, asOf) <= 21 ? 'ok' : 'stale' }
        : { label: '指数完整周成交量（雅虎财经，投票用）', status: 'missing', note: '行情快照未读取' },
      macroLine('FINRA 客户现金 ÷ 保证金债务（投票用历史分位）', s, asOf, 75, 'https://www.finra.org/rules-guidance/key-topics/margin-accounts/margin-statistics', '全美券商口径，非本指数专属'),
    ]
    const long = s ? sorted(s.long ?? []) : []
    const values = long.map(([, v]) => v)
    const charts: HistorySpec[] = long.length >= 24 ? [{ id: 'cash-debt', title: `FINRA 客户现金 ÷ 保证金债务（${long[0][0].slice(0, 7)} 起，${long.length}个月）`, unit: '%', digits: 1, points: long,
      lines: [{ value: quantile(values, 0.9), label: '历史90%分位（杠杆出清线）', tone: 'bottom' }, { value: quantile(values, 0.1), label: '历史10%分位（杠杆过重线）', tone: 'risk' }],
      note: '投票用当前值在全部历史中的分位：≤10% 判风险，≥90% 判杠杆出清。两条参考线就是这两个分位在同一长史上的取值。' }] : []
    return { sources, charts }
  }
  const idx = market === 'hsi' ? '恒生指数' : '恒生科技'
  const ratio = factSeries(automatic, 'turnover_ratio_52w', market)
  const sources: SourceLine[] = [
    factLine(`${idx}完整周日均成交额 ÷ 此前52周（投票用）`, ratio, asOf, '由当前成分逐股成交额加总，与官方日报逐日核对'),
    factLine('南向近20日净买入（全港股背景）', factSeries(automatic, 'hk_south_20d', 'all'), asOf, '不代表本指数成分股流入'),
  ]
  if (market === 'hsi') sources.push(factLine('恒指完整周日均成交额（港元）', factSeries(automatic, 'index_week_daily_turnover_hkd', 'hsi'), asOf))
  const charts: HistorySpec[] = ratio.length >= 3 ? [{ id: 'hk-turnover', title: `${idx}周成交额 ÷ 52周基准 · 站内留档（自 ${ratio[0].observationDate} 起，${ratio.length}周）`, unit: '倍', digits: 2,
    points: ratio.map(f => [f.observationDate, f.value]), lines: [{ value: 1.5, label: '放量线 1.5倍', tone: 'positive' }, { value: 0.5, label: '缩量线 0.5倍', tone: 'bottom' }],
    note: '官方日报只开放约1–2个月，更早的周度比值没有同口径来源，只能从开始采集起逐周积累。' }] : []
  return { sources, charts }
}

function breadthProvenance(input: ProvenanceInput): Provenance {
  const { market, asOf, breadth, extra } = input
  if (isUs(market)) return { sources: [{ label: '成分股站上200日均线占比', status: 'missing', note: '尚未采集：缺当期成分名单（含调入调出）与逐股日线' }], charts: [], missing: '标普500 / 纳指100 的成分股宽度尚未接入，不计票，也不当作中性。' }
  const b = breadth?.markets[market]
  const sources: SourceLine[] = b ? [
    { label: '成分名单（官方）', url: b.source, latest: b.universeDate, status: b.kind === 'observed' ? 'ok' : 'stale', note: b.kind === 'observed' ? `名单日${b.universeDate}` : '名单为静态代理，未经官方自动确认，不计票' },
    { label: '站上MA200占比（统一观测日）', latest: b.observationDate, status: ageDays(b.observationDate, asOf) <= 14 && b.breadth !== null ? 'ok' : b.breadth === null ? 'missing' : 'stale',
      note: [`覆盖${(b.coverage * 100).toFixed(1)}%（${b.eligible}/${b.total}）`, b.breadth === null ? '未达95%覆盖，本期不给宽度' : undefined, ageDays(b.observationDate, asOf) > 14 ? `距今${ageDays(b.observationDate, asOf)}天，超过14天有效期` : undefined].filter(Boolean).join('；') },
  ] : [{ label: '站上MA200占比', status: 'missing', note: '宽度快照里没有这个指数' }]
  const list = extra?.breadthHistory?.markets[market] ?? []
  const first = list[0]
  if (first) sources.push({ label: '宽度逐期留档（只追加）', since: first.observationDate, latest: list.at(-1)!.observationDate, points: list.length, status: 'reference',
    note: `${list.some(e => e.seed) ? `前${list.filter(e => e.seed).length}条取自当时的周报留档，之后` : ''}每次采到新的统一观测日即追加，不回写` })
  const charts: HistorySpec[] = list.length >= 2 ? [{ id: 'breadth-history', title: `站上200日均线的成分股占比 · 自 ${first.observationDate} 起积累（${list.length}条）`, unit: '%', digits: 1,
    points: list.map(e => [e.observationDate, e.breadth]), lines: [{ value: 40, label: '转强线 40%', tone: 'positive' }, { value: 10, label: '极度低迷线 10%', tone: 'bottom' }],
    note: '每条都是当时的成分名单、当时的统一观测日算出的读数；名单随指数调整而变，前后不是同一批股票。只描述，不回算历史投票。' }] : []
  return { sources, charts,
    pendingCharts: charts.length ? undefined : extra?.breadthHistory ? first ? `自 ${first.observationDate} 起积累，目前${list.length}条，满2条后显示走势` : '该指数尚无宽度留档' : '宽度留档读取中或未能读取' }
}

function macro(input: ProvenanceInput): Provenance {
  const { market, asOf, cn, us, extra } = input
  if (isUs(market)) {
    const s = us?.series.nfci
    const long = s ? sorted(s.long ?? []) : []
    return { sources: [macroLine('芝加哥联储金融条件指数 NFCI（投票用近4个采样点）', s, asOf, 45, 'https://fred.stlouisfed.org/series/NFCI')],
      charts: long.length >= 24 ? [{ id: 'nfci', title: `NFCI（${long[0][0].slice(0, 7)} 起，${long.length}个月末采样）`, unit: '', digits: 2, points: long, lines: [{ value: 0, label: '0 = 历史平均', tone: 'neutral' }],
        note: '数值越低金融条件越宽松。投票只看最近4个采样点的方向与累计变动，图只作背景。' }] : [] }
  }
  const s = cn?.series.m1m2
  const sources = [macroLine('M1−M2 剪刀差（人民银行，宏观快照）', s, asOf, 75, 'https://www.pbc.gov.cn/', undefined, '投票只用2025年新口径下最近4个月')]
  const longLine = cnLongLine('M1−M2 长史（东财，仅展示）', extra?.cnMarket?.series.cnM1M2, '2025年起M1口径调整，前后不可直接比较')
  if (longLine) sources.push(longLine)
  const long = extra?.cnMarket ? sorted(extra.cnMarket.series.cnM1M2?.history ?? []) : []
  return { sources,
    charts: long.length >= 2 ? [{ id: 'm1m2', title: `M1−M2 剪刀差（${long[0][0].slice(0, 7)} 起，${long.length}个月）`, unit: '个百分点', digits: 1, points: long,
      marks: [{ date: '2025-01-01', label: '2025 M1新口径' }], note: '竖线处起M1按新口径统计，前后不跨口径比较；投票只用竖线之后的连续4个月。' }] : [],
    pendingCharts: extra?.cnMarket ? undefined : 'M1−M2长史（2008起）读取中或未能读取' }
}

function technical(input: ProvenanceInput): Provenance {
  const p = input.snapshot?.markets[input.market]
  if (!p) return { sources: [{ label: '指数周 / 月K线', status: 'missing', note: '行情快照未读取' }], charts: [] }
  const ok = (d: string | undefined, max: number) => !!d && ageDays(d, input.asOf) <= max
  return { sources: [
    { label: '周K线（只用已完成的周）', url: p.source, since: p.week[0]?.date, latest: p.week.at(-1)?.date, points: p.week.length, frequency: '周频', status: ok(p.week.at(-1)?.date, 21) ? 'ok' : 'stale' },
    { label: '月K线（至少60个月预热）', url: p.source, since: p.month[0]?.date, latest: p.month.at(-1)?.date, points: p.month.length, frequency: '月频', status: ok(p.month.at(-1)?.date, 75) ? 'ok' : 'stale' },
  ], charts: [] }
}

function overseas(input: ProvenanceInput): Provenance {
  const { us, asOf } = input
  const vix = us?.series.vix, ten = us?.series.tenYear
  const long = vix ? sorted(vix.long ?? []) : []
  return { sources: [macroLine('VIX 恐慌指数（Cboe，经 FRED）', vix, asOf, 14, 'https://fred.stlouisfed.org/series/VIXCLS'), macroLine('美债10年收益率（FRED DGS10）', ten, asOf, 14, 'https://fred.stlouisfed.org/series/DGS10', '投票看最近4期首值到最新值的变化')],
    charts: long.length >= 24 ? [{ id: 'vix', title: `VIX 月末值（${long[0][0].slice(0, 7)} 起，${long.length}个月）`, unit: '', digits: 1, points: long,
      lines: [{ value: 30, label: '风险线 30', tone: 'risk' }, { value: 25, label: '平稳上限 25', tone: 'positive' }], note: '投票用最新日值：≥30 判风险；<25 且美债利率明显下行才判偏多。图为月末采样，只作背景。' }] : [] }
}

/** 某个指数某一维的数据档案。 */
export function dimensionProvenance(input: ProvenanceInput): Provenance {
  switch (input.row.id) {
    case 'valuation': return valuation(input)
    case 'funding': return funding(input)
    case 'breadth': return breadthProvenance(input)
    case 'macro': return macro(input)
    case 'technical': return technical(input)
    case 'overseas': return overseas(input)
    default: return { sources: [], charts: [] }
  }
}

export const SOURCE_STATUS_LABEL: Record<SourceStatus, string> = { ok: '有效', stale: '已过期', missing: '缺失', reference: '仅展示' }
