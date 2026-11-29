import React from 'react'
import SharedAnchorNav from '../../../components/ui/AnchorNav'

export const COMPOSITE_NAV = [
  { id: 'mp-conclusion', label: '结论' },
  { id: 'mp-pillars', label: '支柱' },
  { id: 'mp-outer', label: '外圈' },
  { id: 'mp-masters', label: '大师' },
  { id: 'mp-backtest', label: '回测' },
  { id: 'mp-candidates', label: '候选' },
  { id: 'mp-method', label: '方法' },
] as const

export default function AnchorNav(): JSX.Element {
  return <SharedAnchorNav items={COMPOSITE_NAV} classPrefix="mp-toc" />
}
