import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, CircleCheck, CircleHelp, Crosshair, Info, OctagonAlert, TriangleAlert } from 'lucide-react'
import { loadCombinedStrategyDataset } from '../combined-strategy/load'
import { awaitingOfficial, tierReadyText } from '../combined-strategy/freshness'
import { PLAN_ACTION, SCOPE_NOTE } from '../combined-strategy/labels'
import { readEquityCap } from '../macro-posture/composite/useEquityCapInput'
import { marketFocus, officialPlan, signalOf, toneNames, type Tone } from './decision'
import { headings, type Board } from './model'
import type { PostureSnapshot } from './posture'
import { markets } from './structure'
import { DimensionDetail } from './DimensionDetail'
import { hold } from '../../utils/hold'
import { deskUrl } from './topics'

const icons = { risk: OctagonAlert, watch: TriangleAlert, neutral: Info, support: CircleCheck, unknown: CircleHelp }

export function Signal({ tone, children }: { tone: Tone; children?: React.ReactNode }) {
  const Icon = icons[tone]
  return <span className="idk-signal" data-tone={tone}><Icon size={15} aria-hidden="true"/>{children ?? toneNames[tone]}</span>
}

type Strategy = Awaited<ReturnType<typeof loadCombinedStrategyDataset>>

function UsPlan({ posture, refresh }: { posture?: PostureSnapshot | null; refresh: number }) {
  const [strategy, setStrategy] = useState<Strategy | null>()
  useEffect(() => {
    let active = true
    setStrategy(undefined)
    loadCombinedStrategyDataset(undefined, refresh > 0).then(
      result => { if (active) setStrategy(result) },
      () => { if (active) setStrategy(null) },
    )
    return () => { active = false }
  }, [refresh])
  const cap = readEquityCap()
  const now = new Date()
  const plan = strategy && strategy.freshness?.stale === false && !strategy.freshness.partial && posture
    ? officialPlan(strategy.data, posture, now, cap) : null
  if (strategy === undefined || posture === undefined) return <p className="hold-height" style={hold(222, 200)}>正在核对美股正式档位…</p>
  const awaiting = !plan && strategy ? awaitingOfficial(strategy.data.current.official, now, strategy.data.generatedAt) : null
  if (awaiting) return <div className="idk-focus" data-tone="neutral">
    <Signal tone="neutral">{Number(awaiting.month.slice(5))} 月底的结果还没出来</Signal>
    <p>股票比例先不变，不用操作。{awaiting.ready}再来看。</p>
  </div>
  if (!plan) return <div className="idk-focus" data-tone="unknown">
    <Signal tone="unknown">暂不提供仓位比例</Signal>
    <p>最新结果还没拿到。拿到以前先不变，不用操作。</p>
  </div>
  const heat = plan.guidance?.label === '偏热' ? 'watch' : 'neutral'
  return <>
    <div className="idk-target">
      <strong>{plan.target}%</strong>
      <div><h2>{plan.unchanged ? '按原档位持有' : '按正式档位核对仓位'}</h2>
        <small>{cap === 100 ? `${plan.tier}档` : `你设的美股上限 ${cap}% × ${plan.tier}档 ${plan.share}%`}</small>
      </div>
    </div>
    <small>这是按月调整的那部分钱里的股票比例，{SCOPE_NOTE}</small>
    {plan.guidance
      ? <div className="idk-guidance" data-tone={heat}>
          <Signal tone={heat}>市场{plan.guidance.label}</Signal>
          <p>{PLAN_ACTION}</p>
        </div>
      : <p>对照实际仓位和月度计划，月中预估不触发调仓。</p>}
    <div className="idk-dates"><small>正式定档 {plan.date}</small>{plan.review && <small>下次看 {tierReadyText(plan.review.slice(0, 7))}</small>}</div>
  </>
}

function Focus({ board }: { board: Board }) {
  const focus = marketFocus(board)
  const [open, setOpen] = useState(false)
  const gaps = board.readings.filter(r => signalOf(r, board).tone === 'unknown')
  const stress = board.stress
  const stressTone = stress?.latest.triggered ? 'risk' : 'watch'
  return <>
    <div className="idk-focus" data-tone={focus.tone}>
      <div className="idk-group">
        <Signal tone={focus.tone}/><b>{focus.fact}</b>
        {focus.dimension && <button type="button" aria-haspopup="dialog" onClick={()=>setOpen(true)}>查看依据 ›</button>}
      </div>
      <p>{focus.action}</p>
      {focus.date && <small>{headings[focus.dimension]} · {focus.date}</small>}
    </div>
    {open && focus.dimension && <DimensionDetail board={board} initial={focus.dimension} initialIndex={focus.index} close={()=>setOpen(false)}/>}
    {stress && !stress.stale && stress.latest.on && stress.latest.share !== null &&
      <p className="idk-guidance" data-tone={stressTone}><Signal tone={stressTone}>{stress.latest.triggered ? '全球压力触线' : '全球压力观察期'}</Signal> 检查流动性与回撤承受力。</p>}
    {gaps.length > 0 && <small>暂不判断　{gaps.map(r => headings[r.id]).join('、')}</small>}
  </>
}

export function DecisionBrief({ boards, posture, postureIssue, refresh }: {
  boards: Board[]; posture?: PostureSnapshot | null; postureIssue: string | null; refresh: number
}) {
  const board = boards[0]
  const global = boards.length > 1
  const us = global || board.market === 'us' || board.market === 'qqq'
  return <section className="idk-decision" aria-label="投资建议">
    <div className="idk-row">
      <b><Crosshair size={18} aria-hidden="true"/>{us ? '美股月度仓位' : markets[board.market] + ' 投资建议'}</b>
      <Link to={us ? '/invest/strategy' : '/invest/my-plan?view=local'}>{us ? '综合策略与上限' : '核对我的计划'} <ArrowUpRight size={14} aria-hidden="true"/></Link>
    </div>
    {us ? postureIssue ? <div className="idk-focus" data-tone="unknown" role="status">
      <Signal tone="unknown">暂停美股仓位建议</Signal>
      <p>{postureIssue}。核对后再看档位和股票比例。</p>
    </div> : <UsPlan posture={posture} refresh={refresh}/> : <>
      <div className="idk-local">
        <h2>先核对持仓与目标权重</h2>
        <p>按个人计划检查仓位偏离和持仓集中度。</p>
        <small>该市场暂无仓位规则，单项信号不触发调仓。</small>
      </div>
    </>}
    {global && <b>各市场优先复核项</b>}
    {global ? <div className="idk-regions">{boards.map(b => {
      const focus = marketFocus(b)
      return <Link key={b.market} data-tone={focus.tone} to={deskUrl(b.market)}>
        <b>{markets[b.market]} ↗</b>
        <Signal tone={focus.tone}/>
        <span>{focus.fact} <small>{focus.date}</small></span>
        <small>{focus.action}</small>
      </Link>
    })}</div> : <Focus board={board}/>}
  </section>
}
