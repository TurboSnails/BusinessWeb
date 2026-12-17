// 「三方平台 · 开盘啦」的一级页签：对照开盘啦 App 行情区的几个标签，每个标签一个子路由、各自一份数据文件
export const KPL_TABS = [
  { id: '/market-mood', label: '市场情绪' },
  { id: '/market-mood/daban', label: '打板' },
  { id: '/market-mood/lhb', label: '龙虎榜' },
  { id: '/market-mood/plates', label: '板块题材' },
  { id: '/market-mood/funds', label: '资金' },
  { id: '/market-mood/abnormal', label: '异动监管' },
  { id: '/market-mood/review', label: '复盘' },
  { id: '/market-mood/rank', label: '人气排行' },
  { id: '/market-mood/auction', label: '竞价尾盘' },
  { id: '/market-mood/disclosure', label: '财报避雷' },
  { id: '/market-mood/timeline', label: '时间线' },
  { id: '/market-mood/holders', label: '持仓两融' },
  { id: '/market-mood/irm', label: '互动问答' },
  { id: '/market-mood/stock', label: '个股' },
] as const
export type KplTab = (typeof KPL_TABS)[number]['id']

// 十四个页签按看盘时要回答的问题分四组；平铺清单 KPL_TABS 保持原顺序（搜索索引用）
export const KPL_TAB_GROUPS: { group: string; ids: readonly KplTab[] }[] = [
  { group: '盘面', ids: ['/market-mood', '/market-mood/review', '/market-mood/rank', '/market-mood/auction', '/market-mood/timeline'] },
  { group: '资金', ids: ['/market-mood/funds', '/market-mood/lhb', '/market-mood/holders'] },
  { group: '板块', ids: ['/market-mood/plates', '/market-mood/daban'] },
  { group: '个股事件', ids: ['/market-mood/stock', '/market-mood/abnormal', '/market-mood/disclosure', '/market-mood/irm'] },
]
