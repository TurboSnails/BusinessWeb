export type TabId = 'overview' | 'industry' | 'screening' | 'allocation' | 'dashboard' | 'calendar' | 'sentiment' | 'review'

export const TABS: { id: TabId; label: string }[] = [
  { id: 'overview', label: '总览' },
  { id: 'industry', label: '产业趋势' },
  { id: 'screening', label: '选股流程' },
  { id: 'allocation', label: '配置与纪律' },
  { id: 'dashboard', label: '风险仪表盘' },
  { id: 'calendar', label: '日历与财报' },
  { id: 'sentiment', label: '情绪工具' },
  { id: 'review', label: '年度复盘' }
]
