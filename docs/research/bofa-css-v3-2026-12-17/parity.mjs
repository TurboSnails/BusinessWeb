// 用九份本地留档交叉检查线上滞后、时序与七票顺序，无网络和落盘写入。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { parseEvidence } from '../../../scripts/lib/stress-evidence.mjs'
import { laggedVotes } from '../../../scripts/lib/stress-forward-v3.mjs'

const folder = process.argv[2]
if (!folder) throw Error('请指定首次留存的原件目录')
const file = name=>readFileSync(new URL(name,import.meta.url),'utf8')
const sources = {}
for(const [id,meta] of Object.entries(JSON.parse(file('./sources.json')))) {
  const data=readFileSync(join(folder,meta.file))
  assert.equal(createHash('sha256').update(data).digest('hex'),meta.sha256,id)
  sources[id]=parseEvidence(id,data.toString('utf8'))
}
const csv=name=>file(name).trim().split(/\r?\n/).slice(1).map(line=>line.split(','))
const axis=csv('../bofa-css-v2-2026-12-01/signals_v2.csv').map(r=>r[0])
const expected=new Map(csv('./votes.csv'))
let checks=0
for (let i=axis.findIndex(d=>d>='2013'); i<axis.length; i++) {
  if (axis[i].slice(0,7)===axis[i+1]?.slice(0,7)) continue
  const result=laggedVotes(sources,axis.slice(0,i+1))
  assert.equal(result.extraDate,axis[i-2])
  assert.equal(result.extra,expected.get(axis[i-2]),axis[i])
  checks++
}
console.log(checks,'个月末的截止日与七票均吻合')
