import type { RiskSummary } from './summary'
import type { Mode } from './sources'

export type Limits = { company: number | null; sector: number | null }
export const emptyLimits: Limits = { company: null, sector: null }
export const sampleLimits: Limits = { company: 15, sector: 40 }
export const isDemo = (mode:Mode) => mode==='example' || mode==='cross'
const key = (mode:Mode) => 'portfolio-limits-v1:'+mode
export function validPercent(s:string) {
  return /^\d{1,3}(\.\d{1,2})?$/.test(s) && Number(s)<=100
}
export function readLimits(mode:Mode):Limits {
  if (isDemo(mode)) return sampleLimits
  try {
    const data = JSON.parse(localStorage.getItem(key(mode))??'null')
    const cap = (v:unknown) => typeof v==='number' && v>0 && validPercent(String(v)) ? v : null
    return {company:cap(data?.company),sector:cap(data?.sector)}
  } catch { return emptyLimits }
}
export function saveLimits(mode:Mode,limits:Limits) {
  if (!isDemo(mode)) localStorage.setItem(key(mode),JSON.stringify(limits))
}
export function assess(data:RiskSummary,limits:Limits) {
  function line(kind:'公司'|'行业',name:string,weight:number,cap:number|null,missing:number) {
    const gap = cap===null ? null : weight-cap/100
    const status = gap===null ? '未设置' : gap>1e-10 ? '超限' : gap>=-1e-10 ? '到上限' :
      gap+missing>1e-10 ? '待核对' : '上限内'
    return {kind,name,weight,cap,gap,status}
  }
  const companies = data.companies.map(c=>({
    ...line('公司',c.name===c.symbol?c.name:c.name+' · '+c.symbol,c.weight,limits.company,data.unknown),
    details:c.sources.map(s=>s.symbol).join('、'), direct:c.direct, indirect:c.indirect,
  }))
  const sectors = data.sectors.map(s=>({
    ...line('行业',s.name,s.weight,limits.sector,data.unknown+data.unclassified),
    details:s.companies.length+' 家公司', direct:null, indirect:null,
  }))
  const rows=[...companies,...sectors]
  const over=rows.filter(r=>r.status==='超限').sort((a,b)=>(b.gap??0)-(a.gap??0))
  const at=rows.filter(r=>r.status==='到上限')
  const uncertain=rows.filter(r=>r.status==='待核对')
  const missing = data.unknown>1e-10 || (limits.sector!==null && data.unclassified>1e-10)
  const configured = limits.company!==null || limits.sector!==null
  const state = !configured ? '未设置上限' : over.length ? over.length+' 项超限' :
    at.length ? at.length+' 项到上限' : missing ? '覆盖不全，待核对' : '已设指标在上限内'
  return {rows,over,at,uncertain,missing,configured,state}
}
export const riskUrl = (mode:Mode,view:'check'|'simulate'|'exposure') =>
  '/invest/portfolio-risk?view='+view+(mode==='ledger'?'':'&source='+mode)
