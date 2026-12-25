// 第二十三批合在一起：还写着「条件关注」的最后十家美国公司。
import { leftUsKRows } from './priorityLeftUsK.ts'
import { leftUsLRows } from './priorityLeftUsL.ts'
import { LEFT_US_REPORT, LEFT_US_REVIEW_DATE } from './priorityLeftUs.ts'
import type { HoldingStudy } from './holdings'

export const leftUsRows: readonly HoldingStudy[] = [...leftUsKRows, ...leftUsLRows]
  .map(row => ({ ...row, report: LEFT_US_REPORT, reviewedAt: LEFT_US_REVIEW_DATE }))
