import React from 'react'
import InvestmentOutline from '../../../components/InvestmentOutline'

export const COMPOSITE_NAV = [
  { id: 'mp-conclusion', label: '结论', group: '现行读数' },
  { id: 'mp-pillars', label: '四根支柱', group: '现行读数' },
  { id: 'mp-tactical', label: '战术与熔断', group: '决策条件' },
  { id: 'mp-outer', label: '外圈', group: '决策条件' },
  { id: 'mp-masters', label: '大师', group: '证据与回测' },
  { id: 'mp-backtest', label: '回测', group: '证据与回测' },
  { id: 'mp-candidates', label: '候选检验', group: '证据与回测' },
  { id: 'mp-method', label: '方法说明', group: '方法' },
] as const

export default function AnchorNav(): JSX.Element {
  return <InvestmentOutline label="宏观攻守目录" items={COMPOSITE_NAV} />
}
