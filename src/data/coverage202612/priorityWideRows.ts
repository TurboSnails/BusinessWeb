// 第二十九批合在一起：在美国上市的二十家、A 股二十四家（兖矿能源另有港股一份）。
import { wideARows } from './priorityWideA.ts'
import { wideBRows } from './priorityWideB.ts'
import { wideCRows } from './priorityWideC.ts'
import { wideDRows } from './priorityWideD.ts'
import { wideERows } from './priorityWideE.ts'
import { wideGRows } from './priorityWideG.ts'
import { wideHRows } from './priorityWideH.ts'
import { wideIRows } from './priorityWideI.ts'
import { wideJRows } from './priorityWideJ.ts'
import { wideKRows } from './priorityWideK.ts'
import { wideLRows } from './priorityWideL.ts'
import { WIDE_REPORT, WIDE_REVIEW_DATE } from './priorityWide.ts'
import type { HoldingStudy } from './holdings'

export const wideRows: readonly HoldingStudy[] = [...wideARows, ...wideBRows, ...wideCRows, ...wideDRows, ...wideERows, ...wideGRows, ...wideHRows, ...wideIRows, ...wideJRows, ...wideKRows, ...wideLRows]
  .map(row => ({ ...row, report: WIDE_REPORT, reviewedAt: WIDE_REVIEW_DATE }))
