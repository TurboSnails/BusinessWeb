import type { DailySnapshot } from '../src/features/daily-analysis/types'
export function buildBackfill(options?: { fetchImpl?: typeof fetch; days?: number; now?: Date; history?: DailySnapshot[]; readArchive?: (date: string) => unknown }): Promise<{ snapshots: DailySnapshot[]; skipped: Array<{ date: string; reason: string }> }>
export function fetchPools(fetchImpl: typeof fetch, date: string, archive?: unknown): Promise<{ up: unknown[]; broken: unknown[]; down: unknown[]; origins: Record<string, 'archive' | 'live'> } | null>
