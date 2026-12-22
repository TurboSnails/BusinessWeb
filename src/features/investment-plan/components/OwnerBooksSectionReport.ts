// 持仓财报后核对：最近一次已披露结果，以及证伪条件里本页数据覆盖不到、要翻原文的项目。只列事实，不判断条件是否成立。
import { useEffect, useState } from 'react'
import { loadDataJson } from '../../../utils/dataJson'
import { datasetPayload } from '../../../utils/datasetEnvelope'
import { buildTrack, parseEarningsTrack, type EarningsTrackFile, type TrackRow } from '../../research-hub/earningsTrack'

/** ownerTheses 的核对条件中，财报追踪（只有总营收和每股收益）没有的数据 */
const SOURCE_ITEMS: Readonly<Record<string, string>> = {
  AVGO: 'AI 半导体收入、最大定制芯片客户的去向',
  MRVL: '数据中心收入、客户集中度、量产节奏',
  TSM: '毛利率、客户订单、扩产进度',
  MSFT: 'Azure 增速、资本开支、自由现金流',
  GOOG: '搜索广告收入、谷歌云增速',
  CBRS: '营收环比、最大客户收入占比、现金消耗与融资',
  NTRA: 'Signatera 检测量、医保报销变化',
  AXP: '持卡人消费额、核销率',
  RKLB: 'Neutron 进度、发射业务毛利率',
}
export const sourceItems = (code: string): string => SOURCE_ITEMS[code] ?? '核对条件涉及的分部与经营数据'

export type EarningsTrackState = { status: 'loading' } | { status: 'error' } | { status: 'done'; file: EarningsTrackFile }

export function useEarningsTrack(): EarningsTrackState {
  const [state, setState] = useState<EarningsTrackState>({ status: 'loading' })
  useEffect(() => {
    let alive = true
    loadDataJson<unknown>('earnings-track.json').then(raw => {
      const parsed = parseEarningsTrack(datasetPayload(raw))
      if (alive) setState(parsed.success ? { status: 'done', file: parsed.data } : { status: 'error' })
    }).catch(() => { if (alive) setState({ status: 'error' }) })
    return () => { alive = false }
  }, [])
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
