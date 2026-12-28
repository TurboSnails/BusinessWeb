// 内存价格页签：选品类、涨跌窗口、指数化、解读句。解析复用 us-data-center/feeds。
import { periodChange, type MemoryData, type MemoryItem } from '../../us-data-center/feeds'
import { rebase, type TsPoint, type TsSeries } from '../series'

/** AI 页关键对照品：服务器内存条是主角，颗粒 / 闪存 / 显存作对照 */
export const FEATURED_IDS = [
  'module:ddr5-rdimm-32gb-4800-5600',
  'dram:ddr5-16gb-2gx8-4800-5600',
  'dram:ddr4-16gb-2gx8-3200',
  'wafer:512gb-tlc',
  'gddr:gddr6-8gb',
] as const

export type FeaturedId = (typeof FEATURED_IDS)[number]

export const FEATURED_META: Record<FeaturedId, { short: string; blurb: string; tone: number }> = {
  'module:ddr5-rdimm-32gb-4800-5600': { short: '32GB 服务器内存条', blurb: 'AI 服务器里常见的一根 DDR5 RDIMM', tone: 1 },
  'dram:ddr5-16gb-2gx8-4800-5600': { short: 'DDR5 颗粒', blurb: '做成内存条之前的 DDR5 芯片', tone: 2 },
  'dram:ddr4-16gb-2gx8-3200': { short: 'DDR4 颗粒', blurb: '上一代内存芯片，用来对照', tone: 3 },
  'wafer:512gb-tlc': { short: 'NAND 晶圆', blurb: '做固态硬盘用的闪存原片', tone: 4 },
  'gddr:gddr6-8gb': { short: 'GDDR6 显存', blurb: '显卡上的显存颗粒', tone: 5 },
}

export const HERO_ID: FeaturedId = 'module:ddr5-rdimm-32gb-4800-5600'
export const COMPARE_DDR5: FeaturedId = 'dram:ddr5-16gb-2gx8-4800-5600'
export const COMPARE_DDR4: FeaturedId = 'dram:ddr4-16gb-2gx8-3200'

/** 自数据起点（第一条历史）到最新的涨跌；不足两点返回空 */
export function sinceStartChange(history: [string, number][]): { pct: number | null; multiple: number | null; base: string | null; basePrice: number | null } {
  if (history.length < 2) return { pct: null, multiple: null, base: null, basePrice: null }
  const first = history[0]
  const last = history.at(-1)!
  if (first[1] <= 0 || last[1] <= 0) return { pct: null, multiple: null, base: null, basePrice: null }
  return {
    pct: (last[1] / first[1] - 1) * 100,
    multiple: last[1] / first[1],
    base: first[0],
    basePrice: first[1],
  }
}

export type FeaturedCard = {
  id: FeaturedId
  item: MemoryItem
  short: string
  blurb: string
  avg: number
  w1: number | null
  m1: number | null
  /** 近一月涨跌的比较日（站内 periodChange 取 28 天以上最近的观测点） */
  m1Base: string | null
  since: ReturnType<typeof sinceStartChange>
}

export function pickFeatured(data: MemoryData | null | undefined): FeaturedCard[] {
  if (!data?.items.length) return []
  const byId = new Map(data.items.map(item => [item.id, item]))
  const out: FeaturedCard[] = []
  for (const id of FEATURED_IDS) {
    const item = byId.get(id)
    if (!item) continue
    const meta = FEATURED_META[id]
    out.push({
      id, item, short: meta.short, blurb: meta.blurb, avg: item.latest.avg,
      w1: periodChange(item.history, 'w1').pct,
      m1: periodChange(item.history, 'm1').pct,
      m1Base: periodChange(item.history, 'm1').base,
      since: sinceStartChange(item.history),
    })
  }
  return out
}

export function findFeatured(cards: FeaturedCard[], id: FeaturedId): FeaturedCard | undefined {
  return cards.find(card => card.id === id)
}

/** 首屏一句话：只陈述有数据支撑的数字；比较日放到 heroNote，大字保持一句话读完 */
export function heroSentence(card: FeaturedCard | undefined): string {
  if (!card) return '暂时还没有服务器内存条的公开现货价，稍后再看。'
  const parts = [`一根 32GB 服务器内存条现在约 $${moneyPlain(card.avg)}`]
  const { since, m1 } = card
  let sinceUp: boolean | null = null
  if (since.pct !== null && since.multiple !== null && since.base) {
    const when = `${since.base.slice(0, 4)} 年 ${Number(since.base.slice(5, 7))} 月`
    sinceUp = since.pct > 0
    // 「贵了 3.7 倍」在中文里容易被读成涨了 370%，写成「是那时的 3.7 倍」
    parts.push(since.multiple >= 1.5 ? `是 ${when}的 ${formatMultiple(since.multiple)}` : `比 ${when}${formatSignedPct(since.pct)}`)
  }
  if (m1 !== null && Math.abs(m1) >= 0.05) {
    const turn = sinceUp !== null && sinceUp !== m1 > 0 ? '但' : ''
    parts.push(`${turn}最近一个月${m1 > 0 ? '涨了' : '跌了'} ${formatPctAbs(m1)}`)
  }
  return `${parts.join('，')}。`
}

/** 首屏小字：近一月比的是哪天（站内 periodChange 取 28 天以上最近的观测点） */
export function heroNote(card: FeaturedCard | undefined): string | null {
  if (!card?.m1Base || card.m1 === null) return null
  return `「最近一个月」是和 ${Number(card.m1Base.slice(5, 7))} 月 ${Number(card.m1Base.slice(8, 10))} 日那次报价比。`
}

