// 2026-12-25 第二十三批：还写着「条件关注」的最后十家美国公司。旧评级和旧情景是 9 月 29 日电脑按行业通用倍数写的。
// 选法：把还写着「条件关注」又没按最新财报重看的美国公司全部列出来，没有再挑。套用方式同 priority.ts；报告：public/research/left-us-refresh-2026-12-25/。
// 三档由两边各算一遍：一边只看事实底稿，另一边逐项核对假设，不同的地方写在 README 里。
import type { HoldingStudy } from './holdings'

export const LEFT_US_REVIEW_DATE = '2026-12-25'
export const LEFT_US_REPORT = 'research/left-us-refresh-2026-12-25/index.html'

export type LeftUsRow = Omit<HoldingStudy, 'report' | 'reviewedAt'>
export { sec } from './priorityBlue.ts'
