// 第二十二批合在一起：制造和医药、公用和工程、券商，共二十七家 A 股公司。
import { cheapCnGRows } from './priorityCheapCnG.ts'
import { cheapCnHRows } from './priorityCheapCnH.ts'
import { cheapCnIRows } from './priorityCheapCnI.ts'
import { cheapCnJRows } from './priorityCheapCnJ.ts'
import { CHEAP_CN_REPORT, CHEAP_CN_REVIEW_DATE } from './priorityCheapCn.ts'
import type { HoldingStudy } from './holdings'

export const cheapCnRows: readonly HoldingStudy[] = [...cheapCnGRows, ...cheapCnHRows, ...cheapCnIRows, ...cheapCnJRows]
  .map(row => ({ ...row, report: CHEAP_CN_REPORT, reviewedAt: CHEAP_CN_REVIEW_DATE }))
