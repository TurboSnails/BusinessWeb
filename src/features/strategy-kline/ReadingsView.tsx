import React from 'react'
import { TableWrap } from '../../components/ui'
import type { StrategyTrack } from './types'

const W = 320, H = 90

/** 只有读数没有行情的条目（如前推只记录 VIX / 金银比）：每条读数一张折线 + 一张读数表 */
export default function ReadingsView({ track }: { track: StrategyTrack }): JSX.Element {
  const overlays = track.overlays ?? []
  return (
    <div className="skl-readings" data-testid="kline-readings">
      <p className="skl-banner" role="status">前推只记录读数，还没有交易，不画 K 线。</p>
      {overlays.map(o => {
        const vals = o.points.map(p => p[1])
        const lo = Math.min(...vals), hi = Math.max(...vals), span = hi - lo || 1
        const x = (i: number): number => 4 + (o.points.length > 1 ? (i / (o.points.length - 1)) * (W - 8) : 0)
        const y = (v: number): number => 6 + (1 - (v - lo) / span) * (H - 12)
        return (
          <section key={o.id} className="skl-reading" aria-label={o.label}>
            <h4 className="skl-h4">{o.label}</h4>
            {o.points.length > 1 ? (
              <svg viewBox={`0 0 ${W} ${H}`} className="skl-mini__svg" role="img" aria-label={`${o.label}：${o.points[0][0]} 至 ${o.points.at(-1)![0]}，最新 ${vals.at(-1)}`}>
                <path d={o.points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p[1]).toFixed(1)}`).join('')} className="skl-mini__line" fill="none" />
              </svg>
            ) : null}
            <TableWrap label={`${o.label}读数`} className="skl-table-wrap">
              <table className="cs-table skl-table">
                <thead><tr><th scope="col">日期</th><th scope="col" className="num">读数</th></tr></thead>
                <tbody>{[...o.points].reverse().map(p => <tr key={p[0]}><th scope="row">{p[0]}</th><td className="num">{Number(p[1].toFixed(4))}</td></tr>)}</tbody>
              </table>
            </TableWrap>
          </section>
        )
      })}
      {track.notes.length ? <ul className="skl-note">{track.notes.map(n => <li key={n}>{n}</li>)}</ul> : null}
    </div>
  )
}
