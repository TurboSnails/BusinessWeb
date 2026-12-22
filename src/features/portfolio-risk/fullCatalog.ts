import { buildCatalog, SUM_SLACK } from './catalog'
import { extendCatalog } from './linked'
import type { Catalog } from './types'

const object=(v:unknown):v is Record<string,unknown> => !!v && typeof v==='object' && !Array.isArray(v)

/** 以整份基金报告替换摘要。缺少合格报告时继续使用原摘要，逐只展示日期与覆盖。 */
export function fullCatalog(base:Catalog, raw:unknown, companies:unknown, day:string):Catalog {
  if (!object(raw) || !object(raw.usd) || !object(raw.domestic) || !Array.isArray(raw.domestic.funds))
    throw Error('基金明细格式无效')
  const holdings:Record<string,unknown>={}
  const meta = new Map<string,{source:string;reportedCount:number;unparsedCount:number}>()
  for (const [symbol,f] of Object.entries(raw.usd)) {
    // IXN 包含多个当地交易所的代码，发行人缓存没有逐行市场，不能当作全美股。
    if (!/^[A-Z]{1,6}$/.test(symbol) || symbol==='IXN' || !object(f) || typeof f.asOf!=='string' || f.asOf>day ||
        typeof f.sourceUrl!=='string' || !/^https:\/\//.test(f.sourceUrl) || !Array.isArray(f.rows) || !f.rows.length) continue
    const rows=f.rows
    if (rows.some(r=>!Array.isArray(r)||typeof r[0]!=='string'||typeof r[1]!=='number'||
      !Number.isFinite(r[1])||r[1]<=0||r[1]>1||typeof r[2]!=='string') ||
      rows.reduce((sum,r)=>sum+r[1],0)>1+SUM_SLACK) continue
    // 仅在名称同时写明股份类别时处理发行人表中的空格分隔符。
    const all=rows.map(r=>{
      const match=/^([A-Z]{1,5}) ([A-Z])$/.exec(r[0])
      if (match && r[2].toUpperCase().endsWith('CLASS '+match[2])) return [match[1]+'-'+match[2],r[1],r[2]]
      return r
    }).filter(r=>/^[A-Z]{1,6}([.-][A-Z])?$/.test(r[0]))
    holdings[symbol]={asOf:f.asOf,all}
    meta.set(symbol,{source:f.sourceUrl,reportedCount:rows.length,unparsedCount:rows.length-all.length})
  }
  const us=buildCatalog({holdings},companies)
  const funds=new Map(base.funds)
  for (const [symbol,f] of us.funds) {
    const info=meta.get(symbol)!
    funds.set(symbol,{...f,...info,full:!info.unparsedCount})
  }
  const security:Catalog['security']=(s,c)=>base.security(s,c)??us.security(s,c)
  const domestic=new Map(base.domestic)
  const cn=extendCatalog({...base,funds,security},{funds:raw.domestic.funds.filter(
    f=>object(f) && typeof f.asOf==='string' && f.asOf<=day)},true)
  for (const [symbol,f] of cn.domestic??[]) domestic.set(symbol,f)
  // 明细合格就用明细；只有摘要与明细都不可用的基金才继续标为数据异常
  const rejected=new Map([...cn.rejected??[]].filter(([key])=>{
    const symbol=key.slice(4)
    return !(key.startsWith('USD:') ? funds : domestic).has(symbol)
  }))
  return {...cn,domestic,rejected}
}
