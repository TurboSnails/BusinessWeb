import { addTwoMonths } from '../../../scripts/lib/gsr-silver-forward.mjs'
import { isTradingDay, tradingDaysBetween } from '../../../scripts/lib/trading-calendar.mjs'
import { isCalendarDate } from '../../utils/datasetEnvelope'
import { arr, obj, str, num } from '../strategy-lab/monitor/shadowChecks'
import { empty, type Forward } from './forward'

export function etfPath(source:unknown, archive:unknown, today:string):Forward {
  const basis='76 只 ETF 期初等额分配，逐只择时'
  const benchmark='相同 76 只期初等额持有'
  const note='使用 L-062 逐日存档中的原版现金策略，成交单边成本 0.1%。各自从 1 起算，组合为各条净值的简单平均，期内不在基金间再平衡。只作执行对照，正式检验另按比例复权和逐只达标比例计算。'
  const bad=(reason:string)=>empty('invalid',basis,benchmark,reason,note,'daily')
  const data=obj(source), latest=obj(data?.latest)
  const list=arr(latest?.items)
  const rows=arr(obj(archive)?.rows)
  if (obj(archive)?.version!==1 || data?.status!=='complete' || latest?.complete!==true || !rows.length ||
      list.length!==76 || data.asOf!==latest.asOf) return bad('缺少完整的 ETF 名单或逐日存档')
  let previous='2026-11-30'
  const initial=()=>({date:previous,nav:1,benchmark:1})
  const points=[initial()]
  const legs=new Map<string,{label:string;points:typeof points}>()
  for (const entry of list) {
    const item=obj(entry), code=str(item?.code)
    if (!code || !/^\d{6}$/.test(code) || legs.has(code)) return bad('ETF 代码缺失或重复')
    legs.set(code,{label:code+' '+(str(item?.name)??''),points:[initial()]})
  }
  for (const row of rows) {
    if (!Array.isArray(row)) return bad('逐日记录格式错误')
    const [date,from,items]=row
    if (from!==previous || typeof date!=='string' || !isCalendarDate(date) || date>today || date<=previous ||
      !isTradingDay('cn',date) || tradingDaysBetween('cn',previous,date)!==1 || !Array.isArray(items) || items.length!==legs.size)
      return bad('ETF 逐日记录日期不连续或覆盖不完整')
    let nav=0, benchmark=0
    for (const item of items) {
      if (!Array.isArray(item)) return bad('逐日倍数格式错误')
      const [code,prev,r0,hold]=item
      const leg=legs.get(code)
      const last=leg?.points.at(-1)
      if (!leg || !last || last.date!==previous || prev!==previous || !(num(r0)!>0) || !(num(hold)!>0))
        return bad(date+' 有缺失、重复或跨期的 ETF 记录')
      const point={date,nav:last.nav*r0,benchmark:last.benchmark*hold}
      leg.points.push(point)
      nav+=point.nav
      benchmark+=point.benchmark
    }
    points.push({date,nav:nav/legs.size,benchmark:benchmark/legs.size})
    previous=date
  }
  if (previous!==latest.asOf) return bad('逐日存档与名单日期不一致')
  return {mode:'ready',cadence:'daily',basis,benchmark,note,points,choices:[...legs.values()].map(l=>({...l,benchmark:"持有 "+l.label})),reference:true}
}

export function silverPath(source:unknown,today:string):Forward {
  const data=obj(source)
  const basis='金银比与 VIX 双高后持有 SLV 两个月'
  const benchmark='同期持有 SPY'
  const note='仅串联已结算的持有窗口，双边各扣 0.1%。横轴按交易先后排列，空档不计收益，回撤仅在结算点观测。正式判定按逐笔超额，不按复利差。'
  const bad=(reason:string)=>empty('invalid',basis,benchmark,reason,note,'event')
  const asOf=str(data?.asOf)
  if (!data || data.ledger!=='L-069'||data.since!=='2026-12-01'||data.status!=='complete'||!asOf||!isCalendarDate(asOf)||
      asOf>today||!Array.isArray(data.trades)) return bad('白银交易记录身份或截止日不符')
  const points:Forward['points']=[]
  let nav=1,hold=1,open=false
  for (const entry of data.trades) {
    const trade=obj(entry), signal=str(trade?.signal)
    if (!signal || !isCalendarDate(signal) || signal<'2026-12-01' || signal>asOf || open || signal<(points.at(-1)?.date??'')) return bad('白银信号错期或持有窗口重叠')
    if (trade?.status==='pending' || trade?.status==='open') {open=true;continue}
    const buy=str(trade?.buy),sell=str(trade?.sell),expiry=str(trade?.expiry)
    const slv=num(trade?.slvReturn),spy=num(trade?.spyReturn)
    if (trade?.status!=='closed'||!buy||!sell||!expiry||!isCalendarDate(buy)||!isCalendarDate(sell)||!isCalendarDate(expiry)||
        buy<=signal||!isTradingDay('us',signal)||!isTradingDay('us',buy)||tradingDaysBetween('us',signal,buy)!==1||
        expiry!==addTwoMonths(buy)||sell<expiry||sell>asOf||!isTradingDay('us',sell)||
        (sell!==expiry && (isTradingDay('us',expiry)||tradingDaysBetween('us',expiry,sell)!==1))||slv==null||spy==null||slv<=-1||spy<=-1) return bad('结算日期或双边收益缺失')
    if (!points.length) points.push({date:buy,nav,benchmark:hold})
    nav*=1+slv
    hold*=1+spy
    points.push({date:sell,nav,benchmark:hold})
  }
  if (!points.length) return empty('waiting',basis,benchmark,open?'首笔交易尚未结算':'等待双高触发及第一笔交易结算',note,'event')
  return {mode:'ready',cadence:'event',basis,benchmark,note,points,reference:true}
}
