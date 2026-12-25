import React from 'react'
import PlainCard from '../../components/PlainCard'
import { formatPercent } from '../../utils/format'
import type { SectorData } from './classify'

/** 最近一个有数据的交易日：谁涨得最多、上榜板块涨的多还是跌的多。changes 是当天全部有涨停股的板块涨跌幅 */
export default function RotationPlain({ date, filterType, sectors, changes }: { date: string; filterType: 'industry' | 'concept'; sectors: SectorData[]; changes: number[] }): JSX.Element {
  const category = filterType === 'concept' ? '概念' : '行业'
  const sorted = [...sectors].sort((a, b) => b.changePercent - a.changePercent)
  const top = sorted.filter(s => s.changePercent > 0).slice(0, 3)
  const up = changes.filter(c => c > 0).length
  const down = changes.filter(c => c < 0).length
  return (
    <PlainCard testId="sector-plain" date={date}
      title={top.length
        ? `在有股票涨停的${category}板块里，${top[0].name}涨幅第一。`
        : `有股票涨停的${category}板块都没有上涨。`}
      action="今天只回看行情，不用追买。哪个板块涨得多，没有检验过能赚钱。"
      rows={[
        ...top.map((s, i) => ({ id: `top${i}`, label: `第 ${i + 1} 名 ${s.name}`, word: formatPercent(s.changePercent), tone: 'mid' as const })),
        ...(changes.length ? [{ id: 'breadth', label: `有涨停股的 ${changes.length} 个板块`, word: `${up} 个涨，${down} 个跌`, tone: 'mid' as const }] : []),
      ]}
      note="只统计当天有股票涨停（涨到当天上限）的板块，不代表整个大盘。" />
  )
}
