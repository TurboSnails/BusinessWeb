import type { PresetMeta } from '../fundamental-quant/types'
import { useEffect, useState } from 'react'
import { loadDataset, type DatasetSchema } from '../../utils/dataJson'
import type { RegistryRow } from './model'

type State<T> = { data: T | null; error: string | null; retry(): void }

export type RegistryList = {
  rows: RegistryRow[]
  presets?: Pick<PresetMeta, 'key' | 'label' | 'verdict' | 'verdictNote'>[]
}

const listSchema: DatasetSchema<RegistryList> = {
  safeParse: data => (Array.isArray((data as { rows?: unknown } | null)?.rows)
    ? { success: true, data: data as RegistryList }
    : { success: false, error: { issues: [{ path: ['rows'], message: '格式不对' }] } }),
}

function useDataset<T>(name: string, schema: DatasetSchema<T> | null, enabled: boolean): State<T> {
  const [state, setState] = useState<{ data: T | null; error: string | null }>({ data: null, error: null })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    setState({ data: null, error: null })
    loadDataset<T>(name, schema, { signal: controller.signal }).then(
      ({ data }) => { if (!controller.signal.aborted) setState({ data, error: null }) },
      (error: Error) => { if (!controller.signal.aborted) setState({ data: null, error: error.message }) },
    )
    return () => controller.abort()
  }, [name, schema, enabled, attempt])
  return { ...state, retry: () => setAttempt(n => n + 1) }
}

export const useRegistryList = () => useDataset('research-registry.json', listSchema, true)
/** 全文较大，搜索或展开时才取 */
export const useRegistryTexts = (enabled: boolean) => useDataset<Record<string, string>>('research-registry-text.json', null, enabled)
