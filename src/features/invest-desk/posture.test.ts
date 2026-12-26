import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { makeDailyFixture } from '../macro-posture/composite/daily.fixture'
import { parsePosture } from './posture'
import { postureSnapshot } from './postureSnapshot'

const day = '2026-03-13'
const now = new Date(day+'T23:00:00Z')
const sample = {...makeDailyFixture({start:'2026-02-02',end:day}), calendar:'us', status:'complete', asOf:day, expectedLagDays:5}

it('区分上下两档、月末正式档与缺档，存档不含日线和原因表',()=>{
  const rows = [['2026-02-27',80,0,2,1,0],[day,90,1,3,0,0]]
  const raw = {...sample,start:'2026-02-27',rows,status:'partial'}
  const data = parsePosture(raw,day,now)!
  expect(postureSnapshot.parse(data.summary)).toEqual({date:day,final:'lean-defense',regime:'lean-offense',
    official:false,stale:false,partial:true,lastOfficial:{date:'2026-02-27',final:'neutral'}})
  expect(parsePosture({...raw,rows:[rows[0],[day,90,-1,-1,1,0]]},day,now)?.summary)
    .toMatchObject({official:true,regime:null,final:null})
  expect(parsePosture(raw,'2026-05-15',new Date('2026-05-15'))?.summary.stale).toBe(true)
})

it('错期、无效价、非法档位与损坏的中间行不进入图表',()=>{
  expect(parsePosture(sample,'2026-03-12',now)).toBeNull()
  for (const patch of [{asOf:'2026-03-12'},{end:'2026-03-12'},{status:'failed'},{changes:[null]},
    ...[null,sample.rows[0],['2026-02-12',0,2,0,0,0],['2026-02-12',90,5,0,0,0]].map(row=>({rows:[sample.rows[0],row,sample.rows.at(-1)]}))]) {
    expect(parsePosture({...sample,...patch},day,now)).toBeNull()
  }
})

it('正式日线的最新日期与最近正式档按原文件读取',()=>{
  const raw=JSON.parse(readFileSync('public/data/macro-posture-daily.json','utf8'))
  const data=parsePosture(raw,raw.asOf,new Date(raw.asOf))!
  expect(data.summary.date).toBe(raw.end)
  expect(data.summary.lastOfficial?.date).toBe(data.file.rows.filter(row=>row[4]).at(-1)?.[0])
})
