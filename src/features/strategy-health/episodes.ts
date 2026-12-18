// 落后与回撤事件：把已验证、升序的正式观测路径切成"触发后持续到解除"的段。纯函数，无前视。
import { LIMITS, type Episode } from './alertTypes'
import type { TrailPoint } from './metrics'

const TOL = 1e-12 // 幅度边界的浮点误差，与 measure 的 EPS 一致
const DAY_MS = 86_400_000

function dayNumber(date: string): number {
  return Math.round(Date.parse(date) / DAY_MS)
}

// sign 判定是否处于落后/回撤（<0）；pick 取幅度（负小数）。behind 的幅度是累计收益差，不是相对净值。
function scan(
  kind: Episode['kind'],
  trail: readonly TrailPoint[],
  sign: (p: TrailPoint) => number,
  pick: (p: TrailPoint) => number,
  limit: number,
): Episode[] {
  const out: Episode[] = []
  let anchor = 0 // 最近一次不落后/高点的观测下标
  let triggered = -1
  let worst = 0
  let worstIdx = -1
  const build = (endIdx: number | null, last: number): Episode => ({
    kind,
    anchor: trail[anchor].date,
    triggered: trail[triggered].date,
    triggerValue: pick(trail[triggered]),
    ended: endIdx === null ? null : trail[endIdx].date,
    worst,
    worstDate: trail[worstIdx].date,
    current: endIdx === null ? pick(trail[last]) : 0,
  })
  for (let i = 0; i < trail.length; i++) {
    if (sign(trail[i]) >= 0) {
      if (triggered >= 0) out.push(build(i, i - 1))
      anchor = i
      triggered = -1
      worst = 0
      worstIdx = -1
      continue
    }
    const v = pick(trail[i])
    if (worstIdx < 0 || v < worst) {
      worst = v
      worstIdx = i
    }
    if (triggered < 0 && (-v >= limit - TOL || dayNumber(trail[i].date) - dayNumber(trail[anchor].date) >= LIMITS.days)) {
      triggered = i
    }
  }
  if (triggered >= 0) out.push(build(null, trail.length - 1))
  return out
}

export function episodes(trail: readonly TrailPoint[]): Episode[] {
  if (!trail.length) return []
  const all = [
    ...scan('behind', trail, p => p.relative, p => p.strategy - p.benchmark, LIMITS.behind),
    ...scan('drawdown', trail, p => p.drawdown, p => p.drawdown, LIMITS.drawdown),
  ]
  const rank = (e: Episode) => (e.kind === 'behind' ? 0 : 1)
  return all.sort((a, b) => (a.triggered === b.triggered ? rank(a) - rank(b) : a.triggered < b.triggered ? 1 : -1))
}
