export type TabId = 'valuation' | 'spread' | 'bogle' | 'lookthrough'

export const TABS = [
  { id: 'valuation', label: '估值位置' },
  { id: 'spread', label: '股债息差' },
  { id: 'bogle', label: '伯格预期收益' },
  { id: 'lookthrough', label: '红利低波穿透' },
] satisfies { id: TabId; label: string; group?: string; shortLabel?: string }[]
