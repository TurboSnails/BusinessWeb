export type TabId = 'valuation' | 'spread'

export const TABS = [
  { id: 'valuation', label: '估值位置' },
  { id: 'spread', label: '股债息差' },
] satisfies { id: TabId; label: string; group?: string; shortLabel?: string }[]
