export type TabId = 'valuation' | 'spread' | 'bogle'

export const TABS = [
  { id: 'valuation', label: '估值位置' },
  { id: 'spread', label: '股债息差' },
  { id: 'bogle', label: '伯格预期收益' },
] satisfies { id: TabId; label: string; group?: string; shortLabel?: string }[]
