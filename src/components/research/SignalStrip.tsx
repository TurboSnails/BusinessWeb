// 重点块下方常驻的决策信号四格；完整依据、来源与规则在结论标签的「几种算法比一比」。
import React from 'react'
import { SIGNAL_NAMES, type Direction, type Signal } from '../../features/signals/companySignals'
import type { DcfSummary } from '../../features/dcf/filter'
import { autoDcfExclusion } from '../../features/dcf/participation'
import { formatMoneyAmount } from './scenarioPrices'

const DIRECTION: Record<string, { text: string; dot?: string }> = {
  '1': { text: '看着不错', dot: 'rf-dot rf-dot--good' },
  '0': { text: '一般', dot: 'rf-dot' },
  '-1': { text: '要小心', dot: 'rf-dot rf-dot--warn' },
  null: { text: '不算数' },
}
const dirOf = (d: Direction) => DIRECTION[String(d)]
const vsNow = (v: number): string => (Math.abs(v) < 0.005 ? '和现在差不多' : `比现在${v > 0 ? '高' : '低'} ${Math.abs(v * 100).toFixed(0)}%`)
function plainVerdict(s: Signal, dcf: DcfSummary | undefined): string {
  if (s.id === 'scenario') {
    const m = s.verdict.match(/^基准 ([+-]\d+)%$/)
    if (m) return vsNow(Number(m[1]) / 100)
    return s.verdict === '情景价未认证' ? '旧估价停用了' : s.verdict === '没有情景' ? '没有估价' : s.verdict
  }
  // 站内的「安全边际」= 合理价 ÷ 现价 − 1（features/dcf/filter.ts），本来就是「比现在高多少」，不用再换算
  if (s.id === 'dcf' && s.verdict.startsWith('安全边际') && dcf?.mos != null) return vsNow(dcf.mos)
  return s.verdict
}

/** 电脑估得离谱或靠不住时，不给价格、也不说便宜还是贵 */
function skipText(dcf: DcfSummary | undefined): string | undefined {
  const excluded = autoDcfExclusion(dcf)
  if (!excluded) return undefined
  return excluded.short === '缺少现价' ? '缺少现价，这次不看' : '这种算法不适合这家公司，不看'
}

export default function SignalStrip({ signals, dcf, outdated, caution, conflicts, reviewedWait }: {
  signals: readonly Signal[]
  reviewedWait?: boolean
  dcf?: DcfSummary
  outdated: { rating?: string; scenario?: string }
  /** 这格数字的使用限制（没有兑现日、财报日期没读到）；只作说明，不改方向 */
  caution?: { rating?: string; scenario?: string }
  conflicts: number
}): JSX.Element {
  const label = (s: Signal): string => (s.id === 'dcf' && dcf?.price != null
    ? `${dcf.source === 'mine' ? '我自己算的' : SIGNAL_NAMES.dcf} · ${formatMoneyAmount(Number(dcf.price.toFixed(2)), dcf.currency)}` : SIGNAL_NAMES[s.id])
  const old = (s: Signal): boolean => (s.id === 'rating' && !!outdated.rating) || (s.id === 'scenario' && !!outdated.scenario)
  const limit = (s: Signal): string | undefined => (s.id === 'rating' ? caution?.rating : s.id === 'scenario' ? caution?.scenario : undefined)
  return (
    <section className="rf-panel cd-strip" aria-labelledby="cd-strip-title">
      <h2 id="cd-strip-title" className="cd-sr-only">几种算法怎么看</h2>
      <dl className="cd-strip__grid">
        {signals.map(s => {
          const skip = s.id === 'dcf' ? skipText(dcf) : undefined
          if (skip) return (
            <div key={s.id} data-signal={s.id}>
              <dt className="rf-sub">{SIGNAL_NAMES.dcf}</dt>
              <dd><span className="cd-strip__dir">{skip}</span></dd>
            </div>
          )
          const roughOnly = reviewedWait && s.id === 'dcf' && dcf?.source === 'auto' && dcf.price != null
          const d = roughOnly ? { text: '电脑粗算，只作参考', dot: 'rf-dot' } : dirOf(s.direction)
          return (
            <div key={s.id} data-signal={s.id}>
              <dt className="rf-sub">{label(s)}</dt>
              <dd>
                {!roughOnly && <b>{plainVerdict(s, dcf)}</b>}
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
