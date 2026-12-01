export type TabId = 'companies' | 'lookup' | 'pool' | 'watch' | 'method' | 'notes'

export const TABS: { id: Exclude<TabId, 'pool'>; label: string }[] = [
  { id: 'companies', label: '公司库' },
  { id: 'lookup', label: '个股查询' },
  { id: 'method', label: '研究方法' },
  { id: 'notes', label: '配置笔记' },
  // 历史买卖价位与“潜力标的”和书的“不荐股”相悖，只留存档，放最后
  { id: 'watch', label: '历史价位（存档）' },
]

export const MARKETS = [
  { id: 'us', label: '标普500' },
  { id: 'ndx', label: '纳指100' },
  { id: 'adr', label: '美股非标普' },
  { id: 'hk', label: '港股' },
  { id: 'cn', label: '沪深' },
] as const

export const COMPANY_VIEWS = [
  { id: 'list', label: '评级列表' },
  { id: 'lynch', label: '林奇分类' },
  { id: 'combined', label: '综合筛选' },
  { id: 'overview', label: '覆盖与进度' },
] as const

export const NOTE_VIEWS = [
  { id: 'framework', label: '投资框架' },
  { id: 'v6', label: '家庭组合 v6' },
] as const
