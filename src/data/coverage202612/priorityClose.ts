// 2026-12-26 第三十批：电脑粗算离便宜价最近、但还没人按最新财报细看过的五十二家公司（在美国上市的三十七家、港股七家、A 股八家；中国石化、中远海控 A 股、港股各一份，共五十四份）。
// 套用方式同 priority.ts；报告：public/research/close-refresh-2026-12-26/。三档由两边各算一遍，不同的地方写在 README 里。
import type { HoldingStudy } from './holdings'

export const CLOSE_REVIEW_DATE = '2026-12-26'
export const CLOSE_REPORT = 'research/close-refresh-2026-12-26/index.html'

export type CloseRow = Omit<HoldingStudy, 'report' | 'reviewedAt'>
export { cninfo, hkex, sec } from './priorityBlue.ts'
