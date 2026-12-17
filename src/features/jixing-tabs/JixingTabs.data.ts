// 「三方平台 · 今天几星」的一级页签：对照微信小程序「今天几星」（银行螺丝钉）的几个主要页面
export const JIXING_TABS = [
  { id: '/jixing', label: '今日星级' },
  { id: '/jixing/table', label: '估值表' },
  { id: '/jixing/threshold', label: '阀值表' },
  { id: '/jixing/map', label: '指数地图' },
  { id: '/jixing/daily', label: '指数日报' },
  { id: '/jixing/global', label: '港股全球' },
  { id: '/jixing/signals', label: '牛熊信号板' },
] as const
export type JixingTab = (typeof JIXING_TABS)[number]['id']

// 七个页签分两组；平铺清单 JIXING_TABS 保持原顺序（搜索索引用）
export const JIXING_TAB_GROUPS: { group: string; ids: readonly JixingTab[] }[] = [
  { group: '估值', ids: ['/jixing', '/jixing/table', '/jixing/threshold', '/jixing/map'] },
  { group: '跟踪', ids: ['/jixing/daily', '/jixing/global', '/jixing/signals'] },
]
