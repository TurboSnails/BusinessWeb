import { isCalendarDate } from '../../utils/datasetEnvelope'
import type { HealthFocus, HealthSnapshot } from './deskTypes'

const integer = (v:unknown):v is number => typeof v==='number' && Number.isSafeInteger(v) && v>=0
const label = (v:unknown) => typeof v==='string' && v.trim().length>0

function validFocus(f:HealthFocus, day:string) {
  if (!f || !label(f.id) || !label(f.name)) return false
  if (f.date!==null && (typeof f.date!=='string' || !isCalendarDate(f.date) || f.date>day)) return false
  if (f.reason==='behind' || f.reason==='recovery') {
    return f.date!==null && integer(f.days) && f.days>0 && typeof f.value==='number' && Number.isFinite(f.value) && f.value<0
  }
  return ['failed','due','data'].includes(f.reason) && f.value===null && f.days===null
}

// 旧版部署或损坏的静态文件不能被读成「没有异常」。
export function parseSnapshot(raw:unknown, now=Date.now()):HealthSnapshot | null {
  if (!raw || typeof raw!=='object') return null
  const s=raw as HealthSnapshot
  if (s.version!==1 || typeof s.generatedAt!=='string') return null
  const t=Date.parse(s.generatedAt)
  if (!Number.isFinite(t) || t>now+300000 || new Date(t).toISOString()!==s.generatedAt) return null
  const c=s.counts
  if (!c || !integer(s.total) || !s.total || !integer(s.fresh) || !integer(s.failed)) return null
  if (!integer(c.paired) || !integer(c.reference) || !integer(c.waiting) || !integer(c.restricted)
      || !integer(c.review) || !integer(c.data) || c.review>s.total || c.data>s.total) return null
  const classified=c.paired+c.reference+c.waiting+c.restricted
  // 正式判定可能来自已过期的账本，不能用当前可比条数限制它。
  if (classified>s.total || classified+c.data<s.total || s.fresh>c.paired || s.failed>c.review) return null
  if (s.alerts!==undefined && (s.fresh ? !integer(s.alerts) || s.alerts>s.fresh ||
      s.alerts>(c.behind??0)+(c.recovery??0) : s.alerts!==null)) return null
  for (const v of [c.behind,c.recovery]) {
    if (s.fresh ? !integer(v) || v>s.fresh : v!==null) return null
  }
  if (!Array.isArray(s.focus) || s.focus.length>Math.min(3,s.total)
      || !s.focus.every(f=>validFocus(f,s.generatedAt.slice(0,10)))
      || new Set(s.focus.map(f=>f.id)).size!==s.focus.length) return null
  for (const f of s.focus) {
    const n=f.reason==='failed'?s.failed:f.reason==='due'?c.review-s.failed:c[f.reason]
    if (!n || s.focus.filter(x=>x.reason===f.reason).length>n) return null
  }
  return s
}
