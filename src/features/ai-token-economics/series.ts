// 把 src/features/ai-token-economics/*.json 变成图表用的时间序列。
// 只做换算（相除、求份额、以区间首日为 100 的指数），不插值：缺的日期 / 周 / 月保持缺口。
import dailyRaw from './ramp-token-daily.json'
import monthlyRaw from './ramp-monthly.json'
import openRouterRaw from './openrouter-weekly.json'
import epochRaw from './price-trends.json'
import revenueRaw from './revenue.json'
import type { Snapshot } from './data'

export interface TsPoint { t: string; v: number | null; note?: string }
export interface TsSeries {
  key: string
  label: string
  /** 颜色编号，对应 CSS 的 data-tone */
  tone: number
  points: TsPoint[]
  /** 读数框里的来源说明 */
  source: string
  dashed?: boolean
  /** 两点之间价格保持不变（阶梯线） */
  step?: boolean
  /** 只画点，不连线 */
  dotsOnly?: boolean
  /** 相邻两点相隔超过这么多天就断开，显示缺口 */
  gapDays?: number
  /** 截至该日（含）的折线与读数使用这个间隔 */
  gapDaysUntil?: { t: string; days: number }
  /** 默认是否显示 */
  hidden?: boolean
}
export interface TsMarker { t: string; label: string }

// ---------- Ramp 逐日 ----------

interface DailyFile {
  meta: { archive: string; coverage: [string, string] }
  dates: string[]
  series: Record<'openai' | 'anthropic', { cost: (number | null)[]; tokens: (number | null)[] }>
}
const daily = dailyRaw as unknown as DailyFile
export const RAMP_DAILY_META = daily.meta

const ratio = (a: number | null, b: number | null): number | null => (a === null || b === null || !b ? null : a / b)
const add = (a: number | null, b: number | null): number | null => (a === null || b === null ? null : a + b)

export interface RampDay { t: string; tokens: number | null; cost: number | null; price: number | null; openai: number | null; anthropic: number | null; anthropicTokenShare: number | null; anthropicSpendShare: number | null }

/** 每天：两家合计 Token 与花费（7 日合计）、每百万 Token 价格、Anthropic 在两家中的份额 */
export function rampDays(file: DailyFile = daily): RampDay[] {
  const { openai: o, anthropic: a } = file.series
  return file.dates.map((t, i) => {
    const tokens = add(o.tokens[i], a.tokens[i]), cost = add(o.cost[i], a.cost[i])
    const per = (c: number | null, n: number | null) => { const r = ratio(c, n); return r === null ? null : r * 1e6 }
    return {
      t, tokens, cost,
      price: per(cost, tokens), openai: per(o.cost[i], o.tokens[i]), anthropic: per(a.cost[i], a.tokens[i]),
      anthropicTokenShare: ratio(a.tokens[i], tokens), anthropicSpendShare: ratio(a.cost[i], cost),
    }
  })
}

/** 以 from 起第一个有值的日子为 100 的指数 */
export function rebase(points: TsPoint[], from?: string): TsPoint[] {
  const base = points.find(p => (!from || p.t >= from) && p.v !== null && p.v > 0)?.v
  return points.map(p => ({ ...p, v: base && p.v !== null ? (p.v / base) * 100 : null }))
}

const fmtBig = (v: number, unit: string) => (v >= 1e12 ? `${(v / 1e12).toFixed(2)} 万亿${unit}` : v >= 1e8 ? `${(v / 1e8).toFixed(2)} 亿${unit}` : `${(v / 1e4).toFixed(1)} 万${unit}`)

export function rampVolumeSpendSeries(days = rampDays()): TsSeries[] {
  return [
    { key: 'tokens', label: 'Token 用量', tone: 1, source: 'Ramp 逐日（网页存档）', gapDays: 2, points: days.map(d => ({ t: d.t, v: d.tokens, note: d.tokens === null ? undefined : `${fmtBig(d.tokens, ' Token')} / 7 日` })) },
    { key: 'cost', label: 'Token 花费', tone: 2, source: 'Ramp 逐日（网页存档）', gapDays: 2, points: days.map(d => ({ t: d.t, v: d.cost, note: d.cost === null ? undefined : `${fmtBig(d.cost, '美元')} / 7 日` })) },
  ]
}

