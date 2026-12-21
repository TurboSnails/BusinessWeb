import React, { useMemo, useRef, useState } from 'react'
import { NavChart } from './NavChart'
import { isNarrowScreen, fmtPrice, retLine, signedPct, tradeWindows, tradeDay, SIDE_LABEL, barsClose } from './model'
import { TradeTable } from './TradeTable'
import type { BarSeries, Day, StrategyTrack } from './types'

const W = 200, H = 84, MARGIN = 6

function Mini({ closes, bench, from, to, retText }: { closes: Array<[Day, number]>; bench: Array<[Day, number]>; from: Day; to: Day | null; retText: string }): JSX.Element | null {
  const slice = useMemo(() => {
    const a = closes.findIndex(c => c[0] >= from)
    if (a < 0) return []
    let b = to ? closes.findIndex(c => c[0] > to) : closes.length
    if (b < 0) b = closes.length
    return closes.slice(Math.max(0, a - MARGIN), Math.min(closes.length, b + MARGIN))
  }, [closes, from, to])
  if (slice.length < 2) return null
  const base = slice.find(c => c[0] >= from)?.[1] ?? slice[0][1]
  const vals = slice.map(c => c[1] / base)
  // 对照线（如 H00300）：同一批交易日、同样以进场日折成 1；缺的日子跳过
  const bmap = new Map(bench)
  const bBase = bmap.get(slice.find(c => c[0] >= from)?.[0] ?? '') ?? null
  const bpts = bBase ? slice.flatMap((c, i) => (bmap.has(c[0]) ? [[i, bmap.get(c[0])! / bBase] as [number, number]] : [])) : []
  const all = [...vals, ...bpts.map(p => p[1])]
  const lo = Math.min(...all), hi = Math.max(...all), span = hi - lo || 1
  const x = (i: number): number => 4 + (i / (slice.length - 1)) * (W - 8)
  const y = (v: number): number => 6 + (1 - (v - lo) / span) * (H - 12)
  const i0 = slice.findIndex(c => c[0] >= from)
  let i1 = to ? slice.findIndex(c => c[0] > to) : slice.length
  if (i1 < 0) i1 = slice.length
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="skl-mini__svg" role="img" aria-label={`${from} 至 ${to ?? '今'} 持有期间走势，${retText}`}>
      <rect x={x(i0)} y={0} width={Math.max(x(Math.min(i1, slice.length - 1)) - x(i0), 2)} height={H} className="skl-mini__band" />
      {bpts.length > 1 ? <path d={bpts.map((p, k) => `${k ? 'L' : 'M'}${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join('')} className="skl-mini__bench" fill="none" /> : null}
      <path d={slice.map((c, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(vals[i]).toFixed(1)}`).join('')} className="skl-mini__line" fill="none" />
    </svg>
  )
}

