import { describe, expect, it } from 'vitest'
import { parseSnapshot } from './deskSnapshot'

const now=Date.parse('2026-12-18T08:00:00Z')
const counts={review:1,behind:0,recovery:1,data:1,paired:2,reference:0,waiting:0,restricted:0}
const focus={id:'a',name:'甲',date:'2026-12-17',reason:'recovery',days:2,value:-0.013}
const snapshot={version:1,generatedAt:new Date(now).toISOString(),total:2,fresh:1,failed:0,counts,focus:[focus]}

describe('仪表盘摘要边界',()=>{
  it('保留过期账本中已确认的结论，缺少当前净值时落后和回撤不写零',()=>{
    const old={...snapshot,fresh:0,failed:1,counts:{...counts,data:2,behind:null,recovery:null},
      focus:[{...focus,reason:'failed',days:null,value:null}]}
    expect(parseSnapshot(old,now)).toEqual(old)
    expect(parseSnapshot({...old,counts:{...old.counts,behind:0}},now)).toBeNull()
  })
  it.each([
    {version:2},{generatedAt:'2026-02-30T00:00:00.000Z'},{generatedAt:new Date(now+3600000).toISOString()},
    {alerts:2},{alerts:-1},{alerts:null},{alerts:0.2},{fresh:3},{failed:2},{total:NaN},{counts:null},{counts:{...counts,paired:0}},
    {counts:{...counts,recovery:1.5}},{focus:[null]},{focus:[focus,focus]},
    {focus:[{...focus,reason:'other'}]},{focus:[{...focus,date:'2026-12-19'}]},
    {focus:[{...focus,value:0}]},{focus:[{...focus,days:-5}]},
  ])('拒绝异常快照 %j',patch=>{
    expect(parseSnapshot(snapshot,now)).toEqual(snapshot)
    expect(parseSnapshot({...snapshot,...patch},now)).toBeNull()
  })
})