/** 每百万 Token 价格：逐日（截至 2026-10-11）+ 之后 Tokenomics 表各期的点（同一口径：截至当周的 7 日值） */
export function rampPriceSeries(snapshots: Snapshot[], days = rampDays()): TsSeries[] {
  const last = days[days.length - 1]?.t ?? ''
  const later = snapshots.filter(s => s.weekEnding > last)
  const dots = (pick: (s: Snapshot) => number): TsPoint[] => later.map(s => ({ t: s.weekEnding, v: pick(s), note: `Tokenomics 表，${s.weekEnding} 当周` }))
  return [
    { key: 'combined', label: '两家综合', tone: 3, source: 'Ramp 逐日（网页存档）', gapDays: 2, points: days.map(d => ({ t: d.t, v: d.price })) },
    { key: 'openai', label: 'OpenAI', tone: 2, source: 'Ramp 逐日（网页存档）', gapDays: 2, points: days.map(d => ({ t: d.t, v: d.openai })) },
    { key: 'anthropic', label: 'Anthropic', tone: 1, source: 'Ramp 逐日（网页存档）', gapDays: 2, points: days.map(d => ({ t: d.t, v: d.anthropic })) },
    { key: 'combined-table', label: '两家综合（Tokenomics 表）', tone: 3, source: 'Ramp Tokenomics 表', dotsOnly: true, points: dots(s => s.price.combined.now) },
    { key: 'openai-table', label: 'OpenAI（Tokenomics 表）', tone: 2, source: 'Ramp Tokenomics 表', dotsOnly: true, hidden: true, points: dots(s => s.price.openai.now) },
    { key: 'anthropic-table', label: 'Anthropic（Tokenomics 表）', tone: 1, source: 'Ramp Tokenomics 表', dotsOnly: true, hidden: true, points: dots(s => s.price.anthropic.now) },
  ]
}

export function rampShareSeries(days = rampDays()): TsSeries[] {
  const pct = (v: number | null) => (v === null ? null : v * 100)
  return [
    { key: 'spend', label: 'Anthropic 花费份额', tone: 1, source: 'Ramp 逐日（网页存档）', gapDays: 2, points: days.map(d => ({ t: d.t, v: pct(d.anthropicSpendShare) })) },
    { key: 'tokens', label: 'Anthropic 用量份额', tone: 1, dashed: true, source: 'Ramp 逐日（网页存档）', gapDays: 2, points: days.map(d => ({ t: d.t, v: pct(d.anthropicTokenShare) })) },
  ]
}

// ---------- Ramp 月度 ----------

interface MonthlyFile {
  meta: { retrievedAt: string; coverage: [string, string] }
  months: string[]
  adoption: (number | null)[]
  vendors: Record<string, (number | null)[]>
  aiShareOfSpend: (number | null)[]
  spendPerEmployee: { median: (number | null)[]; top10Median: (number | null)[]; top1Median: (number | null)[] } | null
}
const monthly = monthlyRaw as unknown as MonthlyFile
export const RAMP_MONTHLY_META = monthly.meta
export const RAMP_MONTHLY = monthly

const monthPts = (vals: (number | null)[], file = monthly): TsPoint[] => file.months.map((t, i) => ({ t, v: vals[i] ?? null }))
const SRC_MONTHLY = 'Ramp AI Index 月度'

export function adoptionSeries(file = monthly): TsSeries[] {
  const vendor = (name: string, tone: number, hidden = false): TsSeries => ({ key: name, label: name, tone, source: SRC_MONTHLY, gapDays: 45, hidden, points: monthPts(file.vendors[name] ?? [], file) })
  return [
    { key: 'all', label: '全部企业', tone: 3, source: SRC_MONTHLY, gapDays: 45, points: monthPts(file.adoption, file) },
    vendor('Anthropic', 1), vendor('OpenAI', 2), vendor('xAI', 5), vendor('DeepSeek', 4, true), vendor('Mistral AI', 6, true),
  ]
}

export function spendIntensitySeries(file = monthly): TsSeries[] {
  const p = file.spendPerEmployee
  if (!p) return []
  return [
    { key: 'median', label: '中位数企业', tone: 3, source: SRC_MONTHLY, gapDays: 45, points: monthPts(p.median, file) },
    { key: 'top10', label: '支出最高 10% 企业的中位数', tone: 2, source: SRC_MONTHLY, gapDays: 45, points: monthPts(p.top10Median, file) },
    { key: 'top1', label: '支出最高 1% 企业的中位数', tone: 1, source: SRC_MONTHLY, gapDays: 45, points: monthPts(p.top1Median, file) },
  ]
}

export function aiShareOfSpendSeries(file = monthly): TsSeries[] {
  return [{ key: 'share', label: 'AI 占企业非薪酬支出', tone: 3, source: SRC_MONTHLY, gapDays: 45, points: monthPts(file.aiShareOfSpend, file) }]
}

