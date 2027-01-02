// 只在构建或开发服务器上执行。复用监测页对完整账本的判定，浏览器只收摘要。
import { SOURCES, type Loaded, type SourceKey } from '../strategy-lab/monitor/records'
import { readMonitorJson, readMonitorJsonl } from '../strategy-lab/monitorReading'
import { assess, buildHealth } from './health'
import { summarizeHealth } from './deskSummary'
import { buildStrategyFeed } from './pushFeed'

export async function buildHealthAssets(read:(path:string)=>Promise<string>, archive:unknown, now:Date) {
  const load=async (path:string, text=false):Promise<Loaded>=>{
    try {
      const raw=await read(path)
      return text ? readMonitorJsonl(raw) : readMonitorJson(JSON.parse(raw))
    } catch (e) {
      if (text && e instanceof Error && 'code' in e && e.code==='ENOENT') return {text:''}
      return {error:'来源读取失败'}
    }
  }
  const entries=await Promise.all((Object.keys(SOURCES) as SourceKey[]).map(async key=>{
    const source=SOURCES[key]
    return [key,await load(source.path,source.kind==='jsonl')] as const
  }))
  const stress=(await load('data/stress-signal.json')).data
  const inputs={...Object.fromEntries(entries),stress,etfArchive:archive}
  const rows=buildHealth(inputs,now)
  const feed=buildStrategyFeed(rows,now)
  // 构建和发信可能跨交易日。只允许现有事件到期，不能从将来的时钟产生事件。
  const expires: Record<string,string>={}
  const hour=3600000
  for (const {record} of rows) {
    if (!feed.events.some(e=>e.id===record.id)) continue
    for (let i=1;i<=24;i++) {
      const at=new Date((Math.floor(now.getTime()/hour)+i)*hour)
      if (assess(record,inputs,at).problem) {
        expires[record.id]=at.toISOString()
        break
      }
    }
  }
  return {summary:summarizeHealth(rows,now),alerts:{...feed,expires}}
}
