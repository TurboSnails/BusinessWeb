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
  const versus = noRule ? '现在没开调仓，两边一样'
    : !Number.isFinite(difference) ? '数据不够，比不出来'
      : Math.abs(difference) < 0.0005 ? '最后的钱几乎一样'
        : `最后的钱${difference > 0 ? '多' : '少'} ${percent(Math.abs(difference))}`
  const rows: PlainRow[] = [
    { id: 'versus', label: '调仓比一直不动', word: versus, tone: 'mid' },
    { id: 'gain', label: `${unit}赚`, word: `${gain(active)}（不动 ${gain(hold)}）`, tone: 'mid' },
    { id: 'drop', label: '中途最多跌过', word: `${percent(Math.abs(active.maxDrawdown.value))}（不动 ${percent(Math.abs(hold.maxDrawdown.value))}）`, tone: 'mid' },
    ...(qqq && qqq.start === active.start && qqq.end === active.end
      ? [{ id: 'qqq', label: `同期纳指 100 ${unit}`, word: gain(qqq), tone: 'mid' as const }] : []),
  ]
  return (
    <div id="pr-verdict">
      <PlainCard testId="pr-card" title="这是历史测试，照着做不保证赚钱"
        action="不用照着买卖。这只组合是事后挑的，只用来看调仓有什么影响。"
        rows={rows} note={`${active.start} 至 ${active.end}，按下面的当前方案算。`} />
    </div>
  )
}
