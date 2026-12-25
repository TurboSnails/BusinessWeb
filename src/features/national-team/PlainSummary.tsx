import React from 'react'
import PlainCard, { type PlainRow } from '../../components/PlainCard'
import { formatYuan } from './format'
import type { NtMeta } from './types'

const dayCn = (d: string): string => `${d.slice(0, 4)} 年 ${Number(d.slice(5, 7))} 月 ${Number(d.slice(8, 10))} 日`

export default function NationalTeamPlain({ meta }: { meta: NtMeta }): JSX.Element {
  const diff = meta.totalMvPrev == null ? null : meta.totalMv - meta.totalMvPrev
  const change = diff === null ? null : diff === 0 ? '和上一期一样' : `比上一期${diff > 0 ? '多了' : '少了'} ${formatYuan(Math.abs(diff))}`
  const top = [...meta.groups].sort((a, b) => b.mv - a.mv)[0]
  const rows: PlainRow[] = [
    { id: 'total', label: '持股总市值', word: formatYuan(meta.totalMv), tone: 'mid' },
    ...(change ? [{ id: 'change', label: '和上一期比', word: change, tone: 'mid' as const }] : []),
    ...(top ? [{ id: 'top', label: '持有最多的', word: `${top.id}，${formatYuan(top.mv)}`, tone: 'mid' as const }] : []),
  ]
  return (
    <PlainCard testId="nt-plain"
      title={`截至 ${dayCn(meta.reportDate)}，国家队持股市值 ${formatYuan(meta.totalMv)}${change ? `，${change}` : ''}`}
      action="只当背景看，别照着买。名单公布得晚，现在的持仓可能已经变了。"
      rows={rows}
      note="市值变多不等于买入：股价涨了，市值也会变多。" />
  )
}
