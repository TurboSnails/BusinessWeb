// 第二十七批合在一起：美国二十四家、A 股十二家、港股四家。
import { lateARows } from './priorityLateA.ts'
import { lateBRows } from './priorityLateB.ts'
import { lateCRows } from './priorityLateC.ts'
import { lateDRows } from './priorityLateD.ts'
import { lateERows } from './priorityLateE.ts'
import { lateFRows } from './priorityLateF.ts'
import { lateGRows } from './priorityLateG.ts'
import { lateHRows } from './priorityLateH.ts'
import { lateIRows } from './priorityLateI.ts'
import { lateJRows } from './priorityLateJ.ts'
import { LATE_REPORT, LATE_REVIEW_DATE } from './priorityLate.ts'
import type { HoldingStudy } from './holdings'

export const lateRows: readonly HoldingStudy[] = [...lateARows, ...lateBRows, ...lateCRows, ...lateDRows, ...lateERows, ...lateFRows, ...lateGRows, ...lateHRows, ...lateIRows, ...lateJRows]
  .map(row => ({ ...row, report: LATE_REPORT, reviewedAt: LATE_REVIEW_DATE }))
