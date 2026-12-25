// 2026-12-25 第十八批：机会雷达 33 家公司（34 行，腾讯音乐港股、美股各一行）合在一起。
import type { HoldingStudy } from './holdings'
import { RADAR_REPORT, RADAR_REVIEW_DATE, radarCn } from './priorityRadar.ts'
import { radarCn2 } from './priorityRadar2.ts'
import { radarAds, radarHk } from './priorityRadar3.ts'
import { radarUs } from './priorityRadar4.ts'
import { radarUs2 } from './priorityRadar5.ts'

export const radarRows: readonly HoldingStudy[] = [...radarCn, ...radarCn2, ...radarHk, ...radarAds, ...radarUs, ...radarUs2]
  .map(row => ({ ...row, report: RADAR_REPORT, reviewedAt: RADAR_REVIEW_DATE }))
