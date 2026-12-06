import { SPEC_V1_3_4 } from './specs/v1.3.4'
import type { StrategySpec } from './types'

/**
 * 说明书版本目录。只有现行版本随页面打包；已归档版本的正文按需加载（每版一个小块），
 * 其他页面（如综合策略页的说明书入口）只引入现行版本。
 *
 * 升级时：新建 specs/vX.Y.Z.ts，把上一版 status 改为 archived；
 * 这里把 CURRENT_SPEC 改成新版本，并在 SPEC_VERSIONS 最前面加一行。章节 id 尽量沿用，便于逐章对比。
 * specs.test.ts 核对这里与 specs/ 下的文件一致。
 */
export const CURRENT_SPEC: StrategySpec = SPEC_V1_3_4

export type SpecVersionInfo = { version: string; date: string }

/** 全部版本，新版本在前（版本选择器用，不含正文） */
export const SPEC_VERSIONS: SpecVersionInfo[] = [
  { version: '1.3.4', date: '2026-12-06' },
  { version: '1.3.3', date: '2026-12-01' },
  { version: '1.3.2', date: '2026-11-30' },
  { version: '1.3.1', date: '2026-11-29' },
  { version: '1.3.0', date: '2026-11-28' },
  { version: '1.2.8', date: '2026-11-26' },
  { version: '1.2.7', date: '2026-11-26' },
  { version: '1.2.6', date: '2026-11-26' },
  { version: '1.2.5', date: '2026-11-26' },
  { version: '1.2.4', date: '2026-11-26' },
  { version: '1.2.3', date: '2026-11-26' },
  { version: '1.2.2', date: '2026-11-26' },
  { version: '1.2.1', date: '2026-11-26' },
  { version: '1.2.0', date: '2026-11-26' },
  { version: '1.1.0', date: '2026-11-25' },
  { version: '1.0.7', date: '2026-11-25' },
  { version: '1.0.6', date: '2026-11-25' },
  { version: '1.0.5', date: '2026-11-25' },
  { version: '1.0.4', date: '2026-11-25' },
  { version: '1.0.3', date: '2026-11-25' },
  { version: '1.0.2', date: '2026-11-25' },
  { version: '1.0.1', date: '2026-11-25' },
  { version: '1.0.0', date: '2026-11-25' },
]

/** 去掉 v 前缀 */
export function normalizeVersion(version: string): string {
  return version.replace(/^v/i, '')
}

/** 语义化版本从新到旧排序用 */
export function compareVersionsDesc(a: string, b: string): number {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return (pb[i] ?? 0) - (pa[i] ?? 0)
  return 0
}

/** 每个版本文件只导出一个 SPEC_Vx_y_z 常量 */
export function specFromModule(module: Record<string, unknown>): StrategySpec {
  const spec = Object.values(module).find(value => value && typeof value === 'object' && 'sections' in value)
  if (!spec) throw new Error('说明书版本文件没有导出说明书')
  return spec as StrategySpec
}

export const specPath = (version: string): string => `./specs/v${version}.ts`

const LOADERS = import.meta.glob<Record<string, unknown>>('./specs/v*.ts')

/** 按版本号加载正文；现行版本直接返回，不认识的版本返回 null。 */
export async function loadSpec(version: string): Promise<StrategySpec | null> {
  const v = normalizeVersion(version)
  if (v === CURRENT_SPEC.version) return CURRENT_SPEC
  const loader = LOADERS[specPath(v)]
  return loader ? specFromModule(await loader()) : null
}
