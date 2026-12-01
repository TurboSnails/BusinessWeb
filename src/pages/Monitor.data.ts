export type TabId = 'overview' | 'us-market' | 'cn-market' | 'us' | 'cn' | 'hk' | 'market-cycle' | 'cycles' | 'method'

export const TABS = [
  { id: 'overview', label: '温度总览' },
  { id: 'us-market', label: '美股市场', group: '市场', shortLabel: '美股' },
  { id: 'cn-market', label: '中国市场', group: '市场', shortLabel: '中国市场' },
  { id: 'us', label: '美国宏观', group: '宏观', shortLabel: '美国' },
  { id: 'cn', label: '中国宏观', group: '宏观', shortLabel: '中国宏观' },
  { id: 'hk', label: '港股宏观', group: '宏观', shortLabel: '港股' },
  { id: 'market-cycle', label: '牛熊周期', group: '周期' },
  { id: 'cycles', label: '周期位置', group: '周期' },
  { id: 'method', label: '方法' },
] satisfies { id: TabId; label: string; group?: string; shortLabel?: string }[]
