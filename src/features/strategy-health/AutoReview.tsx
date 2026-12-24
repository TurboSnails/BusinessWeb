import './autoReview.css'
import type { Health } from './health'
import { LIMITS, type Episode } from './alertTypes'
import { plainOf } from './plain'

/** 与 measure 的浮点噪音容差一致 */
const ZERO = 1e-12
const isZero = (v: number) => Math.abs(v) <= ZERO
const sign = (v: number, unit: string) => {
  if (isZero(v)) return '0.00' + unit
  const mag = Math.abs(v) * 100
  return (v > 0 ? '+' : '−') + (mag < 0.005 ? '不足 0.01' : mag.toFixed(2)) + unit
}
const pct = (v: number) => sign(v, '%')
const pp = (v: number) => sign(v, ' 个百分点')
const plain = (v: number) => Math.abs(v)<0.00005?'不足 0.01':(Math.abs(v) * 100).toFixed(2)

export type Recap = {
  from: string; to: string
  strategy: number; benchmark: number; gap: number
  cumulativeBefore: number; cumulativeAfter: number
  drawdownBefore: number; drawdownAfter: number
}

/** 末两次观测的区间收益：用两端累计净值做比值，不用累计收益相减。 */
export function lastInterval(row: Health): Recap | null {
  const t = row.metrics?.trail
  if (!t || t.length < 2) return null
  const a = t[t.length - 2], b = t[t.length - 1]
  const strategy = (1 + b.strategy) / (1 + a.strategy) - 1
  const benchmark = (1 + b.benchmark) / (1 + a.benchmark) - 1
  const out = {
    from: a.date, to: b.date, strategy, benchmark, gap: strategy - benchmark,
    cumulativeBefore: a.strategy - a.benchmark, cumulativeAfter: b.strategy - b.benchmark,
    drawdownBefore: a.drawdown, drawdownAfter: b.drawdown,
  }
  return Object.values(out).every(v => typeof v === 'string' || Number.isFinite(v)) ? out : null
}

export function gapChange(before: number, after: number): string {
  const d = after - before
  if (isZero(d)) return '差距没变'
  if (isZero(before) || isZero(after) || before * after < 0) {
    return isZero(after) ? '现在打平' : after > 0 ? '变成领先' : '变成落后'
  }
  const wider = Math.abs(after) > Math.abs(before)
  return (after > 0 ? '领先' : '落后') + (wider ? '变多' : '变少')
}
export function drawdownChange(before: number, after: number): string {
  if (isZero(after)) return isZero(before) ? '还在最高点' : '涨回最高点'
  if (isZero(after - before)) return '没变'
  return after < before ? '跌得更多' : '涨回一些'
}

type Scope = 'current' | 'history' | 'none'
export function scopeOf(row: Health): { scope: Scope; why: string } {
  if (!row.metrics) return { scope: 'none', why: row.path?.mode === 'waiting' ? '还没有成绩' : '没有可比的成绩' }
  if (row.path?.reference) return { scope: 'none', why: '这条只作参考，不拿它下结论' }
  if (row.path?.mode !== 'ready') return { scope: 'none', why: '还没有正式成绩' }
  if (row.problem) return { scope: 'history', why: '数据太旧或没对上，下面只能当历史看' }
  return { scope: 'current', why: '' }
}

const KIND = { behind: '比对照少', drawdown: '从最高点跌' } as const
// 落后是收益差（百分点），回撤是净值跌幅（%）
const value = (e: Episode, v: number) => (e.kind === 'behind' ? pp(v) : pct(v))
const limitOf = (e: Episode) => (e.kind === 'behind' ? LIMITS.behind : LIMITS.drawdown)
/** 首次幅度达线才是幅度触发，否则是持续满 LIMITS.days 自然日触发 */
export const byMagnitude = (e: Episode) => e.triggerValue <= -limitOf(e) + ZERO
export const reason = (e: Episode) => byMagnitude(e)
  ? '到了 ' + plain(limitOf(e)) + (e.kind === 'behind' ? ' 个百分点' : '%') + '，所以提醒'
  : '连续 ' + LIMITS.days + ' 天没恢复，所以提醒（当时还不到 ' + plain(limitOf(e)) + (e.kind === 'behind' ? ' 个百分点' : '%') + '）'

export function nextSteps(row: Health, r: Recap, history: Episode[], hist: boolean): string {
  const steps: string[] = []
  if (hist) steps.push('先等数据更新')
  const m = row.metrics
  if (r.cumulativeAfter < -ZERO) steps.push('能不能追上对照（还差 ' + plain(r.cumulativeAfter) + ' 个百分点）')
  if (r.drawdownAfter < -ZERO && m) steps.push('能不能涨回 ' + m.drawdown.peak + ' 的最高点')
  const open = history.some(e => !e.ended)
  const last = sortedHistory(history).find(e => e.ended)
  if (!open && last && r.cumulativeAfter >= -ZERO && r.drawdownAfter >= -ZERO) steps.push('上次变差在 ' + last.ended + ' 恢复了，会不会再变差')
  if (!steps.length) steps.push('下次更新后有没有变差')
  return steps.join('，') + '。'
}

export function sortedHistory(history: Episode[]): Episode[] {
  return [...history].sort((a, b) => b.triggered.localeCompare(a.triggered) || a.kind.localeCompare(b.kind))
}

export function AutoReview({ row, history }: { row: Health; history: Episode[] }) {
  const { scope, why } = scopeOf(row)
  const r = scope === 'none' ? null : lastInterval(row)
  const eps = sortedHistory(history ?? [])
  const hist = scope === 'history'
  const versus = plainOf(row.record).versus
  return <section className="sh-auto" aria-label="最近变化">
    <h3>最近变化</h3>
    {why && <p className="sh-auto-note">{why}。</p>}
    {scope !== 'none' && !r && <p className="sh-auto-note">记录不到两次，还看不出变化。</p>}
    {r && <>
      <p>{hist ? '旧记录' : '最近一次'} {r.from} 至 {r.to}，它 {pct(r.strategy)}，{versus} {pct(r.benchmark)}，相差 {pp(r.gap)}。</p>
      <p>从头算，和对照的差距 {pp(r.cumulativeBefore)} → {pp(r.cumulativeAfter)}，{gapChange(r.cumulativeBefore, r.cumulativeAfter)}。
        离最高点 {pct(r.drawdownBefore)} → {pct(r.drawdownAfter)}，{drawdownChange(r.drawdownBefore, r.drawdownAfter)}。</p>
      <p className="sh-auto-next">接下来看，{nextSteps(row, r, eps, hist)}</p>
    </>}
    <details className="sh-auto-history">
      <summary>以前变差过几次（{eps.length} 次）</summary>
      {eps.length === 0 ? <p>{scope==='none'?'还没有正式记录。':'还没有变差过。'}</p> : <ol>
        {eps.map(e => <li key={e.kind + e.triggered + e.anchor}>
          <strong>{KIND[e.kind]}</strong>　<small>{reason(e)}</small>
          <dl>
            <div><dt>从哪天算</dt><dd>{e.anchor}</dd></div>
            <div><dt>提醒那天</dt><dd>{e.triggered} · {value(e, e.triggerValue)}</dd></div>
            <div><dt>最差那天</dt><dd>{e.worstDate} · {value(e, e.worst)}</dd></div>
            <div><dt>{e.ended ? '恢复' : '现在'}</dt><dd>{e.ended ? e.ended : '还没恢复 · 最近 ' + value(e, e.current)}</dd></div>
          </dl>
        </li>)}
      </ol>}
    </details>
  </section>
}
