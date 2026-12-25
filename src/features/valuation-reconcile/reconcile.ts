// 估值对账层（TODO 4.1）：同一家公司最多 5 类估值来源——研究三情景（含按研究倍数重算的研究估值）、DCF 预填（自动 DCF）、
// 本人 DCF 记录、估值工作台报告、综合估值草稿——放在一起，给出「区间 + 方法权重 + 离散度」。
// 规则固定、可复核：不编数、不补默认值；离散度大或方向相反（一个在现价上、一个在现价下）时降级，不合成单一估值。
// 纯函数、不引任何模块：公司页、候选池与服务端每日提醒邮件共用。

export type ValuationSourceKind = 'note-scenarios' | 'research-valuation' | 'research-scenarios' | 'dcf-record' | 'dcf-auto' | 'valuation-workbench' | 'comprehensive-draft'
/** 方法族：同族只取一个代表计权（专题笔记情景优先于研究估值，研究估值优先于原研究情景，本人 DCF 优先于自动 DCF），其余列出但不计权 */
export type ValuationFamily = 'research' | 'dcf' | 'workbench' | 'comprehensive'

export const SOURCE_LABEL: Record<ValuationSourceKind, string> = {
  'note-scenarios': '专题笔记三情景',
  'research-valuation': '研究估值',
  'research-scenarios': '原研究三情景',
  'dcf-record': '本人 DCF',
  'dcf-auto': '自动 DCF',
  'valuation-workbench': '估值工作台',
  'comprehensive-draft': '综合估值草稿',
}
export const FAMILY_OF: Record<ValuationSourceKind, ValuationFamily> = {
  'note-scenarios': 'research', 'research-valuation': 'research', 'research-scenarios': 'research',
  'dcf-record': 'dcf', 'dcf-auto': 'dcf',
  'valuation-workbench': 'workbench', 'comprehensive-draft': 'comprehensive',
}
export const FAMILY_LABEL: Record<ValuationFamily, string> = { research: '研究', dcf: 'DCF', workbench: '估值工作台', comprehensive: '综合估值草稿' }
/** 同族内的优先顺序（数字小的优先） */
const FAMILY_RANK: Record<ValuationSourceKind, number> = {
  'note-scenarios': -1, 'research-valuation': 0, 'research-scenarios': 1, 'dcf-record': 0, 'dcf-auto': 1, 'valuation-workbench': 0, 'comprehensive-draft': 0,
}

export interface ValuationSourceInput {
  kind: ValuationSourceKind
  /** 基准（合理价、基准情景价、方法中值） */
  base: number
  /** 悲观 / 区间下沿、乐观 / 区间上沿（可缺） */
  low?: number | null
  high?: number | null
  currency: string | null
  /** 估值日期 YYYY-MM-DD；缺失时按「日期缺失」降权 */
  asOf?: string | null
  /** 模型自评可信度（自动 DCF 有）；研究估值传 conditional / ok */
  credibility?: 'high' | 'medium' | 'low' | null
  /** 已知不可信（研究估值校验不过等）：列出但不计权 */
  unreliable?: string | null
  /** 补充说明（方法名、保存时间等），原样展示 */
  detail?: string
  /** 期限口径：future = 某个未来日期的未折现情景价；undated = 期限未定义。二者都只列出金额，不与当下估值混合；缺省 = 当下 */
  timing?: 'future' | 'undated'
  /** future 的目标日期（value.date），用于列出期限 */
  horizon?: string | null
}

export interface ReconcileRules {
  /** 离散度（最高基准 ÷ 最低基准）不超过它算一致 */
  consistent: number
  /** 超过它算分歧过大：不给合成值 */
  wide: number
  /** 偏离现价超过这么多倍视为口径不同，不参与 */
  maxRatio: number
  /** 超过这么多天的估值降权一半 */
  staleDays: number
}
export const RECONCILE_RULES: ReconcileRules = { consistent: 1.3, wide: 2, maxRatio: 10, staleDays: 365 }

const CREDIBILITY_WEIGHT = { high: 1, medium: 0.7, low: 0.3 } as const

export type SourceSide = 'above' | 'below' | 'near'
export interface ReconciledSource extends ValuationSourceInput {
  label: string
  family: ValuationFamily
  /** 归一化后的权重（0–1）；不计权为 0 */
  weight: number
  /** 不计权的原因（同族已有更优来源、币种不同、口径不同、不可信） */
  excluded?: string
  /** 相对现价（无现价时缺） */
  side?: SourceSide
  /** 基准 ÷ 现价 − 1 */
  change?: number
  /** 与现价相差 10 倍以上：不计权，但方向照算 */
  outlier?: boolean
}

