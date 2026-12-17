/** 与 scripts/lib/stress-signal.mjs MIN_COMPONENTS 一致；展示用，不改计算。 */
export const STRESS_MIN_COMPONENTS = 8

/** 展示相位：分项不足 / 过期 / 当日触线 / 延续期 / 未触发。不改阈值，只解释 latest。 */
export type StressPhase = 'insufficient' | 'stale' | 'cross' | 'carry' | 'off'
export const STRESS_PHASE_LABEL: Record<StressPhase, string> = {
  insufficient: '分项不足',
  stale: '已过期',
  cross: '当日触线',
  carry: '延续期内',
  off: '未触发',
}

export type LatestLike = { share: number | null; n: number; triggered: boolean; on: boolean }

/** 主读数缺失或有效分项少于门槛时，不能按 0% 或未触发解读。 */
export function stressPhase(
  latest: LatestLike,
  opts: { minComponents?: number; stale?: boolean } = {},
): StressPhase {
  const minN = opts.minComponents ?? STRESS_MIN_COMPONENTS
  if (latest.share === null || latest.n < minN) return 'insufficient'
  if (opts.stale) return 'stale'
  if (latest.triggered) return 'cross'
  if (latest.on) return 'carry'
  return 'off'
}

export function stressObsLabel(latest: LatestLike): string {
  return STRESS_PHASE_LABEL[stressPhase(latest)]
}

export function stressPercent(share: number | null | undefined): string {
  return share == null ? '—' : Number((share * 100).toFixed(1)) + '%'
}