// ---------- OpenRouter 周度 ----------

interface OrTotal { week: string; tokens: number; organic?: number; vintage: string }
interface OrAuthors { week: string; vintage: string; tokens: Record<string, number> }
interface OrFile { meta: { retrievedAt: string; sourceUrl: string; api: string[]; archives: string[] }; totals: OrTotal[]; authors: OrAuthors[] }
const openRouter = openRouterRaw as unknown as OrFile
export const OPENROUTER_META = openRouter.meta
export const OPENROUTER = openRouter

const vintageLabel = (v: string) => (v.startsWith('api:') ? `OpenRouter 接口（${v.slice(4)} 取）` : `网页存档 ${v.slice(8, 12)}-${v.slice(12, 14)}-${v.slice(14, 16)} 版`)

export function openRouterTotalSeries(file = openRouter): TsSeries[] {
  const withOrganic = file.totals.filter(r => r.organic !== undefined && r.organic !== r.tokens)
  const firstByok = withOrganic[0]?.week
  return [
    { key: 'all', label: '每周 Token 总量', tone: 3, source: 'OpenRouter', gapDays: 8, points: file.totals.map(r => ({ t: r.week, v: r.tokens, note: vintageLabel(r.vintage) })) },
    { key: 'organic', label: '不含用户自带密钥（BYOK）', tone: 3, dashed: true, source: 'OpenRouter 接口', gapDays: 8, points: firstByok ? file.totals.filter(r => r.week >= firstByok && r.organic !== undefined).map(r => ({ t: r.week, v: r.organic! })) : [] },
  ]
}

/** 换口径的位置：相邻两周来自「旧口径存档」与「新口径存档」的分界，以及开始计入 BYOK 的周 */
export function openRouterMarkers(file = openRouter): TsMarker[] {
  const out: TsMarker[] = []
  const oldDef = (v: string) => v === 'wayback:20250303091910' || v === 'wayback:20250601011448'
  for (let i = 1; i < file.totals.length; i++) if (oldDef(file.totals[i - 1].vintage) && !oldDef(file.totals[i].vintage)) out.push({ t: file.totals[i].week, label: '换口径' })
  const byok = file.totals.find(r => r.organic !== undefined && r.organic !== r.tokens)
  if (byok) out.push({ t: byok.week, label: '计入 BYOK' })
  return out
}

export const OR_AUTHORS: Array<{ key: string; label: string; tone: number; hidden?: boolean }> = [
  { key: 'anthropic', label: 'Anthropic', tone: 1 },
  { key: 'openai', label: 'OpenAI', tone: 2 },
  { key: 'google', label: 'Google', tone: 3 },
  { key: 'deepseek', label: 'DeepSeek', tone: 4 },
  { key: 'x-ai', label: 'xAI', tone: 5, hidden: true },
  { key: 'qwen', label: '通义千问', tone: 6, hidden: true },
  { key: 'tencent', label: '腾讯', tone: 8, hidden: true },
]

/** 各开发商占每周总量的份额（%）；不在当周前 9 名的为缺口（不是 0） */
export function openRouterShareSeries(file = openRouter): TsSeries[] {
  return OR_AUTHORS.map(a => ({
    key: a.key, label: a.label, tone: a.tone, hidden: a.hidden, source: 'OpenRouter', gapDays: 8,
    points: file.authors.map(r => {
      const total = Object.values(r.tokens).reduce((x, y) => x + y, 0)
      const v = r.tokens[a.key]
      return { t: r.week, v: v === undefined || !total ? null : (v / total) * 100, note: v === undefined ? '当周不在前 9 名' : undefined }
    }),
  }))
}

// ---------- Epoch AI ----------

interface EpochGroup { benchmark: string; threshold: string; range: string; points: Array<{ date: string; model: string; price: number; score: number }> }
interface EpochFile { meta: { retrievedAt: string; sourceUrl: string }; groups: EpochGroup[] }
const epoch = epochRaw as unknown as EpochFile
export const EPOCH_META = epoch.meta

const EPOCH_PICK: Array<{ benchmark: string; threshold: string; label: string; tone: number; hidden?: boolean }> = [
  { benchmark: 'MMLU', threshold: 'GPT-3.5', label: '常识问答达到 GPT-3.5 水平（MMLU）', tone: 6 },
  { benchmark: 'MMLU', threshold: 'GPT-4-0314', label: '常识问答达到 GPT-4 水平（MMLU）', tone: 2 },
  { benchmark: 'GPQA Diamond', threshold: 'GPT-4-0314', label: '博士级科学题达到 GPT-4 水平（GPQA）', tone: 1 },
  { benchmark: 'MATH-500', threshold: 'GPT-4 Turbo', label: '数学题达到 GPT-4 Turbo 水平（MATH-500）', tone: 4, hidden: true },
  { benchmark: 'LMSys Chatbot Arena ELO', threshold: 'GPT-4 Turbo', label: '对话评分达到 GPT-4 Turbo 水平（Arena）', tone: 5, hidden: true },
]

