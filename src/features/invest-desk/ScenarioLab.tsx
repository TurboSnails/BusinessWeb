import React, { useState } from 'react'
import { Details } from '../../components/ui/Details'
import './scenarioLab.css'

export const PERIODS = [3, 6, 12] as const
export const SCENARIOS = [
  { id: 'bear', label: '悲观' },
  { id: 'base', label: '基准' },
  { id: 'bull', label: '乐观' },
] as const
type Period = typeof PERIODS[number]
type Scenario = typeof SCENARIOS[number]['id']
type Cell = { eps: string; pe: string }
type Store = Record<Period, Record<Scenario, Cell>>

const blank = (): Record<Scenario, Cell> => ({
  bear: { eps: '', pe: '' }, base: { eps: '', pe: '' }, bull: { eps: '', pe: '' },
})
const initial = (): Store => ({ 3: blank(), 6: blank(), 12: blank() })

export type Parsed = { state: 'empty' } | { state: 'invalid' } | { state: 'ok'; value: number }
/** 输入为百分数。空串为未填；非数字、超出 (−100, 10000] 为无效。 */
export function parsePct(text: string): Parsed {
  const t = text.trim().replace(/%$/, '').trim()
  if (!t) return { state: 'empty' }
  if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(t)) return { state: 'invalid' }
  const n = Number(t)
  if (!Number.isFinite(n) || n <= -100 || n > 10000) return { state: 'invalid' }
  return { state: 'ok', value: n }
}
/** 回报 = (1+EPS变化)×(1+PE变化)−1，单位 %。不含股息。 */
export function combine(eps: number, pe: number): number {
  return ((1 + eps / 100) * (1 + pe / 100) - 1) * 100
}
const sign = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n).toFixed(1) + '%'

function Row({ label, cell, onChange, period }: {
  label: string; cell: Cell; period: Period; onChange: (k: keyof Cell, v: string) => void
}) {
  const e = parsePct(cell.eps), p = parsePct(cell.pe)
  const bad = e.state === 'invalid' || p.state === 'invalid'
  let out: React.ReactNode
  if (bad) out = <span role="alert" className="idk-scenario-bad">请输入大于 −100 的数字。</span>
  else if (e.state === 'ok' && p.state === 'ok') {
    const total = combine(e.value, p.value)
    const epsPart = e.value, pePart = p.value
    const cross = total - epsPart - pePart
    out = <span className="idk-scenario-out">
      <b>{sign(total)}</b>
      <small>盈利 {sign(epsPart)}　估值 {sign(pePart)}　交叉 {sign(cross)}</small>
    </span>
  } else out = <span className="idk-scenario-wait">两项都填后显示。</span>
  const id = `idk-scenario-${period}-${label}`
  return <div className="idk-scenario-row" role="group" aria-label={`${period} 个月${label}`}>
    <strong>{label}</strong>
    <label htmlFor={id + '-eps'}>EPS 变化 %
      <input id={id + '-eps'} inputMode="decimal" autoComplete="off" value={cell.eps}
        aria-invalid={e.state === 'invalid'} onChange={ev => onChange('eps', ev.target.value)} />
    </label>
    <label htmlFor={id + '-pe'}>PE 变化 %
      <input id={id + '-pe'} inputMode="decimal" autoComplete="off" value={cell.pe}
        aria-invalid={p.state === 'invalid'} onChange={ev => onChange('pe', ev.target.value)} />
    </label>
    <div className="idk-scenario-result" aria-live="polite">{out}</div>
  </div>
}

export function ScenarioLab() {
  const [period, setPeriod] = useState<Period>(6)
  const [store, setStore] = useState<Store>(initial)
  const set = (s: Scenario, k: keyof Cell, v: string) =>
    setStore(prev => ({ ...prev, [period]: { ...prev[period], [s]: { ...prev[period][s], [k]: v } } }))
  return <Details foldId="scenario" className="idk-scenario">
    <summary>情景测算 · 盈利与估值</summary>
    <div className="idk-scenario-body">
      <p className="idk-scenario-note">价格回报 = (1 + 每股盈利变化率) × (1 + 市盈率变化率) − 1。请使用相同期间、相同口径的假设。</p>
      <div className="idk-scenario-tabs" role="group" aria-label="期限">
        {PERIODS.map(m => <button key={m} type="button" aria-pressed={m === period}
          onClick={() => setPeriod(m)}>{m} 个月</button>)}
      </div>
      {SCENARIOS.map(s => <Row key={s.id + period} label={s.label} period={period} cell={store[period][s.id]}
        onChange={(k, v) => set(s.id, k, v)} />)}
      <p className="idk-scenario-note">
        算例（演示，不是实测或预测）：若 EPS +10%、PE −5%，则 1.10 × 0.95 − 1 = +4.5%。
        盈利涨而估值降会部分抵消。
      </p>
      <p className="idk-scenario-note">只算价格回报，不含股息。结果取决于输入的假设。输入只在本页内存，刷新即清空。</p>
    </div>
  </Details>
}
