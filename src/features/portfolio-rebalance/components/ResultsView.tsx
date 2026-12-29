import React from 'react'
import PlainFold from '../../../components/PlainFold'
import { Callout } from '../../../components/ui'
import type { CompareSet, PriceIndex, RunInput, RunResult } from '../types'
import { AutoConclusions } from './AutoConclusions'
import { ComparisonGrid } from './ComparisonGrid'
import { CurrentStatus } from './CurrentStatus'
import { DataNotices } from './DataNotices'
import { EquityChart } from './EquityChart'
import { LeaveOneOut } from './LeaveOneOut'
import { MetricsTable } from './MetricsTable'
import { SwitchEpisodes } from './SwitchEpisodes'
import { TradeLog } from './TradeLog'
import { YearlyReturns } from './YearlyReturns'
import { money, percent } from './format'

export function ResultsView({ comparison, baseline, index, input }: {
  comparison: CompareSet
  baseline?: RunResult
  index: PriceIndex
  input: RunInput
}): JSX.Element {
  const names = Object.fromEntries(index.items.map(item => [item.symbol, item.name]))
  const result = comparison.custom.active
  return (
    <div className="pr-results" id="pr-results">
      <div className="pr-results__status" role="status"><span>回测区间 <strong>{result.start} — {result.end}</strong></span><span>美股涨跌色：收益为正绿色，为负红色；回撤使用正文色。</span></div>
      {result.startAdjusted && <Callout tone="info" title="起点已自动顺延">所选代码与基准的共同交易日从 {result.start} 开始，早于该日的数据不参与本次计算。</Callout>}
      <PlainFold id="pr-summary" half title="文字总结" plain="把这次算出来的结果用几段话说一遍。">
        <AutoConclusions comparison={comparison} index={index} input={input} />
      </PlainFold>
      <PlainFold id="pr-compare" half title="换几种拿法比一比" plain={`同样的钱，按现在的规则最后是 ${money(result.finalAmount)}，一直不动是 ${money(comparison.custom.hold.finalAmount)}。`}>
        <ComparisonGrid comparison={comparison} />
      </PlainFold>
      <DataNotices index={index} input={input} />
      {result.episodes.length > 0 && <PlainFold id="pr-episodes" title="每次大跌时怎么样" plain={`这段时间一共遇到 ${result.episodes.length} 次大跌。`}>
        <SwitchEpisodes result={result} baseline={baseline} input={input} />
      </PlainFold>}
      <PlainFold id="pr-metrics" title="详细数字" plain={`现在的规则最多跌过 ${percent(Math.abs(result.maxDrawdown.value))}，一共调过 ${result.tradeCount} 次仓。`}>
        <MetricsTable comparison={comparison} />
      </PlainFold>
      <PlainFold id="pr-curve" title="钱是怎么涨起来的" plain="一张走势图：调仓、不动、纳指放在一起看。">
        <EquityChart comparison={comparison} />
      </PlainFold>
      <PlainFold id="pr-years" title="每一年赚多少" plain={result.yearly.length ? `${result.yearly.length} 个年份里，${result.yearly.filter(row => row.ret > 0).length} 个是赚的。` : '没有可按年统计的数据。'}>
        <YearlyReturns comparison={comparison} />
      </PlainFold>
      {(result.signalState || result.distance.length > 0) && <PlainFold id="pr-now" title="现在走到哪了" plain={`按 ${result.end} 的价格，离下一次调仓还有多远。`}>
        <CurrentStatus result={result} names={names} input={input} />
      </PlainFold>}
      <PlainFold id="pr-drop" title="少买一只会怎样" plain="每次去掉一只重新算，看结果靠不靠某一只。">
        <LeaveOneOut comparison={comparison} names={names} input={input} />
      </PlainFold>
      <TradeLog result={result} />
    </div>
  )
}
