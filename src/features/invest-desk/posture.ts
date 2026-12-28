import { useEffect, useState } from 'react'
import { loadDataJson } from '../../utils/dataJson'
import { loadDataSlice } from '../../utils/dataSlice'
import { datasetFreshness, isCalendarDate } from '../../utils/datasetEnvelope'
import { isDailyFile } from '../macro-posture/composite/daily'
import { tierFromCode } from '../macro-posture/composite/timeline/dailyMath'
import type { DailyFile } from '../macro-posture/composite/types'

import type { PostureSnapshot } from './postureSnapshot'
export type { PostureSnapshot } from './postureSnapshot'

export type PostureData = { summary: PostureSnapshot; file: DailyFile }

const flag = (n: unknown) => n === 0 || n === 1
const code = (n: number) => Number.isInteger(n) && n >= -1 && n <= 4

// 档位、标普收盘和月末标记取自同一条日线。缺档为 -1，不能按防守或中性处理。
export function parsePosture(raw: unknown, day: string, now = new Date()): PostureData | null {
  if (!isDailyFile(raw) || raw.end > day || raw.start !== raw.rows[0][0] || raw.end !== raw.rows.at(-1)?.[0] ||
      !('asOf' in raw) || raw.asOf !== raw.end || !('calendar' in raw) || raw.calendar !== 'us' ||
      !('status' in raw) || (raw.status !== 'complete' && raw.status !== 'partial') ||
      !('expectedLagDays' in raw) || typeof raw.expectedLagDays !== 'number' ||
      !Number.isInteger(raw.expectedLagDays) || raw.expectedLagDays < 0) return null
  let lastOfficial: PostureSnapshot['lastOfficial'] = null
  let previous = ''
  for (const row of raw.rows) {
    if (!Array.isArray(row) || row.length !== 6) return null
    const [d, close, regime, final, official, rec] = row
    if (!isCalendarDate(d) || d <= previous || !Number.isFinite(close) || close <= 0 ||
        !code(regime) || !code(final) || !flag(official) || !flag(rec)) return null
    if (official) lastOfficial = { date: d, final: tierFromCode(final) }
    previous = d
  }
  if (!Array.isArray(raw.disclosures) || !raw.disclosures.every(s=>typeof s==='string') ||
      !raw.changes.every(c=>c && isCalendarDate(c.d) && c.d <= raw.end && code(c.from) && code(c.to) &&
        (c.layer==='regime' || c.layer==='final') && typeof c.reason==='string')) return null
  const [, , regime, final, official] = raw.rows[raw.rows.length - 1]
  const {stale} = datasetFreshness({asOf:raw.end, calendar:'us', expectedLagDays:raw.expectedLagDays},now)
  return {file:raw, summary:{date:raw.end, final:tierFromCode(final), regime:tierFromCode(regime),
    official:!!official, lastOfficial, stale, partial:raw.status==='partial'}}
}

// 与六维数据独立加载。刷新和切换市场时不让旧请求覆盖新读数。
// recent：只要最新档位和近几个月的行（首页）。投资页和每日决策由 App.tsx 提前读完整文件，用不上切片。
export function useDeskPosture(enabled: boolean, day: string, refresh: number, recent = false) {
  const [data,setData] = useState<PostureData | null>()
  const [attempt,retry] = useState(0)
  useEffect(()=>{
    if (!enabled) return
    const request = new AbortController()
    setData(undefined)
    const options = {signal:request.signal, fresh:refresh>0 || attempt>0, timeoutMs:20_000}
    ;(recent ? loadDataSlice('macro-posture-recent.json', 'macro-posture-daily.json', body => Array.isArray(body.rows), options) : loadDataJson('macro-posture-daily.json', options))
      .then(raw=>{ if (!request.signal.aborted) setData(parsePosture(raw,day)) })
      .catch(()=>{ if (!request.signal.aborted) setData(null) })
    return ()=>request.abort()
  },[enabled,day,refresh,attempt,recent])
  return {data,retry:()=>retry(n=>n+1)}
}
