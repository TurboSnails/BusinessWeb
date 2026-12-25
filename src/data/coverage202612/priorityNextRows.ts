// 第二十四批合在一起：在美国上市六家、A 股八家、建滔两家、华虹两地。
import { nextMRows } from './priorityNextM.ts'
import { nextNRows } from './priorityNextN.ts'
import { nextORows } from './priorityNextO.ts'
import { nextPRows } from './priorityNextP.ts'
import { nextQRows } from './priorityNextQ.ts'
import { NEXT_REPORT, NEXT_REVIEW_DATE } from './priorityNext.ts'
import type { HoldingStudy } from './holdings'

export const nextRows: readonly HoldingStudy[] = [...nextMRows, ...nextNRows, ...nextORows, ...nextPRows, ...nextQRows]
  .map(row => ({ ...row, report: NEXT_REPORT, reviewedAt: NEXT_REVIEW_DATE }))
