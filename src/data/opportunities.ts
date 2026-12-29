// 「找生意」页的数据入口。内容来自私有的研究仓库 BizLode，脱敏后写进 opportunities.json。
// 改 opportunities.json 之前先读 .agents/skills/opportunity-mining/references/publish.md：
// 本仓库公开，发帖人、联系人、内部代号和个人帖子链接都不能写进来；提交前 check 要返回 0。
import raw from './opportunities.json'
import { CHECKPOINTS, DROP_REASONS, type DropReason } from './opportunityMethod'

export interface Source {
  /** official 官方；report 报道；price 卖家自己的标价 */
  kind: 'official' | 'report' | 'price'
  label: string
  url: string
}

export interface ActiveLead {
  id: string
  status: 'digging' | 'watching'
  name: string
  who: string
  seen: string
  doubt: string
  go: string
  stop: string
  price: { min: number; max: number; per: string; note: string }
  sources: readonly Source[]
}

/** 和 BizLode 的 docs/gates.md「状态与准入条件」一致 */
export type CardStatus = 'candidate' | 'interview' | 'offer' | 'prototype' | 'build' | 'parked' | 'killed'

export interface OpportunityCard {
  id: string
  name: string
  status: CardStatus
  market: string
  solution: string
  who: string
  found: string
  /** 停下的写为什么停；还在推进的写最大的疑问 */
  why: readonly string[]
  /** 搁置的必须写 */
  restart?: string
  sources: readonly Source[]
}

export interface OpportunityData {
  asOf: string
  round: number
  startedOn: string
  talks: number
  counts: { digging: number; watching: number; carded: number; dropped: number }
  next: { title: string; how: string; why: string; noReply: string }
  active: readonly ActiveLead[]
  cards: readonly OpportunityCard[]
  practice: {
    status: string
    what: string
    why: string
    steps: readonly { name: string; pass: string }[]
    writing: string
    review: string
    sources: readonly Source[]
  }
  droppedPicks: readonly { id: string; name: string; why: string; sources: readonly Source[] }[]
  lessons: readonly { name: string; text: string }[]
  dropped: Readonly<Record<string, DropReason>>
}

export const OPPORTUNITIES = raw as OpportunityData

export const CARD_WORD: Record<CardStatus, string> = {
  candidate: '候选', interview: '访谈', offer: '报价', prototype: '原型', build: '开发', parked: '搁置', killed: '放弃',
}
/** 细查过、已经停下的卡 */
export const isStopped = (c: OpportunityCard): boolean => c.status === 'parked' || c.status === 'killed'
/** 细查后停下多少，没有就是空字。几条线索可能合成一张卡：全停下时按「条」数，合计才对得上；还有在推进的，只能按「张卡」数 */
export const stoppedWord = ({ cards, counts }: OpportunityData = OPPORTUNITIES): string => {
  const stopped = cards.filter(isStopped).length
  if (!stopped) return ''
  return stopped === cards.length ? `${counts.carded} 条` : `${stopped} 张卡`
}

export const STATUS_WORD: Record<ActiveLead['status'], string> = { digging: '值得挖', watching: '先观察' }
export const SOURCE_WORD: Record<Source['kind'], string> = { official: '官方', report: '报道', price: '标价' }

/** 用来比较的一把尺，不是收入目标 */
export const YEARLY_YARDSTICK = 60000

export const totalLeads = (d: OpportunityData = OPPORTUNITIES): number =>
  d.counts.digging + d.counts.watching + d.counts.carded + d.counts.dropped

function rough(n: number): string {
  const step = n >= 1000 ? 100 : n >= 100 ? 10 : 1
  const near = Math.round(n / step) * step
  return near >= 10000 ? `${Math.round(near / 1000) / 10} 万` : String(near)
}

/** 按同类标价，一年收 6 万元要卖多少：没扣手续费，有标价也不等于有人买 */
export function buyersNeeded(price: ActiveLead['price'], yearly = YEARLY_YARDSTICK): string {
  const few = rough(Math.max(1, yearly / price.max))
  const many = rough(Math.max(1, yearly / price.min))
  const gap = (s: string) => (s.endsWith('万') ? s : `${s} `)
  if (few === many) return `约 ${gap(few)}${price.per}`
  return `约 ${gap(few)}到 ${gap(many)}${price.per}`
}

/** 放下的原因，从多到少 */
export function dropReasonCounts(d: OpportunityData = OPPORTUNITIES): { key: DropReason; name: string; text: string; count: number }[] {
  const tally = new Map<DropReason, number>()
  for (const key of Object.values(d.dropped)) tally.set(key, (tally.get(key) ?? 0) + 1)
  return [...tally].map(([key, count]) => ({ key, count, ...DROP_REASONS[key] })).sort((a, b) => b.count - a.count)
}

/** 期限换成日期 */
export function checkpointDates(startedOn = OPPORTUNITIES.startedOn): { day: number; date: string; must: string; otherwise: string }[] {
  const start = Date.parse(startedOn)
  return CHECKPOINTS.map(c => ({ ...c, date: new Date(start + c.day * 86400000).toISOString().slice(0, 10) }))
}
