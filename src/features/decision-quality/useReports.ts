import { useEffect, useMemo, useState } from 'react'
import { loadDataset } from '../../utils/dataJson'
import { candidateIdentity } from '../candidates/identity'
import type { PrefillItem, PrefillLibrary } from '../dcf/autofill'
import { buildFinancialHistory } from '../research-hub/financialHistory.ts'
import { parseEarningsTrack, type EarningsTrackFile } from '../research-hub/earningsTrack.ts'
import { annualFacts } from './annualFacts'
import { eventFacts } from './eventFacts'
import { checkTarget, writtenTargets, type Check } from './reportRules'
import type { Fact, ReportSource, Target } from './reportTypes'
import type { Row } from './model'
import type { Subject } from './types'
import { exampleFacts } from './example'

type Library = { index:Map<string,PrefillItem|null>; asOf:string }
export type Sources = { financial?:Library; earnings?:EarningsTrackFile }
export type Verification = {
  facts:Fact[]
  warnings:string[]
  results:{target:Target; check:Check; original:boolean}[]
}

export function indexFinancial(data:PrefillLibrary, asOf?:string|null):Library {
  if (data?.schemaVersion!==1 || !Array.isArray(data.items) || !asOf) throw Error('财务历史格式异常')
  const index = new Map<string,PrefillItem|null>()
  for (const item of data.items) {
    if (!item || !['cn','hk','us'].includes(item.m) || typeof item.c!=='string') continue
    const id = candidateIdentity({market:item.m,code:item.c})
    index.set(id,index.has(id)?null:item)
  }
  return {index,asOf}
}

// 每次只取两份站内公共数据。请求不带股票代码、个人判断、复查日或用户设定的阈值。
async function fetchSources(signal:AbortSignal,fresh:boolean):Promise<Sources> {
  const opts = {signal,fresh}
  const [financial,earnings] = await Promise.all([
    loadDataset<PrefillLibrary & {asOf?:string}>('dcf-prefill.json',null,opts)
      .then(({data,meta})=>indexFinancial(data,meta?.asOf ?? data?.asOf)).catch(()=>undefined),
    loadDataset<EarningsTrackFile>('earnings-track.json',{safeParse:parseEarningsTrack},opts)
      .then(({data})=>data).catch(()=>undefined),
  ])
  return {financial,earnings}
}

function reportsFor(sources:Sources,subject:Subject,today:string) {
  const parts:ReportSource[] = []
  const lib = sources.financial
  const item = lib?.index.get(candidateIdentity(subject))
  if (lib && item===null) parts.push({facts:[],warning:'同一证券存在多份财务记录，暂不判断。'})
  if (lib && item) {
    try {
      const view = buildFinancialHistory(item,{asOf:lib.asOf})
      parts.push(annualFacts(view,today))
    } catch { parts.push({facts:[],warning:'这家公司的财务历史格式异常。'}) }
  }
  if (sources.earnings) parts.push(eventFacts(sources.earnings,subject,today))
  return {facts:parts.flatMap(p=>p.facts), warnings:parts.flatMap(p=>p.warning?[p.warning]:[])}
}

export function verifyRows(rows:Row[],sources:Sources,today:string,demo=false) {
  const cache = new Map<string,ReturnType<typeof reportsFor>>()
  const map = new Map<string,Verification>()
  const byId = new Map<string,EarningsTrackFile>()
  for (const event of sources.earnings?.events ?? []) {
    const id = candidateIdentity(event)
    const file = byId.get(id) ?? {schemaVersion:1,asOf:sources.earnings!.asOf,events:[]}
    file.events.push(event)
    byId.set(id,file)
  }
  for (const row of rows) {
    const id = candidateIdentity(row.subject)
    let data = cache.get(id)
    if (!data) {
      data = demo ? {facts:exampleFacts(row.subject), warnings:[]} : reportsFor({financial:sources.financial,earnings:byId.get(id)},row.subject,today)
      cache.set(id,data)
    }
    const original = writtenTargets(row.subject)
    const results = [...original,...row.targets].map((target,i)=>({
      target,original:i<original.length,check:checkTarget(target,data.facts,today),
    }))
    map.set(row.key,{...data,results})
  }
  return map
}

export function useReports(rows:Row[],today:string,demo:boolean,enabled = true) {
  const [loaded,setLoaded] = useState<Sources>()
  const [nonce,setNonce] = useState(0)
  const active = !demo && rows.length>0
  useEffect(()=>{
    if (!active || !enabled) return
    const controller = new AbortController()
    setLoaded(undefined)
    fetchSources(controller.signal,true).then(data=>{
      if (!controller.signal.aborted) setLoaded(data)
    })
    return ()=>controller.abort()
  },[active,enabled,nonce,today])
  const reports = useMemo(()=>verifyRows(rows,loaded??{},today,demo),[rows,loaded,today,demo])
  return {reports, loading:active && !loaded, retry:()=>setNonce(x=>x+1),
    problem: active && loaded ? [!loaded.financial && '财务历史',!loaded.earnings && '财报披露'].filter(Boolean).join('、') : ''}
}
