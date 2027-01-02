import { MoneyCreditPanel } from '../features/invest-desk/MoneyCreditPanel'
import { CnObservation } from '../features/invest-desk/CnObservation'
import React, { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowRight, BookmarkPlus, RefreshCw } from 'lucide-react'
import { Page } from '../components/ui'
import { localToday } from '../features/invest-start/checks'
import { headings, loadBoards, number, order, regions, type Board } from '../features/invest-desk/model'
import { deskUrl, topics } from '../features/invest-desk/topics'
import { indices, markets } from '../features/invest-desk/structure'
import { DecisionBrief, Signal } from '../features/invest-desk/DecisionBrief'
import { signalOf } from '../features/invest-desk/decision'
import { Headline, Readings } from '../features/invest-desk/Readings'
import { historyFor, removeReview, saveReview, type Saved } from '../features/invest-desk/archive'
import { MacroPostureCard } from '../features/invest-desk/MacroPostureCard'
import { useDeskPosture } from '../features/invest-desk/posture'
import { useDeskEvidence } from '../features/invest-desk/useDeskEvidence'
import { GlobalStress } from '../features/invest-desk/GlobalStress'
import { DeskHealth } from '../features/strategy-health/DeskHealth'
import { AccountRisk } from '../features/invest-desk/AccountRisk'
import { ScenarioLab } from '../features/invest-desk/ScenarioLab'
import type { Market } from '../features/invest-desk/types'
import '../features/invest-desk/desk.css'

