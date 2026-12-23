import us from '../../../data-raw/strategy-health/us.json'
import { isTradingDay, tradingDaysBetween } from '../../../scripts/lib/trading-calendar.mjs'
import { isCalendarDate } from '../../utils/datasetEnvelope'
import { obj, str, num, arr } from '../strategy-lab/monitor/shadowChecks'
import { monthAfter, monthEnd } from '../strategy-lab/monitor/freshness'
import type { LoadedMap } from '../strategy-lab/monitor/records'
import { empty, type Forward } from './forward'
import { allocations } from './allocations'

const start='2026-11-30'
const tiers:Record<string,number>={offense:1,'lean-offense':0.85,neutral:0.7,'lean-defense':0.5,defense:0.3}
type Mode='macro'|'late'|'vt3'|'refill'
const methods={
  macro:['宏观攻守 v2.2','持有 SPY'],
  late:['破位时股票仓位封顶 50%','宏观攻守 v2.2'],
  vt3:['VT3 波动缩放','同平均仓位的未缩放档位'],
  refill:['谷底回补加管理期货 R2','宏观攻守 v2.2'],
}
const value=(v:unknown)=>typeof v==='number' && Number.isFinite(v) && v>-1
const match=(a:number,b:number)=>Math.abs(a-b)<0.000005
const dateOk=(v:unknown,today:string):v is string=>typeof v==='string' && isCalendarDate(v) && v<=today
function frozen(loaded:LoadedMap,month:string,today:string) {
  const live=obj(obj(obj(loaded.macro?.data)?.backtest)?.live)
  const rows=arr(live?.rows).filter(r=>obj(r)?.d===month && obj(r)?.status==='official')
  const row=obj(rows[0])
  const tier=str(row?.final)
  if (live?.ruleVersion!=='v2.2' || rows.length!==1 || !row || row.ruleVersion!=='v2.2' || !tier ||
      !Object.hasOwn(tiers,tier) || row.equityShare!==tiers[tier] || !dateOk(row.recordedAt,today) || row.recordedAt<monthEnd(month)) return null
  return {tier,w:tiers[tier],at:row.recordedAt}
}
function pick(loaded:LoadedMap, key:'late'|'vt3', month:string,today:string) {
  const rows=arr(obj(loaded[key]?.data)?.rows).filter(r=>obj(r)?.month===month)
  const r=obj(rows[0])
  return rows.length===1 && r && dateOk(r.frozenAt,today) && r.frozenAt>=monthEnd(month) ? r : null
}
function cap(loaded:LoadedMap, month:string,today:string,w:number) {
  const row=pick(loaded,'late',month,today)
  const tier=str(row?.tier)
  if (!tier || tiers[tier]!==w) return null
  const below=obj(row?.trendCap)?.below
  return typeof below==='boolean' ? Math.min(w,below?0.5:1) : null
}

// 正式月线只读 L-086 冻结结算，破位封顶沿用同一套非现金与现金权重漂移口径。
export function monthlyUS(key:Exclude<Mode,'vt3'>,loaded:LoadedMap,today:string):Forward {
  const raw=loaded.refill?.data
  const base=allocations('refill',raw,today)
  if (key==='refill') return base
  const [basis,benchmark]=methods[key]
  const note='按 L-107 使用上月正式档位和 L-086 已结算的 SPY、BIL 复权收益。首月免费，之后按漂移后权重与目标权重绝对差之和扣 0.05%。月末为归属标签。'+
    (key==='late'?'只跟踪破位封顶，裂缝预警仍按事件核对。':'')
  const bad=(err:string)=>empty('invalid',basis,benchmark,err,note)
  if (base.mode!=='ready') return empty(base.mode,basis,benchmark,base.error??'等待月末结算',note)
  const points=[{date:start,nav:1,benchmark:1}]
  const fixed=[{date:start,nav:1,benchmark:1}]
  const rows=arr(obj(raw)?.months)
  const average=rows.reduce<number>((sum,row)=>sum+(num(obj(row)?.w)??0),0)/rows.length
  let drift:number|undefined
  for (const [i,row] of rows.entries()) {
    const r=obj(row), month=monthAfter('2026-11',i), f=frozen(loaded,month,today)
    const h=num(obj(r?.net)?.H), b=num(obj(r?.net)?.B), cash=num(obj(r?.sleeve)?.cash)
    if (!r || !f || r.from!==month || r.tierStatus!=='official' || r.tier!==f.tier || r.w!==f.w ||
        h===null || b===null || cash===null || ![h,b,cash].every(value) || h!==obj(r.sleeve)?.eq)
      return bad(month+' 的正式档位与结算未对齐')
    let ret=b
    if (key==='late') {
      const w=cap(loaded,month,today,f.w)
      if (w===null) return bad(month+' 缺少冻结的破位判断')
      const gross=w*h+(1-w)*cash
      ret=gross-(drift===undefined?0:0.001*Math.abs(w-drift))
      drift=w*(1+h)/(1+gross)
    }
    const last=points[i]
    fixed.push({date:base.points[i+1].date,nav:last.nav*(1+ret),benchmark:fixed[i].benchmark*(1+average*h+(1-average)*cash)})
    points.push({date:base.points[i+1].date,nav:last.nav*(1+ret),benchmark:last.benchmark*(1+(key==='late'?b:h))})
  }
  const choices=key==='macro' ? [{label:'宏观攻守 · 同平均仓位对照（事后重估）',benchmark:'恒定仓位 '+(average*100).toFixed(1)+'% SPY，其余 BIL，不扣成本',points:fixed}] : undefined
  return {basis,benchmark,note:note+(choices?' 同平均仓位取整个窗口的月均仓位，会随新增月份重估。':''),points,cadence:'monthly',mode:'ready',choices}
}

