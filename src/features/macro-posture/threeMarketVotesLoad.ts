// 读取 L-117 三地分仓位读数 public/data/three-market-votes.json（统一外壳）。
import { useCallback, useEffect, useState } from 'react'
import { isMissingDataError, loadDataJson } from '../../utils/dataJson'
import { datasetPayload } from '../../utils/datasetEnvelope'
import { parseThreeMarketVotes, type ThreeMarketVotes } from './threeMarketVotes'

export const THREE_MARKET_VOTES_FILE = 'three-market-votes.json'

export type ThreeMarketVotesState =
  | { status: 'loading' }
  | { status: 'missing' }
  | { status: 'error' }
  | { status: 'ready'; data: ThreeMarketVotes }

export async function loadThreeMarketVotes(options: { fetcher?: typeof fetch; fresh?: boolean } = {}): Promise<ThreeMarketVotes> {
  const body = await loadDataJson<unknown>(THREE_MARKET_VOTES_FILE, options)
  return parseThreeMarketVotes(datasetPayload(body))
}

export function useThreeMarketVotes(): ThreeMarketVotesState & { retry: () => void } {
  const [state, setState] = useState<ThreeMarketVotesState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const retry = useCallback(() => {
    setState({ status: 'loading' })
    setAttempt(n => n + 1)
  }, [])
  useEffect(() => {
    let alive = true
    loadThreeMarketVotes({ fresh: attempt > 0 })
      .then(data => { if (alive) setState({ status: 'ready', data }) })
      .catch((error: unknown) => { if (alive) setState({ status: isMissingDataError(error) ? 'missing' : 'error' }) })
    return () => { alive = false }
  }, [attempt])
  return { ...state, retry }
}