type Region = Market | 'global'
type RangeControls = { range: number; setRange: (days: number) => void }
function GlobalTable({ boards }: {boards: Board[]}) {
  return <section className="idk-block">
    <h2>全球对照</h2><p>SPY 跟踪标普 500，QQQ 跟踪纳指 100。两者共用美国宏观数据。纳指估值为成分股汇总，盈利为财报样本占比。跨市场比较前请核对指标和日期。</p>
    <div className="idk-scroll" role="region" aria-label="全球六维对照" tabIndex={0}><table className="idk-matrix"><thead><tr><th scope="col">观察维度</th>
      {boards.map(b => <th key={b.market} scope="col"><Link to={deskUrl(b.market)}>{markets[b.market]} ↗</Link><small>{indices[b.market]}</small></th>)}
    </tr></thead><tbody>{order.map((id, i) => <tr key={id}><th scope="row">{headings[id]}</th>
      {boards.map(b => {
        const { word, tone, metric: m, last: v } = signalOf(b.readings[i], b)
        return <td key={b.market} data-tone={tone}><Link to={topics(b.market)[id].to} aria-label={markets[b.market]+headings[id]+'专题'}><Signal tone={tone}>{word}</Signal>{v && <><small>{m.label}</small><b>{number(v[1])}{m.unit}</b><small>{v[0]}</small></>}</Link></td>
      })}
    </tr>)}</tbody></table></div>
  </section>
}
function Single({ tools, notice, current, market, posture, postureIssue, refresh, ...controls }: RangeControls & {
  tools: React.ReactNode; notice: React.ReactNode; refresh: number
  current?: Board; market: Market; posture?: ReturnType<typeof useDeskPosture>; postureIssue: string | null
}) {
  const [history, setHistory] = useState(() => historyFor(market))
  const [view, setView] = useState<Saved>()
  const [writing, setWriting] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [note, setNote] = useState('')
  const [message, setMessage] = useState('')
  const board = view ?? current
  const canSave = current?.readings.some(r=>r.metrics.length)
  const postureToSave = postureIssue ? undefined : posture?.data?.summary
  function save() {
    if (!current || !canSave) return
    try {
      saveReview(current, note, postureToSave)
      setHistory(historyFor(market)); setMessage('已保存，可在历史回看中查看。')
      setNote(''); setWriting(false)
    } catch { setMessage('保存失败，请检查浏览器本机存储权限和剩余空间。') }
  }
  function remove() {
    if (!view) return
    try {
      removeReview(view); setView(undefined); setConfirm(false)
      setHistory(historyFor(market)); setMessage('已移除这条复盘。')
    } catch { setMessage('无法移除，请检查本机存储权限。') }
  }
  return <>
    <div className="idk-toolbar">
      {tools}
      <div className="idk-row idk-history">
        <label>历史回看 <select value={view?.stamp ?? ''} onChange={e => {
          setView(history.records.find(r=>String(r.stamp)===e.target.value))
          setConfirm(false); setWriting(false); setMessage('')
        }}>
          <option value="">最新数据</option>
          {history.records.map(r=><option value={r.stamp} key={r.stamp}>{r.day} · {new Date(r.stamp).toLocaleTimeString('zh-CN',{ hour12:false })}</option>)}
        </select></label>
        {!view && board && <a href="#strategy-health">策略监测 ↓</a>}
        {view ? <button className="idk-action" onClick={()=>{setView(undefined);setConfirm(false)}}>返回最新</button>
          : <button className="idk-action" aria-expanded={writing} disabled={!canSave} onClick={()=>{setWriting(!writing);setMessage('')}}><BookmarkPlus size={16} aria-hidden="true"/> 保存本次复盘</button>}
      </div>
    </div>
    {notice}
    {writing && <div className="idk-block">
      <label>本周判断与下次要验证的事（选填）<textarea maxLength={240} rows={3} value={note} onChange={e=>setNote(e.target.value)}/></label>
      <p>在本机保存当前市场的六维数据、情绪与成交榜单、全球压力读数{current?.cnContext && '、股息差和深证成指象限'}{postureToSave && '、宏观攻守档位'}和笔记。不会保存策略监测、持仓或情景假设。</p>
      <div className="idk-group"><button className="idk-action" onClick={save} disabled={!canSave}>确认保存</button>
        <button onClick={()=>setWriting(false)}>取消</button></div>
    </div>}
    {(message || history.problem) && <p role="status">{message} {history.problem}</p>}
    {view && <div className="idk-block"><b>回看 {view.day} 保存的市场读数</b><p>{view.note || '当时没有记录笔记。'} </p>
      <small>时效按保存日判断，专题链接打开最新页面。</small>
      {confirm ? <div className="idk-group"><button onClick={remove}>确认删除这条复盘</button><button onClick={()=>setConfirm(false)}>取消</button></div>
        : <button className="idk-delete" onClick={()=>setConfirm(true)}>删除记录</button>}
    </div>}
    {board && <React.Fragment key={view?.stamp ?? 'current'}>
      <Headline board={board} {...controls}>
        {!view && <DecisionBrief boards={[board]} posture={posture?.data === null ? null : posture?.data?.summary} postureIssue={postureIssue} refresh={refresh}/>}
      </Headline>
      <Readings board={board} archived={!!view} previous={!view ? history.records[0] : undefined}>
        <GlobalStress signal={board.stress} archived={!!view}/>
        {view ? view.posture && <MacroPostureCard saved={view.posture}/> : posture && <MacroPostureCard live={posture} issue={postureIssue}/>}
      </Readings>
      {market === 'cn' && <div className="idk-folds">
        {(!view || board.cnContext) && <CnObservation board={board}/>}
        {(!view || board.money) && <MoneyCreditPanel data={board.money} day={board.day}/>}
      </div>}
    </React.Fragment>}
    {!view && <><DeskHealth refresh={refresh}/><AccountRisk/><ScenarioLab/></>}
  </>
}
function RegionView({ region, ...controls }: { region: Region } & RangeControls) {
  const [refresh, retry] = useState(0)
  const [result, setResult] = useState<Board[]>()
  const [failed, setFailed] = useState(false)
  const [day,setDay] = useState(()=>localToday())
  useEffect(()=>{
    const tick = () => setDay(localToday())
    window.addEventListener('focus', tick)
    const id = window.setInterval(tick, 60000)
    return () => { window.removeEventListener('focus', tick); window.clearInterval(id) }
  },[])
  useEffect(()=>{
    const c = new AbortController()
    setFailed(false); setResult(undefined)
    loadBoards(region,day,c.signal,refresh>0).then(rows=>{
      if (!c.signal.aborted) setResult(rows)
    }).catch(()=>{ if (!c.signal.aborted) setFailed(true) })
    return ()=>c.abort()
  },[region,refresh,day])
  const showPosture = region === 'us' || region === 'qqq' || region === 'global'
  const posture = useDeskPosture(showPosture,day,refresh,true)
  const { postureIssue } = useDeskEvidence(showPosture, refresh)
  const busy = !result && !failed
  const empty = failed || result?.every(b=>!b.stress && b.readings.every(r=>!r.metrics.length))
  const missing = new Set(result?.flatMap(b=>b.unavailable)).size
  const tools = <div className="idk-row idk-tools">
      <nav aria-label="选择市场">{([...regions,'global'] as const).map(m=><Link key={m} to={deskUrl(m)} aria-current={region===m?'page':undefined}>{m==='global'?'全球':m==='us'?'SPY':m==='qqq'?'QQQ':markets[m]}</Link>)}</nav>
      <button type="button" disabled={busy} className="idk-refresh" onClick={()=>retry(n=>n+1)}><RefreshCw size={15} aria-hidden="true"/>{empty||missing?'重试':'刷新'}</button>
    </div>
  const notice = <>
    {busy && <p className="idk-loading hold-screen" role="status">正在读取市场数据…</p>}
    {empty ? <p role="alert">暂时无法读取市场数据，请重试。已保存的复盘仍可回看。</p>
      : missing > 0 && <p role="status">有 {missing} 份数据暂不可用。其余指标按各自日期展示。</p>}
  </>
  return <>
    {region === 'global' ? <>
      <div className="idk-toolbar">{tools}</div>
      {notice}
      {result && !empty && <>
        <DecisionBrief boards={result} posture={posture.data === null ? null : posture.data?.summary} postureIssue={postureIssue} refresh={refresh}/>
        <GlobalStress signal={result[0]?.stress}/>
        <MacroPostureCard live={posture} issue={postureIssue}/>
        <GlobalTable boards={result}/>
      </>}
      <DeskHealth refresh={refresh}/>
    </> :
      <Single tools={tools} notice={notice} {...controls} refresh={refresh} posture={showPosture ? posture : undefined} postureIssue={postureIssue} market={region} current={!empty ? result?.[0] : undefined}/>}
  </>
}
export default function InvestmentDashboard() {
  const [range, setRange] = useState(60)
  const [params] = useSearchParams()
  const m = params.get('market')
  const region = m === 'cn' || m === 'hk' || m === 'global' ? m :
    m === 'qqq' || ((!m || m === 'us') && params.get('etf')?.toLowerCase() === 'qqq') ? 'qqq' : 'us'
  return <Page className="idk">
    <header className="idk-row idk-heading"><h1>投资决策仪表盘</h1><Link to="/invest">投资目录 <ArrowRight size={15} aria-hidden="true"/></Link></header>
    <RegionView key={region} region={region} range={range} setRange={setRange}/>
    <footer className="idk-row"><span>配置建议基于本站策略，未核对个人实际持仓。六维读数和全球压力仅作风险提示。</span><Link to="/invest/strategy">查看综合策略 →</Link></footer>
  </Page>
}
