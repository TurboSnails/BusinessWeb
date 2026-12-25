import { z } from 'zod'
import { isCalendarDate } from '../../utils/datasetEnvelope'
import { TIER_BY_CODE } from '../macro-posture/composite/timeline/dailyMath'

const tier = z.enum(TIER_BY_CODE).nullable()
const date = z.string().refine(isCalendarDate)
export const postureSnapshot = z.object({
  date, final: tier, regime: tier, official: z.boolean(), stale: z.boolean(), partial: z.boolean(),
  lastOfficial: z.object({ date, final: tier }).nullable(),
})
export type PostureSnapshot = z.infer<typeof postureSnapshot>
