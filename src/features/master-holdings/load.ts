import { useEffect, useState } from 'react'
import { loadDataset, type LoadDatasetOptions } from '../../utils/dataJson'
import type { DatasetMeta } from '../../utils/datasetEnvelope'
import { masterHoldingsPayloadSchema, type MasterHoldingsPayload } from './types'

export type MasterHoldingsState =
  | { state: 'loading' }
  | { state: 'error'; message: string }
  | { state: 'ok'; data: MasterHoldingsPayload; meta: DatasetMeta }

export async function loadMasterHoldings(options: LoadDatasetOptions = {}): Promise<{ data: MasterHoldingsPayload; meta: DatasetMeta }> {
  const { data, meta } = await loadDataset('master-holdings.json', masterHoldingsPayloadSchema, options)
  if (!meta) throw new Error('大师持仓数据缺少统一数据外壳')
  return { data, meta }
}

export function useMasterHoldings(): MasterHoldingsState {
  const [state, setState] = useState<MasterHoldingsState>({ state: 'loading' })

  useEffect(() => {
    let alive = true
    const controller = new AbortController()
    loadMasterHoldings({ signal: controller.signal }).then(
      ({ data, meta }) => { if (alive) setState({ state: 'ok', data, meta }) },
      (error: unknown) => {
        if (alive && !controller.signal.aborted) {
          setState({ state: 'error', message: error instanceof Error ? error.message : String(error) })
        }
      },
    )
    return () => {
      alive = false
      controller.abort()
    }
  }, [])

  return state
}
