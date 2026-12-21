import React, { useMemo } from 'react'
import { useElementWidth, responsiveHeight } from '../../hooks/useElementWidth'
import { TableWrap } from '../../components/ui'
import { NavChart } from './NavChart'
import { pct } from './model'
import type { StrategyTrack, TierChange } from './types'

const PAD = { l: 40, r: 10, t: 8, b: 22 }

/** 档位时间线：股票仓位阶梯 + 档位变更表 + 策略与对照净值小图。
 *  站内 TimelineView 与宏观攻守的 TierId / Backtest 类型强耦合，没法传入通用档位，所以这里用同风格的 SVG 阶梯。 */
export default function TiersView({ track }: { track: StrategyTrack }): JSX.Element {
  const tiers = useMemo(() => [...(track.tiers ?? [])].sort((a, b) => a.date.localeCompare(b.date)), [track.tiers])
  const [ref, width] = useElementWidth<HTMLDivElement>(320)
  const h = responsiveHeight(width, 150, 0.22, 220)
  const model = useMemo(() => {
    if (tiers.length < 1) return null
    const d0 = Date.parse(tiers[0].date)
    const end = track.nav?.strategy.at(-1)?.[0] ?? track.summary.windowLabel.match(/\d{4}-\d{2}-\d{2}/g)?.at(-1) ?? tiers.at(-1)!.date
    const d1 = Math.max(Date.parse(end), Date.parse(tiers.at(-1)!.date) + 86400000)
    return { d0, d1 }
  }, [tiers, track.nav, track.summary.windowLabel])
  const iw = Math.max(width - PAD.l - PAD.r, 50), ih = h - PAD.t - PAD.b
  const x = (d: string): number => PAD.l + (model ? ((Date.parse(d) - model.d0) / Math.max(model.d1 - model.d0, 1)) * iw : 0)
  const y = (v: number): number => PAD.t + (1 - v) * ih
  const path = model ? tiers.map((t, i) => {
    const px = x(t.date).toFixed(1)
    return `${i ? `L${px},${y(tiers[i - 1].equityShare).toFixed(1)}` : `M${px},${y(t.equityShare).toFixed(1)}`}L${px},${y(t.equityShare).toFixed(1)}`
  }).join('') + `L${(PAD.l + iw).toFixed(1)},${y(tiers.at(-1)!.equityShare).toFixed(1)}` : ''
  const now = tiers.at(-1)
  const hasPw = tiers.some(t => t.portfolioWeight != null)
  return (
    <div className="skl-tiers" data-testid="kline-tiers">
      <section className="skl-recent" aria-label="最近调仓" data-testid="kline-recent">
        <h4 className="skl-h4">最近一次调仓与最近 {Math.min(10, tiers.length)} 次调仓</h4>
        {now ? <p><b>最近一次（{now.date}）：</b>{now.from ?? '—'} → {now.to}，本地满配 {pct(now.equityShare, 0)}。{now.reason}</p> : null}
        {track.summary.current ? <p><b>{track.summary.currentAsOf ? `截至 ${track.summary.currentAsOf}` : '本条目末状态'}：</b>{track.summary.current}</p> : null}
        <ChangeTable rows={tiers.slice(-10).reverse()} hasPw={hasPw} testId="kline-tier-recent" />
      </section>
      {track.nav ? <NavChart strategy={track.nav.strategy} benchmark={track.nav.benchmark} benchLabel={track.summary.benchmark.label} segments={track.segments} title="策略与对照的净值" /> : null}
      <p className="skl-note">本地满配比例 = 该市场按档位拿几成；{hasPw ? '占组合目标权重 = 折算到整个组合的目标比例，两者口径不同。' : '本条目没有给出占组合目标权重。'}</p>
      <h4 className="skl-h4">本地满配比例随档位变化（共 {tiers.length} 次变更）</h4>
      <div ref={ref} className="skl-nav">
        {model ? (
          <svg width={width} height={h} viewBox={`0 0 ${width} ${h}`} role="img" aria-label={`档位阶梯：${tiers.length} 次变更，当前${now ? `${now.to}档，本地满配 ${pct(now.equityShare, 0)}` : '无'}`}>
            {[0, 0.5, 1].map(v => <g key={v}><line x1={PAD.l} x2={width - PAD.r} y1={y(v)} y2={y(v)} className="skl-nav__grid" /><text x={PAD.l - 4} y={y(v) + 4} textAnchor="end" className="skl-nav__tick">{pct(v, 0)}</text></g>)}
            <path d={path} className="skl-nav__strat" fill="none" />
            <text x={PAD.l} y={h - 6} className="skl-nav__tick">{tiers[0].date}</text>
          </svg>
        ) : null}
      </div>
      <details className="skl-fold">
        <summary>全部 {tiers.length} 次变更（最新在上）</summary>
        <ChangeTable rows={[...tiers].reverse()} hasPw={hasPw} testId="kline-tier-changes" />
      </details>
    </div>
  )
}

function ChangeTable({ rows, hasPw, testId }: { rows: TierChange[]; hasPw: boolean; testId: string }): JSX.Element {
  return (
    <TableWrap label="档位变更" className="skl-table-wrap">
      <table className="cs-table skl-table skl-table--cards" data-testid={testId}>
        <thead><tr><th scope="col">日期</th><th scope="col">从</th><th scope="col">到</th><th scope="col" className="num">本地满配比例</th>{hasPw ? <th scope="col" className="num">占组合目标权重</th> : null}<th scope="col">为什么</th></tr></thead>
        <tbody>
          {rows.map((t, i) => (
            <tr key={`${t.date}-${i}`}>
              <th scope="row" data-label="日期">{t.date}</th><td data-label="从">{t.from ?? '—'}</td><td data-label="到">{t.to}</td><td className="num" data-label="本地满配比例">{pct(t.equityShare, 0)}</td>{hasPw ? <td className="num" data-label="占组合目标权重">{t.portfolioWeight == null ? '—' : pct(t.portfolioWeight, 0)}</td> : null}<td className="skl-table__why" data-label="为什么">{t.reason}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  )
}
