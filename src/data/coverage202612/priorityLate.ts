// 2026-12-26 第二十七批：电脑按旧假设算着不贵、但还没人按最新财报看过的公司，加上大家常买的，共四十家（美国二十四家、A 股十二家、港股四家）。
// 套用方式同 priority.ts；报告：public/research/late-refresh-2026-12-26/。三档由两边各算一遍，不同的地方写在 README 里。
import type { HoldingStudy } from './holdings'

export const LATE_REVIEW_DATE = '2026-12-26'
export const LATE_REPORT = 'research/late-refresh-2026-12-26/index.html'

export type LateRow = Omit<HoldingStudy, 'report' | 'reviewedAt'>
export { cninfo, hkex, sec } from './priorityBlue.ts'
