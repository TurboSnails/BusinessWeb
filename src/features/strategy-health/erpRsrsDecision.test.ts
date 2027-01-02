import { describe, expect, it } from 'vitest'
import warmup from '../../../scripts/research/erp-rsrs-forward/warmup.json'
import { derive, FIRST_DECISION, FINAL_DECISION, nextTradingDay } from '../../../scripts/lib/erp-rsrs-forward.mjs'
import { MONITOR_RECORDS } from '../strategy-lab/monitor/records'
import { assess, findings } from './health'
import { buildStrategyFeed } from './pushFeed'
import { erpRecord as fixture } from './erpRsrsDecision.fixtures'
import { erpRsrsDecisionIssue } from './erpRsrsDecision'

const entry = MONITOR_RECORDS.find(r => r.sources[0] === 'erpRsrs')!
const check = (data: ReturnType<typeof fixture>) => {
  const now = new Date(data.asOf + 'T12:00:00Z')
  const row = assess(entry, {erpRsrs: {data}}, now)
  return {row, feed: buildStrategyFeed([row], now)}
}

describe('L-140 从冻结逐日信号还原正式判定', () => {
  it('到期后首判仍取首个达标日，已定论不再催终判', () => {
    const data = fixture(nextTradingDay(FIRST_DECISION))
    const {row, feed} = check(data)
    expect(row).toMatchObject({problem: false, failed: true, results: [{date: FIRST_DECISION, label:'前推不成立'}]})
    expect(row.next).toBeUndefined()
    expect(feed.events.filter(e => e.kind === 'failed')).toMatchObject([{asOf: FIRST_DECISION}])
  })
  it('生成前不发布否决，已核实的旧否决过期后仍不重开终判', () => {
    const data = fixture()
    const early = new Date(data.asOf+'T09:59:59Z')
    const premature = assess(entry, {erpRsrs:{data}}, early)
    expect(premature).toMatchObject({problem:true, metrics:null, results:[], failed:false})
    expect(buildStrategyFeed([premature],early)).toMatchObject({unavailable:1, events:[]})
    const late = new Date('2030-01-15T08:00Z')
    const expired = assess(entry, {erpRsrs:{data}}, late)
    expect(expired).toMatchObject({problem:true, failed:true, results:[{date:FIRST_DECISION, label:'前推不成立'}]})
    expect(expired.due).toBeUndefined()
    expect(expired.next).toBeUndefined()
    expect(buildStrategyFeed([expired],late)).toMatchObject({unavailable:1, events:[]})
  })
  it('首判不确定才延续到终判，核对嵌套的首判并保留其真实日期', () => {
    const first = check(fixture(FIRST_DECISION, false)).row
    expect(first.results).toMatchObject([{label:'不确定'}])
    expect(first.next?.date).toBe(FINAL_DECISION)
    const data = fixture(FINAL_DECISION, false)
    expect(check(data).row.results).toMatchObject([{label: '前推部分成立', date: FINAL_DECISION}])
    expect(findings('erpRsrs', {...data, decision: {...data.decision, first: {date:FIRST_DECISION, verdict:'前推确认'}}}, FINAL_DECISION)).toEqual([])
  })
  it('迟写过多只描述，不发失效通知', () => {
    const data = fixture(FIRST_DECISION, true, true)
    const {row, feed} = check(data)
    expect(data.decision?.verdict).toContain('只描述')
    expect(row).toMatchObject({results: [], failed:false, problem:false, review:false})
    expect(feed.events.some(e => e.kind === 'failed')).toBe(false)
  })
  it('同一封面下换判词、越级终判、改门槛或净值均不能撤销复查或触发推送', () => {
    const data = fixture(FIRST_DECISION, false)
    for (const patch of [
      {decision: {...data.decision!, verdict:'前推不成立'}}, {decision: {...data.decision!, kind:'final' as const}},
      {decision: {...data.decision!, D1:true}}, {params:{...data.params, cost:0}},
      {nav: {...data.nav, K:data.nav.K.map((n, i) => i === 2 ? n + 0.01 : n)}},
      {status:'partial'},
    ]) {
      const {row, feed} = check({...data, ...patch})
      expect(row).toMatchObject({problem:true, results:[], failed:false, review:true, due:{date:FIRST_DECISION}})
      expect(feed).toMatchObject({events:[], unavailable:1})
    }
  })
  it('月末误判后只许从下一交易日生效，不能把补记值提前一天', () => {
    const data = fixture()
    const days = structuredClone(data.days)
    const end = days.findIndex(row => row[0] === data.erp[0].decisionDate)
    days[end] = [...days[end].slice(0, 9), ...days[end - 1].slice(9, 13), []]
    days[end + 1][13] = ['erpMonthEndLate', 'erpMissing']
    const updated = () => ({...data, days, ...derive({days, warmupState: warmup.state})})
    expect(erpRsrsDecisionIssue(updated(), data.asOf)).toBeNull()
    days[end] = data.days[end]
    expect(erpRsrsDecisionIssue(updated(), data.asOf)).toBeTruthy()
  })
  it('即使重算并替换净值和判词，也拦截交易日跳漏、提前用信号和改写预热', () => {
    const data = fixture()
    for (const days of [
      data.days.filter((_,i) => i !== 3),
      data.days.map((r,i) => i === 1 ? data.days[0] : r),
      data.days.map((r,i) => i === 8 ? [...r.slice(0,12), 1, r[13]] : r),
      data.days.map((r,i) => i === 8 ? [...r.slice(0,9), '2027-03', ...r.slice(10)] : r),
    ]) {
      expect(erpRsrsDecisionIssue({...data, days, ...derive({days, warmupState: warmup.state})}, data.asOf)).toBeTruthy()
    }
    expect(erpRsrsDecisionIssue({...data, warmupState: {...warmup.state, signal:1}}, data.asOf)).toBeTruthy()
  })
})
