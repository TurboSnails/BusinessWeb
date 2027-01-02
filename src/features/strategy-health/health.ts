import { episodes } from './episodes'
import { rotationEstimate } from './rotations'
import { additional } from './extraPaths'
import { empty, type Forward } from './forward'
import { ENVELOPE_MARKER_KEYS, isCalendarDate, isMarketTimestamp } from '../../utils/datasetEnvelope'
import { MONITOR_RECORDS, type Evaluation, type LoadedMap, type MonitorRecord, type SourceKey } from '../strategy-lab/monitor/records'
import { evaluateMonitorRecord } from '../strategy-lab/monitorReading'
import { isTradingDay, latestReadySession, marketDate } from '../../../scripts/lib/trading-calendar.mjs'
import { FRESHNESS, monthEnd, readingStatus, todayOf } from '../strategy-lab/monitor/freshness'
import { obj, str } from '../strategy-lab/monitor/shadowChecks'
import { measure, type Metrics } from './metrics'
import { readPath } from './paths'
import { v3Path } from './v3Path'

const paired = new Set<SourceKey>(['cbond','cbondBsdl','lvTiming','erpRsrs','limitdown'])
// 五种日频对照均在 A 股收盘后结算。巡检的 18:00 是到货期限，不是收盘时间。
const closedThrough = (at:Date) => latestReadySession('cn',at,'15:00')

function pairedBookIssue(raw:unknown, through:string, now:Date):string {
  const data=obj(raw)
  if (!data) return '前推账本读取失败'
  const {asOf, generatedAt}=data
  if (data.status!=='complete' || !isCalendarDate(asOf) || !isTradingDay('cn',asOf) || asOf>through)
    return '前推账本未完整更新或日期不是已收盘的交易日'
  // 旧账本可无时间戳。已有外壳的账本不能靠删除时间戳跳过检查。
  if (!('generatedAt' in data) && !ENVELOPE_MARKER_KEYS.every(k=>k==='generatedAt' || k in data)) return ''
  if (!isMarketTimestamp(generatedAt))
    return '前推账本缺少有效的生成时间'
  const written=new Date(generatedAt)
  if (written>now || asOf>closedThrough(written))
    return '前推账本生成时间早于最新日线收盘或晚于当前时间'
  return ''
}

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

export { findings } from './decisions'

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
  const key=record.sources[0]
  const today=key==='threeMarket' ? marketDate('cn',now) : todayOf(now)
  const isV3=record===stress
  const raw=isV3 ? loaded.stress : loaded[key]?.data
  const isPaired=paired.has(key)
  const through=isPaired ? closedThrough(now) : today
  let issue=''
  let evaluation:Evaluation=broken
  let path:Forward|undefined
  let metrics:Metrics|null=null
  try {
    if (isPaired) issue=loaded[key]?.error ? '前推账本读取失败' : pairedBookIssue(raw,through,now)
    if (!issue) {
      evaluation=isV3 ? stressStatus(raw,now) : evaluateMonitorRecord(record,loaded,now)
      issue=evaluation.decisions?.issue ?? ''
    }
    if (issue && isPaired) path=empty('invalid',record.name,'',issue,'','daily')
    else if (isV3 || isPaired) {
      const p=isV3 ? v3Path(raw,today) : readPath(key,raw,through)
      path={...p,basis:record.name,cadence:'daily',mode:p.waiting?'waiting':p.error?'invalid':'ready'}
      if (!raw) issue='前推账本读取失败'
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
  const decisions = !issue && (!isPaired || metrics) ? evaluation.decisions : undefined
  const results=decisions?.results ?? []
  const failed=results.some(r=>r.failed)
  const reviews=(decisions?.remaining ?? record.reviews).filter(r=>!r.done)
  const due=reviews.find(r=>endOf(r.date)<=today)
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
