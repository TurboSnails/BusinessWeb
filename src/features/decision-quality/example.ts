import { localDay } from '../../utils/date'
import type { CandidateItem, DecisionRecord } from '../candidates/validation'
import type { Fact } from './reportTypes'
import type { Subject } from './types'
import type { Book } from './types'

export function exampleFacts(subject:Subject):Fact[] {
  if (subject.code!=='DEMO2' && subject.code!=='DEMO4') return []
  const end = new Date(subject.decision.at)
  const good = subject.code==='DEMO2'
  end.setDate(end.getDate()+(good?39:14))
  const period = localDay(end)
  end.setDate(end.getDate()+5)
  return [{window:'ttm',metric:'ocf',period,end:period,disclosed:null,asOf:localDay(end),
    value:good?2.4:-0.35,unit:'亿USD',source:'虚构财报',note:'示例数据，仅供演练。'}]
}

// 虚构案例，时间相对本地日期生成，仅在示例视图内使用。
export function example() {
  function date(days: number) {
    const d = new Date()
    d.setDate(d.getDate() + days)
    d.setHours(10, 0, 0, 0)
    return d
  }
  const at = (days: number) => date(days).toISOString()
  const day = (days: number) => localDay(date(days))
  const decisions: DecisionRecord[] = [
    { at:at(-120), action:'buy', type:'turnaround', why:'老店翻新后，同店销售有望恢复增长。', wrong:'连续两季同店销售下降。', nextCheck:day(-60), checklist:['why','exit'], coolingSkip:'怕错过开店消息。' },
    { at:at(-75), action:'adjust', type:'growth', why:'预售增长能在本季转成现金回款。', wrong:'经营现金流继续为负。', nextCheck:day(-30) },
    { at:at(-35), action:'watch', type:'growth', why:'新产品有望带来持续复购。', wrong:'首批客户半年内没有续约。', nextCheck:day(-14) },
    { at:at(-21), action:'watch', why:'清库存后，经营现金流有望转正。', wrong:'过去十二个月的经营现金流仍为负。', nextCheck:day(-1) },
    { at:at(-18), action:'hold', why:'先等回款周期缩短，再判断需求是否恢复。', wrong:'应收账款增速继续高于收入增速。', nextCheck:day(14) },
  ]
  const items: CandidateItem[] = decisions.map((d,i)=>({ market:'us', code:'DEMO'+(i+1), addedAt:d.at, decisions:[d] }))
  const subject = (i: number) => ({ market:items[i].market, code:items[i].code, decision:decisions[i] })
  const book: Book = {version:1, reviews:[
    {at:at(-60), subject:subject(0),verdict:'refuted',execution:'deviated',mistakes:['evidence','timing'],evidence:'两季同店销售分别下降 3% 和 5%，新增门店掩盖了老店下滑。',lesson:'把新店贡献和老店增速分开看，等同店数据再决定。'},
    {at:at(-28), subject:subject(1),verdict:'supported',execution:'followed',mistakes:[],evidence:'本季回款增加，经营现金流转正。',lesson:''},
    {at:at(-14), subject:subject(2),verdict:'pending',execution:'none',mistakes:['evidence'],evidence:'首批合同尚未到期，访谈只覆盖活跃客户。',lesson:'下次同时查流失客户和续约客户，避免只看成功案例。',followUp:day(7)},
  ]}
  book.targets = [1,3].map(i=>({
    subject:subject(i),createdAt:at(i===1?-75:-21),window:'ttm',period:day(i===1?-36:-7),
    metric:'ocf',op:'gt',threshold:0,unit:'亿USD',
  }))
  return {items,book}
}
