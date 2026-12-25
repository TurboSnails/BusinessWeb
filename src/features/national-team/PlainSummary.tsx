import React from 'react'
import PlainCard, { type PlainRow } from '../../components/PlainCard'
import { formatYuan } from './format'
import type { NtMeta } from './types'

const dayCn = (d: string): string => `${d.slice(0, 4)} 年 ${Number(d.slice(5, 7))} 月 ${Number(d.slice(8, 10))} 日`

export default function NationalTeamPlain({ meta }: { meta: NtMeta }): JSX.Element {
  const diff = meta.totalMvPrev == null ? null : meta.totalMv - meta.totalMvPrev
  const change = diff === null ? null : diff === 0 ? '和上期一样' : `比上期${diff > 0 ? '多' : '少'} ${formatYuan(Math.abs(diff))}元`
  const top = [...meta.groups].sort((a, b) => b.mv - a.mv)[0]
  const rows: PlainRow[] = [
    ...(top ? [{ id: 'top', label: '持有最多的', word: `${top.id}，${formatYuan(top.mv)}元`, tone: 'mid' as const }] : []),
  ]
  return (
    <PlainCard testId="nt-plain"
      title={`国家队手里的股票值 ${formatYuan(meta.totalMv)}元${change ? `，${change}` : ''}`}
      action="只当背景看，别照着买。股价涨了总值也会变多，光看这个数看不出买了多少。"
      rows={rows}
      note={`数据截至 ${dayCn(meta.reportDate)}。名单公布得晚，现在的持仓可能已经变了。`} />
  )
}
