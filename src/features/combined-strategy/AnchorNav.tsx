import React from 'react'
import SharedAnchorNav from '../../components/ui/AnchorNav'

export const STRATEGY_NAV = [
  { id: 'cs-now', label: '现在怎么做' },
  { id: 'cs-objective', label: '目标' },
  { id: 'cs-diagnostics', label: '主结论与诊断' },
  { id: 'cs-position', label: '现在的位置' },
  { id: 'cs-why', label: '为什么' },
  { id: 'cs-triggers', label: '什么时候动' },
  { id: 'cs-rules', label: '仓位规则' },
  { id: 'cs-matrix', label: '九种状态' },
  { id: 'cs-return', label: '× 1.3 对照' },
  { id: 'cs-research', label: '研究记录' },
] as const

export default function AnchorNav(): JSX.Element {
  return <SharedAnchorNav items={STRATEGY_NAV} classPrefix="cs-toc" />
}
