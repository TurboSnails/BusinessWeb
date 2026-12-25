// 第二十一批合在一起：衣服鞋子和餐饮、食品日用、金融数据、保险医疗支付、工业、软件公用，共三十六家美国公司。
import { cheapUsARows } from './priorityCheapUsA.ts'
import { cheapUsBRows } from './priorityCheapUsB.ts'
import { cheapUsCRows } from './priorityCheapUsC.ts'
import { cheapUsDRows } from './priorityCheapUsD.ts'
import { cheapUsERows } from './priorityCheapUsE.ts'
import { cheapUsFRows } from './priorityCheapUsF.ts'
import { CHEAP_US_REPORT, CHEAP_US_REVIEW_DATE } from './priorityCheapUs.ts'
import type { HoldingStudy } from './holdings'

export const cheapUsRows: readonly HoldingStudy[] = [...cheapUsARows, ...cheapUsBRows, ...cheapUsCRows, ...cheapUsDRows, ...cheapUsERows, ...cheapUsFRows]
  .map(row => ({ ...row, report: CHEAP_US_REPORT, reviewedAt: CHEAP_US_REVIEW_DATE }))
