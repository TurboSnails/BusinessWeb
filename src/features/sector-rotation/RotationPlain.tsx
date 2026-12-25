import React from 'react'
import PlainCard from '../../components/PlainCard'
import { formatPercent } from '../../utils/format'
import type { SectorData } from './classify'

/** 最近一个有数据的交易日：谁涨得最多、上榜板块涨的多还是跌的多。changes 是当天全部有涨停股的板块涨跌幅 */
export default function RotationPlain({ date, today, sectors, changes }: { date: string; today: string; sectors: SectorData[]; changes: number[] }): JSX.Element {
  const day = date === today ? '今天' : `${Number(date.slice(5, 7))} 月 ${Number(date.slice(8, 10))} 日`
  const sorted = [...sectors].sort((a, b) => b.changePercent - a.changePercent)
  const top = sorted.filter(s => s.changePercent > 0).slice(0, 3)
  const up = changes.filter(c => c > 0).length
  const down = changes.filter(c => c < 0).length
  const mood = up > down ? '涨的多' : down > up ? '跌的多' : '涨跌差不多'
  return (
    <PlainCard testId="sector-plain"
      title={top.length
        ? `${day}涨得最多的是${top.map(s => s.name).join('、')}${changes.length ? `；上榜板块${mood}` : ''}`
        : `${day}有涨停股的板块没有一个上涨`}
      action="别追：涨得快的往往已经贵了，追进去容易买在高位。这张表只用来看热闹，不是买入信号。"
      rows={[
        ...top.map((s, i) => ({ id: `top${i}`, label: `第 ${i + 1} 名 ${s.name}`, word: formatPercent(s.changePercent), tone: 'mid' as const })),
        ...(changes.length ? [{ id: 'breadth', label: `有涨停股的 ${changes.length} 个板块`, word: `${up} 个涨，${down} 个跌`, tone: 'mid' as const }] : []),
      ]}
      note="只统计当天有股票涨停（涨到当天上限）的板块，不代表整个大盘。" />
  )
}
