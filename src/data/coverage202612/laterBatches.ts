// 第二十一批起的复核都加在这里：holdings.ts、报告脚本（build-report.mjs）和测试（laterReviews.test.ts）从这一处取，不用每批改好几个文件。
import { cheapUsRows } from './priorityCheapUsRows.ts'
import { cheapCnRows } from './priorityCheapCnRows.ts'
import { leftUsRows } from './priorityLeftUsRows.ts'
import { nextRows } from './priorityNextRows.ts'
import { nearRows } from './priorityNearRows.ts'
import { midRows } from './priorityMidRows.ts'
import { lateRows } from './priorityLateRows.ts'
import { aiFirstRows, aiRows } from './priorityAiRows.ts'
import { wideRows } from './priorityWideRows.ts'
import { closeRows } from './priorityCloseRows.ts'
import type { HoldingStudy } from './holdings'

/** 电脑粗算看着离便宜价 10% 以内的美国公司三十六家（priorityCheapUsA.ts 到 priorityCheapUsF.ts），A 股公司二十七家（priorityCheapCnG.ts 起）；还写着「条件关注」的最后十家美国公司（priorityLeftUsK.ts、priorityLeftUsL.ts）；粗算看着不远的另外十四家和建滔两家、华虹两地（priorityNextM.ts 到 priorityNextQ.ts）；粗算看着只差一两成的十九家（priorityNearR.ts 到 priorityNearV.ts）；粗算看着只差两成左右的二十家（priorityMidA.ts 到 priorityMidZ.ts）；旧假设算着不贵、没按最新财报看过的四十家（priorityLateA.ts 到 priorityLateJ.ts）；AI 产业链里还没按最新财报看过的十家，和第一次建档的三家（priorityAiA.ts 到 priorityAiC.ts、priorityAiNew.ts）；旧估价看着便宜或快便宜的四十四家（priorityWideA.ts 到 priorityWideL.ts）；粗算离便宜价最近的五十二家（priorityCloseA.ts 到 priorityCloseM.ts） */
export const laterRows: readonly HoldingStudy[] = [...cheapUsRows, ...cheapCnRows, ...leftUsRows, ...nextRows, ...nearRows, ...midRows, ...lateRows, ...aiRows, ...aiFirstRows, ...wideRows, ...closeRows]
