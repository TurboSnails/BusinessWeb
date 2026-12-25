// 2026-12-26 第二十五批：电脑粗算看着离便宜价只差一两成的十九家（A 股十三家、港股四家、美国两家；福耀玻璃 A 股、港股各一份，共二十份）。
// 选法：没细看过的公司里按差多少排，取生意好懂、市值大的；券商四家一起看，免得一家一个尺度。
// 套用方式同 priority.ts；报告：public/research/near-refresh-2026-12-26/。三档由两边各算一遍，不同的地方写在 README 里。
import type { HoldingStudy } from './holdings'

export const NEAR_REVIEW_DATE = '2026-12-26'
export const NEAR_REPORT = 'research/near-refresh-2026-12-26/index.html'

export type NearRow = Omit<HoldingStudy, 'report' | 'reviewedAt'>
export { cninfo, hkex, sec } from './priorityBlue.ts'
