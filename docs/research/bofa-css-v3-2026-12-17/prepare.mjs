// 从九份本地原件产生压力方向与缺失掩码。只保留派生投票，不发布原始数据。
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { parseEvidence, evidenceUrls } from '../../../scripts/lib/stress-evidence.mjs'
import { columns, votes } from '../../../scripts/lib/stress-v3-inputs.mjs'
export { paired, columns, votes } from '../../../scripts/lib/stress-v3-inputs.mjs'

const here = fileURLToPath(new URL('.',import.meta.url))

function main(folder) {
  if (!folder) throw Error('请指定 --save-raw 留存的原件目录')
  const raw={},sources={}
  for (const [id,url] of Object.entries(evidenceUrls)) {
    const file='evidence-'+id+(url.includes('blackrock.com/')?'.xls':'.csv')
    const bytes=readFileSync(join(folder,file))
    const s=raw[id]=parseEvidence(id,bytes.toString('utf8'))
    sources[id]={file,url,start:s.d[0],end:s.d.at(-1),n:s.d.length,sha256:createHash('sha256').update(bytes).digest('hex')}
  }
  const axis=readFileSync(join(here,'../bofa-css-v2-2026-12-01/signals_v2.csv'),'utf8').trim().split(/\r?\n/).slice(1).map(s=>s.split(',')[0])
  const series=columns(raw)
  const cols=Object.values(series).map(s=>votes(s,axis))
  const lines=axis.map((d,i)=>d+','+cols.map(col=>col[i]).join('')).filter(s=>s>='2012-01-01')
  writeFileSync(join(here,'votes.csv'),['date,'+Object.keys(series).join('|'),...lines].join('\n')+'\n')
  writeFileSync(join(here,'sources.json'),JSON.stringify(sources,null,2)+'\n')
}
if (process.argv[1]===fileURLToPath(import.meta.url)) main(process.argv[2])
