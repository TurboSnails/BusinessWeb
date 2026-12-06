import React, { useCallback, useMemo, useState } from 'react'
import { Segmented } from '../../components/ui'
import SeriesChart, { type SeriesLine } from './SeriesChart'
import { RANGES, chartData, linearTicks, logTicks, pct, usd, type RangeId, type TechEtfData } from './data'

const MAX_PICK = 6
const DEFAULT_PICK = ['XLK', 'VGT', 'SMH', 'SPY']

/**
 * 选几只基金和 QQQ 比：$10,000 增长（可切对数轴）与回撤两张图，悬停同步。
 * 颜色跟着基金走：选中时占用最小的空闲色槽，取消其他基金时不重新上色。
 */
export default function GrowthPanel({ data }: { data: TechEtfData }): JSX.Element {
  const bench = data.benchmark
  const symbols = data.funds.map(f => f.symbol).filter(s => s !== bench && data.weekly.funds[s])
  const [slots, setSlots] = useState<Record<string, number>>(() => Object.fromEntries(DEFAULT_PICK.filter(s => symbols.includes(s)).map((s, i) => [s, i + 1])))
  const [range, setRange] = useState<RangeId>('10y')
  const [log, setLog] = useState(true)
  const [active, setActive] = useState<number | null>(null)

  const picked = Object.keys(slots).sort((a, b) => slots[a]! - slots[b]!)
  const toggle = (s: string): void => {
    setSlots(cur => {
      if (cur[s]) { const next = { ...cur }; delete next[s]; return next }
      if (Object.keys(cur).length >= MAX_PICK) return cur
      const used = new Set(Object.values(cur))
      let slot = 1
      while (used.has(slot)) slot++
      return { ...cur, [s]: slot }
    })
    setActive(null)
  }

  const chart = useMemo(() => chartData(data, [bench, ...picked], range), [data, bench, picked.join(','), range]) // eslint-disable-line react-hooks/exhaustive-deps
  const growthLines: SeriesLine[] = useMemo(() => (chart?.series ?? []).map(s => ({ symbol: s.symbol, slot: s.symbol === bench ? 0 : slots[s.symbol]!, values: s.growth })), [chart, slots, bench])
  const ddLines: SeriesLine[] = useMemo(() => (chart?.series ?? []).map(s => ({ symbol: s.symbol, slot: s.symbol === bench ? 0 : slots[s.symbol]!, values: s.drawdown })), [chart, slots, bench])
  const growthTicks = useCallback((lo: number, hi: number) => (log ? logTicks(lo, hi) : linearTicks(lo, hi)), [log])
  const ddTicks = useCallback((lo: number) => linearTicks(lo, 0, 4).filter(v => v <= 0), [])
  const onActive = (i: number | null): void => setActive(i)

  const endRows = (chart?.series ?? []).map(s => {
    const g = s.growth.at(-1) ?? null
    let worst = 0
    for (const d of s.drawdown) if (d !== null && d < worst) worst = d
    return { symbol: s.symbol, slot: s.symbol === bench ? 0 : slots[s.symbol]!, end: g, worst }
  })

  return <div className="tec-growth">
    <div className="tec-growth__controls">
      <fieldset className="tec-picker">
        <legend>和 QQQ 比（最多选 {MAX_PICK} 只）</legend>
        <div className="tec-picker__chips">
          {symbols.map(s => {
            const on = !!slots[s]
            return <button key={s} type="button" className="tec-chip" aria-pressed={on} data-slot={on ? slots[s] : undefined}
              disabled={!on && picked.length >= MAX_PICK} onClick={() => toggle(s)}>
              {on && <i className="tec-swatch" data-slot={slots[s]} aria-hidden="true" />}{s}
            </button>
          })}
        </div>
      </fieldset>
      <div className="tec-growth__row">
        <Segmented label="时间范围" value={range} onChange={id => { setRange(id); setActive(null) }} items={RANGES.map(r => ({ id: r.id, label: r.label }))} />
        <label className="tec-check"><input type="checkbox" checked={log} onChange={e => setLog(e.target.checked)} /> 对数纵轴</label>
      </div>
    </div>
    {!chart ? <p className="tec-empty">所选基金在这个区间没有共同数据。</p> : <>
      {chart.clipped && <p className="tec-note">所选基金里最晚成立的那只从 {chart.start} 才有数据，为了从同一天比较，图从 {chart.start} 开始。</p>}
      <ul className="tec-legend" aria-label="图例与区间结果">
        {endRows.map(r => <li key={r.symbol}>
          <i className="tec-swatch" data-slot={r.slot} aria-hidden="true" />
          <strong>{r.symbol}</strong>{r.symbol === bench && <small>基准</small>}
          <span>{r.end === null ? '—' : usd(r.end)}</span>
          <span className="tec-legend__dd">最深 {pct(r.worst, 0)}</span>
        </li>)}
      </ul>
      <h3 className="tec-chart__title">$10,000 从 {chart.start} 起变成多少（分红再投资，周收盘）</h3>
      <SeriesChart dates={chart.dates} lines={growthLines} scale={log ? 'log' : 'linear'} format={usd} tickFormat={usd} ticks={growthTicks}
        label={`$10,000 增长：${chart.start} 至 ${chart.dates.at(-1)}，${endRows.map(r => `${r.symbol} ${r.end === null ? '无数据' : usd(r.end)}`).join('、')}。可用左右方向键逐周查看。`}
        active={active} onActive={onActive} />
      <h3 className="tec-chart__title">回撤：离区间内前高跌了多少</h3>
      <SeriesChart dates={chart.dates} lines={ddLines} scale="linear" format={v => pct(v, 1)} tickFormat={v => pct(v, 0)} ticks={ddTicks} domain={[-0.25, 0]}
        label={`回撤：${chart.start} 至 ${chart.dates.at(-1)}，区间内最深 ${endRows.map(r => `${r.symbol} ${pct(r.worst, 0)}`).join('、')}。`}
        active={active} onActive={onActive} height={{ wide: 220, narrow: 190 }} zeroLine refLine={{ value: -0.25, label: '−25% 参考线' }} />
      <p className="tec-note">回撤图按周收盘算，会比逐日最大回撤浅一点（表里的最大回撤按逐日收盘）。虚线是 −25%：一条常用的回撤参考线（本站作者 2026-12-06 起不再设回撤上限，改为说清最坏会跌多少），可换成你自己能承受的幅度来看。</p>
    </>}
  </div>
}