export const FUTURE_TEXT = (horizon: string | null | undefined): string => `未来情景价（期限 ${horizon || '未标明'}），未折现，不计现值权重、方向与离散度`
/** 有 future/undated 覆盖时，原研究三情景只列示不计权，不按价格推断同源 */
export const SCENARIO_WITH_FUTURE_TEXT = '期限待核，暂不计权'
export const UNDATED_TEXT = '期限未定义，不可与现值直接比较；不计现值权重、方向与离散度'

/**
 * - none：没有可比较的估值
 * - single：只有一个方法族，无从对账
 * - consistent：离散度 ≤ 1.3 倍且同侧
 * - spread：离散度 1.3–2 倍，同侧；给合成值但可信度降一档
 * - wide：离散度 > 2 倍，同侧；不给合成值
 * - conflict：一个在现价上、一个在现价下；不给合成值
 */
export type ReconcileGrade = 'none' | 'single' | 'consistent' | 'spread' | 'wide' | 'conflict'
export const GRADE_LABEL: Record<ReconcileGrade, string> = {
  none: '没有别的算法可以对', single: '只有一种算法，没得对', consistent: '几种算法差不多', spread: '几种算法有点差别', wide: '几种算法差得太多', conflict: '有的说贵、有的说便宜',
}

export interface Reconciliation {
  price: number | null
  currency: string | null
  sources: ReconciledSource[]
  /** 参与计权的各方法基准值区间 */
  range: { low: number; high: number } | null
  /** 加权（几何）合成值；分歧过大或方向相反时为 null */
  central: number | null
  /** 离散度：最高基准 ÷ 最低基准（≥ 1）；不足两个方法为 null */
  dispersion: number | null
  /** 计权方法里同时有高于现价与低于现价的 */
  straddle: boolean
  grade: ReconcileGrade
  confidence: 'high' | 'medium' | 'low' | null
  /** 一句话结论（中文），页面与提醒直接引用 */
  summary: string
}

const isPos = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0
const DAY = 86_400_000
const ageDays = (asOf: string | null | undefined, today: string): number | null => {
  const a = Date.parse(`${asOf ?? ''}T00:00:00Z`), t = Date.parse(`${today}T00:00:00Z`)
  return Number.isFinite(a) && Number.isFinite(t) ? Math.floor((t - a) / DAY) : null
}
const fmt = (n: number): string => n.toLocaleString('en-US', { maximumFractionDigits: n >= 100 ? 0 : 2 })
const pct = (v: number): string => `${v >= 0 ? '+' : '−'}${Math.abs(v * 100).toFixed(0)}%`

/**
 * @param price 当前收盘价（与估值同币种时才比较方向）；没有时只看离散度
 * @param today 判断日 YYYY-MM-DD，用于估值日期降权
 */
