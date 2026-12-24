// 结论页的「关键数字」：从关键指标表里挑几个能单独看懂的财务数字。
// 宁可少列：金额必须有币种，期间必须明确，累计、计划、指引一类非本期口径一律不列。原文仍在关键指标表里。
import { growthText, groupMetrics, type MetricRow } from './keyMetrics.ts'

export interface KeyFigure {
  label: string
  value: string
  change?: string
  /** 数字所在的那一行指标名（标签本身不够清楚时显示） */
  from?: string
  /** 这个数字的期间，如「2026H1」「TTM」 */
  period: string
  /** 期间是单个季度 */
  quarter: boolean
}

type Found = Pick<KeyFigure, 'label' | 'value' | 'change'> & { sentence: string; before: string; from?: string }

/** 非本期口径：累计多个季度、尚未发生、上限额度，或只是推算差额 */
const NOT_CURRENT = /前[一二三四五六七八九]?个?[季月]|[一二三四六七八九]个月|\d+\s*[–-]\s*\d+\s*月|年内|累计|合计|总计|缺口|上限|下限|计划|预计|预期|预告|预测|指引|目标|展望|授权|额度|承诺|假设|估算|推算|备考|旧|未重取|原数据|全年|\d\s*月/
/** 对比期的旧数 */
const COMPARE = /上年|去年|同期|上季|上期|前值|此前|较年初/
/** 标签要能看出是什么指标；「三季度」「管理层口径」这类单独看不懂 */
const METRIC = /营收|收入|净销售|净利|利润|毛利|归母|扣非|现金流|经营现金|资本开支|购置固定资产|CFO|Capex|FCF|OCF|EPS|每股|ROE|ROIC|负债|流动比率|息差|不良|拨备|资本充足|核心一级|货币资金|EBITDA/i
/** 收入行后面跟的分部：「微软云 639 亿」 */
const SEGMENT = /^[A-Za-z\u4e00-\u9fa5][A-Za-z\u4e00-\u9fa5 ]{1,11}$/
const NOT_SEGMENT = /季度|其中|本期|口径|剔除|有机|占|率|调整|成本|费用|同比|环比|折/
/** 只是公司一部分的数字 */
const PARTIAL = /上游|下游|分部|子公司/
const RATIO = /[%×倍]$/
/** 百分数只认这些指标；「EPS +2.4%」是增幅，不是每股盈利 */
const PERCENT_OK = /(?<!汇)率|ROE|ROIC|同比|环比|增速|增长|息差|不良|拨备|资本/
const UNITLESS_OK = /比率|\/|倍/

const SYMBOL: readonly [RegExp, string][] = [
  [/US\$|美元|\bUSD/, '美元'], [/HK\$|港元|港币|\bHKD/, '港元'], [/NT\$|新台币|\bTWD/, '新台币'], [/RMB|CN¥|人民币|\bCNY/, '人民币'],
  [/€|欧元|\bEUR/, '欧元'], [/£|英镑|\bGBP/, '英镑'], [/日元|\bJPY/, '日元'], [/DKK|丹麦克朗/, '丹麦克朗'], [/CHF|瑞士法郎/, '瑞士法郎'], [/韩元|KRW/, '韩元'],
]
/** 一段文字里明确写出的币种；单独的「$」在美股页是美元，「元」只有 A 股页能认作人民币 */
function currencies(text: string, market: string): string[] {
  const out = SYMBOL.filter(([re]) => re.test(text)).map(([, n]) => n)
  if (/(?<![A-Z])\$/.test(text) && market !== 'hk' && !out.includes('美元')) out.push('美元')
  if (market === 'cn' && /\d\s*[万亿]*元/.test(text) && !out.includes('人民币')) out.push('人民币')
  return out
}

/** 金额补上币种；同一句认不出唯一币种时返回 null */
function withCurrency(value: string, sentence: string, market: string): string | null {
  if (currencies(value, market).length === 1) return value
  const found = currencies(sentence, market)
  if (found.length !== 1) return null
  // 港股页的「亿元」要写明是人民币还是港元
  if (/元$/.test(value)) return found[0] === '人民币' ? `${value}人民币` : /元$/.test(found[0]) ? `${value.slice(0, -1)}${found[0]}` : null
  // A 股页都是人民币，写「亿元」就够，和旁边写全了的数字一致
  return /[万亿]$/.test(value) ? `${value}${market === 'cn' && found[0] === '人民币' ? '元' : found[0]}` : null
}

