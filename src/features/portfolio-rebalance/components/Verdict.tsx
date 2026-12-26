import React from 'react'
import PlainCard, { type PlainRow } from '../../../components/PlainCard'
import { hasCompletedYears } from '../conclusions'
import type { CompareSet, RunInput } from '../types'
import { percent } from './format'

/** 页面最上面的大白话卡片：只换说法，数字全部来自这次回测 */
export function Verdict({ comparison, input }: { comparison: CompareSet; input: RunInput }): JSX.Element {
  const { active, hold } = comparison.custom
  const qqq = comparison.benchmarks.QQQ
  const yearly = hasCompletedYears(active, 1)
  const gain = (result: typeof active): string => percent(yearly ? result.cagr : result.final - 1)
  const unit = yearly ? '平均一年' : '这段一共'
  const difference = active.final / hold.final - 1
  const noRule = input.rule.kind === 'buyHold' && !input.switch
  const versus = noRule ? '这次没有调仓，两边一样'
    : !Number.isFinite(difference) ? '数据不够，比不出来'
      : Math.abs(difference) < 0.0005 ? '调仓后和一直拿着几乎一样多'
        : `调仓最后比一直拿着${difference > 0 ? '多' : '少'} ${percent(Math.abs(difference))}`
  const rows: PlainRow[] = [
    { id: 'gain', label: `${unit}赚`, word: `${gain(active)}（不动 ${gain(hold)}）`, tone: 'mid' },
    ...(qqq && qqq.start === active.start && qqq.end === active.end
      ? [{ id: 'qqq', label: `同期纳指 100 ${unit}`, word: gain(qqq), tone: 'mid' as const }] : []),
  ]
  return (
    <div id="pr-verdict">
      <PlainCard testId="pr-card" title="这页比较调仓和一直拿着。"
        action={`你不用照着买卖。${versus}。这次方案从高点最多跌了 ${percent(Math.abs(active.maxDrawdown.value))}。一直拿着最多跌了 ${percent(Math.abs(hold.maxDrawdown.value))}。`}
        rows={rows} note={`${active.start} 至 ${active.end}，按当前方案算。组合是事后挑的。`} />
    </div>
  )
}
