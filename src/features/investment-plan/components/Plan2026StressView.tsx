import React from 'react'
import { runAllStressScenarios } from '../../plan/stressTest'
import { fmtPct, num } from '../planFormat'
import { Note } from './planUi'
import { type Holding } from '../plan2026Data'

export const StressView: React.FC<{ rows: Holding[]; useAmount: boolean }> = ({ rows, useAmount }) => {
  const results = runAllStressScenarios(rows.map(r => ({ name: r.name, weight: useAmount ? num(r.amount) || 0 : num(r.target) || 0 })))
  if (results.every(r => r.portfolioReturn == null)) return null
  const pct = (n: number | null) => (n == null ? '—' : `${n > 0 ? '+' : ''}${(n * 100).toFixed(1)}%`)
  return (
    <div className="plan-mt-lg">
      <div className="plan-subhead plan-subhead--tight">如果历史重演：把这套配置放回过去的危机（{useAmount ? '按当前金额' : '按目标占比'}）</div>
      <p className="plan-lead plan-lead--sm">
        用真实历史序列，期初按权重买入、窗口内不再平衡。窗口事先固定，不按结果挑选；某资产在窗口开始时还没有数据，就不替代，只算有数据的部分并标出。
      </p>
      <div className="ui-table-wrap plan-table-wrap">
        <table className="ui-table plan-table">
          <thead>
            <tr>
              {['情景', '窗口', '组合涨跌', '窗口内最大回撤', '拖累最大', '数据覆盖'].map(h => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {results.map(r => {
              const worst = r.contributors[0]
              return (
                <tr key={r.scenario.id}>
                  <td className="plan-strong plan-minw-150">{r.scenario.name}</td>
                  <td className="plan-nowrap plan-small plan-muted">{r.scenario.start} ~ {r.scenario.end}</td>
                  <td className="plan-strong" style={{ color: (r.portfolioReturn ?? 0) < 0 ? 'var(--down-ink)' : 'var(--up-ink)' }}>{pct(r.portfolioReturn)}</td>
                  <td>{r.maxDrawdown == null ? '—' : `-${(r.maxDrawdown * 100).toFixed(1)}%`}</td>
                  <td>{worst && worst.contribution < 0 ? `${worst.name}（${pct(worst.assetReturn)}）` : '—'}</td>
                  <td className="plan-small" style={{ color: r.coverage < 1 ? 'var(--warm-ink)' : 'var(--text-secondary)' }}>
                    {r.portfolioReturn == null ? '无数据' : `${fmtPct(r.coverage * 100, 0)}${r.noData.length ? `，${r.noData.join('、')}当时无数据` : ''}`}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div className="ui-stack ui-stack--sm plan-mt">
        <Note tone="gray">
          这是已发生的历史，不是预测，也不是最坏情形：下一次危机的形状不会和任何一次相同。它的用处是在晴天看一眼“最难受的时候大概是什么感觉”，再回头确认备用金和仓位撑得住。红利与标普500、沪深300为全收益，国债指数含利息，黄金为ETF收盘价，恒生科技为价格指数；均未计汇率与交易成本；回撤按周度采样，会略低估日内回撤。
        </Note>
      </div>
    </div>
  )
}
