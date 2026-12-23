// 个股从想法到下单的 13 道门槛。来源：独立审查 E3-process.md 第 5.2 节；只拦新买入和加仓，不要求卖掉已有持仓。
import type { Gate } from './types'

export type Answer = 'yes' | 'no' | 'unknown'
export const ANSWER_LABEL: Record<Answer, string> = { yes: '是', no: '否', unknown: '不知道' }

export const GATES: readonly Gate[] = [
  { id: 'money', stage: 0, q: '这笔钱五年内用不到，也不是借来的？', no: '不买。', unknown: '先列出未来五年的大额支出。' },
  { id: 'book', stage: 0, q: '写明了是长线还是波段？波段有止损价、目标价和到期日，且波段合计不超过 15%？', no: '不买。', unknown: '写清楚再来。' },
  { id: 'cool', stage: 6, q: '从记下想法到今天满 3 天，而且不只是因为大涨、热榜、博主或 AI？', no: '记成「准备买入」，等满 3 天。', unknown: '按「否」处理。' },
  { id: 'why', stage: 3, q: '写得出一条和市场不同、能被财报推翻的看法？', no: '买宽基，或者不动。', unknown: '按「否」处理。' },
  { id: 'heat', stage: 3, q: '所在行业没有出现「两年涨一倍、又比大盘多涨一倍」，公司上市满三年？', no: '只观察，不开新仓。', unknown: '查行业指数和上市日期；查不到就先观察。' },
  { id: 'cash', stage: 4, q: '现金 + 经营现金流 − 资本开支，够还一年内到期的债，也不是连亏两年还靠融资？', no: '停。', unknown: '翻最近一期财报；查不到就停。银行和保险不适用这条。' },
  { id: 'dilute', stage: 4, q: '三年股本增加不到 10%，或者每股利润同步增长？', no: '停。', unknown: '查财报股本；查不到就停。' },
  { id: 'books', stage: 4, q: '应收、存货、利润与现金流、审计意见，没有两项以上说不清？', no: '停。', unknown: '查附注和问询函；查不到就停。' },
  { id: 'implied', stage: 5, q: '说得出现价要求的增长凭什么做到，而且起始那一年的利润或现金流正常？', no: '停，设一个价格提醒。', unknown: '按「否」处理；要求利润十年年化超过 20% 的，必须另写理由。' },
  { id: 'odds', stage: 5, q: '中性情形比现价高，上涨空间至少是悲观跌幅的 2 倍，而且两套估值相差不到一倍？', no: '等价格，或等新证据。', unknown: '停，先查清两套估值差在哪里。' },
  { id: 'size', stage: 6, q: '买后单只和题材都没超上限，「仓位 × 悲观跌幅」也没超过事先写的亏损金额？', no: '减少金额；减到最小还超，就不买。', unknown: '把所有账户合起来算；算不出就不买。' },
  { id: 'falsify', stage: 6, q: '写下了认错条件：哪个指标、什么数、哪天查？低于成本加仓的，另有一条上次买入后的新证据？', no: '不买。', unknown: '按「否」处理。' },
  { id: 'channel', stage: 6, q: '渠道合规、当天买得到，费用可以接受？场内跨境基金溢价不超过 3%？', no: '等，或换合规渠道，并写一个复核日。', unknown: '看券商当天数据；没有就不买。' },
]

export type Answers = Partial<Record<string, Answer>>

/** 第一道没过的门槛；全部答「是」返回 null */
export function firstBlock(answers: Answers): Gate | null {
  return GATES.find(g => answers[g.id] === 'no' || answers[g.id] === 'unknown') ?? null
}

/** 复制用的文字：贴到候选池的决策记录里 */
export function gateSummary(name: string, answers: Answers, day: string): string {
  const block = firstBlock(answers)
  const open = GATES.filter(g => !answers[g.id]).length
  const result = block ? `停在「${block.q}」：${block[answers[block.id] === 'no' ? 'no' : 'unknown']}` : open ? `还有 ${open} 条没答` : '13 条都答「是」：可以考虑，不等于应该买'
  return [`${name || '未命名'} · ${day} · 买入门槛`, result, ...GATES.map((g, i) => `${i + 1}. ${g.q} ${answers[g.id] ? ANSWER_LABEL[answers[g.id]!] : '未答'}`)].join('\n')
}