/** 短窗口事件图：相对净值总览 + 每个窗口一张小图 + 逐笔表 */
export default function EventsView({ track, bars, more = [] }: { track: StrategyTrack; bars: BarSeries | null; more?: BarSeries[] }): JSX.Element {
  const trades = useMemo(() => [...(track.trades ?? [])].sort((a, b) => a.signal.localeCompare(b.signal)), [track.trades])
  const windows = useMemo(() => tradeWindows(trades, track.series[0]?.code), [trades, track.series])
  const closes = useMemo(() => (bars ? barsClose(bars) : []), [bars])
  const [selected, setSelected] = useState<number | null>(null)
  const whyRef = useRef<HTMLElement>(null)
  const benchBars = more[0] ?? null
  const benchCloses = useMemo(() => (benchBars ? barsClose(benchBars) : []), [benchBars])
  const benchSeries = track.series.find(x => x.role === 'benchmark')
  /** 点小图 = 选中这个窗口（换入笔 + 换出笔），说明卡写整段收益；选中后把说明卡滚进视野 */
  const pickWindow = (n: number): void => {
    const w = windows[n]
    setSelected(trades.indexOf(w.close ?? w.open))
    setTimeout(() => whyRef.current?.scrollIntoView?.({ block: 'nearest' }), 0)
  }
  const benchLabel = track.summary.benchmark.label
  const code = track.series[0]?.code
  const narrow = useMemo(isNarrowScreen, [])
  const done = windows.filter(w => w.close && w.close.ret != null)
  const wins = done.filter(w => (w.close!.ret ?? 0) > 0).length
  const beat = done.filter(w => w.close!.benchRet != null && w.close!.ret! > w.close!.benchRet).length
  const avgEx = done.length ? done.reduce((a, w) => a + (w.close!.ret! - (w.close!.benchRet ?? 0)), 0) / done.length : 0
  return (
    <div className="skl-events" data-testid="kline-events">
      {track.nav ? <NavChart strategy={track.nav.strategy} benchmark={track.nav.benchmark} benchLabel={benchLabel} segments={track.segments} title="策略与对照的净值总览" /> : null}
      <h4 className="skl-h4">{code ?? ''} 持有窗口（共 {windows.length} 个，已结束 {done.length} 个）</h4>
      {done.length ? <p className="skl-bar" data-testid="kline-window-summary">{done.length} 次窗口：赚钱 {wins} 次、跑赢一直持有 {beat} 次，平均{avgEx >= 0 ? '多赚' : '少赚'} {Math.abs(avgEx * 100).toFixed(1)} 个百分点（逐段 ret 与 benchRet 之差的平均）。</p> : null}
      <details className="skl-fold" open={!narrow}>
        <summary>每个窗口的小图</summary>
        <p className="skl-note">灰底 = 持有期间；实线 = {code ?? '标的'}，{benchBars ? `虚线 = ${benchSeries?.name ?? benchBars.name}（对照）；` : ''}曲线以进场日为 1 重新起算，前后各多画 {MARGIN} 个交易日。</p>
      <ul className="skl-minis" data-testid="kline-windows">
        {windows.map((w, i) => {
          const c = w.close
          const text = c ? `这段 ${signedPct(c.ret)}，一直持有 ${signedPct(c.benchRet)}` : '持有中，还没有结果'
          const idx = trades.indexOf(w.close ?? w.open)
          const on = selected != null && (selected === idx || selected === trades.indexOf(w.open))
          return (
            <li key={`${w.from}-${i}`} className="skl-mini" data-selected={on ? 'true' : undefined}>
              <button type="button" className="skl-link" onClick={() => pickWindow(i)}>{w.from} → {w.to ? (w.to.slice(0, 4) === w.from.slice(0, 4) ? w.to.slice(5) : w.to) : '持有中'}</button>
              <Mini closes={closes} bench={benchCloses} from={w.from} to={w.to} retText={text} />
              <span className="skl-mini__ret">{text}</span>
            </li>
          )
        })}
      </ul>
      </details>
      {selected != null && trades[selected] ? (() => {
        const w = windows.find(x => trades.indexOf(x.open) === selected || (x.close && trades.indexOf(x.close) === selected))
        const c = w?.close ?? null, o = w?.open ?? trades[selected]
        const t = c ?? o
        return (
          <section ref={whyRef} className="skl-why" aria-label="这个窗口的说明" data-testid="kline-why">
            <h4>{c ? `${tradeDay(o)} 换入 → ${tradeDay(c)} 换出` : `${SIDE_LABEL[t.side]}：${tradeDay(t)}`}</h4>
            {c ? <p><b>换入（{tradeDay(o)}）：</b>{o.reason}</p> : null}
            <p><b>{c ? `换出（${tradeDay(c)}）` : '原因'}：</b>{t.reason}</p>
            <p>{retLine(t)}{t.price != null ? `；成交价 ${fmtPrice(t.price)}` : ''}</p>
          </section>
        )
      })() : null}
      <TradeTable trades={trades} positions={track.positions} selected={selected == null ? [] : [selected, ...windows.filter(w => w.close && trades.indexOf(w.close) === selected).map(w => trades.indexOf(w.open))]} onSelect={setSelected} />
    </div>
  )
}
