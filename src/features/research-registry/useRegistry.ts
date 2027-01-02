import type { PresetMeta } from '../fundamental-quant/types'
import { VERDICT_LABEL } from '../fundamental-quant/verdict'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { loadDataJson, loadDataset, type DatasetSchema, type LoadDataJsonOptions } from '../../utils/dataJson'
import { isCalendarDate, unwrapDataset } from '../../utils/datasetEnvelope'
import { isSourceHash, MARKETS, REGISTRY_VERSION, VERDICTS, type RegistryRevision, type RegistryRow } from './model'

type State<T> = { loading?: boolean; data: T | null; error: string | null; retry(): void }

export type RegistryList = RegistryRevision & {
  status?: 'complete' | 'partial'
  rows: RegistryRow[]
  presets?: Pick<PresetMeta, 'key' | 'label' | 'verdict' | 'verdictNote'>[]
}

type RegistryTexts = RegistryRevision & { texts: Record<string, unknown> }

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

const isCount = (value: unknown): boolean =>
  value === undefined || value === null || (typeof value === 'number' && Number.isInteger(value) && value >= 0)

function validRow(row: unknown): row is RegistryRow {
  if (!isRecord(row) || typeof row.id !== 'string' || !/^L-\d+$/.test(row.id)) return false
  if (typeof row.key !== 'string' || row.key.split('#')[0] !== row.id || !/^L-\d+(?:#(?:[2-9]|[1-9]\d+))?$/.test(row.key)) return false
  return (row.date === '' || isCalendarDate(row.date)) && typeof row.title === 'string' && typeof row.conclusion === 'string'
    && MARKETS.some(market => market === row.market) && VERDICTS.some(verdict => verdict === row.verdict)
    && (row.shortGroup === undefined || (typeof row.shortGroup === 'string' && row.shortGroup.trim().length > 0))
    && Array.isArray(row.links) && row.links.every(link => isRecord(link) && typeof link.label === 'string' && typeof link.path === 'string')
    && (row.sourceSha256 === undefined || isSourceHash(row.sourceSha256))
    && (row.structured === undefined || typeof row.structured === 'boolean')
    && (row.method === undefined || row.method === null || typeof row.method === 'string')
    && isCount(row.confirm) && isCount(row.explore)
    && (row.warnings === undefined || (Array.isArray(row.warnings) && row.warnings.every(warning => typeof warning === 'string')))
}

function validPreset(preset: unknown): boolean {
  return isRecord(preset) && typeof preset.key === 'string' && typeof preset.label === 'string' && typeof preset.verdictNote === 'string'
    && typeof preset.verdict === 'string' && Object.hasOwn(VERDICT_LABEL, preset.verdict)
}

const listSchema: DatasetSchema<RegistryList> = {
  safeParse: data => {
    const fail = (path: (string | number)[], message: string) => ({ success: false as const, error: { issues: [{ path, message }] } })
    if (!isRecord(data) || !Array.isArray(data.rows)) return fail(['rows'], '格式不对')
    const keys = new Set<string>()
    const rows: RegistryRow[] = []
    for (const [index, row] of data.rows.entries()) {
      if (!validRow(row)) return fail(['rows', index], '登记字段无效')
      if (keys.has(row.key)) return fail(['rows', index, 'key'], '登记键重复')
      keys.add(row.key)
      rows.push(row)
    }
    if (data.presets !== undefined && (!Array.isArray(data.presets) || !data.presets.every(validPreset))) return fail(['presets'], '规则字段无效')
    return { success: true, data: { ...data, rows } }
  },
}

async function loadList(options: LoadDataJsonOptions): Promise<RegistryList> {
  return (await loadDataset('research-registry.json', listSchema, options)).data
}

async function loadTexts(options: LoadDataJsonOptions): Promise<RegistryTexts> {
  const raw = await loadDataJson<RegistryRevision>('research-registry-text.json', options)
  const { data } = unwrapDataset(raw)
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('研究全文格式不对')
  return { registryVersion: raw.registryVersion, ledgerSha256: raw.ledgerSha256, studiesSha256: raw.studiesSha256, texts: data as Record<string, unknown> }
}

function useDataset<T>(load: (options: LoadDataJsonOptions) => Promise<T>, enabled: boolean, retainData = false, fetcher?: typeof fetch, revision = 0): State<T> {
  const [state, setState] = useState<{ data: T | null; error: string | null }>({ data: null, error: null })
  const [attempt, setAttempt] = useState(0)
  const request = useMemo(() => ({ enabled, attempt, fetcher, revision }), [enabled, attempt, fetcher, revision])
  const [settled, setSettled] = useState<typeof request>()
  const loadedAttempt = useRef(0)
  useEffect(() => {
    const { enabled, attempt, fetcher, revision } = request
    if (!enabled) return
    const controller = new AbortController()
    setState(previous => ({ data: retainData ? previous.data : null, error: null }))
    load({ signal: controller.signal, fetcher, fresh: revision > 0 || attempt > loadedAttempt.current }).then(
      data => {
        if (controller.signal.aborted) return
        loadedAttempt.current = attempt
        setState({ data, error: null })
        setSettled(request)
      },
      (error: Error) => {
        if (controller.signal.aborted) return
        setState(previous => ({ data: previous.data, error: error.message }))
        setSettled(request)
      },
    )
    return () => controller.abort()
  }, [load, retainData, request])
  const retry = useCallback(() => setAttempt(n => n + 1), [])
  return { ...state, retry, loading: enabled && settled !== request }
}

function matchingTexts(list: RegistryList, full: RegistryTexts): Record<string, string> | null {
  if (list.registryVersion !== REGISTRY_VERSION || full.registryVersion !== list.registryVersion) return null
  if (!isSourceHash(list.ledgerSha256) || full.ledgerSha256 !== list.ledgerSha256) return null
  if ((list.studiesSha256 !== null && !isSourceHash(list.studiesSha256)) || full.studiesSha256 !== list.studiesSha256) return null
  const keys = new Set(list.rows.map(row => row.key))
  if (keys.size !== list.rows.length || keys.size !== Object.keys(full.texts).length) return null
  if (![...keys].every(key => Object.hasOwn(full.texts, key) && typeof full.texts[key] === 'string')) return null
  return full.texts as Record<string, string>
}

export const useRegistryList = (enabled = true, fetcher?: typeof fetch, revision = 0) =>
  useDataset(loadList, enabled, true, fetcher, revision)

/** 全文较大，搜索或展开时才取 */
export function useRegistryTexts(enabled: boolean, list: RegistryList | null) {
  const full = useDataset(loadTexts, enabled && list !== null)
  const data = useMemo(() => list && full.data ? matchingTexts(list, full.data) : null, [list, full.data])
  const mismatch = enabled && Boolean(list && full.data && !data)
  return { data, mismatch, error: full.error, retry: full.retry }
}
