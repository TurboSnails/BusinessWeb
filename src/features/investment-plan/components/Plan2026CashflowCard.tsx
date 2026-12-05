import React from 'react'
import { WITHDRAWAL_RATE, calculateCashflow } from '../../plan/cashflow'
import { Target } from 'lucide-react'
import { fmtMoney, fmtPct, num } from '../planFormat'
import { Card, Note, useExampleState } from './planUi'
import { type Holding } from '../plan2026Data'

interface CashflowState {
  expense: string
  reserve: string
  yields: Record<string, string>
}

export const CashflowCard: React.FC<{ rows: Holding[] }> = ({ rows }) => {
  const [st, setSt] = useExampleState<CashflowState>('cashflow', { expense: '', reserve: '', yields: {} })
  const withAmount = rows.filter(r => (num(r.amount) || 0) > 0)
  const result = calculateCashflow({
    expense: num(st.expense),
    reserve: num(st.reserve),
    assets: withAmount.map(r => ({ amount: num(r.amount), yieldPct: num(st.yields[r.name] ?? '') }))
  })
  const setYield = (name: string, v: string) => setSt(p => ({ ...p, yields: { ...p.yields, [name]: v } }))
  const cov = (n: number | null) => (n == null ? '—' : fmtPct(n * 100, 0))
  const stat = (label: string, value: string, hint?: string) => (
    <div className="plan-mini">
      <div className="plan-xs plan-muted">{label}</div>
      <div className="plan-mini__value">{value}</div>
      {hint && <div className="plan-xs plan-muted">{hint}</div>}
    </div>
  )
  return (
    <Card title="自由生活覆盖率：资产能养活多少生活" icon={<Target size={18} />}>
      <p className="plan-lead">
        金额单位同上表（万元），资产取上表「当前金额」。两把尺子并列看：只靠股息利息（不动本金）能覆盖多少，和按 {WITHDRAWAL_RATE * 100}% 提款法则能覆盖多少。示例页不保存，刷新即恢复。
      </p>
      <div className="ui-cluster plan-mb">
        <label className="plan-label plan-label--grow">
          年必要生活开支（万元）
          <input className="ui-input plan-input-gap" inputMode="decimal" value={st.expense} onChange={e => setSt(p => ({ ...p, expense: e.target.value }))} />
        </label>
        <label className="plan-label plan-label--grow">
          备用金（万元，不投资）
          <input className="ui-input plan-input-gap" inputMode="decimal" value={st.reserve} onChange={e => setSt(p => ({ ...p, reserve: e.target.value }))} />
        </label>
      </div>
      {withAmount.length === 0 ? (
        <Note tone="gray">先在上表填入各项当前金额，这里再填各项的年化股息/利息率。</Note>
      ) : (
        <div className="ui-table-wrap plan-table-wrap">
          <table className="ui-table plan-table">
            <thead>
              <tr>{['资产', '当前金额', '年化股息/利息率 %', '年现金流'].map(h => <th key={h}>{h}</th>)}</tr>
            </thead>
            <tbody>
              {withAmount.map(r => (
                <tr key={r.id}>
                  <td>{r.name}</td>
                  <td>{fmtMoney(num(r.amount))}</td>
                  <td className="plan-w-130">
                    <input className="ui-input" aria-label={`股息率 ${r.name}`} inputMode="decimal" placeholder="自行查当前值" value={st.yields[r.name] ?? ''} onChange={e => setYield(r.name, e.target.value)} />
                  </td>
                  <td>{fmtMoney(((num(r.amount) || 0) * (num(st.yields[r.name] ?? '') || 0)) / 100)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {result.incomeCoverage != null && result.totalAssets > 0 && (
        <>
          <div className="ui-cluster plan-mt">
            {stat('股息利息覆盖率', cov(result.incomeCoverage), `预期年现金流 ${fmtMoney(result.income)}，加权股息率 ${fmtPct((result.weightedYield ?? 0) * 100, 2)}`)}
            {stat(`${WITHDRAWAL_RATE * 100}% 提款覆盖率`, cov(result.withdrawalCoverage), `每年可取约 ${fmtMoney(result.withdrawalAmount)}`)}
            {stat('备用金可撑', result.runwayMonths == null ? '—' : `${result.runwayMonths.toFixed(1)} 个月`, '零收入情况下')}
          </div>
          <div className="ui-stack ui-stack--sm plan-mt">
            <Note tone={(result.gap ?? 0) > 0 ? 'blue' : 'green'}>
              {(result.gap ?? 0) > 0
                ? `按 ${WITHDRAWAL_RATE * 100}% 法则，覆盖全部开支需要约 ${fmtMoney(result.requiredAssets ?? NaN)} 万元资产，目前还差约 ${fmtMoney(result.gap ?? NaN)} 万元。`
                : `按 ${WITHDRAWAL_RATE * 100}% 法则，资产规模已覆盖全部开支（需要约 ${fmtMoney(result.requiredAssets ?? NaN)} 万元）。`}
            </Note>
            <Note tone="gray">
              股息率不是收益率：为了把股息率做高而偏离配置，是用确定的规则换不确定的好看数字。股息和利息也会被削减，所以拿它和 {WITHDRAWAL_RATE * 100}% 提款线对照着看，不要只看其中一个。{WITHDRAWAL_RATE * 100}% 是经验法则，不是保证；只统计上表的底仓资产，主动额度不计入。
            </Note>
          </div>
        </>
      )}
    </Card>
  )
}
