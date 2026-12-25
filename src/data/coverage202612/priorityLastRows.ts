// 第二十批合在一起：A 股消费医药造纸、药店电力酒店零件和中芯国际、百事和美国医疗、美国旅游赌场盖房，共二十二家、二十三行（中芯国际两地上市，多一行）。
import { lastA1 } from './priorityLastA.ts'
import { lastA2 } from './priorityLastA2.ts'
import { lastB1 } from './priorityLastB.ts'
import { lastB2 } from './priorityLastB2.ts'
import { lastC1 } from './priorityLastC.ts'
import { lastC2 } from './priorityLastC2.ts'
import { lastD1 } from './priorityLastD.ts'
import { LAST_REPORT, LAST_REVIEW_DATE } from './priorityLast.ts'
import type { HoldingStudy } from './holdings'

export const lastRows: readonly HoldingStudy[] = [...lastA1, ...lastA2, ...lastB1, ...lastB2, ...lastC1, ...lastC2, ...lastD1]
  .map(row => ({ ...row, report: LAST_REPORT, reviewedAt: LAST_REVIEW_DATE }))
