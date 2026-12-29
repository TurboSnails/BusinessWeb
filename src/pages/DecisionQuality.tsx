import { useEffect, useMemo, useRef, useState } from 'react'
import { Details } from '../components/ui/Details'
import { Link } from 'react-router-dom'
import { ClipboardCheck, History, ListChecks } from 'lucide-react'
import { Dialog, Page } from '../components/ui'
import PlainCard from '../components/PlainCard'
import { localDay } from '../utils/date'
import { CANDIDATES_KEY } from '../features/candidates/store'
import { DECISION_ACTIONS } from '../features/candidates/validation'
import { readLocalCandidates } from '../features/research-review/myReview'
import { KEY, loadBook, saveBook } from '../features/decision-quality/storage'
import { rowsOf, type Row } from '../features/decision-quality/model'
import type { Assessment, Book } from '../features/decision-quality/types'
import { example } from '../features/decision-quality/example'
import { Records, Original } from '../features/decision-quality/Records'
import { AssessmentForm } from '../features/decision-quality/AssessmentForm'
import type { Target } from '../features/decision-quality/reportTypes'
import { targetLabel, writtenTargets } from '../features/decision-quality/reportRules'
import { TargetEditor } from '../features/decision-quality/ReportCheck'
import { Backup } from '../features/decision-quality/Backup'
import '../features/decision-quality/quality.css'

function read() {
  try {
    const {book,raw} = loadBook()
    const result = readLocalCandidates()
    return {book,raw,items:result.status==='ok'?result.items:[],unreadable:result.status==='unreadable'}
  } catch { return null }
}
type Panel = {row:Row; mode:'edit'|'remove'|'target'|'drop'; evidence?:string; target?:Target}

