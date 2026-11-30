// 前端测试用到的导出声明（实现见 dataset-specs.mjs）。
export const PARTIAL_SHARE: number
export const ENVELOPED_FILES: readonly string[]
export function specFor(file: string): { shape: 'wrapped' | 'inline'; schemaVersion: number; frequency: string; calendar: string; expectedLagDays: number } | null
export function envelopeFor(file: string, payload: unknown, overrides?: Record<string, unknown>): Record<string, unknown>
export function serializeDataset(file: string, envelope: Record<string, unknown>): string
export function writeDatasetFile(file: string, payload: unknown, overrides?: Record<string, unknown>, options?: { force?: boolean }): boolean
export function datasetKey(file: string): string
export function preparePayload(spec: Record<string, unknown>, payload: unknown, name?: string): unknown
