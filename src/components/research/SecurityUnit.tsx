import React from 'react'
import { Link } from 'react-router-dom'
import disclosures from '../../data/details/adrUnitSources.json'

interface Unit {
  form: string
  ordinaryPerUnit?: number
  adsPerShare?: number
  underlying?: string
  shareClass?: string
  hkCode?: string
  source: string
  sourceForm: string
  sourceFiled: string
  checkedAt: string
}

const byUs = new Map<string, Unit>(Object.entries(disclosures.units))
const byHk = new Map([...byUs].flatMap(([code, unit]) => unit.hkCode ? [[unit.hkCode, code] as const] : []))

function describe(unit: Unit) {
  if (unit.form === 'direct') return '美股直接交易普通股，无需按存托凭证换算。'
  const group = unit.shareClass && unit.shareClass !== 'equity shares'
    ? ' ' + unit.shareClass.replace(/^([A-Z])([类股])$/, '$1 $2')
    : ''
  const ratio = unit.adsPerShare ? `${unit.adsPerShare} 份 ADS 对应 1` : `1 份 ADS 对应 ${unit.ordinaryPerUnit}`
  return `${ratio} 股${group}${unit.underlying}。`
}

export default function SecurityUnit({ market, code }: { market: string; code: string }) {
  const us = market === 'hk' ? byHk.get(code) : market === 'adr' ? code : undefined
  const unit = us && byUs.get(us)
  if (!unit) return null
  return (
    <p className="rn-footnote">
      <strong>美股交易单位 · {us}</strong>　{describe(unit)}{' '}
      {market === 'hk'
        ? <Link className="rn-link" to={`/research-notes/adr/${us}`}>查看美股 {us}</Link>
        : unit.hkCode && <Link className="rn-link" to={`/research-notes/hk/${unit.hkCode}`}>查看港股 {unit.hkCode}</Link>}
      {' '}<a className="rn-link" href={unit.source} target="_blank" rel="noreferrer">{unit.sourceForm} 原件（{unit.sourceFiled}）</a>
      {' '}· 核对日 {unit.checkedAt}
    </p>
  )
}
