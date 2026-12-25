// 2026-12-25 第二十四批：电脑粗算看着离便宜价不远的十四家（在美国上市六家、A 股八家），再加建滔集团、建滔积层板、华虹宏力（两地）。
// 选法：没细看过的公司里，粗算便宜价比现价低两成以内的按差多少排，取生意好懂、市值大的；建滔和华虹是因为 12 月的旧结论用了高处的利润、还没算新募的钱。
// 套用方式同 priority.ts；报告：public/research/next-refresh-2026-12-25/。三档由两边各算一遍，不同的地方写在 README 里。
import type { HoldingStudy } from './holdings'

export const NEXT_REVIEW_DATE = '2026-12-25'
export const NEXT_REPORT = 'research/next-refresh-2026-12-25/index.html'

export type NextRow = Omit<HoldingStudy, 'report' | 'reviewedAt'>
export { cninfo, hkex, sec } from './priorityBlue.ts'
