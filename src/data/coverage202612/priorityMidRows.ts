// 第二十六批合在一起：美国两家、香港中华煤气、百胜中国两地、A 股十六家。
import { midARows } from './priorityMidA.ts'
import { midWRows } from './priorityMidW.ts'
import { midXRows } from './priorityMidX.ts'
import { midYRows } from './priorityMidY.ts'
import { midZRows } from './priorityMidZ.ts'
import { MID_REPORT, MID_REVIEW_DATE } from './priorityMid.ts'
import type { HoldingStudy } from './holdings'

export const midRows: readonly HoldingStudy[] = [...midARows, ...midWRows, ...midXRows, ...midYRows, ...midZRows]
  .map(row => ({ ...row, report: MID_REPORT, reviewedAt: MID_REVIEW_DATE }))
