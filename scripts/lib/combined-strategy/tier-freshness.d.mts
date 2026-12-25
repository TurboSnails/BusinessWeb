export const GRACE_DAYS: number
export function previousMonth(month: string): string
export function beijingToday(now?: Date): string
export function checkFreshness(month: string | null | undefined, today: string): { stale: boolean; expected: string }
export function checkPublishedTier(official: { month: string; tier: string | null } | null | undefined, today: string): { stale: boolean; expected: string }
