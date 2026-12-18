import { episodes } from './episodes'
import { rotationEstimate } from './rotations'
import { additional } from './extraPaths'
import type { Forward } from './forward'
import { isCalendarDate } from '../../utils/datasetEnvelope'
import { MONITOR_RECORDS, type Evaluation, type LoadedMap, type MonitorRecord, type SourceKey } from '../strategy-lab/monitor/records'
import { FRESHNESS, monthEnd, readingStatus, todayOf } from '../strategy-lab/monitor/freshness'
import { arr, obj, str } from '../strategy-lab/monitor/shadowChecks'
import { measure, type Metrics } from './metrics'
import { readPath } from './paths'
import { v3Path } from './v3Path'

const paired = new Set<SourceKey>(['cbond','cbondBsdl','lvTiming','erpRsrs','limitdown'])
const missed = (s:string) => s==='broken' || s==='lagging'
const endOf = (s:string) => s.length===7 ? monthEnd(s) : s
const days = (start:string,end:string) => (Date.parse(end)-Date.parse(start))/86400000

/** 自起点累计落后，起算于最后一次不落后的共同观测日。不同于相对净值自峰值回撤。 */
export function behind(m:Metrics) {
  const last = m.trail[m.trail.length-1]
  let index=m.trail.length-1
  while (index>0 && m.trail[index].relative < 0) index--
  const start=m.trail[index].date
  return {start, days:days(start,last.date), observations:m.trail.length-index-1}
}

type Finding = {label:string; failed:boolean; date:string}
const labels:Record<string,string> = {
  confirmed:'前推确认', rejected:'前推不成立', partial:'前推部分成立', uncertain:'不确定',
}
const decisionIds:Partial<Record<SourceKey,string>>={cbond:'L-093',cbondBsdl:'L-139',erpRsrs:'L-140',limitdown:'L-087'}
const firstDates:Partial<Record<SourceKey,string>>={
  cbond:'2029-12-03', cbondBsdl:'2030-01-02', erpRsrs:'2029-12-07',
}
// 只认已冻结的判定。不能用 current 试算、旧研究结论或当前跑输替代正式结果。
export function findings(key:SourceKey, raw:unknown, through:string):Finding[] {
  const data=obj(raw)
  const asOf=str(data?.asOf)
  if (!asOf || !isCalendarDate(asOf) || asOf>through || data?.status!=='complete') return []
  if (decisionIds[key]) {
    if ((key==='erpRsrs' ? data.study : data.ledger)!==decisionIds[key]) return []
    const since=str(data.since)
    if (!since || !isCalendarDate(since)) return []
    const decision=obj(data.decision)
    const date=str(decision?.date), verdict=str(decision?.verdict)
    if (!date || !isCalendarDate(date) || date>asOf || date<since || !verdict || !['first','final'].includes(String(decision?.kind))) return []
    if (key==='limitdown') {
      const restored=arr(data.events).filter(e=>{
        const day=str(obj(e)?.restored)
        return obj(e)?.status==='closed' && day && isCalendarDate(day) && day<=date && day>=since
      })
      if (restored.length<10) return []
    } else if (date<firstDates[key]!) return []
    return [{date,label:verdict,failed:verdict==='前推不成立'}]
  }
  const summary=obj(data?.summary)
  const results:Finding[]=[]
  const add=(part:unknown,prefix:string)=>{
    const v=str(obj(part)?.verdict)
    if (v && Object.hasOwn(labels,v)) results.push({date:asOf,label:prefix+labels[v],failed:v==='rejected'})
  }
  if (key==='refill' && data?.ledger==='L-086') {
    if (arr(data.months).length>=36) add(summary?.mf,'管理期货 · ')
    const refill=obj(summary?.refill)
    const done=arr(refill?.segments).filter(s=>obj(s)?.complete===true)
    if (done.length>=3 || (done.length && refill?.verdict==='rejected')) add(refill,'谷底回补 · ')
  }
  if ((key==='turbMf' && data?.ledger==='L-138') || (key==='l077k2' && data?.ledger==='L-141')) {
    if (arr(data.months).length>=36) add(summary?.judgement,'')
  }
  return results
}

const broken:Evaluation={status:'broken',checks:[],accumulated:'无法核对',latest:'记录暂不可用',gauges:[]}

