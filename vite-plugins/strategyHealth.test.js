// @vitest-environment node
import { readFile } from 'node:fs/promises'
import { it, expect } from 'vitest'
import { generateHealthAssets } from './strategyHealth.mjs'
import { parseStrategyFeed } from '../server/strategy-digest'
import { etfArchive } from './forwardEtfs.mjs'
import * as builder from '../src/features/strategy-health/deskBuild'
import { parseSnapshot } from '../src/features/strategy-health/deskSnapshot'
import { buildHealth } from '../src/features/strategy-health/health'
import { MONITOR_RECORDS, SOURCES } from '../src/features/strategy-lab/monitor/records'

it('发布的轻量摘要与监测页逐项核对，包含压力信号 V3',async()=>{
  const now=new Date()
  const assets=await generateHealthAssets(builder,now)
  const json=assets['data/strategy-health-summary.json']
  const feed=parseStrategyFeed(JSON.parse(assets['data/strategy-health-alerts.json']),now)
  const snapshot=parseSnapshot(JSON.parse(json),now.getTime())
  expect(snapshot).toBeTruthy()
  expect(Buffer.byteLength(json)).toBeLessThan(4096)
  const read=path=>readFile('public/'+path,'utf8')
  const keys=new Set(MONITOR_RECORDS.flatMap(r=>r.sources))
  const entries=await Promise.all([...keys].map(async key=>{
    const {kind,path}=SOURCES[key]
    const text=await read(path)
    return [key,kind==='jsonl'?{text}:{data:JSON.parse(text)}]
  }))
  const rows=buildHealth({...Object.fromEntries(entries),stress:JSON.parse(await read('data/stress-signal.json')),etfArchive:JSON.parse(etfArchive())},now)
  const current=rows.filter(r=>r.metrics && !r.path?.reference && !r.problem)
  expect(feed.total).toBe(rows.length)
  expect(feed.unavailable).toBe(rows.filter(r=>r.problem).length)
  expect(feed.events.filter(e=>e.kind!=='failed' && !e.ended).map(e=>[e.id,e.kind,e.triggered]))
    .toEqual(current.flatMap(r=>r.warnings.map(e=>[r.record.id,e.kind,e.triggered])))
  expect(snapshot.total).toBe(MONITOR_RECORDS.length+1)
  expect(snapshot.fresh).toBe(current.length)
  expect(snapshot.alerts).toBe(current.length?current.filter(r=>r.history.some(e=>!e.ended)).length:null)
  expect(snapshot.failed).toBe(rows.filter(r=>r.failed).length)
  expect(snapshot.counts).toEqual({
    paired:rows.filter(r=>r.metrics && !r.path?.reference).length,
    reference:rows.filter(r=>r.metrics && r.path?.reference).length,
    waiting:rows.filter(r=>!r.problem && r.path?.mode==='waiting').length,
    restricted:rows.filter(r=>!r.problem && r.path?.mode==='restricted').length,
    review:rows.filter(r=>r.review).length, data:rows.filter(r=>r.problem).length,
    behind:current.length?current.filter(r=>r.trailing).length:null,
    recovery:current.length?current.filter(r=>r.metrics.drawdown.days>0).length:null,
  })
  for(const entry of snapshot.focus) expect(rows.some(r=>r.record.id===entry.id && r.record.name===entry.name)).toBe(true)
})

it('来源读取失败只标数据待核',async()=>{
  const {summary:s,alerts}=await builder.buildHealthAssets(async()=>{throw Error('offline')},null,new Date())
  expect(alerts.events).toEqual([])
  expect(s.counts.data).toBeGreaterThan(0)
  expect(s.counts.recovery).toBeNull()
  expect(s.failed).toBe(0)
})

it('摘要与监控共用逐行校验，最新一行损坏时不把上一次信号算作正常',async()=>{
  const now=new Date('2026-12-04T12:00Z')
  const line=JSON.stringify({date:'2026-12-03',marketDate:'2026-12-02',close:100,ma200:90,k1Signal:'btc',k1OnTime:true})
  const snapshot=async text=>(await builder.buildHealthAssets(async path=>{
    if(path===SOURCES.crypto.path) return text
    throw Error('offline')
  },null,now)).summary
  const clean=await snapshot(line)
  const damaged=await snapshot(line+'\n{')
  expect(damaged.counts.data).toBe(clean.counts.data+1)
  expect(damaged.counts.restricted).toBe(clean.counts.restricted-1)
})
