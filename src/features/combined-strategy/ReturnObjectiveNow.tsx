import React from 'react'
import type { TierId } from '../macro-posture/composite/types'
import { tierLabel } from './labels'
import { RETURN_OBJECTIVE, RETURN_OBJECTIVE_TITLE, m13Share, shareText } from './returnObjective'
import type { CombinedStrategyFile } from './types'

/** 现在应持有的档位：读数与月底官方档不同时先按官方档持有 */
export function holdTier(current: CombinedStrategyFile['current']): { tier: TierId | null; pending: TierId | null } {
  const cur = current.macroTier ?? null
  const off = current.official?.tier ?? null
  if (off && cur && off !== cur) return { tier: off, pending: cur }
  return { tier: cur ?? off, pending: null }
}

/**
 * 「现在怎么做」里的两套配置并排：按收益目标（美股 × 1.3）与现行 v2.2。
 * 数字只由当月档位查映射表得到，不重算。
 */
export default function ReturnObjectiveNow({
  data,
  cap,
}: {
  data: CombinedStrategyFile
  cap: number
}): JSX.Element | null {
  const { tier, pending } = holdTier(data.current)
  const row = RETURN_OBJECTIVE.mapping.find(r => r.tier === tier)
  if (!tier || !row) return null
  const m13 = row.m13
  const v22 = row.v22
  const pendingM13 = pending ? m13Share(pending) : null
  const levered = m13 > 1
  const capImplied = Math.round(cap * m13)

  return (
    <div className="cs-ro-now" data-testid="cs-ro-now" role="group" aria-label="两套配置的当月建议仓位">
      <div className="cs-ro-now__cell cs-ro-now__cell--m13" data-testid="cs-ro-now-m13">
        <span className="cs-ro-now__kicker">{RETURN_OBJECTIVE_TITLE}</span>
        <span className="cs-ro-now__value">{shareText(m13)}</span>
        <span className="cs-ro-now__sub">
          {tierLabel(tier)}档 {shareText(v22)} × 1.3
          {pendingM13 != null && pending ? `；月底可能变为 ${shareText(pendingM13)}（${tierLabel(pending)}）` : ''}
        </span>
        {levered ? (
          <span className="cs-ro-now__lev" data-testid="cs-ro-now-leverage">
            上限按 100% 计时，超过 100% 的 {shareText(m13 - 1)} 需融资（保证金账户）
          </span>
        ) : (
          <span className="cs-ro-now__sub">这一档不需要融资</span>
        )}
      </div>
      <div className="cs-ro-now__cell" data-testid="cs-ro-now-v22">
        <span className="cs-ro-now__kicker">现行宏观攻守 v2.2（对照）</span>
        <span className="cs-ro-now__value">{shareText(v22)}</span>
        <span className="cs-ro-now__sub">{tierLabel(tier)}档，不加杠杆</span>
      </div>
      <p className="cs-ro-now__note">
        换算成你的仓位：上限 {cap}% × {shareText(m13)} ≈ {capImplied}%
        {capImplied > 100 ? '（超过 100% 的部分需融资）' : '（不需要融资）'}。下面「不加杠杆」等做法针对现行 v2.2。
        {' '}<a href="#cs-return">限制与回测对照</a>
      </p>
    </div>
  )
}
