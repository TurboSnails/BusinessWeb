export type TabId = 'overview' | 'stocks' | 'industries' | 'trend' | 'etf' | 'guide'

export const TABS = [
  { id: 'overview', label: '总览' },
  { id: 'stocks', label: '个股' },
  { id: 'industries', label: '行业' },
  { id: 'trend', label: '走势' },
  { id: 'etf', label: 'ETF' },
  { id: 'guide', label: '口径说明' },
] satisfies { id: TabId; label: string; group?: string; shortLabel?: string }[]
