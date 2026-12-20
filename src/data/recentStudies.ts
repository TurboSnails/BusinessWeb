import type { LabStudy } from '../pages/StrategyLab.data'

export type RecentStudy = Pick<LabStudy, 'id' | 'tab' | 'date' | 'status' | 'title'>

/** 首页「我最近在研究」：LAB_STUDIES 按日期倒序的前 3 条（Home.test.tsx 校验一致） */
export const RECENT_STUDIES: readonly RecentStudy[] = [
  { id: 'lab-qqq-spy-pe', tab: 'late', date: '2026-12-16', status: 'fail', title: 'QQQ 比 SPY 贵得多，是大盘高估的信号吗？估值差、均线与 QQQ 防守七组检验' },
  { id: 'lab-optimization', tab: 'vol', date: '2026-12-16', status: 'note', title: '第三阶段策略优化：五组改动，哪些值得继续验证？' },
  { id: 'lab-multi-factor-combo-us', tab: 'vol', date: '2026-12-16', status: 'fail', title: '美股三维组合：仓位、股票放什么、闲钱放哪里，合起来能不能比现在更好？' },
]

/** 与 StrategyLab.data 的 labSearch(routeOfStudyTab(tab)) 同口径（Home.test.tsx 对拍），避免运行时引入整份研究数据 */
export const recentStudyHref = (s: RecentStudy): string =>
  `/invest/strategy-lab?tab=${s.tab === 'audit' ? 'method' : s.tab}#${s.id}`
