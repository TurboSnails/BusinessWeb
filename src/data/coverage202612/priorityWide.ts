// 2026-12-26 第二十九批：按 9–10 月旧估价看着已经便宜或很接近便宜、但还没人按最新财报看过的四十四家公司（在美国上市的二十家、A 股二十四家；兖矿能源 A 股、港股各一份，共四十五份）。
// 套用方式同 priority.ts；报告：public/research/wide-refresh-2026-12-26/。三档由两边各算一遍，不同的地方写在 README 里。
import type { HoldingStudy } from './holdings'

export const WIDE_REVIEW_DATE = '2026-12-26'
export const WIDE_REPORT = 'research/wide-refresh-2026-12-26/index.html'

export type WideRow = Omit<HoldingStudy, 'report' | 'reviewedAt'>
export { cninfo, hkex, sec } from './priorityBlue.ts'
