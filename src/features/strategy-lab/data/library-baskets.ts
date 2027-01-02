// 总览按字母和证据分组。档位只描述历史回测和证据，沿用综合排名。
// 档位来自 strategy-ranking.ts + grade.ts，读数来自 objective-rescore.json（L-142）；这里只多写一句人话，不另判、不写数字。
import { RANKING, type RankEntry } from './strategy-ranking'
import { findCandidate, type ObjCandidate } from './objective-rescore'
import { gradeRank, hasMinus } from './grade'

export type Basket = 'use' | 'weak' | 'verify' | 'drop'
export const BASKET_ORDER: Basket[] = ['use', 'weak', 'verify', 'drop']

export function basketOf(r: RankEntry): Basket {
  if (r.tier === 'A' || r.tier === 'B') return hasMinus(r) ? 'weak' : 'use'
  return r.tier === 'C' ? 'verify' : 'drop'
}

export const BASKET_INFO: Record<Basket, { label: string; tiers: string; hint: string }> = {
  use: { label: '历史证据较足', tiers: 'A / B 档', hint: '对持有过线，已有统计证据或独立确认。能否替换现行规则，还要看第二对照和成交条件。' },
  weak: { label: '回测好，证据还不够', tiers: 'A− / B− 档', hint: '回测按新标准过线，但还不能当真：每张卡写着缺什么、什么时候能补上。等待进一步验证。' },
  verify: { label: '在验证', tiers: 'C 档', hint: '原研究只报夏普、超额或逐笔事件，没法按新标准打分；多数在前推或锁箱里等结果，先别投钱。' },
  drop: { label: '不用了', tiers: 'D 档', hint: '没过线，或已知有毛病：事后挑出来的、近几年失效、要借钱、原研究不通过又没建前推。原来的研究记录都还在。' },
}

/** 总览卡片的历史观察与证据局限。 */
export const BASKET_PLAIN: Record<string, string> = {
  l098: '香港上市的 3110 对盈富的历史检验过线，前半段年化只多 0.09 个百分点。同类高股息指数在 2008 年跌近一半，境内基金需另作比较。',
  l093: '历史上双低排序胜过随机选券。数据只有 2018 年以来，前半段比转债指数跌得更深，前推尚未判定。',
  v22: '历史大熊市少跌，长期年化低于标普 500，扣成本后只比年化护栏高 0.10 个百分点。',
  l004: '回撤约减半，年化大致打平。「只用在中小盘」是事后挑的，影子运行还没判。',
  sellmay: '回撤改善主要来自 2008、2015 两次夏季大跌。2020 年起年化落后持有，尚未登记前推。',
  l117: '少跌不少，年化略低于固定比例，好处大半来自 2008 年。月末读数正在前推，最早 2030 年判。',
  l110: '结果取决于未来三年红利风格。同一资产的预注册检验没通过，等前推。',
  l152: '两条腿常在不同年份发力，回撤比规则④浅得多。但优势大半来自 2021–2024 年红利强势期，还没建前推。',
  l087: '踩踏时少亏有道理，但常在恐慌顶点降仓，慢熊无效。要攒够 10 次半仓，大约 5 年。',
  l078: '历史上大熊市少跌，2010 年以后跑输持有标普 500。谷底回补和管理期货的前推分别判定。',
  l141: '历史上同时多赚、少跌，但 2010 年以后跑输大盘，急跌时比现行规则跌得更深。2029 年底第一次判，之前不投钱。',
  l039: '比一直持有少跌一成多，但每年少赚更多，被护栏挡住；回撤也有六七成。前推照常留档，2029 年底揭盲。',
  l042: '锁箱确认过，但确认的是夏普，没法按新标准打分；好处来自风格溢价本身，不是轮动。',
  factors: '港股已在没见过的数据上确认。A 股确认过一次，方向对、证据不够；两边都只报月超额，没法按新标准打分。',
  cny: '回撤和一直持有几乎一样，只是收益往节后小盘倾斜。只能等前推。',
  l069: '写法是看过多种退出方式后挑的，样本太少。等前推。',
  cap80: '回撤确实浅，但每年少赚太多，被护栏挡住。说明书已改成不设上限。',
  l092: '最诱人也最危险：成绩来自挑中了这一个池子。',
  spread: '估值管长期，管不了择时。当大势参考就够了。',
  decayed: '原来的回测很强，但 2015 年以后不灵了；美股 × 1.3 要借钱，默认不借。',
  failed: '回撤变浅几乎都来自少放股票，换别的资产或择时没有额外好处。',
}

export interface BasketEntry {
  rank: RankEntry
  basket: Basket
  plain: string
  /** 复算里对应的候选；原研究没法按新目标打分时为 null */
  obj: ObjCandidate | null
}

export const BASKET_ENTRIES: BasketEntry[] = RANKING.filter(r => r.tier !== 'base').map(r => {
  const plain = BASKET_PLAIN[r.id]
  if (!plain) throw new Error(`研究库篮子：${r.id} 缺一句话`)
  return {
    rank: r,
    basket: basketOf(r),
    plain,
    obj: r.objRef ? findCandidate(r.objRef.study, r.objRef.key) : null,
  }
})

export const basketEntries = (b: Basket): BasketEntry[] => BASKET_ENTRIES.filter(e => e.basket === b).sort((x, y) => gradeRank(x.rank) - gradeRank(y.rank))
