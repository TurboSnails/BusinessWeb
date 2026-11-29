// 测试与脚本用：一次性引入全部版本正文。页面代码不要引入本文件（会把全部版本打进同一个块），
// 用 ./index 的 CURRENT_SPEC / loadSpec。
import { compareVersionsDesc, normalizeVersion, specFromModule } from './catalog'
import type { StrategySpec } from './types'

const modules = import.meta.glob<Record<string, unknown>>('./specs/v*.ts', { eager: true })

/** 全部版本，新版本在前 */
export const STRATEGY_SPECS: StrategySpec[] = Object.values(modules)
  .map(specFromModule)
  .sort((a, b) => compareVersionsDesc(a.version, b.version))

export function currentSpec(specs: StrategySpec[] = STRATEGY_SPECS): StrategySpec {
  return specs.find(spec => spec.status === 'current') ?? specs[0]
}

export function findSpec(version: string | null | undefined, specs: StrategySpec[] = STRATEGY_SPECS): StrategySpec | null {
  if (!version) return null
  return specs.find(spec => spec.version === normalizeVersion(version)) ?? null
}
