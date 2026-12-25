export interface RecentStudy { id: string; date: string; status: 'pass' | 'partial' | 'fail' | 'note'; title: string; href: string }

/** 首页「我最近在研究」：最近做完的 3 件事，手写一句外行能懂的问题和答案，新的在前（日期和去处由 Home.test.tsx 核对） */
export const RECENT_STUDIES: readonly RecentStudy[] = [
  { id: 'company-reviews', date: '2026-12-26', status: 'note', title: '又看完 52 家公司的财报。有便宜到能买的吗？还没有', href: '/research-notes?tab=companies' },
  { id: 'short-term', date: '2026-12-23', status: 'fail', title: '短线追热门股能赚钱吗？试了 10 种做法，一种都不行', href: '/invest/short-term-theme' },
  { id: 'split-money', date: '2026-12-22', status: 'note', title: '钱该怎么分？把以前的做法从头重算一遍，定下了分法', href: '/invest/my-rules#ip-owner-plan-domestic-title' },
]
