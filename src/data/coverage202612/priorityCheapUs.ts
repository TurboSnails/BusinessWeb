// 2026-12-25 第二十一批：电脑拿「它自己过去四年的贵贱」粗算、看着离便宜价 10% 以内的美国公司三十六家（房东类公司不算）。
// 起因：公司库里还有一千多家没按最新财报重看，先用同一把尺子（scripts/lib/rough-price.mjs）量一遍，把看着最便宜的挑出来逐家细看。
// 选法：看结果之前按规则定名单，没有再挑。套用方式同 priority.ts；报告：public/research/cheap-us-refresh-2026-12-25/。
// 名单用的是第一版粗算；后来规则改严（一次性的钱、往年高倍数都打折），三十六家里只有九家仍在 10% 以内，其余照样看完、照样写出来。
// 三档由两边各算一遍：一边只看事实底稿，另一边逐项核对假设，不同的地方写在 README 里。
import type { HoldingStudy } from './holdings'

export const CHEAP_US_REVIEW_DATE = '2026-12-25'
export const CHEAP_US_REPORT = 'research/cheap-us-refresh-2026-12-25/index.html'

export type CheapUsRow = Omit<HoldingStudy, 'report' | 'reviewedAt'>
export { sec } from './priorityBlue.ts'
