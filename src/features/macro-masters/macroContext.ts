// 宏观背景（2026-12-02 新增）：增长 × 通胀四象限、衰退概率、跨资产确认、情景表。
// 全部是诊断描述：只用 public/data 里已有的数据，不给仓位、不打分；仓位只按宏观攻守 v2.2。
import type { Point } from '../us-market/model'
import { dateLabel, number } from './format'
import type { SeriesKey, SeriesMap } from './readings'
import type { Reading, ReadingKey } from './types'

type Readings = Partial<Record<ReadingKey, Reading | null>>
type Dir = 'up' | 'down' | 'flat' | 'unknown'

const DAY = 86_400_000

function usable(readings: Readings, key: ReadingKey): Reading | undefined {
  const reading = readings[key]
  return reading && !reading.stale ? reading : undefined
}

function signed(value: number, unit: string, digits = 2): string {
  const rounded = Number(value.toFixed(digits))
  const text = number(Math.abs(rounded), unit)
  if (rounded === 0) return number(0, unit)
  return `${rounded > 0 ? '+' : '−'}${text}`
}

function monthLabel(date: string): string {
  return `${date.slice(0, 4)} 年 ${Number(date.slice(5, 7))} 月`
}

function shiftMonths(iso: string, months: number): string {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`)
  const day = d.getUTCDate()
  d.setUTCDate(1)
  d.setUTCMonth(d.getUTCMonth() + months)
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0, 12)).getUTCDate()
  d.setUTCDate(Math.min(day, last))
  return d.toISOString().slice(0, 10)
}

function shiftDays(iso: string, days: number): string {
  return new Date(Date.parse(`${iso}T12:00:00Z`) + days * DAY).toISOString().slice(0, 10)
}

function onOrBefore(points: readonly Point[] | undefined, date: string): Point | undefined {
  let best: Point | undefined
  for (const point of points ?? []) {
    if (point[0] > date) break
    best = point
  }
  return best
}

// ───────────────────────── 增长 × 通胀四象限 ─────────────────────────

export type RegimeId = 'recovery' | 'overheat' | 'stagflation' | 'slowdown' | 'boundary' | 'unknown'

export type RegimeAxis = { dir: Dir; text: string }

export type RegimeView = {
  id: RegimeId
  name: string
  summary: string
  growth: RegimeAxis
  inflation: RegimeAxis
  crossChecks: string[]
  rule: string
  revision: string
  missing: string[]
  quadrants: Array<{ id: Exclude<RegimeId, 'boundary' | 'unknown'>; name: string; when: string; assets: string; active: boolean }>
}

export const GROWTH_BAND = 0.5
export const INFLATION_BAND = 0.1

const QUADRANTS = [
  { id: 'recovery', name: '复苏', when: '增长向上、通胀回落', assets: '历史上股票（尤其周期股、成长股）和信用债通常表现较好。' },
  { id: 'overheat', name: '过热', when: '增长向上、通胀回升', assets: '历史上商品、能源和价值股相对占优，长期国债往往偏弱。' },
  { id: 'stagflation', name: '滞胀', when: '增长向下、通胀回升', assets: '历史上现金、短债、通胀保值债和黄金相对抗跌，股票和长债都难做。' },
  { id: 'slowdown', name: '衰退式放缓', when: '增长向下、通胀回落', assets: '历史上长期国债和防御股相对占优，周期股和商品偏弱。' },
] as const

const REGIME_RULE = `增长看工业生产近 6 个月变化的年化值：高于 +${GROWTH_BAND}% 记向上，低于 −${GROWTH_BAND}% 记向下，中间算中性带。通胀看核心 PCE 同比与 3 个月前相比：升 ${INFLATION_BAND} 个百分点及以上记回升，降 ${INFLATION_BAND} 个百分点及以上记回落，中间算中性带。任一轴落在中性带时不归入象限，只写介于哪两个象限之间。分法参照常见的“投资时钟”，本站没有回测，资产倾向只是历史背景，不是建议。`

const REVISION_NOTE = '工业生产每月公布时会修订前几个月，核心 PCE 也会随收入与支出数据修订；这里用的是当前修订版，不是当时第一次公布的数。'

const REGIME_MISSING = [
  'ISM 制造业 / 服务业 PMI（本站没有可再分发的数据）',
  '亚特兰大联储 GDPNow 等即时预测',
  '首次公布值的历史版本（ALFRED），所以无法复原当时看到的象限',
]

function growthAxis(reading: Reading | undefined): RegimeAxis {
  if (!reading) return { dir: 'unknown', text: '工业生产半年年化增速暂无可用读数' }
  const v = reading.value
  const dir: Dir = v > GROWTH_BAND ? 'up' : v < -GROWTH_BAND ? 'down' : 'flat'
  const word = dir === 'up' ? '向上' : dir === 'down' ? '向下' : '在中性带'
  return { dir, text: `工业生产半年年化增速 ${number(v, '%')}（${monthLabel(reading.date)}），增长${word}` }
}

function inflationAxis(reading: Reading | undefined, series: Point[] | undefined): RegimeAxis {
  if (!reading) return { dir: 'unknown', text: '核心 PCE 同比暂无可用读数' }
  const target = shiftMonths(reading.date, -3)
  const before = (series ?? []).find(([date]) => date.slice(0, 7) === target.slice(0, 7))
  if (!before) return { dir: 'unknown', text: `核心 PCE 同比 ${number(reading.value, '%')}（${monthLabel(reading.date)}），缺 3 个月前的读数` }
  const change = reading.value - before[1]
  const dir: Dir = change >= INFLATION_BAND - 1e-9 ? 'up' : change <= -INFLATION_BAND + 1e-9 ? 'down' : 'flat'
  const word = dir === 'up' ? '通胀回升' : dir === 'down' ? '通胀回落' : '通胀在中性带'
  return {
    dir,
    text: `核心 PCE 同比 ${number(reading.value, '%')}（${monthLabel(reading.date)}），3 个月前 ${number(before[1], '%')}（${monthLabel(before[0])}），${signed(change, 'pp')}，${word}`,
  }
}

function quadrantOf(growth: Dir, inflation: Dir): RegimeId {
  if (growth === 'unknown' || inflation === 'unknown') return 'unknown'
  if (growth === 'flat' || inflation === 'flat') return 'boundary'
  if (growth === 'up') return inflation === 'down' ? 'recovery' : 'overheat'
  return inflation === 'up' ? 'stagflation' : 'slowdown'
}

function boundaryText(growth: Dir, inflation: Dir): string {
  if (growth === 'flat' && inflation === 'flat') return '增长和通胀都在中性带，四个象限的边界附近'
  if (growth === 'flat') return inflation === 'up' ? '增长在中性带，介于过热与滞胀之间' : '增长在中性带，介于复苏与衰退式放缓之间'
  return growth === 'up' ? '通胀在中性带，介于复苏与过热之间' : '通胀在中性带，介于滞胀与衰退式放缓之间'
}

export function buildRegime(readings: Readings, series: SeriesMap = {}): RegimeView {
  const growth = growthAxis(usable(readings, 'indpro6m'))
  const inflation = inflationAxis(usable(readings, 'corePce'), series.corePce)
  const id = quadrantOf(growth.dir, inflation.dir)
  const quadrant = QUADRANTS.find(q => q.id === id)
  const name = quadrant ? quadrant.name : id === 'boundary' ? '边界附近' : '数据不足'
  let summary: string
  if (quadrant) summary = `${quadrant.when}，落在“${quadrant.name}”象限。${quadrant.assets}`
  else if (id === 'boundary') summary = `${boundaryText(growth.dir, inflation.dir)}，不归入单一象限。`
  else summary = '增长或通胀读数不全，暂不归入象限。'

  const crossChecks: string[] = []
  const gdp = usable(readings, 'realGdp')
  if (gdp) crossChecks.push(`实际 GDP 环比年化 ${number(gdp.value, '%')}（${dateLabel(gdp.date, 'quarterly')}），季度数据，比工业生产更全面但更滞后。`)
  const pce6 = series.corePce6m?.at(-1)
  const pce = usable(readings, 'corePce')
  if (pce6 && pce && pce6[0].slice(0, 7) === pce.date.slice(0, 7)) {
    const relation = pce6[1] < pce.value - 0.05 ? '低于同比，说明近半年涨价在放缓，同比之后可能回落' : pce6[1] > pce.value + 0.05 ? '高于同比，说明近半年涨价在加快' : '与同比接近'
    crossChecks.push(`核心 PCE 半年年化 ${number(pce6[1], '%')}，${relation}。`)
  }
  const missing = [...REGIME_MISSING]
  if (growth.dir === 'unknown') missing.unshift('工业生产半年年化增速（来自宏观攻守文件）')

  return {
    id, name, summary, growth, inflation, crossChecks, rule: REGIME_RULE, revision: REVISION_NOTE, missing,
    quadrants: QUADRANTS.map(q => ({ ...q, active: q.id === id })),
  }
}

// ───────────────────────── 衰退概率 ─────────────────────────

/** 纽约联储收益率曲线模型参数（1959-01 至 2009-12 估计），见 https://www.newyorkfed.org/research/capital_markets/ycfaq */
export const NYFED_ALPHA = -0.5333
export const NYFED_BETA = -0.633
export const NYFED_SOURCE = 'https://www.newyorkfed.org/research/capital_markets/ycfaq'

/** 标准正态分布函数（Abramowitz–Stegun 7.1.26，误差 < 1.5e-7） */
export function normalCdf(x: number): number {
  const z = Math.abs(x) / Math.SQRT2
  const t = 1 / (1 + 0.3275911 * z)
  const poly = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))))
  const erf = 1 - poly * Math.exp(-z * z)
  return x >= 0 ? 0.5 * (1 + erf) : 0.5 * (1 - erf)
}

/** 12 个月后处于衰退的模型概率（%）：Φ(α + β × 利差) */
export function nyFedProbability(spread: number): number {
  return normalCdf(NYFED_ALPHA + NYFED_BETA * spread) * 100
}

export type RecessionView = {
  probit?: { value: number; spread: number; date: string; target: string; prior?: { value: number; date: string } }
  sahm?: { value: number; date: string; triggered: boolean }
  probitText: string
  sahmText: string
  caveats: string[]
}

export function buildRecession(readings: Readings, series: SeriesMap = {}): RecessionView {
  const curve = usable(readings, 'curve10y3m')
  const sahmReading = usable(readings, 'sahm')
  const view: RecessionView = {
    probitText: '10 年 − 3 个月利差暂无可用读数，无法计算。',
    sahmText: '萨姆规则暂无可用读数。',
    caveats: [
      '纽约联储模型只用 10 年与 3 个月国债利差。量化宽松以来期限溢价被压低，曲线更容易倒挂；2022–2024 年长时间倒挂后并没有出现衰退，模型给出过高概率。',
      '本站用 FRED 的 TB3MS（贴现率口径）算 3 个月利率，纽约联储换算成债券等价收益率，两者通常相差不到 0.1 个百分点；以纽约联储每月公布的数为准。',
      '萨姆规则看的是同期：失业率 3 个月均值比过去 12 个月低点高出 0.5 个百分点即触发，说明衰退可能已经开始，不是提前预警。移民带来的劳动力供给增加也会推高失业率，让它误报。',
      '两者都是模型输出，不是本站的仓位规则。',
    ],
  }
  if (curve) {
    const value = nyFedProbability(curve.value)
    const priorPoint = series.curve10y3m?.filter(([date]) => date < curve.date).at(-1)
    view.probit = {
      value, spread: curve.value, date: curve.date, target: shiftMonths(curve.date, 12),
      ...(priorPoint ? { prior: { value: nyFedProbability(priorPoint[1]), date: priorPoint[0] } } : {}),
    }
    const priorText = view.probit.prior ? `，上月 ${number(view.probit.prior.value, '%')}` : ''
    view.probitText = `${monthLabel(curve.date)} 10 年与 3 个月国债月均利差 ${number(curve.value, 'pp')}，代入纽约联储模型，${monthLabel(view.probit.target)}处于衰退的概率约 ${number(value, '%')}${priorText}。`
  }
  if (sahmReading) {
    const triggered = sahmReading.value >= 0.5
    view.sahm = { value: sahmReading.value, date: sahmReading.date, triggered }
    view.sahmText = `萨姆规则 ${number(sahmReading.value, 'pp')}（${monthLabel(sahmReading.date)}），${triggered ? '已达到 0.5 的触发线' : `距 0.5 的触发线还差 ${number(0.5 - sahmReading.value, 'pp')}`}。`
  }
  return view
}

// ───────────────────────── 跨资产确认 ─────────────────────────

type AssetKind = 'pct' | 'bp' | 'yield'

export type CrossAssetRow = {
  key: SeriesKey
  label: string
  start?: Point
  end?: Point
  change?: number
  changeText: string
  signal: 'risk-on' | 'risk-off' | 'flat' | 'unknown'
  reading: string
  caveat?: string
}

export type CrossAssetView = {
  cutoff?: string
  from?: string
  rows: CrossAssetRow[]
  riskOn: number
  riskOff: number
  flat: number
  verdict: 'risk-on' | 'risk-off' | 'mixed' | 'unknown'
  summary: string
  notes: string[]
}

const ASSETS: Array<{ key: SeriesKey; label: string; kind: AssetKind; riskOnWhen: 'up' | 'down'; band: number; caveat?: string }> = [
  { key: 'spx', label: '标普 500', kind: 'pct', riskOnWhen: 'up', band: 1 },
  { key: 'hySpread', label: '高收益债利差', kind: 'bp', riskOnWhen: 'down', band: 10 },
  { key: 'tenYear', label: '10 年美债收益率', kind: 'yield', riskOnWhen: 'up', band: 0.05, caveat: '收益率上行也可能来自通胀或期限溢价，不一定是增长乐观。' },
  { key: 'dxy', label: '美元指数', kind: 'pct', riskOnWhen: 'down', band: 0.5, caveat: '本站只存月末值和最新值，月中只能对比到月末。' },
  { key: 'copperGold', label: '铜金比', kind: 'pct', riskOnWhen: 'up', band: 2, caveat: '连续合约换月、2025 年起 COMEX 铜的关税溢价会扭曲这个比值。' },
  { key: 'wti', label: 'WTI 原油', kind: 'pct', riskOnWhen: 'up', band: 3, caveat: '减产、地缘冲突等供给冲击会让油价与需求脱钩；本站只存月末值和最新值。' },
]

const PAIR_TOLERANCE_DAYS = 4

function pairAt(points: readonly Point[] | undefined, date: string): Point | undefined {
  const point = onOrBefore(points, date)
  if (!point) return undefined
  return (Date.parse(date) - Date.parse(point[0])) / DAY <= PAIR_TOLERANCE_DAYS ? point : undefined
}

function pairsFor(series: SeriesMap, cutoff: string) {
  const from = shiftMonths(cutoff, -1)
  return ASSETS.map(asset => {
    const points = series[asset.key]
    return { asset, end: pairAt(points, cutoff), start: pairAt(points, from) }
  })
}

/** 同一截止日：从各序列最新日里最早的一天往回找，取能配齐最多资产的最近一天 */
export function crossAssetCutoff(series: SeriesMap): string | undefined {
  const lasts = ASSETS.map(a => series[a.key]?.at(-1)?.[0]).filter((d): d is string => Boolean(d))
  if (!lasts.length) return undefined
  const latest = lasts.sort()[0]
  let best: { date: string; count: number } | undefined
  for (let i = 0; i <= 20; i += 1) {
    const date = shiftDays(latest, -i)
    const count = pairsFor(series, date).filter(p => p.end && p.start).length
    if (!best || count > best.count) best = { date, count }
    if (count === ASSETS.length) break
  }
  return best && best.count > 0 ? best.date : undefined
}

function changeOf(kind: AssetKind, start: number, end: number): number {
  if (kind === 'pct') return (end / start - 1) * 100
  if (kind === 'yield') return (end - start) * 100
  return end - start
}

function changeText(kind: AssetKind, change: number): string {
  if (kind === 'pct') return signed(change, '%', 1)
  return signed(Math.round(change), 'bp', 0)
}

export function buildCrossAsset(series: SeriesMap = {}): CrossAssetView {
  const cutoff = crossAssetCutoff(series)
  const notes = [
    '方向按传统“风险偏好”读法：股票涨、信用利差收窄、长端收益率上行、美元走弱、铜金比与油价上涨记风险偏好，反之记避险；变化很小的记持平。',
    '这是同一截止日的一个月变化，只说明近期各市场是否互相印证，不预测下个月。',
  ]
  if (!cutoff) {
    return { rows: [], riskOn: 0, riskOff: 0, flat: 0, verdict: 'unknown', summary: '跨资产读数不足，无法对比。', notes }
  }
  const from = shiftMonths(cutoff, -1)
  const rows: CrossAssetRow[] = pairsFor(series, cutoff).map(({ asset, end, start }) => {
    if (!end || !start || !(start[1] !== 0)) {
      return { key: asset.key, label: asset.label, changeText: '—', signal: 'unknown', reading: '该截止日附近没有可配对的观测', caveat: asset.caveat }
    }
    const change = changeOf(asset.kind, start[1], end[1])
    const threshold = asset.kind === 'yield' ? asset.band * 100 : asset.band
    let signal: CrossAssetRow['signal'] = 'flat'
    if (Math.abs(change) >= threshold) {
      const up = change > 0
      signal = (up && asset.riskOnWhen === 'up') || (!up && asset.riskOnWhen === 'down') ? 'risk-on' : 'risk-off'
    }
    return {
      key: asset.key, label: asset.label, start, end, change, changeText: changeText(asset.kind, change), signal,
      reading: signal === 'risk-on' ? '风险偏好' : signal === 'risk-off' ? '避险' : '持平',
      caveat: asset.caveat,
    }
  })
  const riskOn = rows.filter(r => r.signal === 'risk-on').length
  const riskOff = rows.filter(r => r.signal === 'risk-off').length
  const flat = rows.filter(r => r.signal === 'flat').length
  const known = riskOn + riskOff + flat
  let verdict: CrossAssetView['verdict'] = 'mixed'
  if (!known) verdict = 'unknown'
  else if (riskOn >= Math.ceil(known * 0.67) && riskOff <= 1) verdict = 'risk-on'
  else if (riskOff >= Math.ceil(known * 0.67) && riskOn <= 1) verdict = 'risk-off'
  const names = (signal: CrossAssetRow['signal']) => rows.filter(r => r.signal === signal).map(r => r.label).join('、')
  const counts = `${riskOn} 项偏风险偏好、${riskOff} 项偏避险、${flat} 项持平`
  let summary: string
  if (verdict === 'risk-on') summary = `${counts}，多数市场方向一致，指向风险偏好。`
  else if (verdict === 'risk-off') summary = `${counts}，多数市场方向一致，指向避险。`
  else if (verdict === 'unknown') summary = '跨资产读数不足，无法对比。'
  else summary = `${counts}，方向分歧${riskOn ? `：${names('risk-on')}偏风险偏好` : ''}${riskOff ? `${riskOn ? '，' : '：'}${names('risk-off')}偏避险` : ''}。`
  return { cutoff, from, rows, riskOn, riskOff, flat, verdict, summary, notes }
}

// ───────────────────────── 情景表 ─────────────────────────

export type ScenarioCheck = { text: string; holds: boolean | null }
export type ScenarioView = {
  id: 'soft' | 'reflation' | 'recession'
  name: string
  meaning: string
  checks: ScenarioCheck[]
  invalidation: string
}

function check(holds: boolean | null, text: string): ScenarioCheck {
  return { holds, text }
}

export function buildScenarios(readings: Readings, regime: RegimeView, recession: RecessionView, cross: CrossAssetView): ScenarioView[] {
  const sahm = usable(readings, 'sahm')
  const hy = usable(readings, 'hySpread')
  const indpro = usable(readings, 'indpro6m')
  const breakeven = usable(readings, 'inflationExp')
  const claims = usable(readings, 'claims')
  const prob = recession.probit
  const wti = cross.rows.find(r => r.key === 'wti')
  const copperGold = cross.rows.find(r => r.key === 'copperGold')
  const hyChange = hy?.prior ? hy.value - hy.prior.value : undefined

  const sahmText = sahm ? `萨姆规则 ${number(sahm.value, 'pp')}` : '萨姆规则暂无读数'
  const hyText = hy ? `高收益债利差 ${number(hy.value, 'bp')}` : '高收益债利差暂无读数'
  const indproText = indpro ? `工业生产半年年化 ${number(indpro.value, '%')}` : '工业生产暂无读数'
  const inflationText = regime.inflation.text
  const inflationDir = regime.inflation.dir

  return [
    {
      id: 'soft', name: '软着陆', meaning: '增长放缓但不失速，通胀回落，失业率没有明显上升。',
      checks: [
        check(sahm ? sahm.value < 0.3 : null, `失业没有明显上升（萨姆规则低于 0.3）：${sahmText}`),
        check(inflationDir === 'unknown' ? null : inflationDir === 'down', `通胀在回落（核心 PCE 同比比 3 个月前低）：${inflationText}`),
        check(indpro ? indpro.value > -GROWTH_BAND : null, `增长没有失速（工业生产半年年化高于 −${GROWTH_BAND}%）：${indproText}`),
        check(hy ? hy.value < 450 : null, `信用平稳（高收益债利差低于 450 个基点）：${hyText}`),
      ],
      invalidation: '萨姆规则升到 0.5 以上或高收益债利差超过 500 个基点，转向衰退情景；核心 PCE 同比连续回升，转向再通胀情景。',
    },
    {
      id: 'reflation', name: '再通胀', meaning: '增长偏强，通胀重新抬头，商品和通胀预期走高。',
      checks: [
        check(inflationDir === 'unknown' ? null : inflationDir === 'up', `通胀回升（核心 PCE 同比比 3 个月前高 ${INFLATION_BAND} 个百分点以上）：${inflationText}`),
        check(indpro ? indpro.value > GROWTH_BAND : null, `增长向上（工业生产半年年化高于 +${GROWTH_BAND}%）：${indproText}`),
        check(breakeven?.direction ? breakeven.direction === 'up' : null, `市场通胀预期上行（10 年盈亏平衡通胀率近一月上升）：${breakeven ? `${number(breakeven.value, '%')}，近一月${breakeven.direction === 'up' ? '上升' : breakeven.direction === 'down' ? '下降' : '持平'}` : '暂无读数'}`),
        check(wti?.signal === 'unknown' && copperGold?.signal === 'unknown' ? null : wti?.signal === 'risk-on' || copperGold?.signal === 'risk-on', `商品走强（WTI 或铜金比近一月上涨）：WTI ${wti?.changeText ?? '—'}，铜金比 ${copperGold?.changeText ?? '—'}`),
      ],
      invalidation: '核心 PCE 同比转为回落、工业生产转负，再通胀情景失效。',
    },
    {
      id: 'recession', name: '衰退', meaning: '就业转弱、信用收紧，增长明显下行。',
      checks: [
        check(sahm ? sahm.value >= 0.5 : null, `失业率触发萨姆规则（达到 0.5）：${sahmText}`),
        check(prob ? prob.value >= 30 : null, `收益率曲线模型的 12 个月衰退概率达到 30%：${prob ? `约 ${number(prob.value, '%')}` : '暂无读数'}`),
        check(hy ? hy.value >= 500 || (hyChange !== undefined && hyChange >= 50) : null, `信用利差进入压力区（达到 500 个基点或一月走阔 50 个基点）：${hyText}${hyChange !== undefined ? `，一月${hyChange >= 0 ? '走阔' : '收窄'} ${number(Math.abs(hyChange), 'bp')}` : ''}`),
        check(indpro ? indpro.value < -GROWTH_BAND : null, `工业生产收缩（半年年化低于 −${GROWTH_BAND}%）：${indproText}`),
        check(claims?.direction ? claims.direction === 'up' : null, `初请失业金近一月上升：${claims ? `${number(claims.value, claims.unit)}，近一月${claims.direction === 'up' ? '上升' : claims.direction === 'down' ? '下降' : '持平'}` : '暂无读数'}`),
      ],
      invalidation: '萨姆规则回到 0.3 以下且信用利差收窄，衰退情景失效。',
    },
  ]
}
