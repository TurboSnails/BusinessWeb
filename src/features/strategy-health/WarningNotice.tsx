import { useState } from 'react'
import type { Episode } from './alertTypes'
import { LIMITS } from './alertTypes'

// 每个策略每类最多保留一个已读标记，复发后触发日变化，自动回到未读。
export function WarningNotice({id,event}:{id:string;event:Episode}) {
  const key='businessweb:strategy-alert:v1:'+id+':'+event.kind
  const [read,setRead]=useState(()=>{
    try { return localStorage.getItem(key)===event.triggered } catch { return false }
  })
  const [error,setError]=useState(false)
  const toggle=()=>{
    try {
      if (read) localStorage.removeItem(key)
      else localStorage.setItem(key,event.triggered)
      setRead(!read)
      setError(false)
    } catch { setError(true) }
  }
  const behind=event.kind==='behind'
  const byTime=-event.triggerValue+1e-12<LIMITS[event.kind]
  const label=behind?'比对照少赚':'跌得多'
  const value=(n:number)=>(Math.abs(n)<0.00005?'不足 0.01':(Math.abs(n)*100).toFixed(2))+(behind?' 个百分点':'%')
  return <div className="shr-notice">
    <div><strong>{label}</strong> · {event.triggered} 开始提醒{byTime?'（连续 '+LIMITS.days+' 天没恢复）':''}
      <p>{behind?'比对照少 ':'从最高点跌 '}{value(event.triggerValue)}，最近{behind?'少 ':'跌 '}{value(event.current)}。{behind?'追上对照后不再提醒。':'涨回最高点后不再提醒。'}</p>
      {error && <small role="status">无法保存已读状态，请检查浏览器存储权限。</small>}
    </div>
    <button type="button" aria-pressed={read} aria-label={label+'，'+(read?'撤销已读':'标为已读')} onClick={toggle}>{read?'已读 · 撤销':'标为已读'}</button>
  </div>
}
