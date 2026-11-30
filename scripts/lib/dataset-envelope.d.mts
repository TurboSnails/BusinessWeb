// 前端测试与 TS 调用方用到的导出声明（实现见 dataset-envelope.mjs；规范见 src/utils/datasetEnvelope.ts）。
export const ENVELOPE_MARKER_KEYS: readonly string[]
export const META_KEYS: readonly string[]
export const MARKETS: readonly ('cn' | 'hk' | 'us')[]
export function isDatasetEnvelope(value: unknown): value is Record<string, unknown>
export function isCalendarDate(value: unknown): value is string
export function metaProblems(meta: Record<string, unknown>): string[]
export function pickMeta(envelope: Record<string, unknown>): Record<string, unknown>
export function unwrapDataset(json: unknown): { meta: Record<string, unknown> | null; data: unknown }
export function datasetPayload(json: unknown): unknown
export function wrapDataset(meta: Record<string, unknown>, payload: unknown, shape: 'wrapped' | 'inline'): Record<string, unknown>
export function sameDatasetContent(a: unknown, b: unknown): boolean
export function maxIsoDate(values: Iterable<unknown>): string | null
export function marketIsoDates<T>(rows: Iterable<T>, marketOf: (row: T) => unknown, dateOf: (row: T) => unknown): Partial<Record<'cn' | 'hk' | 'us', string | null>>
export function maxIsoTime(values: Iterable<unknown>): string | null
