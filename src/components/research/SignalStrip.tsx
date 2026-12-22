// 重点块下方常驻的决策信号四格；完整依据、来源与规则在结论标签的「决策信号汇总」。
import React from 'react'
import type { Direction, Signal } from '../../features/signals/companySignals'
import type { DcfSummary } from '../../features/dcf/filter'
import { formatMoneyAmount } from './scenarioPrices'

const DIRECTION: Record<string, { text: string; dot?: string }> = {
  '1': { text: '偏积极', dot: 'rf-dot rf-dot--good' },
  '0': { text: '中性', dot: 'rf-dot' },
  '-1': { text: '偏谨慎', dot: 'rf-dot rf-dot--warn' },
  null: { text: '不参与' },
}
const dirOf = (d: Direction) => DIRECTION[String(d)]

export default function SignalStrip({ signals, dcf, outdated, caution, conflicts }: {
  signals: readonly Signal[]
  dcf?: DcfSummary
  outdated: { rating?: string; scenario?: string }
  /** 这格数字的使用限制（没有兑现日、财报日期没读到）；只作说明，不改方向 */
  caution?: { rating?: string; scenario?: string }
  conflicts: number
}): JSX.Element {
  const label = (s: Signal): string => (s.id === 'dcf' && dcf?.price != null
    ? `${dcf.source === 'mine' ? '本人' : '自动'} DCF · ${formatMoneyAmount(Number(dcf.price.toFixed(2)), dcf.currency)}` : s.label)
  const old = (s: Signal): boolean => (s.id === 'rating' && !!outdated.rating) || (s.id === 'scenario' && !!outdated.scenario)
  const limit = (s: Signal): string | undefined => (s.id === 'rating' ? caution?.rating : s.id === 'scenario' ? caution?.scenario : undefined)
  return (
    <section className="rf-panel cd-strip" aria-labelledby="cd-strip-title">
      <h2 id="cd-strip-title" className="cd-sr-only">决策信号</h2>
      <dl className="cd-strip__grid">
        {signals.map(s => {
          const d = dirOf(s.direction)
          return (
            <div key={s.id} data-signal={s.id}>
              <dt className="rf-sub">{label(s)}</dt>
              <dd>
                <b>{s.verdict}</b>
                <span className="cd-strip__dir">{d.dot && <span className={limit(s) ? 'rf-dot' : d.dot} aria-hidden="true" />}{d.text}{old(s) && ' · 财报前'}</span>
                {limit(s) && <span className="rf-sub">{limit(s)}</span>}
              </dd>
            </div>
          )
        })}
      </dl>
      {conflicts > 0 && <p className="cd-strip__conflict"><span className="rf-dot rf-dot--warn" aria-hidden="true" />有 {conflicts} 处信号分歧<a className="rf-link" href="#cd-signals">看分歧与依据</a></p>}
    </section>
  )
}
