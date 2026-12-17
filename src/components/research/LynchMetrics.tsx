import React from 'react'
import type { LynchInfo } from '../../data/companies'
import { signOf } from './keyMetrics'

// 公司列表「关键指标」列：PE / PEG / 利润增速 / 两年年化（港股另有股息）排成两列小表，缺失统一显示 —。
// PE 有 peAsOf 时单独标行情日，不与研究页价格锚点日混称「最新／同日」。

type LynchNums = Pick<LynchInfo, 'pe' | 'g' | 'c' | 'peg' | 'ph' | 'dy' | 'peAsOf'>

const fixed = (x: number, digits: number): string => {
  const t = x.toFixed(digits)
  return digits > 0 ? t.replace(/\.?0+$/, '') : t
}

/** 数值格式：PE 一位小数、PEG 两位、增速带正负号；null/undefined/非有限数 → — */
export const fmtLynch = (x: number | null | undefined, kind: 'pe' | 'peg' | 'pct' | 'yield'): string => {
  if (x === null || x === undefined || !Number.isFinite(x)) return '—'
  if (kind === 'pe') return `${fixed(x, 1)}×`
  if (kind === 'peg') return fixed(x, 2)
  if (kind === 'yield') return `${fixed(x, 1)}%`
  return `${x > 0 ? '+' : ''}${fixed(x, 1)}%`
}

/** PE 行情日展示：只取 YYYY-MM-DD，缺日返回 null（不填补、不用价格日冒充） */
export const lynchPeAsOfLabel = (peAsOf: string | null | undefined): string | null => {
  if (!peAsOf) return null
  const day = peAsOf.match(/^\d{4}-\d{2}-\d{2}/)?.[0]
  return day ? `PE行情日 ${day}` : null
}

export default function LynchMetrics({ info, market }: { info: LynchNums; market: string }): JSX.Element {
  const items: [string, string, string, boolean][] = [
    ['PE', fmtLynch(info.pe, 'pe'), '市盈率', false],
    ['PEG', fmtLynch(info.peg, 'peg'), 'PE ÷ 盈利增速', false],
    ['利润', fmtLynch(info.g, 'pct'), '近一年利润增速', true],
    ['两年年化', fmtLynch(info.c, 'pct'), '两年年化利润增速', true],
  ]
  if (info.dy !== null && info.dy !== undefined) items.push(['股息', fmtLynch(info.dy, 'yield'), '股息率', false])
  const peAsOf = lynchPeAsOfLabel(info.peAsOf)
  return (
    <div className="rn-lm" data-market={market}>
      <dl className="rn-lm__grid">
        {items.map(([k, v, title, toned]) => (
          <div key={k} className="rn-lm__item" title={title}>
            <dt>{k}</dt>
            <dd className={v === '—' ? 'is-missing' : undefined} data-tone={toned ? signOf(v) : undefined}>{v}</dd>
          </div>
        ))}
      </dl>
      {peAsOf && <span className="rn-lm__asof">{peAsOf}</span>}
      {info.ph && <span className="rn-lm__phase">{info.ph}</span>}
    </div>
  )
}
