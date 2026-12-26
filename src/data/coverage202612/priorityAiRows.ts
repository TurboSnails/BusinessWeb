import { aiARows } from './priorityAiA.ts'
import { aiBRows } from './priorityAiB.ts'
import { aiCRows } from './priorityAiC.ts'
import { aiNewRows } from './priorityAiNew.ts'
import { AI_REPORT, AI_REVIEW_DATE, type AiRow } from './priorityAi.ts'
import type { HoldingStudy } from './holdings'

const dated = (row: AiRow): HoldingStudy => ({ ...row, report: AI_REPORT, reviewedAt: AI_REVIEW_DATE })

/** AI 产业链里以前看过、这次按最新财报重算的十家 */
export const aiRows: readonly HoldingStudy[] = [...aiARows, ...aiBRows, ...aiCRows].map(dated)
/** 第一次建档的三家（Snowflake、MongoDB、Anthropic），没有旧结论可以存档 */
export const aiFirstRows: readonly HoldingStudy[] = aiNewRows.map(dated)
