import { useElementWidth } from '../../hooks/useElementWidth'
import { bucketOf, type CapePoint } from './capeStats'

const H = 230
const PAD = { l: 44, r: 14, t: 16, b: 34 }

/** 每个月一个点：横轴为当月 CAPE，纵轴为此后 10 年实际年化总回报；与现在同一估值档的月份加深，竖线为最新 CAPE */
export default function CapeScatter({ points }: { points: CapePoint[] }): JSX.Element | null {
  const [boxRef, measured] = useElementWidth<HTMLElement>(640)
  const W = Math.max(280, measured)
  const done = points.filter((p): p is [string, number, number] => p[2] !== null)
  if (done.length < 120) return null
  const cur = points[points.length - 1]
  const [lo, hi] = bucketOf(cur[1])
  const xMax = Math.max(50, Math.ceil(Math.max(...points.map(p => p[1])) / 5) * 5)
  const yVals = done.map(p => p[2] * 100)
  const yMin = Math.floor(Math.min(...yVals) / 5) * 5, yMax = Math.ceil(Math.max(...yVals) / 5) * 5
  const x = (c: number) => PAD.l + (c / xMax) * (W - PAD.l - PAD.r)
  const y = (r: number) => PAD.t + (1 - (r - yMin) / (yMax - yMin)) * (H - PAD.t - PAD.b)
  const xTicks = Array.from({ length: Math.floor(xMax / 10) + 1 }, (_, i) => i * 10)
  const yTicks = Array.from({ length: Math.floor((yMax - yMin) / 5) + 1 }, (_, i) => yMin + i * 5)
  const curX = x(cur[1])
  const nearRight = curX > W - 150
  return (
    <figure className="macro-long macro-cape" ref={boxRef}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" className="macro-cape__svg"
        aria-label={`标普 500 自 ${done[0][0]} 起每个月的 CAPE 与此后 10 年实际年化总回报散点图；CAPE 越高，此后 10 年回报大体越低；最新 CAPE ${cur[1].toFixed(1)}（${cur[0]}）`}>
        {yTicks.map(t => (
          <g key={t}>
            <line className={t === 0 ? 'macro-cape__zero' : 'macro-cape__grid'} x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} />
            <text className="macro-long__axis" x={PAD.l - 6} y={y(t) + 4} textAnchor="end">{t}%</text>
          </g>
        ))}
        {xTicks.map(t => <text key={t} className="macro-cape__tick" x={x(t)} y={H - PAD.b + 16} textAnchor="middle">{t}</text>)}
        <text className="macro-cape__tick" x={W - PAD.r} y={H - 4} textAnchor="end">CAPE（倍）→</text>
        {done.map(p => <circle key={p[0]} className={`macro-cape__dot${p[1] >= lo && p[1] < hi ? ' is-near' : ''}`} cx={x(p[1])} cy={y(p[2] * 100)} r={1.6} />)}
        <line className="macro-cape__now" x1={curX} x2={curX} y1={PAD.t - 6} y2={H - PAD.b} />
        <text className="macro-cape__now-label" x={nearRight ? curX - 6 : curX + 6} y={PAD.t + 6} textAnchor={nearRight ? 'end' : 'start'}>现在 {cur[1].toFixed(1)}（{cur[0]}）</text>
      </svg>
      <p className="macro-muted macro-cycle__chart-note">
        每个点是一个月：横轴是当月 CAPE，纵轴是此后 10 年扣除通胀、股息再投资后的年化回报（{done[0][0]} 至 {done[done.length - 1][0]} 起算）。
        深色点是与现在同一估值档（CAPE {hi === Infinity ? `≥ ${lo}` : `${lo}–${hi}`}）的月份。相邻月份的 10 年窗口几乎重叠，点多不等于样本多。
      </p>
    </figure>
  )
}
