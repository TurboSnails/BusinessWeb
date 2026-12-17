import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { localToday } from '../invest-start/checks'
import { STRESS_SIGNAL } from '../macro/indicatorRegistry'
import { tierLabel } from '../macro-posture/composite/timeline/dailyMath'
import { change, deltaText, statusOf, headings, loadBoards, number, order, regions, type Board } from './model'
import { useDeskPosture } from './posture'
import type { Dimension } from './types'
import { describeStress } from './stress'
import { indices } from './structure'
import { DimensionDetail, MarketPulse, type DetailKey } from './DimensionDetail'
import { deskUrl, topics } from './topics'
import './homeMarket.css'

const tabName = { us: 'SPY', qqq: 'QQQ', cn: 'A股', hk: '港股' } as const
type Slot = { boards?: Board[]; failed?: boolean }

export function HomeMarket() {
  const [params,setParams] = useSearchParams()
  const market = regions.find(m=>m===params.get('market')) ?? 'us'
  const [detail,open] = useState<DetailKey>()
  const [day, setDay] = useState(() => localToday())
  const [attempt, setAttempt] = useState(0)
  const [slots, setSlots] = useState<Record<string, Slot>>({})
  const posture = useDeskPosture(true, day, 0)
  const key = market + '|' + day
  useEffect(() => { open(undefined) }, [key])

  useEffect(() => {
    const tick = () => setDay(localToday())
    window.addEventListener('focus', tick)
    const id = window.setInterval(tick, 60000)
    return () => { window.removeEventListener('focus', tick); window.clearInterval(id) }
  }, [])

  // 只在没有缓存（或重试）时请求。切换市场会中止上一次请求，旧结果不会覆盖当前。
  const have = !!slots[key]?.boards && attempt === 0
  useEffect(() => {
    if (have) return
    const c = new AbortController()
    loadBoards(market, day, c.signal, attempt > 0).then(boards => {
      if (!c.signal.aborted) setSlots(s => ({ ...s, [key]: { boards } }))
    }).catch(() => { if (!c.signal.aborted) setSlots(s => ({ ...s, [key]: { failed: true } })) })
    return () => c.abort()
  }, [market, day, attempt, key, have])

  const slot = slots[key]
  const board = slot?.boards?.[0]
  const links = topics(market)
  const empty = board?.readings.every(r => !r.metrics.length)
  const missing = board?.unavailable.length ?? 0
  const pick = (m: (typeof regions)[number]) => {
    const next = new URLSearchParams(params)
    if (m==='us') next.delete('market')
    else next.set('market',m)
    setParams(next,{replace:true,preventScrollReset:true})
    setAttempt(0)
  }
  const summary = posture.data?.summary
  // 压力信号与市场无关：当前市场还在读取时，沿用同一天已读到的结果，避免闪烁。
  const sameDay = Object.entries(slots).filter(([k]) => k.endsWith('|' + day)).map(([, v]) => v)
  const stressBoard = (slot?.boards ?? sameDay.find(v => v.boards)?.boards)?.[0]
  const snap = stressBoard?.stress
  const stressDone = !!stressBoard || slot?.failed
  const desc = snap ? describeStress(snap) : undefined

  return <section className="hm" aria-labelledby="hm-title">
    <header className="hm-head">
      <h2 id="hm-title"><Link to={'/invest/dashboard' + (market === 'us' ? '' : deskUrl(market))}>投资决策仪表盘 →</Link></h2>
      <div className="hm-tabs" role="group" aria-label="选择市场">
        {regions.map(m => <button key={m} type="button" aria-pressed={m === market} onClick={() => pick(m)}>{tabName[m]}</button>)}
        <Link to={'/invest/dashboard' + deskUrl('global')}>全球对照 ↗</Link>
      </div>
    </header>

    <div className="hm-side">
      <div className="hm-card" aria-label="宏观攻守">
        <Link to="/invest/macro-posture?market=us">宏观攻守 · 美国 ↗</Link>
        {summary ? <p><strong data-tier={summary.final}>{tierLabel(summary.final)}</strong>
          <small><time>{summary.date}</time> · {summary.official ? '月末正式' : '月中预估'}
            {summary.stale && ' · 待更新'}{summary.partial && ' · 部分缺失'}</small></p>
        : posture.data === null ? <p role="status"><small>日线暂不可用。</small>
            <button type="button" aria-label="重试宏观攻守" onClick={posture.retry}>重试</button></p>
        : <p role="status"><small>正在读取…</small></p>}
      </div>
      <div className="hm-card" aria-label={STRESS_SIGNAL.name} data-active={!!snap && !snap.stale && snap.latest.on}>
        <Link to="/monitor?tab=us-market&view=stress">{STRESS_SIGNAL.name} ↗</Link>
        {snap && desc ? <p><strong>{desc.status}{desc.pct !== null && ' ' + desc.pct.toFixed(0) + '%'}</strong>
          <small><time>{snap.latest.date}</time>{snap.stale && ' · 待更新'}{snap.partial && ' · 部分缺失'}</small></p>
        : stressDone ? <p role="status"><small>压力数据暂不可用，无法判断是否触发。</small>
            <button type="button" aria-label="重试压力信号" onClick={() => setAttempt(n => n + 1)}>重试</button></p>
        : <p role="status"><small>正在读取…</small></p>}
      </div>
      <div className="hm-strategy">
        <Link to="/invest/strategy">综合策略 →</Link>
        <Link to="/invest/strategy-health">策略监测 →</Link>
      </div>
    </div>

    <div className="hm-dims" aria-busy={!slot}>
      {!slot && <p role="status" className="hm-note">正在读取{tabName[market]}六维读数…</p>}
      {(slot?.failed || empty) && <p role="alert" className="hm-note">暂时无法读取{tabName[market]}市场数据。
        <button type="button" aria-label="重试六维读数" onClick={() => setAttempt(n => n + 1)}>重试</button></p>}
      {board && !empty && <>
        <p className="hm-help">点卡片看历史位置与趋势，↗ 直达专题</p>
        <ul className="hm-grid" aria-label={tabName[market] + '六维读数 · ' + indices[market]}>
          {order.map((id: Dimension, i) => {
            const r = board.readings[i], m = r.metrics[0], v = m?.points.at(-1)
            const status = statusOf(r, board.day)
            return <li key={id}><button type="button" aria-haspopup="dialog" aria-label={'查看'+headings[id]+'详情'} onClick={()=>open(id)}>
              <b>{headings[id]}<span className={status === '待更新' || status === '资料不足' ? 'hm-dim' : undefined}>{status}</span></b>
              {v ? <><span>{m.label} <strong>{number(v[1])}{m.unit}</strong></span><small><time>{v[0]}</time>{status!=='资料不足' && change(m,board.day) && <span> · {deltaText(m,board.day)}</span>}</small></> : <small>暂无读数</small>}
            </button>
            <Link className="hm-topic" to={links[id].to} aria-label={headings[id] + '专题：' + links[id].title}>↗</Link></li>
          })}
        </ul>
        <MarketPulse board={board} open={open}/>
        {detail && <DimensionDetail initial={detail} board={board} close={()=>open(undefined)}/>}
        {missing > 0 && <p role="status" className="hm-note">有 {missing} 份数据暂不可用，其余按各自日期展示。
          <button type="button" aria-label="重试六维读数" onClick={() => setAttempt(n => n + 1)}>重试</button></p>}
      </>}
    </div>
  </section>
}
