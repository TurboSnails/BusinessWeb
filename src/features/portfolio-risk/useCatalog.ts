import { useEffect, useState } from 'react'
import { loadDataJson } from '../../utils/dataJson'
import { extendCatalog } from './linked'
import { buildCatalog } from './catalog'
import type { Catalog } from './types'

type Load = { catalog?: Catalog; companies?:unknown; problem?: string }

export function useCatalog(enabled=true) {
  const [attempt,retry] = useState(0)
  const [result,setResult] = useState<Load>()
  useEffect(()=>{
    if (!enabled) return
    const controller = new AbortController()
    const options = {signal:controller.signal, fresh:attempt>0, timeoutMs:15000}
    Promise.all([
      loadDataJson('tech-etf-compare.json',options).catch(()=>null),
      loadDataJson('company-index.json',options).catch(()=>null),
      import('../../../data-raw/portfolio-risk/domestic.json'),
    ]).then(([funds,index,{default: domestic}])=>{
      if (controller.signal.aborted) return
      const usable = (body:unknown) => body && typeof body==='object' &&
        !['error','failed','unavailable'].includes(String(Reflect.get(body,'status'))) ? body : null
      const companies = usable(index)
      const catalog = extendCatalog(buildCatalog(usable(funds),companies),domestic)
      const missing = []
      if (!catalog.funds.size) missing.push('ETF 成分')
      if (!companies || !('items' in companies) || !Array.isArray(companies.items) || !companies.items.length) missing.push('公司与行业')
      setResult({catalog,companies,
        problem:missing.length?missing.join('、')+'资料暂不可用。仅显示可核对部分。':undefined})
    }).catch(()=>{if(!controller.signal.aborted)setResult({problem:'无法解析持仓资料。'})})
    return ()=>controller.abort()
  },[attempt,enabled])
  return { result, refresh:()=>{setResult(undefined);retry(n=>n+1)} }
}
