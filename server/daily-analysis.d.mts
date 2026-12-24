import type { DailySnapshot } from '../src/features/daily-analysis/types'
export function readDailyArchive(): Promise<DailySnapshot[]>
export function buildDailyAnalysis(options?: { fetchImpl?: typeof fetch; now?: Date; history?: DailySnapshot[]; sentimentOptions?: { blueChipSymbols?: string[]; drawdownThreshold?: number }; poolArchive?: unknown | 'repo' | null; live?: { deadlineMs: number; marketMs: number; workers: number; pageSize: number } | null }): Promise<DailySnapshot>
export function parseTencentCounts(text: string): { up: number; flat: number; down: number } | null
export function createPoolSource(today: string, archive: unknown): { file: string; origins: Map<string, 'archive' | 'live'>; poolUrl(path: string, sort: string): string; archived(url: string): unknown }
export function handleDailyAnalysis(req: { method?: string; query?: Record<string, unknown> }, res: { setHeader(key: string, value: string): void; status(code: number): any; json(body: unknown): any; end(): any }, builder?: (options?: { live?: object }) => Promise<DailySnapshot>): Promise<unknown>
export function dailyAnalysisMiddleware(req: unknown, res: unknown, next: () => void): void
