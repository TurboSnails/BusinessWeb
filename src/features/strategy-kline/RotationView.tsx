import React, { useMemo, useState } from 'react'
import { TableWrap } from '../../components/ui'
import { NavChart } from './NavChart'
import { isRedUpCurrency, pct, signedPct } from './model'
import { HoldingBand } from './rotation/HoldingBand'
import { PeriodTable } from './rotation/PeriodTable'
import { overview, rangeText, sortPeriods, weightSum } from './rotation/model'
import type { BarSeries, StrategyTrack } from './types'
import './rotation/rotation.css'

const CN_HINT = /A 股|沪深|中证|转债|港股|红利/

/** 轮动/替代视图：背景基准行情 + 每期持仓色带 + 策略与对照净值 + 持仓表（点选期次看每只的权重、收益、为什么） */
export default function RotationView({ track, bars, more = [] }: { track: StrategyTrack; bars: BarSeries | null; more?: BarSeries[] }): JSX.Element {
  const periods = useMemo(() => sortPeriods(track.periods), [track.periods])
  const [sel, setSel] = useState(() => Math.max(periods.length - 1, 0))
  const idx = Math.min(sel, Math.max(periods.length - 1, 0))
  const s = track.summary
  const p = periods[idx]
  const redUp = bars ? isRedUpCurrency(bars.currency) : CN_HINT.test(`${s.ruleText}${s.benchmark.label}`)
  const openEnd = s.currentAsOf ?? track.nav?.strategy.at(-1)?.[0] ?? bars?.bars.at(-1)?.[0] ?? null
  const readings = track.reconcile.mode === 'readings-only'
  const ov = overview(periods)
  const unadjusted = (bars?.adjust === 'none' || more.some(m => m.adjust === 'none')) && !!track.overlays?.some(o => o.id.startsWith('div-'))
  const bench = track.series.find(x => x.role === 'benchmark') ?? track.series[0]
  if (!periods.length) return <p className="skl-banner" role="status" data-testid="rot-empty">这条轮动记录还没有持仓期次。</p>
  const step = (d: number): void => setSel(Math.min(Math.max(idx + d, 0), periods.length - 1))
  return (
    <div className="skl-tiers rot" data-testid="kline-rotation">
      <p className="skl-note" data-testid="rot-overview">
        共 {ov.total} 期持仓
        {readings ? '；前推只有读数，不统计涨跌和跑赢期数' : <>
          {ov.withBench ? `；有对照读数的 ${ov.withBench} 期里跑赢 ${s.benchmark.label} ${ov.beat} 期` : '；还没有可比的对照读数'}
          {ov.withRet ? `；${ov.withRet} 期里 ${ov.gainPeriods} 期上涨` : ''}</>}。点色带或下表选期次，看当期每个标的的权重、收益和入选原因。
      </p>
      <HoldingBand periods={periods} bars={bars} more={more} divs={track.overlays} benchName={bench?.name ?? null} openEnd={openEnd} selected={idx} onSelect={setSel} redUp={redUp} outcomeOpen={readings}
        caption={unadjusted ? '背景是未复权原价，只看价格走势、不含分红（分红见圆点）；含息收益与对照以下方净值和表格为准。' : undefined} />
      {!track.series.length ? <p className="skl-note" data-testid="rot-no-bars">这条没有行情分片：只看持仓色带、净值和持仓表。</p> : null}
      {track.nav ? <NavChart strategy={track.nav.strategy} benchmark={track.nav.benchmark} benchLabel={s.benchmark.label} segments={track.segments} title="策略与对照的净值" /> : <p className="skl-note" data-testid="rot-no-nav">没有净值曲线：这一段只有读数，没有可比较的收益。</p>}
      {p ? (
        <section className="rot-detail" aria-label="选中期次明细" data-testid="rot-detail">
          <div className="rot-detail__head">
            <button type="button" onClick={() => step(-1)} disabled={idx === 0} aria-label="上一期">上一期</button>
            <h4 className="skl-h4" aria-live="polite">{p.decided} 决策 · {rangeText(p)}</h4>
            <button type="button" onClick={() => step(1)} disabled={idx === periods.length - 1} aria-label="下一期">下一期</button>
          </div>
          <p className="skl-live" data-testid="rot-detail-line">
            {p.picks.length} 个标的，权重合计 {pct(weightSum(p), 0)}；{readings ? `截至 ${s.currentAsOf ?? '最新'} 浮动读数 ${signedPct(p.ret)}（未满一个月，不计入正式收益）` : `当期收益 ${signedPct(p.ret)}`}，{s.benchmark.label} {signedPct(p.benchRet)}；换手 {p.turnover == null ? '—' : pct(p.turnover, 0)}。
          </p>
          <TableWrap label="这一期的持仓" className="skl-table-wrap">
            <table className="cs-table skl-table skl-table--cards" data-testid="rot-picks">
              <thead><tr><th scope="col">标的</th><th scope="col" className="num">权重</th><th scope="col" className="num">当期收益</th><th scope="col">为什么入选</th></tr></thead>
              <tbody>
                {p.picks.map(k => (
                  <tr key={k.code}>
                    <th scope="row" data-label="标的">{k.name}<span className="lab-th-sub">{k.code}</span></th>
                    <td className="num" data-label="权重">{pct(k.weight, k.weight < 0.1 ? 1 : 0)}</td>
                    <td className="num" data-label="当期收益">{signedPct(k.ret)}</td>
                    <td className="skl-table__why" data-label="为什么入选">{k.why ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        </section>
      ) : null}
      <h4 className="skl-h4">每期持仓（共 {periods.length} 期，最新在上）</h4>
      <PeriodTable periods={periods} selected={idx} onSelect={setSel} benchLabel={s.benchmark.label} />
    </div>
  )
}
