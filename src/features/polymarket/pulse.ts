import { money, pct, signedPctPts, type PolymarketSentiment, type PolyEvent, type PolyMover, type PolyShape } from './model'

/** 一组人话标签，盖过数据文件里偏目录腔的 blurb */
export const GROUP_BLURB: Record<string, string> = {
  macro: '降息几次、会不会衰退、通胀还烫不烫。钱押在哪，比新闻稿直白。',
  equity: '谁市值最大、油价疯不疯、AI 泡沫什么时候破。拿来对照环境，别当买卖信号。',
}

export const SHAPE_HINT: Record<PolyShape, string> = {
  binary: '是否：Yes 价 = 「会发生」的隐含概率。',
  exclusive: '互斥分档：最高那档是眼下钱押得最多的结果；快到期时 90%+ 多半是「基本定了」，不是新共识。',
  ladder: '台阶：各档问「会不会碰到这条线」，不互斥。别把最高档当成唯一答案。',
  deadline: '期限：较晚截止日期的概率通常不低于较早的。看的是「最晚到哪天」。',
}

export function eventName(ev: { title: string; labelZh: string | null; label?: string | null }): string {
  if (ev.labelZh) return ev.labelZh
  if ('label' in ev && ev.label) return `${ev.title}（${ev.label}）`
  return ev.title
}

export function moverName(m: PolyMover): string {
  return m.label ? `${m.title} · ${m.label}` : m.title
}

/** 页顶那一句：挑今天漂得最狠、且已滤薄盘的 */
export function pulseLine(data: PolymarketSentiment): string {
  const top = data.movers[0]
  if (!top) return '今天观察名单里，没有既够活跃、又漂得够大的档。可以少看一眼。'
  const drift = top.change1d > 0 ? '往上抬了' : '往下砸了'
  const vol = top.volume24hr != null && top.volume24hr > 0 ? `（近一天成交 ${money(top.volume24hr)}）` : ''
  return `${moverName(top)}${drift} ${signedPctPts(top.change1d)}，现在押在 ${pct(top.price)}${vol}。`
}

/** 二元 / 互斥众数旁的一句读法 */
export function probabilityHint(price: number | null | undefined, nearResolved: boolean): string | null {
  if (price == null || !Number.isFinite(price)) return null
  if (nearResolved || price >= 0.9 || price <= 0.1) {
    return price >= 0.5 ? '基本定了，别当成新共识' : '基本没戏了，别当成新共识'
  }
  if (price < 0.25) return '多数人觉得不太会发生'
  if (price < 0.45) return '分歧还在，没一边压死'
  if (price < 0.55) return '两边差不多，钱没站队'
  if (price < 0.75) return '多数人觉得会发生'
  return '押「会发生」的人很多'
}

/** @deprecated 用 probabilityHint；保留别名以免旧测试碎 */
export const binaryHint = (ev: PolyEvent): string | null => {
  if (ev.kind !== 'binary') return null
  return probabilityHint(ev.price, Boolean(ev.nearResolved))
}

export function eventLead(ev: PolyEvent): { label: string; price: number } | null {
  if (ev.shape === 'exclusive' && ev.leadLabel && ev.price != null) {
    return { label: ev.leadLabel, price: ev.price }
  }
  if (ev.shape === 'binary' && ev.price != null) {
    return { label: 'Yes', price: ev.price }
  }
  return null
}
