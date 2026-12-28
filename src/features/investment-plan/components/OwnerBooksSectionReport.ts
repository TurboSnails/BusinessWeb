// 持仓财报后核对：最近一次已披露结果。只列事实，不判断条件是否成立；逐条对照在 thesisChecks.ts。
import { useEffect, useState } from 'react'
import { loadDataJson } from '../../../utils/dataJson'
import { loadDataSlice } from '../../../utils/dataSlice'
import { datasetPayload } from '../../../utils/datasetEnvelope'
import { buildTrack, parseEarningsTrack, type EarningsTrackFile, type TrackRow } from '../../research-hub/earningsTrack'

export type EarningsTrackState = { status: 'loading' } | { status: 'error' } | { status: 'done'; file: EarningsTrackFile }

// ownerOnly：只要作者持仓的记录时，先读构建时切出的小文件
export function useEarningsTrack(enabled = true, ownerOnly = false): EarningsTrackState {
  const [state, setState] = useState<EarningsTrackState>({ status: 'loading' })
  useEffect(() => {
    if (!enabled) return
    let alive = true
    ;(ownerOnly ? loadDataSlice<unknown>('earnings-track-owner.json', 'earnings-track.json', body => Array.isArray(body.events)) : loadDataJson<unknown>('earnings-track.json')).then(raw => {
      const parsed = parseEarningsTrack(datasetPayload(raw))
      if (alive) setState(parsed.success ? { status: 'done', file: parsed.data } : { status: 'error' })
    }).catch(() => { if (alive) setState({ status: 'error' }) })
    return () => { alive = false }
  }, [enabled, ownerOnly])
  return state
}

/** 美股、纳指和 ADR 名单可能各有一份记录：取披露日最近的，同日优先有事前预期的 */
export function latestReport(file: EarningsTrackFile, code: string): TrackRow | null {
  const rows = ['us', 'ndx', 'adr'].flatMap(market => {
    const { upcoming, history } = buildTrack(file, market, code)
    return [...upcoming, ...history].filter(row => row.phase === 'reported')
  })
  rows.sort((a, b) => b.date.localeCompare(a.date) || Number(b.hasForecasts) - Number(a.hasForecasts))
  return rows[0] ?? null
}
