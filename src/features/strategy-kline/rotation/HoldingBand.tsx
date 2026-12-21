import React, { useMemo } from 'react'
import { useElementWidth } from '../../../hooks/useElementWidth'
import { pct, signedPct } from '../model'
import type { BarSeries, Day, RotationPeriod, StrategyTrack } from '../types'
import { backdropLine, dayMs, lanesOf, outcomeOf, periodEndMs, type Lane } from './model'

const LANE_H = 13, BAND_H = 22, BACK_H = 84, AXIS_H = 18
const lanePad = (lanes: Lane[] | null): number => (lanes ? 92 : 12)
// 去掉「大盘」前缀、最多 7 个字，加宽左栏后首字不会被裁
const shortName = (s: string): string => { const t = s.replace(/^大盘/, ''); return t.length > 7 ? `${t.slice(0, 7)}…` : t }

interface Run { lane: number; from: number; to: number; weight: number }

/** 持仓色带（纯 SVG）：上方是背景基准行情（有就画，没有就省略），下方是每期持仓。
 *  标的不多（≤12，如风格腿）→ 每个标的一条泳道，持有的区间画成带，深浅 = 权重；
 *  标的很多（如每期 20 只转债、名单天天换）→ 整期一格，按这一期收益涨跌上色。点图选期次。 */
