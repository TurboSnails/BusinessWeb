// 「三方平台 · 同花顺」的一级页签：对照同花顺 App 的几个数据区，每个页签一个子路由、各自一份数据文件
export const THS_TABS = [
  { id: '/ths-mood', label: '市场情绪' },
  { id: '/ths-mood/market', label: '市场' },
  { id: '/ths-mood/cbond', label: '可转债' },
  { id: '/ths-mood/datacenter', label: '数据中心' },
  { id: '/ths-mood/hk', label: '港股通与AH' },
  { id: '/ths-mood/etf', label: 'ETF资金' },
  { id: '/ths-mood/screener', label: '技术选股' },
  { id: '/ths-mood/industry', label: '行业景气' },
] as const
export type ThsTab = (typeof THS_TABS)[number]['id']

// 八个页签分三组；平铺清单 THS_TABS 保持原顺序（搜索索引用）
export const THS_TAB_GROUPS: { group: string; ids: readonly ThsTab[] }[] = [
  { group: '盘面', ids: ['/ths-mood', '/ths-mood/market', '/ths-mood/datacenter'] },
  { group: '品种与资金', ids: ['/ths-mood/cbond', '/ths-mood/hk', '/ths-mood/etf'] },
  { group: '选股', ids: ['/ths-mood/screener', '/ths-mood/industry'] },
]