const stress:MonitorRecord={
  id:'stress-v3',name:'美银压力信号 V3 · 固定半仓',market:'全球股票',ledger:'V3',
  start:'2026-12-18 起',cadence:'每日冻结',sources:[],reviews:[],rules:[],expected:null,
  verdict:{kind:'pending',text:'独立前推实验。仅看冻结后的仓位路径，未进入正式规则。'},
  evaluate:()=>broken,
}
function stressStatus(raw:unknown,now:Date):Evaluation {
  const book=obj(obj(raw)?.v3)
  if (book?.rule!=='v3-20261218' || !Array.isArray(book.rows)) return broken
  const observed=str(obj(book.rows.at(-1))?.date)
  const status=readingStatus({observed,threshold:FRESHNESS.dailyQuote,now,notBefore:'2026-12-23'})
  return {status:status.status,checks:[{label:'前推收盘',...status}],accumulated:book.rows.length+' 个收盘日',
    latest:observed?'最后冻结日 '+observed:'等待首个可用收盘。历史回测不计入前推。',gauges:[]}
}

export type Inputs = LoadedMap & {stress?:unknown;etfArchive?:unknown}
export function assess(record:MonitorRecord, loaded:Inputs, now:Date) {
  const today=todayOf(now)
  const key=record.sources[0]
  const isV3=record===stress
  const raw=isV3 ? loaded.stress : loaded[key]?.data
  let evaluation:Evaluation
  try { evaluation=isV3 ? stressStatus(raw,now) : record.evaluate(loaded,now) } catch { evaluation=broken }
  let path:Forward|undefined
  let metrics:Metrics|null=null
  let issue=''
  try {
    if (isV3 || paired.has(key)) {
      const p=isV3 ? v3Path(raw,today) : readPath(key,raw,today)
      path={...p,basis:record.name,cadence:'daily',mode:p.waiting?'waiting':p.error?'invalid':'ready'}
      const data=obj(raw)
      const asOf=str(data?.asOf)
      if (!raw || (!isV3 && loaded[key]?.error)) issue='前推账本读取失败'
      else if (!isV3 && (data?.status!=='complete' || !asOf || !isCalendarDate(asOf) || asOf>today))
        issue='前推账本未完整更新或日期异常'
      else if (p.waiting && !isV3 && evaluation.status!=='pending') issue=p.error??'前推账本缺失'
    } else path=additional(record,loaded,today)
    if (!issue && path.mode==='invalid') issue=path.error||'前推数据异常'
    if (!issue && path.mode==='ready') {
      metrics=measure(path.points)
      if (!metrics) issue='无法核对净值序列'
    }
  } catch {issue='无法核对净值序列'}
  if (issue) evaluation={...broken, checks:evaluation.checks}
  const last=metrics?.trail.at(-1)?.date
  const us=isV3 || ['macro','vt3','refill','late'].includes(key)
  const stale=last && path?.cadence!=='event' && readingStatus({observed:last,
    threshold:path?.cadence==='monthly'?FRESHNESS.monthly:FRESHNESS.dailyQuote,now,market:us?'us':'cn'})
  const problem=missed(evaluation.status) || !!issue || (!!stale && missed(stale.status))
  const results=!isV3 && !issue && (!paired.has(key) || metrics) ? findings(key,raw,paired.has(key)?last??today:today) : []
  const failed=results.some(r=>r.failed)
  const settled=paired.has(key) && results.some(r=>r.failed || r.label==='前推确认')
  const reviews=settled ? [] : record.reviews.filter(r=>!r.label.startsWith('已解封'))
  const due=reviews.find(r=>endOf(r.date)<=today && !results.some(s=>s.date>=endOf(r.date)))
  const next=reviews.find(r=>endOf(r.date)>today)
  const under=metrics ? behind(metrics) : null
  const estimate=!problem && path?.mode==='waiting' ? rotationEstimate(key,raw,today) : undefined
  const history=metrics && path?.mode==='ready' && !path.reference ? episodes(metrics.trail) : []
  // 中断时保留已观察到的时间线，不能推断当前仍在预警或已经恢复。
  const warnings=problem ? [] : history.filter(e=>!e.ended)
  return {record, evaluation, path, estimate, metrics, under, issue, problem, results, failed, due, next, history, warnings,
    stale:stale && missed(stale.status) ? stale.detail : '',
    review:failed || !!due,
    trailing: !path?.reference && !problem && !!under && under.observations>0,
  }
}
export type Health = ReturnType<typeof assess>
export const buildHealth = (loaded:Inputs,now:Date) =>
  [...MONITOR_RECORDS,stress].map(r=>assess(r,loaded,now)).sort((a,b)=>
    Number(b.failed)-Number(a.failed) || Number(b.review)-Number(a.review) ||
    Number(!!b.warnings.length)-Number(!!a.warnings.length) ||
    Number(!!b.metrics)-Number(!!a.metrics) || Number(!!a.path?.reference)-Number(!!b.path?.reference) || Number(b.problem)-Number(a.problem) ||
    (b.under?.days??0)-(a.under?.days??0))