export default function DecisionQuality() {
  const [local,setLocal] = useState(read)
  const [demo,setDemo] = useState<ReturnType<typeof example>>()
  const [panel,setPanel] = useState<Panel>()
  const [today,setToday] = useState(localDay)
  const [error,setError] = useState('')
  const [message,setMessage] = useState('')
  const [stale,setStale] = useState(false)
  const [ledgerEpoch,setLedgerEpoch] = useState(0)
  const start = useRef<HTMLHeadingElement>(null)
  const source = demo ?? local
  const rows = useMemo(()=>source ? rowsOf(source.items,source.book) : [],[source])

  useEffect(()=>{
    const updateDay = () => setToday(localDay())
    const changed = (e:StorageEvent) => {
      if (e.key===null || e.key===KEY || e.key===CANDIDATES_KEY) setStale(true)
    }
    const timer = window.setInterval(updateDay,60000)
    window.addEventListener('focus',updateDay)
    window.addEventListener('storage',changed)
    return ()=>{
      window.removeEventListener('focus',updateDay)
      window.removeEventListener('storage',changed)
      window.clearInterval(timer)
    }
  },[])

  function refresh() {
    setLocal(read())
    setLedgerEpoch(n=>n+1)
    setStale(false)
    setError('')
    setMessage('')
    setDemo(undefined)
  }
  function commit(book:Book,notice:string) {
    try {
      if (demo) setDemo({...demo,book})
      else if (local && !stale) setLocal({...local,book,raw:saveBook(book,local.raw)})
      else throw Error('本机记录已变化或无法读取。请重新读取后再试。')
      setPanel(undefined)
      setError('')
      setMessage((demo?'示例演练 · ':'')+notice)
    } catch (e) { setError(e instanceof Error ? e.message : '保存失败，请检查浏览器存储。') }
  }
  function append(value:Assessment) {
    if (!panel || !source) return
    const {subject,latest} = panel.row
    const now = new Date()
    if (value.followUp && value.followUp<=localDay(now)) return setError('复查日应晚于今天。')
    if (latest && Date.parse(latest.at)>=now.getTime()) return setError('时间早于或等于上次评估，请核对本机时钟。')
    const record = {...value,subject,at:now.toISOString()}
    commit({...source.book,reviews:[...source.book.reviews,record]},subject.code+' 已评估。'+(value.followUp?'下次复查日为 '+value.followUp+'。':''))
  }
  function saveGoal(target:Target) {
    if (!source || !panel) return
    const existing = [...panel.row.targets,...writtenTargets(panel.row.subject)]
    if (existing.some(t=>t.period===target.period && t.window===target.window && t.metric===target.metric)) {
      return setError('这条决策在同一财期已经有该指标的目标，不能覆盖。')
    }
    commit({...source.book, targets:[...(source.book.targets??[]),target]},'已保存财报目标。')
  }
  function open(row:Row,mode:Panel['mode'],evidence?:string,target?:Target) {
    setMessage('')
    setError('')
    setPanel({row,mode,evidence,target})
  }
  function close() { setPanel(undefined); setError('') }

  return <Page className="dq-page">
    <header className="dq-line">
      <div><h1 ref={start} tabIndex={-1}>个人决策质量</h1>
        <p>这页帮你回头看当初买卖的理由对不对。理由对不对、有没有照做，分开记。赚了亏了去<Link to="/invest/returns">收益归因</Link>看。</p></div>
      <div className="dq-actions">
        <button className="tool-btn" onClick={()=>{refresh();if (!demo) setDemo(example())}}>{demo?'退出示例':'查看示例'}</button>
        <Link className="tool-btn tool-btn--primary" to="/candidates">去候选池写决策</Link>
      </div>
    </header>
    {demo ? <p className="dq-banner">示例演练 · 全部为虚构决策。可试填评估，退出后清空，不写入本机。</p> :
      <p className="dq-note">补充目标与评估仅存此浏览器。保存时会保留原决策快照，移出候选池后仍可复查。这里的复查日期单独管理，不改候选池提醒。</p>}
    {!demo && (!local || stale || local.unreadable) && <div className="dq-banner" role="alert">
      {!local?'评估记录损坏或无法读取，已停止写入。':stale?'其他页面已改动记录，请重新读取。':'候选池无法读取，目前只能查看已保存的快照。'}
      <button className="tool-btn" onClick={refresh}>重新读取</button>
    </div>}
    {message && <p className="dq-banner" role="status">{message}</p>}
    {error && !panel && <p role="alert">{error}</p>}
    {source && (rows.length ? <Records key={demo?'demo':'local'} rows={rows} today={today} ledgerEpoch={ledgerEpoch}
      demo={!!demo} onGoal={(row,t)=>open(row,t?'drop':'target',undefined,t)} onEdit={(row,text)=>open(row,'edit',text)} onRemove={row=>open(row,'remove')}/> :
      !local?.unreadable && <><PlainCard testId="dq-summary" title="还没有记录，不用做事" rows={[]}
        action="以后买卖时写下理由，再回这里对答案。想先看看长什么样，点「查看示例」。" />
      <Details foldId="start" className="dq-box dq-empty">
        <summary>怎么开始（三步）</summary>
        <div className="dq-steps">
          <div><ListChecks aria-hidden/><h3>写下原判断</h3><p>在候选池的「什么情况说明我错了」里单独写一行，例如「2027年报营收同比低于10%」。</p></div>
          <div><ClipboardCheck aria-hidden/><h3>对照证据</h3><p>回到这里自动核对年报。已有决策也可另设财报目标，缺少证据就约定再查。</p></div>
          <div><History aria-hidden/><h3>回看重复错误</h3><p>标记忽略的反面证据，写下下次要先查的指标。</p></div>
        </div>
      </Details></>)}
    {!demo && local && <Backup key={local.book.reviews.length} book={local.book} today={today} onImport={b=>commit(b,'评估备份已合并。')}/>}
    {panel && source && <Dialog open onClose={close} fallbackFocusRef={start} size="lg"
      title={(demo?'示例 · ':'')+panel.row.subject.code+' · '+DECISION_ACTIONS[panel.row.subject.decision.action]+(panel.mode==='edit'?'评估':panel.mode==='target'?' · 设定财报目标':'记录')}>
      <p className="dq-note">{localDay(new Date(panel.row.subject.decision.at))} 记录 · 原定 {panel.row.subject.decision.nextCheck} 复查</p>
      <Original subject={panel.row.subject}/>
      {panel.mode==='target' ? <TargetEditor subject={panel.row.subject} onSave={saveGoal} onCancel={close}/> :
       panel.mode==='drop' && panel.target ? <>
         <p>移除「{targetLabel(panel.target)}」？已保存的评估依据和候选池原记录保持不变。</p>
         <div className="dq-actions"><button className="tool-btn" onClick={close}>取消</button>
           <button className="tool-btn" onClick={()=>commit({...source.book,targets:source.book.targets?.filter(t=>t!==panel.target)},'已移除财报目标。')}>确认移除</button>
         </div></> :
       panel.mode==='edit' ? <AssessmentForm initialEvidence={panel.evidence} onSave={append} onCancel={close} today={today}/> :
        <><p>确定删除这条决策的全部 {panel.row.history.length} 次评估吗？候选池原记录、财报目标及关联快照不变。删除后无法撤销。</p>
          <div className="dq-actions">
            <button className="tool-btn" onClick={close}>取消</button>
            <button className="tool-btn" onClick={()=>commit({...source.book,reviews:source.book.reviews.filter(r=>!panel.row.history.includes(r))},'已删除该决策的评估。')}>确认删除</button>
          </div></>}
      {error && <p role="alert">{error}</p>}
    </Dialog>}
  </Page>
}
