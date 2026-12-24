// 重点块下方常驻的决策信号四格；完整依据、来源与规则在结论标签的「决策信号汇总」。
import React from 'react'
import type { Direction, Signal } from '../../features/signals/companySignals'
import type { DcfSummary } from '../../features/dcf/filter'
import { formatMoneyAmount } from './scenarioPrices'

const DIRECTION: Record<string, { text: string; dot?: string }> = {
  '1': { text: '看着不错', dot: 'rf-dot rf-dot--good' },
  '0': { text: '一般', dot: 'rf-dot' },
  '-1': { text: '要小心', dot: 'rf-dot rf-dot--warn' },
  null: { text: '不算数' },
}
const dirOf = (d: Direction) => DIRECTION[String(d)]
/** 这一排给外行看，用大白话；「决策信号汇总」里仍用原名 */
const PLAIN: Record<Signal['id'], string> = { rating: '本站的看法', scenario: '按正常情况估', dcf: '按现金流算', lynch: '公司类型', decision: '我的决定' }
const vsNow = (v: number): string => (Math.abs(v) < 0.005 ? '和现在差不多' : `比现在${v > 0 ? '高' : '低'} ${Math.abs(v * 100).toFixed(0)}%`)
function plainVerdict(s: Signal, dcf: DcfSummary | undefined): string {
  if (s.id === 'scenario') {
    const m = s.verdict.match(/^基准 ([+-]\d+)%$/)
    if (m) return vsNow(Number(m[1]) / 100)
    return s.verdict === '情景价未认证' ? '旧估价停用了' : s.verdict === '没有情景' ? '没有估价' : s.verdict
  }
  // 安全边际 = 1 − 现价 ÷ 合理价，换算成合理价比现价高多少
  if (s.id === 'dcf' && s.verdict.startsWith('安全边际') && dcf?.mos != null && dcf.mos < 1) return vsNow(1 / (1 - dcf.mos) - 1)
  return s.verdict
}

export default function SignalStrip({ signals, dcf, outdated, caution, conflicts }: {
  signals: readonly Signal[]
  dcf?: DcfSummary
  outdated: { rating?: string; scenario?: string }
  /** 这格数字的使用限制（没有兑现日、财报日期没读到）；只作说明，不改方向 */
  caution?: { rating?: string; scenario?: string }
  conflicts: number
}): JSX.Element {
  const label = (s: Signal): string => (s.id === 'dcf' && dcf?.price != null
    ? `${dcf.source === 'mine' ? '我自己算的' : PLAIN.dcf} · ${formatMoneyAmount(Number(dcf.price.toFixed(2)), dcf.currency)}` : PLAIN[s.id])
  const old = (s: Signal): boolean => (s.id === 'rating' && !!outdated.rating) || (s.id === 'scenario' && !!outdated.scenario)
  const limit = (s: Signal): string | undefined => (s.id === 'rating' ? caution?.rating : s.id === 'scenario' ? caution?.scenario : undefined)
  return (
    <section className="rf-panel cd-strip" aria-labelledby="cd-strip-title">
      <h2 id="cd-strip-title" className="cd-sr-only">几种算法怎么看</h2>
      <dl className="cd-strip__grid">
        {signals.map(s => {
          const d = dirOf(s.direction)
          return (
            <div key={s.id} data-signal={s.id}>
              <dt className="rf-sub">{label(s)}</dt>
              <dd>
                <b>{plainVerdict(s, dcf)}</b>
                <span className="cd-strip__dir">{d.dot && <span className={limit(s) ? 'rf-dot' : d.dot} aria-hidden="true" />}{d.text}{old(s) && ' · 财报前'}</span>
                {limit(s) && <span className="rf-sub">{limit(s)}</span>}
              </dd>
            </div>
          )
        })}
      </dl>
      {conflicts > 0 && <p className="cd-strip__conflict"><span className="rf-dot rf-dot--warn" aria-hidden="true" />有 {conflicts} 处说法不一样<a className="rf-link" href="#cd-signals">看哪里不一样</a></p>}
    </section>
  )
}
