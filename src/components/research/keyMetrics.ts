// 公司详情「关键指标」：把 company.metrics（[标签, 自由文本]）拆成分组数据表的行。
// 纯展示层：不改数据，原文每个字符都要落在 主数值 / 变动 / 备注 / 子项 之一（见测试「不丢信息」）。

export type MetricGroupId = 'quote' | 'valuation' | 'financials' | 'scenario' | 'review' | 'other' | 'archive'

export const METRIC_GROUP_TITLE: Record<MetricGroupId, string> = {
  quote: '行情',
  valuation: '估值',
  financials: '财务',
  scenario: '情景',
  review: '研究复核',
  other: '其他',
  archive: '口径与存档',
}

const GROUP_ORDER: readonly MetricGroupId[] = ['quote', 'valuation', 'financials', 'scenario', 'review', 'other', 'archive']

/** 按标签归组：先挑出口径/存档，再按 情景 → 复核说明 → 行情 → 估值 → 财务 匹配；都不中归「其他」 */
const GROUP_RULES: readonly [MetricGroupId, RegExp][] = [
  ['archive', /^上轮|行情核验时间|研究与模型状态|供应商估值时间|行情与外汇来源|成分来源|板块来源|本轮研究日期/],
  ['scenario', /Bear|Base|Bull|情景/],
  ['review', /复核|认证|估值状态|估值方法|待补|口径|财报期|其他关键指标/],
  ['quote', /价格|收盘|现价|52\s*周|区间|证券单位|股本|市值|行情/],
  ['valuation', /PE|PB|PS|PEG|估值|倍数|账面价值|BVPS|股息|敏感性/],
  ['financials', /营收|收入|利润|净利|归母|扣非|毛利|现金|FCF|杠杆|负债|ROE|ROIC|回报|质量|最新季|单季|TTM|H1|财务|指引|EPS|资本/],
]

export const metricGroupOf = (label: string): MetricGroupId => GROUP_RULES.find(([, re]) => re.test(label))?.[0] ?? 'other'

export interface MetricFigure {
  label: string
  value: string
  /** 括注里的纯涨跌幅（如 +30.6%），单独着色 */
  change?: string
  note?: string
}

export interface MetricRow {
  label: string
  raw: string
  /** figure：有主数值或子项；text：整段说明文字 */
  kind: 'figure' | 'text'
  value?: string
  change?: string
  note?: string
  parts: MetricFigure[]
}

export interface MetricGroup {
  id: MetricGroupId
  title: string
  rows: MetricRow[]
}

const OPEN = '（('
const CLOSE = '）)'

/** 只在括号外切分，括注里的「；」「/」不算分隔 */
export const splitTop = (text: string, sep: RegExp): string[] => {
  const re = new RegExp(sep.source, 'y')
  const out: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < text.length;) {
    if (depth === 0) {
      re.lastIndex = i
      const m = re.exec(text)
      if (m && m[0]) {
        out.push(text.slice(start, i))
        i += m[0].length
        start = i
        continue
      }
    }
    if (OPEN.includes(text[i])) depth++
    else if (CLOSE.includes(text[i])) depth = Math.max(0, depth - 1)
    i++
  }
  out.push(text.slice(start))
  return out
}

/** 结尾是一整组括注时拆成 [正文, 括注内容] */
const splitTrailingParen = (text: string): [string, string | undefined] => {
  const t = text.trimEnd()
  if (!CLOSE.includes(t[t.length - 1] ?? '')) return [text.trim(), undefined]
  let depth = 0
  for (let i = t.length - 1; i >= 0; i--) {
    if (CLOSE.includes(t[i])) depth++
    else if (OPEN.includes(t[i])) {
      depth--
      if (depth === 0) {
        const head = t.slice(0, i).trim()
        return head ? [head, t.slice(i + 1, -1).trim()] : [text.trim(), undefined]
      }
    }
  }
  return [text.trim(), undefined]
}

const CUR = String.raw`(?:US\$|HK\$|NT\$|RMB|USD|CNY|HKD|\$|¥|￥)`
const NUM = String.raw`[-+−]?${CUR}?\s?[-+−]?\d[\d,]*(?:\.\d+)?`
const UNIT = String.raw`(?:\s?(?:%|×|倍|bn|mn|m|k|万亿元|万亿|亿元|亿股|亿港元|亿美元|亿|万元|万|元|港元|美元|bp))?`
const AMOUNT = `${NUM}${UNIT}(?:\\s?[–~-]\\s?${NUM}${UNIT})?`
const DATE = String.raw`\d{4}-\d{2}-\d{2}(?:[T ][\d:.]+(?:[+-]\d{2}:\d{2}|Z)?)?`
const FIGURE = `(?:${DATE}|(?:约|≈)?\\s?${AMOUNT}|\\[MISSING\\]|不适用)`
const FIGURE_ONLY = new RegExp(`^${FIGURE}$`)
/** 「短标签 + 数值」：标签不以数字/币种开头、不含句读，最长 20 字 */
const LABELED = new RegExp(String.raw`^(?![-+−\d$¥￥])([^，。：；、]{1,20}?)\s*(${FIGURE})$`)
/** 标签里本身带数值（如「上行 +20.6%」）或以「/」收尾，说明是一句话被误切，不当标签 */
const BAD_LABEL = /\d[\d.]*\s?[%×]|\/$/
const CHANGE = /^[+\-−]\d[\d,.]*%$/

