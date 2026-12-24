// 主题研究公司页的大白话：把旧研究的固定术语换成短句，并给出最上面那张卡片的结论。只换说法，不改数字、不改评级。
import type { PlainRow, PlainTone } from '../../components/PlainCard'
import type { ResearchSummary } from '../../data/futureTrendsResearch'
import { dateLabel, displayText, priceLabel } from '../../data/futureTrendsPresentation'
import { gateText, type ReviewedGate } from '../research/reviewedGates'

/** 几百家共用的固定句子，逐字替换 */
const FIXED: Record<string, string> = {
  '客户需求 → 销量/服务使用量 × 单价 → 收入 − 成本与费用 → 持续经营净利润 ÷ 摊薄股数 → EPS；再扣资本开支、营运资金并核对股东可得现金。':
    '卖得多、价格稳、成本省，利润才会涨；赚到的钱还要能真的收回来。',
  '评级为观察，核心表示优先长期研究，不表示现价可以买。': '现在只是观察，不代表这个价可以买。',
  'R=(Base−P)/(P−Bear)，须 Bear<P<Base；P*=(Base+2Bear)/3。未完成盈利和第二方法核实，达到 P* 也不自动升级买入。':
    '便宜价 =（一般情况的价 + 2 × 最差情况的价）÷ 3。跌到便宜价也要先核实利润，不能直接买。',
  '悲观价不是止损保证；实际破产、监管、质量事故或摊薄可使损失更大。': '最差情况的价不是底，出了大事会跌得更多。',
  '[MISSING] 独立 DCF / SOTP / 现金收益交叉验证尚未完成。反向 PE 与 EPS×PE 是同一种方法，不能冒充第二种方法。':
    '还没用第二种办法核对过这个估价。',
  '单模型多视角复核：保留业务优势，撤回未经证据支持的现价买入、固定胜率和自动化赔率；逐项补齐证据再升级。':
    '生意有长处，但证据还不够，先不说能买。',
  '已取得部分 CFO / 资本开支摘录；具体见事实，不等同已建立 FCFE 模型': '只查到一部分，没有算完。',
}
const PREFIX: [RegExp, string][] = [
  [/^\[既有简介，未重新认证\]\s*/, ''],
  [/^既有材料（未复核）：/, '旧资料：'],
  [/^旧资料指标（未复核）：/, ''],
  [/^既有研究待核：/, '旧资料：'],
  [/^既有日历（需核对是否已发生）：/, '旧日程（可能已经过了）：'],
  [/^既有分部资料（原始口径，待复核）：name：(.+?)；share：\[MISSING\].*$/, '$1：占多少收入没查到'],
  [/^既有分部资料（原始口径，待复核）：name：(.+?)；share：(.+?)；note：(.*)$/, '$1：$2（旧资料，$3）'],
  [/^既有分部资料（原始口径，待复核）：/, '旧资料：'],
  [/^三情景均为分析者假设，非公司指引或市场一致预期。/, '三种情况都是研究的人自己假设的，不是公司说的。'],
  [/^初筛未建模（(.+?)）：/, '只做了初步筛选（$1）：'],
  [/^\[MISSING\]\s*/, '没查到：'],
]

export function plainResearchText(value: string): string {
  const fixed = FIXED[value]
  if (fixed) return fixed
  return displayText(PREFIX.reduce((s, [from, to]) => s.replace(from, to), value))
}

/** 第一句，收起来的标题下面用；太长就截短 */
export function firstSentence(value: string | undefined, max = 46): string {
  const s = plainResearchText(value ?? '').split(/[。；]/)[0].trim()
  return s.length > max ? `${s.slice(0, max)}…` : s
}

/** 指标分三堆：核过的、早先留下没再核的、没查到的。报价和报价时间已在最上面，不重复 */
const IN_CARD = new Set(['本次价格', '价格时间', '行情核验时间'])
const METRIC_NAME: Record<string, string> = {
  一手事实摘录: '财报里的数字',
  '历史筛选增速（未重新认证）': '早先记的增长（没再核）',
  '同口径 TTM / 远期 PE / PEG': '市盈率',
  '52 周区间 / 历史估值分位': '一年内最高最低价',
  'ROIC / 净债务 / 利息覆盖': '投入回报和负债',
  股东现金流: '能分给股东的现金',
  旧财务资料日期: '旧资料是哪天的',
}
export function splitMetrics(metrics: string[][]): { known: string[][]; old: string[][]; missing: string[] } {
  const known: string[][] = [], old: string[][] = [], missing: string[] = []
  for (const [name, value] of metrics) {
    if (IN_CARD.has(name)) continue
    const label = METRIC_NAME[name] ?? plainResearchText(name)
    if (value.startsWith('[MISSING]')) missing.push(label)
    else (name.startsWith('旧') ? old : known).push([label, plainResearchText(value)])
  }
  return { known, old, missing }
}

export interface CompanyVerdict { title: string; action: string; tone: PlainTone; rows: PlainRow[] }

/** 最上面的结论。newer 是比这页更晚、按最新财报重看过的结论，有就以它为准；否则只按旧估价说，并写明没核实 */
export function companyVerdict(r: ResearchSummary, newer?: ReviewedGate): CompanyVerdict {
  const price: PlainRow = {
    id: 'price', label: '现在的价', tone: r.price === null ? 'missing' : 'mid',
    word: r.price === null ? '没有报价' : `${priceLabel(r.price, r.currency)}（${dateLabel(r.priceDate.slice(0, 10))}）`,
  }
  const cheap = (word: string, tone: PlainTone): PlainRow => ({ id: 'cheap', label: '便宜价', word, tone })
  if (newer) {
    const rows = [price, cheap(gateText(newer), 'mid')]
    if (/^(回避|等待证据)/.test(newer.rating)) return { title: '先不碰', action: '不买。原因看新结论。', tone: 'bad', rows }
    if (newer.gap !== undefined && newer.gap <= 0) return { title: '跌到便宜价了', action: '先看新结论和最新消息，没有变坏再考虑。', tone: 'good', rows }
    return { title: '先不买，还不够便宜', action: `等到 ${gateText(newer)}左右再看。`, tone: 'mid', rows }
  }
  if (/不纳入上市候选池/.test(r.rating) || r.price === null) {
    return { title: '没确认上市，买不了', action: '只当资料看。', tone: 'missing', rows: [{ ...price, word: '没有可靠报价', tone: 'missing' }, cheap('没有', 'missing')] }
  }
  if (r.threshold === null || r.up === null) {
    return { title: '还没估过价，不知道贵不贵', action: '只当资料看，别照着买卖。', tone: 'missing', rows: [price, cheap('还没算', 'missing')] }
  }
  const rows = [price, cheap(`${priceLabel(r.threshold, r.currency)}（10 月旧估价，没核实）`, 'mid')]
  if (r.up <= 0) return { title: '按旧估价，已经偏贵', action: '不买。', tone: 'bad', rows }
  if (r.ratio !== null && r.ratio >= 2) return { title: '按旧估价算便宜，但估价没核实', action: '先别买，等按最新财报重新算过。', tone: 'mid', rows }
  return { title: '按旧估价，往上的空间不够大', action: '先不买，等更便宜。', tone: 'mid', rows }
}
