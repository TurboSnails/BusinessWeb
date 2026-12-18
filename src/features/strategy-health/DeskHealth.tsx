import { useEffect, useState } from 'react'
import { loadDataJson } from '../../utils/dataJson'
import { useHealthRefresh } from './useHealthRefresh'
import { DeskHealthCard } from './DeskHealthCard'
import { parseSnapshot } from './deskSnapshot'
import type { HealthSnapshot } from './deskTypes'

const MAX_AGE=24*60*60*1000
export function DeskHealth({refresh}:{refresh:number}) {
  const tick=useHealthRefresh()
  const [attempt,retry]=useState(0)
  const [snapshot,setSnapshot]=useState<HealthSnapshot>()
  const [failed,setFailed]=useState(false)
  const [stale,setStale]=useState(false)
  useEffect(()=>{
    const ctrl=new AbortController()
    async function read() {
      try {
        const raw=await loadDataJson('strategy-health-summary.json',{
          signal:ctrl.signal, fresh:true, timeoutMs:12000,
        })
        if (ctrl.signal.aborted) return
        const next=parseSnapshot(raw)
        if (!next) throw Error('策略摘要异常')
        setStale(Date.now()>=Date.parse(next.generatedAt)+MAX_AGE)
        setSnapshot(next)
        setFailed(false)
      } catch {
        if (!ctrl.signal.aborted) setFailed(true)
      }
    }
    void read()
    return ()=>ctrl.abort()
  },[refresh,attempt,tick])
  useEffect(()=>{
    if (!snapshot || stale) return
    const expires=Date.parse(snapshot.generatedAt)+MAX_AGE
    const expire=()=>{ if (Date.now()>=expires) setStale(true) }
    const timer=window.setTimeout(expire,Math.max(0,expires-Date.now()))
    window.addEventListener('focus',expire)
    return ()=>{ window.clearTimeout(timer); window.removeEventListener('focus',expire) }
  },[snapshot,stale])
  return <DeskHealthCard snapshot={snapshot} stale={stale} failed={failed} retry={()=>retry(n=>n+1)}/>
}
