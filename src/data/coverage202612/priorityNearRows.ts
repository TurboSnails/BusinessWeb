// 第二十五批合在一起：美国两家、港股四家（福耀和 A 股放一起）、A 股十三家。
import { nearRRows } from './priorityNearR.ts'
import { nearSRows } from './priorityNearS.ts'
import { nearTRows } from './priorityNearT.ts'
import { nearURows } from './priorityNearU.ts'
import { nearVRows } from './priorityNearV.ts'
import { NEAR_REPORT, NEAR_REVIEW_DATE } from './priorityNear.ts'
import type { HoldingStudy } from './holdings'

export const nearRows: readonly HoldingStudy[] = [...nearRRows, ...nearSRows, ...nearTRows, ...nearURows, ...nearVRows]
  .map(row => ({ ...row, report: NEAR_REPORT, reviewedAt: NEAR_REVIEW_DATE }))
