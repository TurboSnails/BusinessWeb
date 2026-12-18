import './autoReview.css'
import type { Health } from './health'
import { LIMITS, type Episode } from './alertTypes'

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
  if (isZero(d)) return '累计差不变'
  if (isZero(before) || isZero(after) || before * after < 0) {
    return isZero(after) ? '累计差回到持平' : after > 0 ? '累计差转为领先' : '累计差转为落后'
  }
  const wider = Math.abs(after) > Math.abs(before)
  return (after > 0 ? '领先' : '落后') + (wider ? '扩大' : '收窄')
}
export function drawdownChange(before: number, after: number): string {
  if (isZero(after)) return isZero(before) ? '仍在高点' : '回到高点'
  if (isZero(after - before)) return '回撤不变'
  return after < before ? '回撤加深' : '回撤收窄'
}

type Scope = 'current' | 'history' | 'none'
export function scopeOf(row: Health): { scope: Scope; why: string } {
  if (!row.metrics) return { scope: 'none', why: row.path?.mode === 'waiting' ? '等待结算，没有可比区间' : '没有可比净值，不推导表现' }
  if (row.path?.reference) return { scope: 'none', why: '参考对照，不用于当前判断' }
  if (row.path?.mode !== 'ready') return { scope: 'none', why: '暂无正式可比区间' }
  if (row.problem) return { scope: 'history', why: '数据陈旧或待核，以下仅作历史回看' }
  return { scope: 'current', why: '' }
}

const KIND = { behind: '累计落后', drawdown: '策略回撤' } as const
// 落后是收益差（百分点），回撤是净值跌幅（%）
const value = (e: Episode, v: number) => (e.kind === 'behind' ? pp(v) : pct(v))
const limitOf = (e: Episode) => (e.kind === 'behind' ? LIMITS.behind : LIMITS.drawdown)
/** 首次幅度达线才是幅度触发，否则是持续满 LIMITS.days 自然日触发 */
export const byMagnitude = (e: Episode) => e.triggerValue <= -limitOf(e) + ZERO
export const reason = (e: Episode) => byMagnitude(e)
  ? '幅度触发，达 −' + plain(limitOf(e)) + (e.kind === 'behind' ? ' 个百分点' : '%')
  : '持续满 ' + LIMITS.days + ' 个自然日触发，首日幅度未达 −' + plain(limitOf(e)) + (e.kind === 'behind' ? ' 个百分点' : '%')

export function nextSteps(row: Health, r: Recap, history: Episode[], hist: boolean): string {
  const steps: string[] = []
  if (hist) steps.push('先核对数据日期是否已更新到最新收盘，再重新看区间')
  const m = row.metrics
  if (r.cumulativeAfter < -ZERO) steps.push('核对累计落后 ' + plain(r.cumulativeAfter) + ' 个百分点是否追平')
  if (r.drawdownAfter < -ZERO && m) steps.push('核对净值能否收复 ' + m.drawdown.peak + ' 的上个高点')
  const open = history.some(e => !e.ended)
  const last = sortedHistory(history).find(e => e.ended)
  if (!open && last && r.cumulativeAfter >= -ZERO && r.drawdownAfter >= -ZERO) steps.push('核对最近解除日 ' + last.ended + ' 与当前读数一致')
  if (!steps.length) steps.push('核对下一观测日策略与基准净值是否同日入账')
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
  return <section className="sh-auto" aria-label="自动复盘">
    <h3>自动复盘</h3>
    {why && <p className="sh-auto-note">{why}。</p>}
    {scope !== 'none' && !r && <p className="sh-auto-note">可比观测不足两次，暂无最近区间。</p>}
    {r && <>
      <p>{hist ? '历史区间' : '最近一段'} {r.from} 至 {r.to}，策略 {pct(r.strategy)}，基准 {pct(r.benchmark)}，收益差 {pp(r.gap)}。</p>
      <p>累计差 {pp(r.cumulativeBefore)} → {pp(r.cumulativeAfter)}，{gapChange(r.cumulativeBefore, r.cumulativeAfter)}。
        {hist ? '末次' : '当前'}回撤 {pct(r.drawdownBefore)} → {pct(r.drawdownAfter)}，{drawdownChange(r.drawdownBefore, r.drawdownAfter)}。</p>
      <p className="sh-auto-next">下一步，{nextSteps(row, r, eps, hist)}</p>
      <p className="sh-auto-note">仅按默认对照{row.path?.benchmark ? ' ' + row.path.benchmark : ''}复盘，不含切换对照。</p>
    </>}
    <details className="sh-auto-history">
      <summary>预警历史（{eps.length} 次）</summary>
      {eps.length === 0 ? <p>{scope==='none'?'暂无可核对的正式预警历史。':'没有收益触发记录。'}</p> : <ol>
        {eps.map(e => <li key={e.kind + e.triggered + e.anchor}>
          <strong>{KIND[e.kind]}</strong>　<small>{reason(e)}</small>
          <dl>
            <div><dt>起算</dt><dd>{e.anchor}</dd></div>
            <div><dt>触发</dt><dd>{e.triggered} · {value(e, e.triggerValue)}</dd></div>
            <div><dt>最差</dt><dd>{e.worstDate} · {value(e, e.worst)}</dd></div>
            <div><dt>{e.ended ? '解除' : '状态'}</dt><dd>{e.ended ? e.ended : '截至记录仍持续 · 最近 ' + value(e, e.current)}</dd></div>
          </dl>
        </li>)}
      </ol>}
      <small>失败或到期复核不属于收益触发，不在此列。</small>
    </details>
  </section>
}