/** 高点与回落：只在明显回落（距高点 ≥10%）且高点不是最新一笔时说 */
export function peakSentence(card: FeaturedCard | undefined): string | null {
  const history = card?.item.history ?? []
  if (history.length < 4) return null
  const last = history.at(-1)!
  const peak = history.reduce((best, point) => (point[1] > best[1] ? point : best), history[0])
  if (peak[0] === last[0]) return null
  const drawdown = (last[1] / peak[1] - 1) * 100
  if (drawdown > -10) return null
  const after = history.filter(point => point[0] > peak[0])
  const falls = after.reduce((n, point, i) => (point[1] < (i === 0 ? peak[1] : after[i - 1][1]) ? n + 1 : n), 0)
  return `32GB 服务器内存条的高点在 ${Number(peak[0].slice(5, 7))} 月 ${Number(peak[0].slice(8, 10))} 日（$${moneyPlain(peak[1])}），之后 ${after.length} 次报价里有 ${falls} 次在跌，已经比高点便宜了 ${formatPctAbs(drawdown)}：${drawdown <= -30 ? '不只是涨不动，已经是在跌价' : '涨势至少暂时停了'}。`
}

/** 走势序列；默认只亮英雄品，其余 hidden，方便对照 */
export function featuredSeries(cards: FeaturedCard[], activeId: FeaturedId = HERO_ID): TsSeries[] {
  return cards.map(card => ({
    key: card.id,
    label: card.short,
    tone: FEATURED_META[card.id].tone,
    source: 'DRAMeXchange 现货均价',
    gapDays: card.item.group === 'dram' ? 5 : 16,
    hidden: card.id !== activeId,
    points: card.item.history.map(([t, v]) => ({ t, v }) satisfies TsPoint),
  }))
}

/** 按所选区间首个有值点 = 100；多条线量级差大时用这个对比 */
export function indexSeries(series: TsSeries[], from: string | null): TsSeries[] {
  return series.map(s => ({ ...s, points: rebase(s.points, from ?? undefined) }))
}

/**
 * 一句人话解读：只比有数据的品类，不编故事。
 * 数据不足时返回 null，页面显示固定兜底句。
 */
export function insightSentence(cards: FeaturedCard[]): string | null {
  const ddr5 = findFeatured(cards, COMPARE_DDR5)
  const ddr4 = findFeatured(cards, COMPARE_DDR4)
  const hero = findFeatured(cards, HERO_ID)
  if (ddr5?.since.pct === null || ddr5?.since.pct === undefined || ddr4?.since.pct === null || ddr4?.since.pct === undefined) {
    if (hero && hero.since.pct !== null && hero.since.multiple !== null) {
      if (hero.since.multiple >= 1.5) {
        return `服务器用的 32GB 内存条自数据起点涨了约 ${formatMultiple(hero.since.multiple)}；对照品类样本还不够，先只看这一条。`
      }
      return `服务器用的 32GB 内存条自数据起点 ${formatSignedPct(hero.since.pct)}；对照品类样本还不够，先只看这一条。`
    }
    return null
  }
  const a = ddr5.since.pct
  const b = ddr4.since.pct
  if (a >= 50 && b < 0) {
    return `DDR5 颗粒今年涨了 ${formatChangeHuman(a)}，DDR4 反而跌了 ${formatPctAbs(b)}：老一代已经把今年的涨幅全吐回去了。`
  }
  if (a >= 50 && a > b * 1.5) {
    return `DDR5 颗粒今年涨了 ${formatChangeHuman(a)}，DDR4 只涨了 ${formatChangeHuman(b)}：AI 服务器用的新品更抢手。`
  }
  if (Math.abs(a - b) < 10) {
    return `DDR5 与 DDR4 颗粒自数据起点分别 ${formatSignedPct(a)}、${formatSignedPct(b)}，涨幅差距不大。`
  }
  if (a > b) {
    return `DDR5 颗粒自数据起点 ${formatSignedPct(a)}，DDR4 ${formatSignedPct(b)}：新一代涨得更多。`
  }
  return `DDR4 颗粒自数据起点 ${formatSignedPct(b)}，DDR5 ${formatSignedPct(a)}：这一段反而老产品动得更多。`
}

export function moneyPlain(value: number): string {
  if (value >= 1000) return value.toLocaleString('en-US', { maximumFractionDigits: 0 })
  if (value >= 100) return value.toFixed(1)
  if (value >= 10) return value.toFixed(2)
  return value.toFixed(3)
}

export function formatSignedPct(pct: number): string {
  const sign = pct > 0 ? '+' : pct < 0 ? '−' : ''
  return `${sign}${Math.abs(pct).toFixed(Math.abs(pct) >= 100 ? 0 : 1)}%`
}

export function formatPctAbs(pct: number): string {
  return `${Math.abs(pct).toFixed(Math.abs(pct) >= 100 ? 0 : 1)}%`
}

export function formatMultiple(multiple: number): string {
  return `${multiple >= 10 ? multiple.toFixed(0) : multiple.toFixed(1)} 倍`
}

function formatChangeHuman(pct: number): string {
  if (pct >= 100) return `${formatMultiple(1 + pct / 100)}`
  return formatPctAbs(pct)
}

export function changeTone(pct: number | null): 'up' | 'down' | 'flat' {
  if (pct === null || pct === 0) return 'flat'
  return pct > 0 ? 'up' : 'down'
}
