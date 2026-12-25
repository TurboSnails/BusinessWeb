// 2026-12-26 第二十六批：电脑粗算看着离便宜价只差两成左右的二十家（A 股十六家、美国两家、港股香港中华煤气；百胜中国美股、港股各一份，共二十一份）。
// 选法：没细看过的公司里按差多少排，从头往下取，只跳过证券公司（上一批刚一起看过四家）。
// 套用方式同 priority.ts；报告：public/research/mid-refresh-2026-12-26/。三档由两边各算一遍，不同的地方写在 README 里。
import type { HoldingStudy } from './holdings'

export const MID_REVIEW_DATE = '2026-12-26'
export const MID_REPORT = 'research/mid-refresh-2026-12-26/index.html'

export type MidRow = Omit<HoldingStudy, 'report' | 'reviewedAt'>
export { cninfo, hkex, sec } from './priorityBlue.ts'
