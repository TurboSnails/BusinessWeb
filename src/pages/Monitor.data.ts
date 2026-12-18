export type TabId = 'overview' | 'us-market' | 'cn-market' | 'us' | 'cn' | 'hk' | 'market-cycle' | 'cycles' | 'method'

export const TABS = [
  { id: 'overview', label: '风险总览' },
  { id: 'us-market', label: '美股市场', group: '市场', shortLabel: '美股' },
  { id: 'cn-market', label: '中国市场', group: '市场', shortLabel: '中国市场' },
  { id: 'us', label: '美国宏观', group: '宏观', shortLabel: '美国' },
  { id: 'cn', label: '中国宏观', group: '宏观', shortLabel: '中国宏观' },
  { id: 'hk', label: '港股宏观', group: '宏观', shortLabel: '港股' },
  { id: 'market-cycle', label: '牛熊周期', group: '周期' },
  { id: 'cycles', label: '周期位置', group: '周期' },
  { id: 'method', label: '方法' },
] satisfies { id: TabId; label: string; group?: string; shortLabel?: string }[]

// 搜索索引继续使用完整的 TABS 和原有深链接。一级入口以各组的默认子页为值。
export const AREAS = [
  { id: 'overview', label: '风险总览' },
  { id: 'us', label: '地区数据' },
  { id: 'market-cycle', label: '经济周期' },
  { id: 'method', label: '方法' },
] as const
export const REGIONS = (['us', 'cn', 'hk', 'us-market', 'cn-market'] as const)
  .map(id => ({ id, label: TABS.find(t => t.id === id)!.label }))
export const CYCLES = TABS.filter(t => t.id === 'market-cycle' || t.id === 'cycles')
