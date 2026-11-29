import { CURRENT_SPEC, normalizeVersion } from './catalog'
import type { StrategySpec } from './types'

// 只引入现行版本；已归档版本用 loadSpec 按需加载，全部版本一次性引入见 ./all（测试用）。
export { CURRENT_SPEC, SPEC_VERSIONS, loadSpec, type SpecVersionInfo } from './catalog'

/** 不传列表时返回现行版本 */
export function currentSpec(specs?: StrategySpec[]): StrategySpec {
  if (!specs) return CURRENT_SPEC
  return specs.find(spec => spec.status === 'current') ?? specs[0]
}

export function findSpec(version: string | null | undefined, specs: StrategySpec[]): StrategySpec | null {
  if (!version) return null
  return specs.find(spec => spec.version === normalizeVersion(version)) ?? null
}