export function epochSeries(file = epoch): TsSeries[] {
  return EPOCH_PICK.flatMap(p => {
    const g = file.groups.find(x => x.benchmark === p.benchmark && x.threshold === p.threshold)
    return g ? [{ key: `${p.benchmark}|${p.threshold}`, label: p.label, tone: p.tone, hidden: p.hidden, source: 'Epoch AI', step: true, points: g.points.map(x => ({ t: x.date, v: x.price, note: x.model })) }] : []
  })
}

export function epochGroup(benchmark: string, threshold: string): EpochGroup | undefined {
  return epoch.groups.find(x => x.benchmark === benchmark && x.threshold === threshold)
}

// ---------- 收入 ----------

export interface RevenuePoint {
  company: 'OpenAI' | 'Anthropic'
  date: string
  metric: string
  valueB: number
  sourceType: '公司公告' | '公开报道' | '招股书（媒体报道）'
  outlet: string
  url: string
  note?: string
}
interface RevenueFile { meta: { retrievedAt: string }; points: RevenuePoint[] }
const revenue = revenueRaw as unknown as RevenueFile
export const REVENUE = revenue

export function revenueSeries(metric: '年化收入' | '季度收入' = '年化收入', file = revenue): TsSeries[] {
  const of = (company: RevenuePoint['company'], tone: number): TsSeries => ({
    key: company, label: company, tone, source: '见各点出处',
    // 相邻两点隔得太久（季度收入 > 100 天、年化收入 > 240 天）就断开，缺口看得出来
    gapDays: metric === '季度收入' ? 100 : 240,
    points: file.points.filter(p => p.company === company && p.metric === metric).sort((a, b) => a.date.localeCompare(b.date))
      .map(p => ({ t: p.date, v: p.valueB, note: `${p.outlet}（${p.sourceType}）` })),
  })
  return [of('Anthropic', 1), of('OpenAI', 2)]
}

// ---------- 图注里引用的数字（由数据算出，避免文字与数据脱节） ----------

export function rampDay(t: string, days = rampDays()): RampDay | undefined { return days.find(d => d.t === t) }

/** 两个日子之间：用量倍数、花费倍数、综合单价变化 */
export function rampChange(fromT: string, toT: string, days = rampDays()): { tokens: number; cost: number; price: number } | null {
  const a = rampDay(fromT, days), b = rampDay(toT, days)
  if (!a?.tokens || !b?.tokens || !a.cost || !b.cost || !a.price || !b.price) return null
  return { tokens: b.tokens / a.tokens, cost: b.cost / a.cost, price: b.price / a.price - 1 }
}

export function monthlyAt(month: string, file = monthly): { adoption: number | null; vendors: Record<string, number | null>; share: number | null; median: number | null; top1: number | null } | null {
  const i = file.months.indexOf(month)
  if (i < 0) return null
  return {
    adoption: file.adoption[i], vendors: Object.fromEntries(Object.entries(file.vendors).map(([k, v]) => [k, v[i]])),
    share: file.aiShareOfSpend[i], median: file.spendPerEmployee?.median[i] ?? null, top1: file.spendPerEmployee?.top1Median[i] ?? null,
  }
}

/** Anthropic 采用率第一次高于 OpenAI 的月份 */
export function anthropicPassesOpenAI(file = monthly): string | null {
  const a = file.vendors.Anthropic ?? [], o = file.vendors.OpenAI ?? []
  const i = file.months.findIndex((_, k) => a[k] !== null && o[k] !== null && (a[k] as number) > (o[k] as number))
  return i < 0 ? null : file.months[i]
}

export function openRouterWeek(week: string, file = openRouter): OrTotal | undefined { return file.totals.find(r => r.week === week) }

/** 某周各开发商份额（%），按份额降序 */
export function openRouterSharesAt(week: string, file = openRouter): Array<{ key: string; share: number }> {
  const r = file.authors.find(x => x.week === week)
  if (!r) return []
  const total = Object.values(r.tokens).reduce((x, y) => x + y, 0)
  return Object.entries(r.tokens).map(([key, v]) => ({ key, share: (v / total) * 100 })).sort((a, b) => b.share - a.share)
}
