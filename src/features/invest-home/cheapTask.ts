// 等着的好公司到价了，在首页和每日页「另外留意」里说一声；还没到但只差一点的，也提前说。不改评级，也不算待办。
import { gateText, nearCheap, type ReviewedGate } from '../research/reviewedGates'
import type { Task } from './dailyHero'

/** 差多少以内算「快到了」 */
const SOON = 0.05

export function cheapTask(list: ReviewedGate[] | null): Task | null {
  const near = nearCheap(list ?? [], { within: SOON })
  if (!near.length) return null
  const arrived = near.filter(r => r.gap! <= 0)
  const first = (arrived[0] ?? near[0])
  const to = (arrived.length || near.length) === 1 ? `/research-notes/${first.market}/${encodeURIComponent(first.code)}` : '/research-notes?tab=companies'
  if (arrived.length) return {
    title: `${arrived.map(r => r.name).join('、')}跌到便宜价了`, to, tone: 'info', kind: 'cheap',
    note: `${arrived.map(r => `${r.name}现在 ${r.price}，便宜价 ${gateText(r)}`).join('；')}。先看最新消息和财报，没有变坏再考虑。`,
  }
  return {
    title: `${near.map(r => r.name).join('、')}快到便宜价了`, to, tone: 'info', kind: 'cheap',
    note: `${near.map(r => `${r.name}再跌 ${Math.max(1, Math.round(r.gap! * 100))}% 到 ${gateText(r)}`).join('；')}。没到就不买。`,
  }
}