export function HoldingBand({ periods, bars, more = [], divs, benchName, openEnd, selected, onSelect, redUp, outcomeOpen = false, caption }: {
  periods: RotationPeriod[]; bars: BarSeries | null; more?: BarSeries[]; divs?: StrategyTrack['overlays']; benchName: string | null; openEnd: Day | null
  selected: number; onSelect: (i: number) => void; redUp: boolean
  /** 前推只有读数：色带一律不涂涨跌色 */
  outcomeOpen?: boolean
  /** 背景行情图注（如「未复权原价，仅看价格走势」） */
  caption?: string
}): JSX.Element | null {
  const [ref, width] = useElementWidth<HTMLDivElement>(320)
  const lanes = useMemo(() => lanesOf(periods), [periods])
  const geo = useMemo(() => {
    if (!periods.length) return null
    const starts = periods.map(p => dayMs(p.from))
    const ends = periods.map(p => periodEndMs(p, openEnd))
    return { starts, ends, d0: starts[0], d1: Math.max(...ends) }
  }, [periods, openEnd])
  // 背景行情：一只或两只，各自按窗口起点折成 1，才放得进同一个纵轴
  const lines = useMemo(() => {
    if (!geo) return []
    return [bars, ...more].flatMap((b, k) => {
      const pts = backdropLine(b, geo.d0, geo.d1)
      if (!pts || !b) return []
      const base = pts[0][1]
      return [{ code: b.code, name: b.name, k, pts: pts.map(([t, v]) => [t, v / base] as [number, number]) }]
    })
  }, [bars, more, geo])
  const back = lines.length ? lines : null
  const runs = useMemo<Run[]>(() => {
    if (!lanes || !geo) return []
    const idx = new Map(lanes.map((l, i) => [l.code, i]))
    const out: Run[] = []
    const open = new Map<number, Run>()
    periods.forEach((p, pi) => {
      const here = new Set<number>()
      for (const k of p.picks) {
        const lane = idx.get(k.code)!
        here.add(lane)
        const cur = open.get(lane)
        if (cur && cur.weight === k.weight && cur.to === geo.starts[pi]) cur.to = geo.ends[pi]
        else { const r = { lane, from: geo.starts[pi], to: geo.ends[pi], weight: k.weight }; out.push(r); open.set(lane, r) }
      }
      for (const lane of [...open.keys()]) if (!here.has(lane)) open.delete(lane)
    })
    return out
  }, [lanes, periods, geo])
  if (!geo) return null
  const pl = lanePad(lanes), pr = 8
  const iw = Math.max(width - pl - pr, 50)
  // 单个标的、全程同一权重（一直持有不调仓，如 l098）：不画一整条实心泳道，只留背景行情与分红点
  const staticHold = !!lanes && lanes.length === 1 && runs.length === 1
  const bandH = staticHold ? 0 : lanes ? lanes.length * LANE_H : BAND_H
  const backH = back ? BACK_H : 0
  const h = backH + (back ? 6 : 4) + bandH + AXIS_H
  const span = Math.max(geo.d1 - geo.d0, 1)
  const x = (ms: number): number => pl + ((ms - geo.d0) / span) * iw
  const bandTop = backH + (back ? 6 : 4)
  const paths: string[] = []
  const divDots: Array<{ x: number; y: number; code: string }> = []
  const ends: Array<{ k: number; v: number; y: number }> = []
  let base1: number | null = null
  if (back) {
    const vals = back.flatMap(l => l.pts.map(r => r[1])), lo = Math.min(...vals), hi = Math.max(...vals)
    const y = (v: number): number => 4 + (1 - (v - lo) / Math.max(hi - lo, 1e-9)) * (BACK_H - 8)
    ends.push(...back.map(l => ({ k: l.k, v: l.pts.at(-1)![1], y: y(l.pts.at(-1)![1]) })))
    base1 = y(1)
    for (const l of back) {
      paths.push(l.pts.map((r, i) => `${i ? 'L' : 'M'}${x(r[0]).toFixed(1)},${y(r[1]).toFixed(1)}`).join(''))
      // 分红日（overlays 里 id 形如 div-<code>，只在除息日有点）：画在对应标的那条线上，不连线
      const o = (divs ?? []).find(d => d.id === `div-${l.code}`)
      for (const [day] of o?.points ?? []) {
        const t = dayMs(day)
        if (t < geo.d0 || t > geo.d1) continue
        let a = 0
        for (let i = 0; i < l.pts.length; i++) if (l.pts[i][0] <= t) a = i
        divDots.push({ x: x(t), y: y(l.pts[a][1]), code: l.code })
      }
    }
  }
  const sel = periods[selected]
  const pick = (ev: React.MouseEvent<SVGSVGElement>): void => {
    const box = ev.currentTarget.getBoundingClientRect()
    const px = ev.clientX - box.left
    const ms = geo.d0 + ((px - pl) / iw) * span
    let lo = 0, hi = periods.length - 1, ans = 0
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (geo.starts[mid] <= ms) { ans = mid; lo = mid + 1 } else hi = mid - 1 }
    onSelect(ans)
  }
  const key = (e: React.KeyboardEvent): void => {
    if (e.key === 'ArrowLeft') { e.preventDefault(); onSelect(Math.max(selected - 1, 0)) } else if (e.key === 'ArrowRight') { e.preventDefault(); onSelect(Math.min(selected + 1, periods.length - 1)) }
  }
  const first = periods[0].from, last = periods.at(-1)!.to ?? openEnd ?? periods.at(-1)!.from
  const cls = (p: RotationPeriod): string => `rot-cell rot-cell--${outcomeOpen ? 'open' : outcomeOf(p)}`
  const label = `持仓色带：共 ${periods.length} 期，${first} 起${lanes ? `，${lanes.length} 个标的各一条泳道，深浅是权重` : '，每期一格，按这一期收益涨跌着色'}${sel ? `；当前选中 ${sel.from}` : ''}`
  return (
    <div ref={ref} className="skl-nav rot-band" data-redup={redUp ? 'true' : 'false'} data-testid="rot-band" data-mode={lanes ? 'lanes' : 'cells'}>
      <svg width={width} height={h} viewBox={`0 0 ${width} ${h}`} role="img" aria-label={label} onClick={pick} tabIndex={0} onKeyDown={key}>
        {base1 != null ? <line x1={pl} x2={width - pr} y1={base1} y2={base1} className="skl-nav__seg" /> : null}
        {paths.map((d, k) => <path key={k} d={d} className={`rot-back rot-back--${k}`} fill="none" data-testid="rot-backdrop" />)}
        {ends.map(e => <text key={e.k} x={width - pr - 2} y={Math.max(e.y - 3, 10)} textAnchor="end" className="skl-nav__tick">{e.v.toFixed(2)}×</text>)}
        {divDots.map((d, i) => <circle key={i} cx={d.x} cy={d.y} r={2.5} className="rot-div" data-testid="rot-div" />)}
        {lanes && !staticHold ? lanes.map((l, i) => (
          <g key={l.code}>
            <line x1={pl} x2={width - pr} y1={bandTop + (i + 1) * LANE_H} y2={bandTop + (i + 1) * LANE_H} className="skl-nav__grid" />
            <text x={pl - 4} y={bandTop + i * LANE_H + LANE_H - 3} textAnchor="end" className="skl-nav__tick">{shortName(l.name)}</text>
          </g>
        )) : null}
        {staticHold ? null : lanes
          ? runs.map((r, i) => <rect key={i} x={x(r.from)} y={bandTop + r.lane * LANE_H + 2} width={Math.max(x(r.to) - x(r.from), 1)} height={LANE_H - 4} className="rot-lane" fillOpacity={Math.min(1, 0.3 + r.weight * 2)} />)
          : periods.map((p, i) => <rect key={`${p.decided}-${i}`} x={x(geo.starts[i])} y={bandTop} width={Math.max(x(geo.ends[i]) - x(geo.starts[i]) - 0.5, 1)} height={BAND_H} className={cls(p)} />)}
        {sel ? <rect x={x(geo.starts[selected]) - 1} y={backH ? 0 : bandTop - 2} width={Math.max(x(geo.ends[selected]) - x(geo.starts[selected]), 1) + 2} height={h - AXIS_H - (backH ? 0 : bandTop - 2)} className="rot-sel" data-testid="rot-selected" /> : null}
        <text x={pl} y={h - 4} className="skl-nav__tick">{first}</text>
        <text x={width - pr} y={h - 4} textAnchor="end" className="skl-nav__tick">{last}</text>
      </svg>
      <ul className="skl-legend">
        {back ? back.map(l => <li key={l.code}><i className={`skl-key rot-key--back${l.k}`} />背景：{back.length > 1 ? l.name : benchName ?? l.name}（收盘，{back.length > 1 ? '各自折成 1' : '折线'}）</li>) : null}
        {divDots.length ? <li><i className="skl-key rot-key--div" />分红日（除息日，{divDots.length} 次）</li> : null}
        {lanes
          ? <li><i className="skl-key skl-key--band" />持有区间（越深权重越大）</li>
          : <><li><i className="skl-key rot-key--gain" />这一期涨（{redUp ? '红' : '绿'}）</li><li><i className="skl-key rot-key--loss" />这一期跌（{redUp ? '绿' : '红'}）</li><li><i className="skl-key rot-key--open" />还没有收益读数</li></>}
        {caption && back ? <li className="skl-legend__note">{caption}</li> : null}
        {sel ? <li className="skl-legend__note" role="status" aria-live="polite">选中：{sel.from}，{sel.ret == null ? '无收益读数' : outcomeOpen ? `浮动读数 ${signedPct(sel.ret)}（未满一个月，不计入正式收益）` : `当期 ${signedPct(sel.ret)}`}{sel.picks.length ? `，${sel.picks.length} 个标的，权重合计 ${pct(sel.picks.reduce((s, k) => s + k.weight, 0), 0)}` : ''}</li> : null}
      </ul>
    </div>
  )
}
