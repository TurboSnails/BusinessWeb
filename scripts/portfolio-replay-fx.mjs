// curl -fsSL https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist.zip | unzip -p > /tmp/ecb.csv
// node scripts/portfolio-replay-fx.mjs /tmp/ecb.csv
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'
const windows = JSON.parse(fs.readFileSync(new URL('../src/features/portfolio-risk/windows.json',import.meta.url)))
const source = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist.zip'
export function fxArchive(csv, events=windows) {
  const [head,...lines]=csv.trim().split(/\r?\n/).map(line=>line.split(',').map(s=>s.trim()))
  const columns=['Date','CNY','USD','HKD'].map(k=>{
    if (!head.includes(k)||head.indexOf(k)!==head.lastIndexOf(k)) throw Error('缺失或重复的汇率列 '+k)
    return head.indexOf(k)
  })
  const rates=new Map()
  for (const row of lines) {
    const [day,c,u,h]=columns.map(i=>row[i])
    if (!/^\d{4}-\d\d-\d\d$/.test(day)||new Date(day).toISOString().slice(0,10)!==day) throw Error('非法日期')
    if (!events.some(w=>day<=w.end && Date.parse(day)>=Date.parse(w.start)-5*86400000)) continue
    if (rates.has(day)) throw Error('汇率日期重复')
    if (![c,u,h].every(s=>/^\d+(\.\d+)?$/.test(s) && Number(s)>0 && Number.isFinite(+s))) throw Error('汇率不可用 '+day)
    rates.set(day,{USD:+(c/u).toPrecision(12),HKD:+(c/h).toPrecision(12)})
  }
  const result={}
  for (const {id,start,end} of events) {
    const dates=[...rates.keys()].sort().filter(d=>d<=end && Date.parse(d)>=Date.parse(start)-5*86400000)
    if (!dates.length || dates[0]>start || Date.parse(end)-Date.parse(dates.at(-1))>5*86400000 ||
      dates.some((d,i)=>i && Date.parse(d)-Date.parse(dates[i-1])>6*86400000)) throw Error('汇率覆盖不足 '+id)
    result[id]=Object.fromEntries(['USD','HKD'].map(k=>[k,{dates,values:dates.map(d=>rates.get(d)[k])}]))
  }
  return {source,unit:'CNY per unit of currency, ECB EUR cross rates',windows:result}
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const recent=process.argv.includes('--recent')
  const day=offset=>new Date(Date.now()-offset*86400000).toISOString().slice(0,10)
  const result=fxArchive(fs.readFileSync(process.argv[2],'utf8'),
    recent?[{id:'recent',start:day(780),end:day(0)}]:windows)
  const file=new URL('../data-raw/portfolio-risk/'+(recent?'recent-fx':'fx')+'.json',import.meta.url)
  if (recent && fs.existsSync(file)) {
    const previous=JSON.parse(fs.readFileSync(file))
    if (previous.windows.recent.USD.dates.at(-1)>result.windows.recent.USD.dates.at(-1))
      throw Error('拒绝以较早的汇率覆盖现有数据')
  }
  fs.writeFileSync(file,JSON.stringify(result)+'\n')
}