type PriceArchive={base:string;symbols:string[];rows:(string|number)[][];corrections?:{date:string;symbol:string;value:number;reason:string}[]}
/** 冻结行不改；后来查实的错（如来源漏记分红）记在 corrections，读取时替换 */
function correctedRows({rows,symbols,corrections=[]}:PriceArchive) {
  return rows.map(row=>row.map((v,i)=>i?corrections.find(c=>c.date===row[0]&&c.symbol===symbols[i-1])?.value??v:v))
}
export function dailyUS(key:Mode,loaded:LoadedMap,today:string,prices:PriceArchive=us):Forward {
  const [basis,benchmark]=methods[key]
  const note='SPY、BIL、DBMF、KMLM 取 Yahoo Finance 同批美元复权收盘，逐日收益只追加。按上月正式定档从次月首个交易日近似，冻结前已发生的涨跌只作回看。'+
    (key==='vt3'?'按 L-107 的月度近似，每日恒定权重，调仓扣 0.1% 乘仓位变化。基准按整个观察窗匹配平均仓位，会随样本更新，不代表当时可交易的基准。':
     '首个收益月的期初权重买入持有估算，月内不调仓。月结后以正式记录替换。')+
    (prices.corrections?.length?'来源漏记的分红已补回：'+[...new Set(prices.corrections.map(c=>c.date+' '+c.symbol))].join('、')+'。':'')
  const bad=(error:string)=>empty('invalid',basis,benchmark,error,note,'daily')
  const wait=(error:string)=>empty('waiting',basis,benchmark,error,note,'daily')
  if (prices.base!==start || prices.symbols.join()!=='SPY,BIL,DBMF,KMLM') return bad('日线品种或基点错误')
  const days:{date:string;spy:number;cash:number;mf1:number;mf2:number;w:number;target:number;mf:number}[]=[]
  let prev=start
  for (const [day,spy,cash,mf1,mf2] of correctedRows(prices)) {
    if (!dateOk(day,today) || day<=prev || !isTradingDay('us',day) || tradingDaysBetween('us',prev,day)!==1 ||
        typeof spy!=='number'||typeof cash!=='number'||typeof mf1!=='number'||typeof mf2!=='number'||
        ![spy,cash,mf1,mf2].every(value)) return bad('美元复权收益错期或缺失')
    const month=monthAfter(day.slice(0,7),-1)
    if (key!=='vt3' && month!=='2026-11') break
    const f=frozen(loaded,month,today)
    if (!f) return wait('等待 '+month+' 正式定档')
    let target=f.w, mf=0
    if (key==='vt3') {
      const scale=pick(loaded,key,month,today)
      const k=num(scale?.k)
      if (!scale) return wait('等待 '+month+' 冻结缩放系数')
      if (scale.tier!==f.tier || k===null || k<0 || k>1) return bad('缩放系数与月末档位不匹配')
      target=f.w*k
    } else if (key==='late') {
      const limited=cap(loaded,month,today,f.w)
      if (limited===null) return wait('等待月末破位读数')
      target=limited
    } else if (key==='refill') {
      const reading=obj(arr(obj(loaded.refill?.data)?.readings).find(r=>obj(r)?.m===month))
      const next=obj(reading?.next), wt=obj(next?.R2)
      const eq=num(wt?.eq), alts=num(wt?.mf), bil=num(wt?.cash)
      if (!reading) return wait('等待回补策略月末仓位')
      if (reading.tierStatus!=='official'||reading.tier!==f.tier||reading.ruleVersion!=='v2.2'||reading.w!==f.w||next?.t!==day.slice(0,7)||
          eq===null||alts===null||bil===null||Math.min(eq,alts,bil)<0||!match(eq+alts+bil,1)) return bad('回补策略仓位不完整')
      target=eq
      mf=alts
    }
    days.push({date:day,spy,cash,mf1,mf2,w:f.w,target,mf})
    prev=day
  }
  if (!days.length) return wait('尚无正式定档后的收盘')
  const c=days.reduce((s,d)=>s+d.target,0)/days.reduce((s,d)=>s+d.w,0)
  const points=[{date:start,nav:1,benchmark:1}]
  let equity=1,bil=1,a=1,b=1
  days.forEach((d,i)=>{
    equity*=1+d.spy
    bil*=1+d.cash
    a*=1+d.mf1
    b*=1+d.mf2
    let nav=d.target*equity+(1-d.target-d.mf)*bil+d.mf*(a+b)/2
    let benchmark=key==='macro'?equity:d.w*equity+(1-d.w)*bil
    if (key==='vt3') {
      const daily=(w:number,old:number)=>1+w*d.spy+(1-w)*d.cash-0.001*Math.abs(w-old)
      const previous=days[i-1]??d
      nav=points[i].nav*daily(d.target,previous.target)
      benchmark=points[i].benchmark*daily(d.w*c,previous.w*c)
    }
    points.push({date:d.date,nav,benchmark})
  })
  return {mode:'ready',cadence:'daily',basis,benchmark,note,points,reference:true}
}
