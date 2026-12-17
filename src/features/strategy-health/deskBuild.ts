// 只在构建或开发服务器上执行。复用监测页对完整账本的判定，浏览器只收摘要。
import { SOURCES, type Loaded, type SourceKey } from '../strategy-lab/monitor/records'
import { buildHealth } from './health'
import { summarizeHealth } from './deskSummary'

export async function buildDeskHealth(read:(path:string)=>Promise<string>, archive:unknown, now:Date) {
  const load=async (path:string, text=false):Promise<Loaded>=>{
    try {
      const raw=await read(path)
      return text ? {text:raw.trimStart().startsWith('<') ? '' : raw} : {data:JSON.parse(raw)}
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
  const rows=buildHealth({...Object.fromEntries(entries),stress,etfArchive:archive},now)
  return summarizeHealth(rows,now)
}
