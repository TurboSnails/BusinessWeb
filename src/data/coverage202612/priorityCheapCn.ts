// 2026-12-25 第二十二批：电脑拿「它自己过去四年的贵贱」粗算、看着离便宜价 10% 以内的 A 股公司二十七家，其中券商十四家。
// 选法：看结果之前按规则定名单（src/data/roughPrice.json 里没细看过的 A 股，粗算便宜价不低于现价九成），没有再挑。
// 套用方式同 priority.ts；报告：public/research/cheap-cn-refresh-2026-12-25/。
// 三档由两边各算一遍：一边只看事实底稿，另一边逐项核对假设，不同的地方写在 README 里。
import type { HoldingStudy } from './holdings'

export const CHEAP_CN_REVIEW_DATE = '2026-12-25'
export const CHEAP_CN_REPORT = 'research/cheap-cn-refresh-2026-12-25/index.html'

export type CheapCnRow = Omit<HoldingStudy, 'report' | 'reviewedAt'>
export { cninfo, hkex } from './priorityBlue.ts'
