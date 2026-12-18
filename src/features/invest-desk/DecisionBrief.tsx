import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, CircleCheck, CircleHelp, Info, OctagonAlert, TriangleAlert } from 'lucide-react'
import { loadCombinedStrategyDataset } from '../combined-strategy/load'
import { beijingToday } from '../combined-strategy/freshness'
import { readEquityCap } from '../macro-posture/composite/useEquityCapInput'
import { marketFocus, officialPlan, signalOf, toneNames, type Tone } from './decision'
import { headings, type Board } from './model'
import type { PostureSnapshot } from './posture'
import { markets } from './structure'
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
  const plan = strategy && strategy.freshness?.stale === false && !strategy.freshness.partial && posture
    ? officialPlan(strategy.data, posture, beijingToday(), cap) : null
  if (strategy === undefined || posture === undefined) return <p>正在核对美股正式档位…</p>
  if (!plan) return <div>
    <Signal tone="unknown">暂不提供仓位比例</Signal>
    <p>正式档位缺失、过期或与日线不一致。请刷新并核对综合策略，暂不据此调仓。</p>
  </div>
  return <>
    <div className="idk-target">
      <strong>{plan.target}%</strong>
      <div><h2>{plan.unchanged ? '按原档位持有' : '按正式档位核对仓位'}</h2>
        <small>美股仓位上限 {cap}% × {plan.tier}档 {plan.share}%</small>
      </div>
    </div>
    <small>美股整体目标，非单只 ETF 比例。未设置上限时按 100% 计算。</small>
    {plan.guidance
      ? <p><Signal tone={plan.guidance.label === '偏热' ? 'watch' : 'neutral'}>市场{plan.guidance.label}</Signal> {plan.guidance.action}</p>
      : <p>对照实际仓位和月度计划，月中预估不触发调仓。</p>}
    <small>正式定档 {plan.date}{plan.review && '　下次复核 ' + plan.review}</small>
  </>
}

function Focus({ board }: { board: Board }) {
  const focus = marketFocus(board)
  const gaps = board.readings.filter(r => signalOf(r, board).tone === 'unknown')
  const stress = board.stress
  return <div className="idk-focus" data-tone={focus.tone}>
    <div className="idk-group"><Signal tone={focus.tone}/><b>{focus.fact}</b><small>{focus.date}</small></div>
    <p>{focus.action}</p>
    {stress && !stress.stale && stress.latest.on && stress.latest.share !== null &&
      <p><Signal tone={stress.latest.triggered ? 'risk' : 'watch'}>{stress.latest.triggered ? '全球压力触线' : '全球压力观察期'}</Signal> 检查流动性与回撤承受力。</p>}
    {gaps.length > 0 && <small>暂不判断　{gaps.map(r => headings[r.id]).join('、')}</small>}
  </div>
}

export function DecisionBrief({ boards, posture, refresh }: {
  boards: Board[]; posture?: PostureSnapshot | null; refresh: number
}) {
  const board = boards[0]
  const global = boards.length > 1
  const us = global || board.market === 'us' || board.market === 'qqq'
  return <section className="idk-decision" aria-label="投资建议">
    <div className="idk-row">
      <b>{us ? '美股配置建议' : markets[board.market] + ' 投资建议'}</b>
      <Link to={us ? '/invest/strategy' : '/invest/my-plan?view=local'}>{us ? '综合策略与上限' : '核对我的计划'} <ArrowUpRight size={14} aria-hidden="true"/></Link>
    </div>
    {us ? <UsPlan posture={posture} refresh={refresh}/> : <>
      <h2>先核对持仓与目标权重</h2>
      <p>该市场暂无仓位规则。按个人计划检查偏离和集中度，单项信号不触发调仓。</p>
    </>}
    {global && <b>各市场优先复核项</b>}
    {global ? <div className="idk-regions">{boards.map(b => {
      const focus = marketFocus(b)
      return <Link key={b.market} to={deskUrl(b.market)}>
        <b>{markets[b.market]} ↗</b>
        <Signal tone={focus.tone}/>
        <span>{focus.fact} <small>{focus.date}</small></span>
        <small>{focus.action}</small>
      </Link>
    })}</div> : <Focus board={board}/>}
  </section>
}
