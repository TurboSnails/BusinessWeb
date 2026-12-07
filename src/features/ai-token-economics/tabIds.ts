/** 页签 id（页面与各页签组件共用，避免组件反向引用页面文件） */
export const ATE_TABS = ['overview', 'usage', 'openrouter', 'rivals', 'price', 'middle', 'cloud', 'gpu', 'memory', 'labs', 'invest'] as const
export type AteTab = typeof ATE_TABS[number]

/** 中间层页签里的子视图 */
export const MIDDLE_SEGS = ['inference', 'data'] as const
export type MiddleSeg = typeof MIDDLE_SEGS[number]

/** 2026-12-05 改版前的页签 id → 新位置（旧链接仍能打开对应内容） */
export const LEGACY_TABS: Record<string, { tab: AteTab; seg?: MiddleSeg; section?: string }> = {
  inference: { tab: 'middle', seg: 'inference' },
  data: { tab: 'middle', seg: 'data' },
  margin: { tab: 'overview', section: 'ate-risk' },
}