export function reconcileValuations(inputs: ValuationSourceInput[], { price, currency, today }: { price?: number | null; currency?: string | null; today: string }, rules: ReconcileRules = RECONCILE_RULES): Reconciliation {
  const px = isPos(price) ? price : null
  const ccy = currency ?? null
  const sorted = [...inputs].filter(s => isPos(s.base)).sort((a, b) => FAMILY_RANK[a.kind] - FAMILY_RANK[b.kind])
  const taken = new Map<ValuationFamily, ValuationSourceKind>()
  const hasFuture = sorted.some(s => s.timing === 'future')
  const hasUndated = sorted.some(s => s.timing === 'undated')
  const raw: (ReconciledSource & { w: number })[] = sorted.map(s => {
    const family = FAMILY_OF[s.kind]
    const out: ReconciledSource & { w: number } = { ...s, label: SOURCE_LABEL[s.kind], family, weight: 0, w: 0 }
    // future / undated：只列出金额，不占同族名额、不算方向、不进离散度；原研究三情景在有此类覆盖时另行保守列示（见下），不按价格推断同源
    // 已知不可信（待核、早于财报）的同时有期限问题时，两个原因都写出
    const timed = (text: string): string => (s.unreliable ? `${s.unreliable}；${text}` : text)
    if (s.timing === 'future') { out.excluded = timed(FUTURE_TEXT(s.horizon)); return out }
    if (s.timing === 'undated') { out.excluded = timed(UNDATED_TEXT); return out }
    if ((hasFuture || hasUndated) && s.kind === 'research-scenarios') { out.excluded = SCENARIO_WITH_FUTURE_TEXT; return out }
    if (px != null) {
      out.change = s.base / px - 1
      out.side = Math.abs(out.change) < 0.005 ? 'near' : out.change > 0 ? 'above' : 'below'
    }
    const outlier = px != null && (s.base / px > rules.maxRatio || px / s.base > rules.maxRatio)
    const why = s.unreliable ? s.unreliable
      : ccy && s.currency && s.currency !== ccy ? `币种不同（${s.currency} vs 现价 ${ccy}），不比较`
      : taken.has(family) ? `同属${FAMILY_LABEL[family]}，以${SOURCE_LABEL[taken.get(family)!]}为准`
      : outlier ? `与现价相差 ${rules.maxRatio} 倍以上，疑似口径不同，不计权`
      : null
    // 口径可疑的仍算方向（照样是「一个在上、一个在下」），只是不计权、不进合成值
    if (outlier && why && !taken.has(family) && !s.unreliable && !(ccy && s.currency && s.currency !== ccy)) { out.excluded = why; out.outlier = true; taken.set(family, s.kind); return out }
    if (why) { out.excluded = why; delete out.side; delete out.change; return out }
    taken.set(family, s.kind)
    const age = ageDays(s.asOf, today)
    out.w = (s.credibility ? CREDIBILITY_WEIGHT[s.credibility] : 1) * (age == null ? 0.7 : age > rules.staleDays ? 0.5 : 1)
    return out
  })
  const used = raw.filter(s => !s.excluded)
  const total = used.reduce((n, s) => n + s.w, 0)
  const sources: ReconciledSource[] = raw.map(({ w, ...s }) => ({ ...s, weight: total > 0 && !s.excluded ? w / total : 0 }))
  const bases = used.map(s => s.base)
  const range = bases.length ? { low: Math.min(...bases), high: Math.max(...bases) } : null
  const dispersion = bases.length >= 2 ? range!.high / range!.low : null
  const sided = raw.filter(s => !s.excluded || s.outlier)
  const straddle = sided.some(s => s.side === 'above') && sided.some(s => s.side === 'below')
  const geo = total > 0 ? Math.exp(used.reduce((n, s) => n + (s.w / total) * Math.log(s.base), 0)) : null

  let grade: ReconcileGrade
  if (!used.length) grade = 'none'
  else if (straddle) grade = 'conflict'
  else if (used.length === 1) grade = 'single'
  else if (dispersion! <= rules.consistent) grade = 'consistent'
  else if (dispersion! <= rules.wide) grade = 'spread'
  else grade = 'wide'

  const credOf = (s: ReconciledSource): 'high' | 'medium' | 'low' => s.credibility ?? 'medium'
  const confidence: Reconciliation['confidence'] = grade === 'none' ? null
    : grade === 'conflict' || grade === 'wide' ? 'low'
    : grade === 'single' ? (credOf(used[0]) === 'low' ? 'low' : 'medium')
    : grade === 'spread' ? 'medium'
    : used.every(s => credOf(s) !== 'low') ? 'high' : 'medium'
  const central = grade === 'conflict' || grade === 'wide' || grade === 'none' ? null : geo

  const unit = ccy ?? used[0]?.currency ?? ''
  const money = (n: number): string => `${unit ? `${unit} ` : ''}${fmt(n)}`
  const name = (s: ReconciledSource): string => `${s.label} ${money(s.base)}${s.change != null ? `（${pct(s.change)}）` : ''}`
  let summary: string
  if (grade === 'none') summary = sources.length ? '没有可比较的估值：' + sources.map(s => `${s.label}${s.excluded ? `${s.excluded}` : ''}`).join('；') : '没有估值来源'
  else if (grade === 'single') summary = `只有${name(used[0])}一种方法，无从对账`
  else if (grade === 'conflict') {
    const up = sided.filter(s => s.side === 'above'), down = sided.filter(s => s.side === 'below')
    const spreadAll = Math.max(...sided.map(s => s.base)) / Math.min(...sided.map(s => s.base))
    summary = `估值方向相反：${up.map(name).join('、')}高于现价，${down.map(name).join('、')}低于现价；相差 ${spreadAll.toFixed(1)} 倍，不合成单一估值，先核对各自假设再用作条件价`
  } else if (grade === 'wide') summary = `各方法分歧过大（最高 ÷ 最低 ${dispersion!.toFixed(1)} 倍）：${used.map(name).join('、')}；不合成单一估值`
  else summary = `${GRADE_LABEL[grade]}（最高 ÷ 最低 ${dispersion!.toFixed(2)} 倍）：加权合成 ${money(central!)}，区间 ${money(range!.low)}–${fmt(range!.high)}`
  if (grade !== 'none') {
    const fut = sources.filter(s => s.timing === 'future')
    if (fut.length) summary += `；另列未来情景价 ${fut.map(s => `${s.label} ${s.currency ? `${s.currency} ` : ''}${fmt(s.base)}（${s.horizon || '期限未标明'}）`).join('、')}，未折现，不计入现值对账`
    const und = sources.filter(s => s.timing === 'undated')
    if (und.length) summary += `；另列期限未定义估值 ${und.map(s => `${s.label} ${s.currency ? `${s.currency} ` : ''}${fmt(s.base)}`).join('、')}，不可与现值直接比较，不计入现值对账`
  }
  return { price: px, currency: ccy, sources, range, central, dispersion, straddle, grade, confidence, summary }
}
