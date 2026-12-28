import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useMinuteClock } from '../../utils/useMinuteClock'
import { allMarkets, dayBands, MARKET_NAME, type Market } from './markets'
import { phaseAt } from './sky'
import { SkyFace } from './SkyFace'
import './dayTrack.css'

const MARKETS: Market[] = ['cn', 'hk', 'us']
const DAY_MIN = 1440
const pct = (minute: number): number => minute / DAY_MIN * 100
/** 太阳一天的高低：正午最高，半夜最低 */
const height = (minute: number): number => 50 + 40 * Math.cos(minute / DAY_MIN * 2 * Math.PI)
const CURVE = Array.from({ length: 49 }, (_, i) => `${i ? 'L' : 'M'}${(i / 48 * 1000).toFixed(1)} ${height(i / 48 * DAY_MIN).toFixed(2)}`).join('')
const place = (left: number, top?: number): React.CSSProperties => ({ left: `${left}%`, ...(top === undefined ? {} : { top: `${top}%` }) })
const span = (from: number, to: number): React.CSSProperties => ({ left: `${from}%`, width: `${to - from}%` })
const clock = (minute: number): string => `${Math.floor(minute / 60)}:${String(minute % 60).padStart(2, '0')}`

/**
 * 日轨：访客本机的一天。太阳走在曲线上，下面三条是三地股市开盘的时段。
 * 太阳可以拖（也能用方向键），看别的时刻谁在开盘；松手后自己走回现在。
 */
export function DayTrack({ onPreview }: { onPreview?: (minute: number | null) => void }): JSX.Element {
  const now = useMinuteClock()
  const nowMinute = now.getHours() * 60 + now.getMinutes()
  const [held, setHeld] = useState<number | null>(null)
  const back = useRef(0)
  const minute = held ?? nowMinute
  const day = now.toDateString()
  // 时段一天只变一次，不必每分钟重算
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const bands = useMemo(() => MARKETS.map(m => ({ market: m, spans: dayBands(m, now) })), [day])
  const states = useMemo(() => {
    const at = new Date(now)
    if (held !== null) at.setHours(Math.floor(held / 60), held % 60, 0, 0)
    return allMarkets(at)
  }, [now, held])

  const move = (next: number | null) => { setHeld(next); onPreview?.(next) }
  const release = () => {
    window.clearTimeout(back.current)
    back.current = window.setTimeout(() => move(null), 1600)
  }
  useEffect(() => () => window.clearTimeout(back.current), [])

  const open = states.filter(s => s.state === 'open').map(s => s.name)
  const say = open.length ? `${open.join('、')}开盘中` : '三地都没开盘'
  return (
    <div className="daytrack" data-held={held !== null || undefined}>
      <p className="daytrack__say"><b>{clock(minute)}</b><span>{held === null ? '你这里的现在' : '松手回到现在'}</span></p>
      <div className="daytrack__arc">
        <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
          <path className="daytrack__curve" d={CURVE} />
          <line className="daytrack__horizon" x1="0" x2="1000" y1="50" y2="50" />
        </svg>
        <span className="daytrack__now" style={place(pct(minute))} aria-hidden="true" />
        <span className="daytrack__sun" style={place(pct(minute), height(minute))}><SkyFace night={phaseAt(Math.floor(minute / 60)) === 'night'} size={38} /></span>
        <input
          className="daytrack__range" type="range" min={0} max={DAY_MIN - 1} step={10} value={minute}
          aria-label="拖动太阳，看别的时刻" aria-valuetext={`${clock(minute)}，${say}`}
          onChange={e => { window.clearTimeout(back.current); move(Number(e.target.value)) }}
          onPointerUp={release} onKeyUp={release} onBlur={release}
        />
      </div>
      {bands.map(({ market, spans }, i) => (
        <React.Fragment key={market}>
          <p className="daytrack__name" data-open={states[i].state === 'open' || undefined}><b>{MARKET_NAME[market]}</b>{states[i].label}{held === null && <small>{states[i].next}</small>}</p>
          <span className="daytrack__rail" data-open={states[i].state === 'open' || undefined} aria-hidden="true">{spans.map(b => <i key={b.from} style={span(b.from, b.to)} />)}</span>
        </React.Fragment>
      ))}
    </div>
  )
}