const CN_QUARTER: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4 }
/** 去掉括注：括号里的对比数和说明不影响后面的数字 */
const plainText = (s: string): string => s.replace(/[（(][^（）()]*[）)]/g, '')
const quarterNo = (s: string): number | undefined => {
  const m = s.match(/Q([1-4])|([1-4])Q|([一二三四])季度/)
  return m ? (m[3] ? CN_QUARTER[m[3]] : Number(m[1] ?? m[2])) : undefined
}

const PERIODS: readonly [RegExp, boolean][] = [
  [/TTM|近四季|最近四季/, false],
  [/最新季(?:（[^）]*）)?/, true],
  [/[1-4]Q\s?(?:FY)?\d{2,4}/, true],
  [/(?:FY)?\d{0,4}\s?Q[1-4](?:'\d{2})?/, true],
  [/(?:\d{4}\s?(?:财年|年)?)?\s?第?[一二三四]季度/, true],
  [/(?:\d{4}\s?年?)?\s?(?:H[12](?!\d)|上半年|下半年)/, false],
  [/截至[\d-]+的(?:财季|季度)/, true],
  [/截至[\d-]+的(?:半年|全年)/, false],
  [/FY\d{2,4}|\d{4}\s?年(?:报|全年)?/, false],
]
type Period = { text: string; quarter: boolean }
/** 文字里写明的期间；同时写了几个期间（「2026Q2及H1」）时说不清是哪个，返回 null */
function periodOf(text: string): Period | null | undefined {
  if (/(?:Q[1-4]|季度?|H[12]|半年)[^，；。]{0,4}(?:及|和|与|→|至)\s*(?:\d{4}\s?年?)?(?:FY|Q\d|H\d|[一二三四]季|全年|半年|[上下]半年|[一二三四六七八九]个月)/.test(text) || /单季[^，；。]*→/.test(text)) return null
  for (const [re, quarter] of PERIODS) {
    const m = text.match(re)
    if (m) return { text: m[0].trim(), quarter }
  }
  return undefined
}

/** 前文最后一次写明的期间 */
function lastPeriod(before: string): Period | null | undefined {
  for (const seg of before.split(/[，；、]/).reverse()) {
    const p = periodOf(seg)
    if (p !== undefined) return p
  }
  return undefined
}

const VALUE = /^(?:约|≈)?\s?[-+−]?(?:US\$|HK\$|NT\$|RMB|DKK|[$€£])?\s?\d[\d,.]*\s?(?:万亿|亿|百万|万|bn|mn|m|k|B|M|%|×|倍)?(?:美元|港元|新台币|人民币|欧元|元)?$/
const CHANGE = /[（(]([+\-−]\d[\d,.]*%)[）)]$/

/** 一句「标签 数值」里的数字；句子太复杂就不拆 */
function inText(row: MetricRow): Found[] {
  const out: Found[] = []
  let lead = true
  for (const sentence of (row.note ?? '').split('。')) {
    let at = 0
    for (const raw of sentence.split(/[，；、]/)) {
      const before = sentence.slice(0, at)
      at += raw.length + 1
      const seg = raw.trim()
      const change = seg.match(CHANGE)?.[1]
      const plain = seg.replace(CHANGE, '').trim()
      if (lead && VALUE.test(plain)) out.push({ label: row.label, value: plain, change, sentence, before })
      const m = plain.match(/^((?:[1-4]Q\s?(?:FY)?\d{2,4}|\d{4}\s?(?:H[12]|Q[1-4]))?[^\d（()）][^（()）]{1,15}?)\s?((?:约|≈)?\s?[-+−]?(?:US\$|HK\$|[$€£])?\d.*)$/)
      if (m && VALUE.test(m[2])) out.push({ label: m[1].trim(), value: m[2].trim(), change, from: row.label, sentence, before })
      lead = false
    }
  }
  return out
}

function inFigure(row: MetricRow): Found[] {
  const out: Found[] = []
  const first = row.raw.split('。')[0]
  if (row.value) out.push({ label: row.label, value: row.value, change: row.change, sentence: first, before: '' })
  let cursor = 0
  for (const part of row.parts) {
    // 原表拆分不认「€」一类符号，会留在标签末尾：还给数值
    const sym = part.label.match(/^(.+?)\s*(€|£|DKK|RMB|US\$|HK\$)$/)
    const p = sym ? { ...part, label: sym[1], value: `${sym[2]}${part.value}` } : part
    // 「营收 / 同比」的同比是前一个数的变动，不单独占一格
    if (/^(?:同比|环比)$/.test(p.label)) {
      const prev = out.at(-1)
      const g = growthText(p.label, p.value)
      if (p.label === '同比' && prev && !prev.change && /^[+\-−]\d[\d,.]*%$/.test(g)) prev.change = g
      continue
    }
    const at = row.raw.indexOf(part.value, cursor)
    if (at >= 0) cursor = at + part.value.length
    const start = row.raw.lastIndexOf('。', Math.max(0, at)) + 1
    const end = row.raw.indexOf('。', Math.max(0, at))
    out.push({ label: p.label, value: p.value, change: p.change, from: row.label, sentence: row.raw.slice(start, end < 0 ? undefined : end), before: row.raw.slice(start, Math.max(start, at)) })
  }
  return out
}

function accept(f: Found, market: string, fallback: Period | null | undefined): KeyFigure | null {
  const { label, value, change, from } = f
  if (!/\d/.test(value) || /MISSING|\d\s?[–~]\s?|^\d{4}-\d{2}-\d{2}/.test(value)) return null
  const own = periodOf(label)
  // 前半句说的是前三季、计划一类，后面省略主语的数字也按它算；自己写明期间的不受影响
  const before = own ? '' : plainText(f.before)
  if ([label, from ?? '', before].some(t => NOT_CURRENT.test(t) || PARTIAL.test(t)) || [label, before].some(t => COMPARE.test(t))) return null
  const segment = !!from && !RATIO.test(value) && /收入|营收/.test(from) && SEGMENT.test(label) && !NOT_SEGMENT.test(label)
  if ((!METRIC.test(label) && !segment) || /占$|[±]/.test(label) || (/%$/.test(value) && !PERCENT_OK.test(label))) return null
  const inherited = lastPeriod(before)
  const stated = own !== undefined ? own : inherited !== undefined ? inherited : from ? periodOf(from) : undefined
  const period = stated === undefined ? fallback : stated
  if (!period) return null
  const [q, page] = [quarterNo(period.text), fallback?.quarter ? quarterNo(fallback.text) : undefined]
  if (q && page && q !== page) return null
  let shown: string | null = value.replace(/^约\s*/, '约 ')
  if (!RATIO.test(value)) shown = /^[\d.,\s]+$/.test(value) && UNITLESS_OK.test(label) ? shown : withCurrency(shown, f.sentence, market)
  if (!shown) return null
  return { label, value: shown, change, from: from === label ? undefined : from, period: (q && page) || (/H1|上半年/.test(period.text) && /半年/.test(fallback?.text ?? '')) ? fallback!.text : period.text, quarter: period.quarter }
}

/** 按原表顺序取财务指标，不另算；少于两项时调用方不显示这一块 */
export function keyFigures(metrics: readonly (readonly [string, string])[], market: string, limit = 4): KeyFigure[] {
  const report = metrics.find(([l]) => l.startsWith('财报期'))?.[1]?.split(/[，；。]/)[0]
  const fallback = report === undefined ? undefined : periodOf(report)
  return groupMetrics(metrics).filter(g => g.id === 'financials').flatMap(g => g.rows)
    .flatMap(r => (r.kind === 'text' ? inText(r) : inFigure(r)))
    .map(f => accept(f, market, fallback)).filter((f): f is KeyFigure => f !== null)
    .filter((f, i, all) => all.findIndex(x => x.label === f.label && x.period === f.period) === i)
    .slice(0, limit)
}

/** 标题与期间：全部是同一个单季才叫「本季关键数字」 */
export function figuresHeading(figures: readonly KeyFigure[]): { title: string; period: string } {
  const all = [...new Set(figures.map(f => f.period))]
  // 「2026H1」与「H1」是同一期
  const periods = all.filter(p => !all.some(x => x !== p && x.endsWith(p)))
  return { title: periods.length === 1 && figures[0].quarter ? '本季关键数字' : '关键数字', period: periods.join('、') }
}
