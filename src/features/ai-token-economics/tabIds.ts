/** 页签 id（页面与各页签组件共用，避免组件反向引用页面文件） */
export const ATE_TABS = ['overview', 'usage', 'openrouter', 'rivals', 'price', 'inference', 'data', 'cloud', 'labs', 'margin'] as const
export type AteTab = typeof ATE_TABS[number]