const figureOf = (text: string): { value: string; change?: string; note?: string } | null => {
  const [head, paren] = splitTrailingParen(text)
  if (!FIGURE_ONLY.test(head)) return null
  if (paren === undefined) return { value: head }
  return CHANGE.test(paren) ? { value: head, change: paren } : { value: head, note: paren }
}

const labeledOf = (text: string): MetricFigure | null => {
  const [head, paren] = splitTrailingParen(text)
  const m = head.match(LABELED)
  if (!m || BAD_LABEL.test(m[1].trim())) return null
  const base = { label: m[1].trim(), value: m[2] }
  if (paren === undefined) return base
  return CHANGE.test(paren) ? { ...base, change: paren } : { ...base, note: paren }
}

/** 一段若能按「、」整体拆成多个「标签 数值」就展开，否则原样 */
const labeledList = (seg: string): MetricFigure[] | null => {
  const one = labeledOf(seg)
  if (one) return [one]
  const pieces = splitTop(seg, /、/)
  if (pieces.length < 2) return null
  const parsed = pieces.map(labeledOf)
  return parsed.every((p): p is MetricFigure => p !== null) ? parsed : null
}

const joinNote = (xs: string[]): string | undefined => {
  const t = xs.map(x => x.trim()).filter(Boolean).join('；')
  return t || undefined
}

/** 「A / B / C」标签配「a / b / c」数值 → 逐项子行 */
const slashedParts = (label: string, seg: string): MetricFigure[] | null => {
  const names = splitTrailingParen(label)[0].split(/\s*\/\s*/).filter(Boolean)
  if (names.length < 2) return null
  const values = splitTop(seg, /\s+\/\s+/)
  if (values.length !== names.length) return null
  const figs = values.map(figureOf)
  if (!figs.every(f => f !== null)) return null
  return figs.map((f, i) => ({ label: names[i], ...f! }))
}

/** 原件核读之类的证据摘录是整段话，硬拆反而断章取义 */
const PROSE_LABEL = /核读/
/** 这两组只展示原文：复核说明与口径存档本来就是句子 */
const PROSE_GROUPS: ReadonlySet<MetricGroupId> = new Set(['review', 'archive'])

const textRow = (label: string, raw: string): MetricRow => ({ label, raw, kind: 'text', note: raw.trim() || undefined, parts: [] })

export function parseMetric(label: string, raw: string): MetricRow {
  const text = raw.trim()
  const segs = splitTop(text, /[；;]/).map(s => s.trim()).filter(Boolean)
  const base = { label, raw }
  if (!segs.length || PROSE_LABEL.test(label)) return textRow(label, raw)

  const slashed = slashedParts(label, segs[0])
  if (slashed) return { ...base, kind: 'figure', parts: slashed, note: joinNote(segs.slice(1)) }

  const primary = figureOf(segs[0])
  const rest = primary ? segs.slice(1) : segs
  const parts: MetricFigure[] = []
  const notes: string[] = []
  for (const seg of rest) {
    const list = labeledList(seg)
    if (list) parts.push(...list)
    else notes.push(seg)
  }
  // 没有主数值时，至少两项「标签 数值」才按子项展示，避免把一句说明误拆
  if (primary) return { ...base, kind: 'figure', ...primary, parts, note: joinNote([primary.note ?? '', ...notes]) }
  if (parts.length >= 2 && parts.length >= notes.length) return { ...base, kind: 'figure', parts, note: joinNote(notes) }
  return textRow(label, raw)
}

/** 分组：组按固定顺序，组内保持原顺序；空组不返回 */
export function groupMetrics(metrics: readonly (readonly [string, string])[]): MetricGroup[] {
  const buckets = new Map<MetricGroupId, MetricRow[]>()
  for (const [label, value] of metrics) {
    const id = metricGroupOf(label)
    const rows = buckets.get(id) ?? []
    rows.push(PROSE_GROUPS.has(id) ? textRow(label, value) : parseMetric(label, value))
    buckets.set(id, rows)
  }
  return GROUP_ORDER.filter(id => buckets.has(id)).map(id => ({ id, title: METRIC_GROUP_TITLE[id], rows: buckets.get(id)! }))
}

export type Tone = 'up' | 'down'

/** 涨跌方向：只看开头正负号 */
export const signOf = (text: string | undefined): Tone | undefined =>
  !text ? undefined : /^\+\d/.test(text) ? 'up' : /^[-−]\d/.test(text) ? 'down' : undefined

/** 数值本身是否按涨跌着色：只有「同比 / 增长」这类变动指标，净利率为负不算「跌」 */
export const valueToneOf = (label: string, value: string | undefined): Tone | undefined =>
  value && CHANGE.test(value) && /同比|环比|增长|增速|涨跌/.test(label) ? signOf(value) : undefined

/** 「同比 21.95%」这类增幅的正数补「+」；标签带率、占比（可能是百分点）或下降、亏损（方向不明）时原样 */
export function growthText(label: string, value: string): string {
  return /同比|环比|增速/.test(label) && !/率|占比|下降|减少|回落|收窄|扩大|亏/.test(label) && /^\d[\d,.]*%$/.test(value) && parseFloat(value) > 0 ? `+${value}` : value
}
