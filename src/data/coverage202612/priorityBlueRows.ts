// 第十九批合在一起：A 股消费、A 股制造电力、港股、美股消费医疗、美股科技工业，共三十五家、四十行（五家两地上市，各多一行）。
import { blueA1 } from './priorityBlueA.ts'
import { blueA2 } from './priorityBlueA2.ts'
import { blueB1 } from './priorityBlueB.ts'
import { blueB2 } from './priorityBlueB2.ts'
import { blueC1 } from './priorityBlueC.ts'
import { blueC2 } from './priorityBlueC2.ts'
import { blueD1 } from './priorityBlueD.ts'
import { blueD2 } from './priorityBlueD2.ts'
import { blueE1 } from './priorityBlueE.ts'
import { blueE2 } from './priorityBlueE2.ts'
import { BLUE_REPORT, BLUE_REVIEW_DATE } from './priorityBlue.ts'
import type { HoldingStudy } from './holdings'

export const blueRows: readonly HoldingStudy[] = [...blueA1, ...blueA2, ...blueB1, ...blueB2, ...blueC1, ...blueC2, ...blueD1, ...blueD2, ...blueE1, ...blueE2]
  .map(row => ({ ...row, report: BLUE_REPORT, reviewedAt: BLUE_REVIEW_DATE }))
