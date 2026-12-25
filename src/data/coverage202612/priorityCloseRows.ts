// 第三十批合在一起：在美国上市的三十七家、港股七家、A 股八家（中国石化、中远海控另有 A 股一份）。
import { closeARows } from './priorityCloseA.ts'
import { closeBRows } from './priorityCloseB.ts'
import { closeCRows } from './priorityCloseC.ts'
import { closeDRows } from './priorityCloseD.ts'
import { closeERows } from './priorityCloseE.ts'
import { closeFRows } from './priorityCloseF.ts'
import { closeGRows } from './priorityCloseG.ts'
import { closeHRows } from './priorityCloseH.ts'
import { closeIRows } from './priorityCloseI.ts'
import { closeJRows } from './priorityCloseJ.ts'
import { closeKRows } from './priorityCloseK.ts'
import { closeLRows } from './priorityCloseL.ts'
import { closeMRows } from './priorityCloseM.ts'
import { CLOSE_REPORT, CLOSE_REVIEW_DATE } from './priorityClose.ts'
import type { HoldingStudy } from './holdings'

export const closeRows: readonly HoldingStudy[] = [...closeARows, ...closeBRows, ...closeCRows, ...closeDRows, ...closeERows, ...closeFRows, ...closeGRows, ...closeHRows, ...closeIRows, ...closeJRows, ...closeKRows, ...closeLRows, ...closeMRows]
  .map(row => ({ ...row, report: CLOSE_REPORT, reviewedAt: CLOSE_REVIEW_DATE }))
